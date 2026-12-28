import type { ExtensionAPI, ExtensionCommandContext } from "@earendil-works/pi-coding-agent";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { afterEach, expect, it, vi } from "vitest";
import antigravitySystemPrompt, {
  extractSystemPromptFromGeneratorMetadata,
  findAntigravitySessionId,
  readAntigravitySystemPrompt,
} from "../../extensions/antigravity/system-prompt.ts";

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

function generatorMetadata(systemPrompt: string): Buffer {
  const chatModel = Buffer.concat([
    lengthDelimited(8, "extra field before the prompt"),
    lengthDelimited(1, systemPrompt),
  ]);
  return Buffer.concat([lengthDelimited(2, Buffer.from([4])), lengthDelimited(1, chatModel)]);
}

function createConversationDb(
  root: string,
  conversationId: string,
  rows: [string, Buffer][],
): void {
  const directory = join(root, "conversations");
  mkdirSync(directory, { recursive: true });
  const database = new DatabaseSync(join(directory, `${conversationId}.db`));
  database.exec("CREATE TABLE gen_metadata (idx TEXT, data BLOB)");
  const insert = database.prepare("INSERT INTO gen_metadata (idx, data) VALUES (?, ?)");
  for (const [idx, data] of rows) insert.run(idx, data);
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
  });
  expect(readAntigravitySystemPrompt("missing", root)).toBeUndefined();
  expect(() => readAntigravitySystemPrompt("../escape", root)).toThrow(
    "Invalid Antigravity conversation ID",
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
  createConversationDb(join(root, ".gemini", "antigravity-cli"), conversationId, [
    ["2", generatorMetadata("Antigravity prompt")],
  ]);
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

  expect(readFileSync(capturePath, "utf8")).toBe("Antigravity prompt");
  expect(ctx.ui.custom).toHaveBeenCalledOnce();
  expect(ctx.ui.notify).not.toHaveBeenCalled();
});
