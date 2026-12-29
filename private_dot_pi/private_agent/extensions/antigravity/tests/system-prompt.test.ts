import type { ExtensionAPI, ExtensionCommandContext } from "@earendil-works/pi-coding-agent";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { afterEach, expect, it, vi } from "vitest";
import antigravitySystemPrompt, {
  extractHookSystemMessageFromStep,
  extractSystemPromptFromGeneratorMetadata,
  findAntigravitySessionId,
  formatAntigravitySystemPrompt,
  readAntigravitySystemPrompt,
} from "../system-prompt.ts";

const tempDirs: string[] = [];

afterEach(() => {
  vi.unstubAllEnvs();
  for (const directory of tempDirs.splice(0)) {
    rmSync(directory, { recursive: true, force: true });
  }
});

function fixture(): string {
  const directory = mkdtempSync(join(tmpdir(), "pi-antigravity-prompt-test-"));
  tempDirs.push(directory);
  return directory;
}

function varint(value: number): Buffer {
  const bytes: number[] = [];
  let remaining = value;
  do {
    let byte = remaining % 128;
    remaining = Math.floor(remaining / 128);
    if (remaining > 0) byte |= 0x80;
    bytes.push(byte);
  } while (remaining > 0);
  return Buffer.from(bytes);
}

function lengthDelimited(field: number, payload: Uint8Array | string): Buffer {
  const bytes = typeof payload === "string" ? Buffer.from(payload) : Buffer.from(payload);
  return Buffer.concat([varint(field * 8 + 2), varint(bytes.length), bytes]);
}

function generatorMetadata(systemPrompt: Uint8Array | string): Buffer {
  const chatModel = Buffer.concat([
    lengthDelimited(8, "extra field before the prompt"),
    lengthDelimited(1, systemPrompt),
  ]);
  return Buffer.concat([lengthDelimited(2, Buffer.from([4])), lengthDelimited(1, chatModel)]);
}

function systemMessageStepPayload(text: Uint8Array | string, source?: Uint8Array | string): Buffer {
  const fields: Buffer[] = [lengthDelimited(1, text)];
  if (source !== undefined) fields.push(lengthDelimited(3, source));
  return Buffer.concat([varint(1 * 8), varint(101), lengthDelimited(114, Buffer.concat(fields))]);
}

function createConversationDb(
  root: string,
  conversationId: string,
  rows: [string, Buffer | string | null][],
  steps: Array<{ idx: number; stepType: number; stepFormat?: number; payload: Buffer | null }> = [],
  options?: { omitStepsTable?: boolean },
): void {
  const directory = join(root, "conversations");
  mkdirSync(directory, { recursive: true });
  const database = new DatabaseSync(join(directory, `${conversationId}.db`));
  database.exec("CREATE TABLE gen_metadata (idx TEXT, data BLOB)");
  const insert = database.prepare("INSERT INTO gen_metadata (idx, data) VALUES (?, ?)");
  for (const [idx, data] of rows) insert.run(idx, data);
  if (!options?.omitStepsTable) {
    database.exec(
      "CREATE TABLE steps (idx INTEGER PRIMARY KEY, step_type INTEGER NOT NULL, step_format INTEGER NOT NULL DEFAULT 0, step_payload BLOB)",
    );
    const insertStep = database.prepare(
      "INSERT INTO steps (idx, step_type, step_format, step_payload) VALUES (?, ?, ?, ?)",
    );
    for (const step of steps) {
      insertStep.run(step.idx, step.stepType, step.stepFormat ?? 0, step.payload);
    }
  }
  database.close();
}

function registerCommand() {
  let command: Parameters<ExtensionAPI["registerCommand"]>[1] | undefined;
  antigravitySystemPrompt({
    registerCommand: (_name: string, options: Parameters<ExtensionAPI["registerCommand"]>[1]) => {
      command = options;
    },
  } as unknown as ExtensionAPI);
  if (!command) throw new Error("command not registered");
  return command;
}

function commandContext(
  branchEntries: unknown[] = [],
  cwd = "/test",
  allEntries: unknown[] = branchEntries,
): ExtensionCommandContext {
  const notify = vi.fn();
  const custom = vi.fn(async (factory: (...args: unknown[]) => unknown) => {
    await new Promise<void>((resolve) => {
      factory({ stop: vi.fn(), start: vi.fn(), requestRender: vi.fn() }, {}, {}, resolve);
    });
  });
  return {
    mode: "tui",
    cwd,
    sessionManager: { getBranch: () => branchEntries, getEntries: () => allEntries },
    ui: { notify, custom },
  } as unknown as ExtensionCommandContext;
}

it("extracts the rendered system prompt from ChatModelMetadata nested in gen_metadata", () => {
  expect(extractSystemPromptFromGeneratorMetadata(generatorMetadata("You are Antigravity."))).toBe(
    "You are Antigravity.",
  );
  expect(
    extractSystemPromptFromGeneratorMetadata(lengthDelimited(2, Buffer.from([1, 2, 3]))),
  ).toBeUndefined();
  expect(extractSystemPromptFromGeneratorMetadata(generatorMetadata(""))).toBeUndefined();
  expect(() => extractSystemPromptFromGeneratorMetadata(Buffer.from([0x0a, 0x05, 0x00]))).toThrow(
    "Truncated protobuf field",
  );
});

it("skips 64-bit and sign-extended varint fields before and after the prompt", () => {
  const tenByteVarint = Buffer.from([0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0x01]);
  const largeIntField = Buffer.concat([varint(99 * 8), tenByteVarint]);
  const chatModel = Buffer.concat([
    largeIntField,
    lengthDelimited(1, "Antigravity prompt"),
    largeIntField,
  ]);
  const top = Buffer.concat([largeIntField, lengthDelimited(1, chatModel), largeIntField]);
  expect(extractSystemPromptFromGeneratorMetadata(top)).toBe("Antigravity prompt");
  expect(() =>
    extractSystemPromptFromGeneratorMetadata(
      Buffer.concat([varint(99 * 8), Buffer.alloc(11, 0x80)]),
    ),
  ).toThrow("Invalid protobuf varint");
});

it("finds the newest matching Antigravity ACP session for the current cwd", () => {
  const entries = [
    {
      type: "custom",
      customType: "antigravity-acp-session",
      data: { sessionId: "old", cwd: "/repo" },
    },
    { type: "custom", customType: "other", data: { sessionId: "wrong-type", cwd: "/repo" } },
    {
      type: "custom",
      customType: "antigravity-acp-session",
      data: { sessionId: "other-cwd", cwd: "/other" },
    },
    {
      type: "custom",
      customType: "antigravity-acp-session",
      data: { sessionId: "latest", cwd: "/repo" },
    },
    { type: "custom", customType: "antigravity-acp-session", data: { sessionId: "no-cwd" } },
  ];
  expect(findAntigravitySessionId(entries, "/repo")).toBe("no-cwd");
  expect(findAntigravitySessionId(entries.slice(0, 4), "/repo")).toBe("latest");
  expect(findAntigravitySessionId(entries, "/unknown")).toBe("no-cwd");
});

it("stops scanning before newer compaction or branch_summary entries", () => {
  const prior = {
    type: "custom",
    customType: "antigravity-acp-session",
    data: { sessionId: "before-compact", cwd: "/repo" },
  };
  const after = {
    type: "custom",
    customType: "antigravity-acp-session",
    data: { sessionId: "after-compact", cwd: "/repo" },
  };
  expect(findAntigravitySessionId([prior, { type: "compaction" }], "/repo")).toBeUndefined();
  expect(findAntigravitySessionId([prior, { type: "branch_summary" }], "/repo")).toBeUndefined();
  expect(findAntigravitySessionId([prior, { type: "compaction" }, after], "/repo")).toBe(
    "after-compact",
  );
});

it("reads the active branch rather than abandoned entries from getEntries", async () => {
  const command = registerCommand();
  const abandoned = [
    {
      type: "custom",
      customType: "antigravity-acp-session",
      data: { sessionId: "abandoned-session", cwd: "/test" },
    },
  ];
  const ctx = commandContext([], "/test", abandoned);
  await command.handler("", ctx);
  const notify = vi.mocked(ctx.ui.notify);
  expect(notify).toHaveBeenCalledOnce();
  expect(notify.mock.calls[0]?.[0]).toContain("/antigravity-prompt [conversation-id]");
  expect(notify.mock.calls[0]?.[1]).toBe("warning");
});

it("reads the newest gen_metadata row with a rendered system prompt", () => {
  const root = fixture();
  const conversationId = "11111111-2222-3333-4444-555555555555";
  createConversationDb(root, conversationId, [
    ["1", generatorMetadata("old prompt")],
    ["9", generatorMetadata("newer prompt")],
    ["10", lengthDelimited(2, Buffer.from([1, 2]))],
  ]);

  expect(readAntigravitySystemPrompt(conversationId, root)).toEqual({
    conversationId,
    stepIndex: "9",
    prompt: "newer prompt",
    injectedMessages: [],
  });
  expect(readAntigravitySystemPrompt("missing", root)).toBeUndefined();
  expect(() => readAntigravitySystemPrompt("../escape", root)).toThrow(
    "Invalid Antigravity conversation ID",
  );
});

it("extracts only hook_json_* system messages from steps in ascending step order", () => {
  const hookPayload = systemMessageStepPayload(
    "The following system message was injected by a PreInvocation hook:\n<codemode>\n- mcp__atuin\n</codemode>",
    "hook_json_PreInvocation",
  );
  const sessionHookPayload = systemMessageStepPayload(
    "The following system message was injected by a SessionStart hook:\nhello",
    "hook_json_SessionStart",
  );
  const agentMessagePayload = systemMessageStepPayload("subagent report", "agent_message");
  const taskNoticePayload = systemMessageStepPayload("task done", "task_notification");
  const systemNoticePayload = systemMessageStepPayload("server restart");

  expect(extractHookSystemMessageFromStep(hookPayload)).toEqual({
    source: "hook_json_PreInvocation",
    text: "The following system message was injected by a PreInvocation hook:\n<codemode>\n- mcp__atuin\n</codemode>",
  });
  expect(extractHookSystemMessageFromStep(agentMessagePayload)).toBeUndefined();
  expect(extractHookSystemMessageFromStep(taskNoticePayload)).toBeUndefined();
  expect(extractHookSystemMessageFromStep(systemNoticePayload)).toBeUndefined();

  const root = fixture();
  const conversationId = "22222222-2222-3333-4444-555555555555";
  createConversationDb(
    root,
    conversationId,
    [["5", generatorMetadata("Base prompt")]],
    [
      { idx: 4, stepType: 101, payload: sessionHookPayload },
      { idx: 1, stepType: 101, payload: hookPayload },
      { idx: 2, stepType: 101, payload: agentMessagePayload },
      { idx: 3, stepType: 101, payload: systemNoticePayload },
      { idx: 6, stepType: 101, stepFormat: 1, payload: hookPayload },
      { idx: 7, stepType: 14, payload: hookPayload },
    ],
  );

  const result = readAntigravitySystemPrompt(conversationId, root);
  expect(result).toEqual({
    conversationId,
    stepIndex: "5",
    prompt: "Base prompt",
    injectedMessages: [
      {
        stepIndex: "1",
        source: "hook_json_PreInvocation",
        text: "The following system message was injected by a PreInvocation hook:\n<codemode>\n- mcp__atuin\n</codemode>",
      },
      {
        stepIndex: "4",
        source: "hook_json_SessionStart",
        text: "The following system message was injected by a SessionStart hook:\nhello",
      },
    ],
  });
  expect(formatAntigravitySystemPrompt(result!)).toBe(
    [
      "Base prompt",
      "",
      "<!-- Hook-injected system messages -->",
      '<injected_system_message step="1" source="hook_json_PreInvocation">',
      "The following system message was injected by a PreInvocation hook:",
      "<codemode>",
      "- mcp__atuin",
      "</codemode>",
      "</injected_system_message>",
      "",
      '<injected_system_message step="4" source="hook_json_SessionStart">',
      "The following system message was injected by a SessionStart hook:",
      "hello",
      "</injected_system_message>",
    ].join("\n"),
  );
});

it("warns when no Antigravity conversation is bound to the Pi session", async () => {
  const command = registerCommand();
  const ctx = commandContext();
  await command.handler("", ctx);
  const notify = vi.mocked(ctx.ui.notify);
  expect(notify).toHaveBeenCalledOnce();
  expect(notify.mock.calls[0]?.[0]).toContain("/antigravity-prompt [conversation-id]");
  expect(notify.mock.calls[0]?.[1]).toBe("warning");
});

it("opens the rendered system prompt for the bound conversation in $EDITOR", async () => {
  if (process.platform === "win32") return;
  const root = fixture();
  const conversationId = "11111111-2222-3333-4444-555555555555";
  createConversationDb(
    join(root, ".gemini", "antigravity-cli"),
    conversationId,
    [["2", generatorMetadata("Antigravity prompt")]],
    [
      {
        idx: 1,
        stepType: 101,
        payload: systemMessageStepPayload(
          "The following system message was injected by a PreInvocation hook:\n<codemode>\n- mcp__atuin\n</codemode>",
          "hook_json_PreInvocation",
        ),
      },
    ],
  );
  vi.stubEnv("HOME", root);

  const capturePath = join(root, "captured.txt");
  const editorPath = join(root, "editor.mjs");
  writeFileSync(
    editorPath,
    'import { readFileSync, writeFileSync } from "node:fs"; writeFileSync(process.env.CAPTURE, readFileSync(process.argv[2], "utf8"));\n',
  );
  vi.stubEnv("VISUAL", `${process.execPath} ${editorPath}`);
  vi.stubEnv("EDITOR", "");
  vi.stubEnv("CAPTURE", capturePath);

  const command = registerCommand();
  const ctx = commandContext(
    [
      {
        type: "custom",
        customType: "antigravity-acp-session",
        data: { sessionId: conversationId, cwd: "/test" },
      },
    ],
    "/test",
  );
  await command.handler("", ctx);

  expect(readFileSync(capturePath, "utf8")).toBe(
    [
      "Antigravity prompt",
      "",
      "<!-- Hook-injected system messages -->",
      '<injected_system_message step="1" source="hook_json_PreInvocation">',
      "The following system message was injected by a PreInvocation hook:",
      "<codemode>",
      "- mcp__atuin",
      "</codemode>",
      "</injected_system_message>",
    ].join("\n"),
  );
  expect(ctx.ui.custom).toHaveBeenCalledOnce();
  expect(ctx.ui.notify).not.toHaveBeenCalled();
});

it("fails fast with the step index on corrupted injected-message steps or SQL errors", async () => {
  const root = fixture();
  const appDataDir = join(root, ".gemini", "antigravity-cli");
  const corruptId = "33333333-2222-3333-4444-555555555555";
  createConversationDb(
    appDataDir,
    corruptId,
    [["5", generatorMetadata("Base prompt")]],
    [{ idx: 3, stepType: 101, payload: Buffer.from([0x0a, 0x05, 0x00]) }],
  );

  expect(() => readAntigravitySystemPrompt(corruptId, appDataDir)).toThrow(
    "Failed to decode system message step 3: Truncated protobuf field",
  );

  const missingStepsId = "44444444-2222-3333-4444-555555555555";
  createConversationDb(appDataDir, missingStepsId, [["5", generatorMetadata("Base prompt")]], [], {
    omitStepsTable: true,
  });
  expect(() => readAntigravitySystemPrompt(missingStepsId, appDataDir)).toThrow(
    expect.objectContaining({ code: "ERR_SQLITE_ERROR", errcode: 1 }),
  );

  // Invalid UTF-8 bytes in hook source or text fail fast rather than being replaced with U+FFFD.
  const badUtf8Text = systemMessageStepPayload(
    Buffer.from([0x41, 0xff]),
    "hook_json_PreInvocation",
  );
  const badUtf8Source = systemMessageStepPayload("ok", Buffer.from([0x68, 0xff]));
  expect(() => extractHookSystemMessageFromStep(badUtf8Text)).toThrow(TypeError);
  expect(() => extractHookSystemMessageFromStep(badUtf8Source)).toThrow(TypeError);

  const badUtf8Id = "55555555-2222-3333-4444-555555555555";
  createConversationDb(
    appDataDir,
    badUtf8Id,
    [["5", generatorMetadata("Base prompt")]],
    [{ idx: 7, stepType: 101, payload: badUtf8Text }],
  );
  expect(() => readAntigravitySystemPrompt(badUtf8Id, appDataDir)).toThrow(
    /Failed to decode system message step 7:/,
  );

  vi.stubEnv("HOME", root);
  const command = registerCommand();
  const ctx = commandContext([], "/test");
  await command.handler(corruptId, ctx);

  const notify = vi.mocked(ctx.ui.notify);
  expect(notify).toHaveBeenCalledOnce();
  expect(notify.mock.calls[0]?.[0]).toContain("Failed to decode system message step 3");
  expect(notify.mock.calls[0]?.[1]).toBe("error");
});

it("fails fast with the metadata index on corrupted gen_metadata rows", () => {
  const root = fixture();
  const appDataDir = join(root, ".gemini", "antigravity-cli");
  const badUtf8Prompt = generatorMetadata(Buffer.from([0x41, 0xff]));

  // Invalid UTF-8 in the newest row must throw instead of falling back to an older valid prompt.
  const newerCorruptId = "66666666-2222-3333-4444-555555555555";
  createConversationDb(appDataDir, newerCorruptId, [
    ["1", generatorMetadata("Older prompt")],
    ["10", badUtf8Prompt],
  ]);
  expect(() => readAntigravitySystemPrompt(newerCorruptId, appDataDir)).toThrow(
    /Failed to decode gen_metadata 10:/,
  );

  // Invalid UTF-8 as the only row must throw instead of returning undefined.
  const onlyCorruptId = "77777777-2222-3333-4444-555555555555";
  createConversationDb(appDataDir, onlyCorruptId, [["1", badUtf8Prompt]]);
  expect(() => readAntigravitySystemPrompt(onlyCorruptId, appDataDir)).toThrow(
    /Failed to decode gen_metadata 1:/,
  );

  // Truncated protobuf in gen_metadata fails fast with the metadata index.
  const truncatedMetaId = "88888888-2222-3333-4444-555555555555";
  createConversationDb(appDataDir, truncatedMetaId, [["2", Buffer.from([0x0a, 0x05, 0x00])]]);
  expect(() => readAntigravitySystemPrompt(truncatedMetaId, appDataDir)).toThrow(
    "Failed to decode gen_metadata 2: Truncated protobuf field",
  );

  // Non-blob gen_metadata payload fails fast with the metadata index.
  const nonBlobMetaId = "99999999-2222-3333-4444-555555555555";
  createConversationDb(appDataDir, nonBlobMetaId, [["3", "not-a-blob"]]);
  expect(() => readAntigravitySystemPrompt(nonBlobMetaId, appDataDir)).toThrow(
    "Invalid protobuf payload for gen_metadata 3",
  );
});
