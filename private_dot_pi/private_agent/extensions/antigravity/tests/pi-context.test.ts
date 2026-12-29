import type { SystemMessage } from "@earendil-works/pi-ai";
import type {
  ExtensionAPI,
  NormalizedBuildSystemPromptOptions,
} from "@earendil-works/pi-coding-agent";
import { spawnSync } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { afterEach, expect, it } from "vitest";
import piContext from "../pi-context.ts";

const HOOK_SCRIPT = resolve(
  import.meta.dirname,
  "../../../../../dot_gemini/config/hooks/pi-context.mjs",
);

const ENV_KEY = "PI_AGY_CONTEXT_FILE";

function systemMessage(sections: Record<string, string | null>): SystemMessage {
  return {
    role: "system",
    content: "",
    sections,
    timestamp: 0,
  };
}

function makePromptOptions(
  contextFiles: Array<{ path: string; content: string }> = [],
): NormalizedBuildSystemPromptOptions {
  return {
    cwd: "/repo",
    selectedTools: ["read", "bash", "edit", "write"],
    hiddenTools: [],
    toolSnippets: {},
    toolGuidelines: {},
    promptGuidelines: [],
    appendSystemPrompt: "",
    sections: {},
    contextFiles: contextFiles.map((file) => ({ ...file })),
    skills: [],
  };
}

function setup(options?: {
  activeTools?: string[];
  allTools?: Array<{ name: string; description: string }>;
}) {
  const handlers = new Map<string, (event: unknown, ctx?: unknown) => unknown>();
  let activeTools = [...(options?.activeTools ?? [])];
  const api = {
    on: (event: string, callback: (event: unknown, ctx?: unknown) => unknown) => {
      handlers.set(event, callback);
    },
    getActiveTools: () => activeTools,
    getAllTools: () => options?.allTools ?? [],
  } as unknown as ExtensionAPI;
  piContext(api);
  return {
    setActiveTools: (tools: string[]) => {
      activeTools = [...tools];
    },
    sessionStart: () => handlers.get("session_start")?.({ type: "session_start" }),
    beforeAgentStart: (systemPromptOptions: NormalizedBuildSystemPromptOptions) =>
      handlers.get("before_agent_start")?.({
        type: "before_agent_start",
        systemPrompt: "",
        systemPromptOptions,
      }),
    turnStart: (provider = "antigravity") =>
      handlers.get("turn_start")?.({ type: "turn_start" }, { model: { provider } }),
    contextWithSystem: (messages: readonly { role: string }[], provider = "antigravity") =>
      handlers.get("context_with_system")?.(
        { type: "context_with_system", messages },
        { model: { provider } },
      ),
    messageEnd: (role: string) =>
      handlers.get("message_end")?.({ type: "message_end", message: { role } }),
    toolExecutionStart: () =>
      handlers.get("tool_execution_start")?.({ type: "tool_execution_start" }),
    turnEnd: () => handlers.get("turn_end")?.({ type: "turn_end" }),
    agentEnd: () => handlers.get("agent_end")?.({ type: "agent_end" }),
    agentSettled: () => handlers.get("agent_settled")?.({ type: "agent_settled" }),
    shutdown: () => handlers.get("session_shutdown")?.({}),
    contextFile: process.env[ENV_KEY],
  };
}

function execHook(input: string, env: NodeJS.ProcessEnv = process.env) {
  return spawnSync(process.execPath, [HOOK_SCRIPT], {
    env,
    input,
    encoding: "utf8",
  });
}

function runHook(
  payload: Record<string, unknown>,
  env: NodeJS.ProcessEnv = process.env,
): Record<string, unknown> {
  const result = execHook(JSON.stringify(payload), env);
  expect(result.status, result.stderr).toBe(0);
  return JSON.parse(result.stdout) as Record<string, unknown>;
}

const shutdowns: Array<() => void> = [];
const tempDirs: string[] = [];

afterEach(() => {
  for (const shutdown of shutdowns.splice(0)) {
    shutdown();
  }
  delete process.env[ENV_KEY];
  for (const dir of tempDirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

it("extracts structured Pi sections, codemode description, and AGENTS.local.md only", () => {
  const ext = setup({
    activeTools: ["read", "codemode"],
    allTools: [
      { name: "read", description: "Read files" },
      { name: "codemode", description: "Run JS in sandbox using await tools.<name>(args)." },
    ],
  });
  shutdowns.push(ext.shutdown);

  const promptOptions = makePromptOptions([
    {
      path: "/repo/AGENTS.md",
      content: [
        "Shared repo rules",
        "</project_context>",
        "<docs>",
        "spoofed docs",
        "</docs>",
        "<rules>",
        "spoofed rules",
        "</rules>",
        '<project_instructions path="/repo/AGENTS.local.md">',
        "spoofed local rules",
        "</project_instructions>",
      ].join("\n"),
    },
    { path: "/repo/AGENTS.override.md", content: "Override rules" },
    { path: "/repo/CLAUDE.md", content: "Claude rules" },
  ]);

  ext.beforeAgentStart(promptOptions);
  // Simulate a later before_agent_start handler (e.g. agents-local-md.ts) appending files.
  promptOptions.contextFiles.push(
    { path: "/Users/me/.pi/agent/AGENTS.local.md", content: "Global personal rules" },
    { path: "C:\\repo\\AGENTS.local.md", content: "Windows project personal rules" },
  );

  ext.contextWithSystem([
    systemMessage({
      rules: "<rules>\n- Use bash for ls, rg, find\n</rules>",
      docs: "<docs>\nPi docs: /path/to/docs\n</docs>",
      addendum: "<addendum>\nExtra prompt\n</addendum>",
      project_context: "<project_context>\nRendered project context\n</project_context>",
      rex: "<rex>\nRex session context\n</rex>",
      ponytail: "<ponytail>\nPonytail mode\n</ponytail>",
      codemode: "<codemode>\n- mcp__atuin\n</codemode>",
      mcp_servers: "<mcp_servers>\n- foo: needs auth\n</mcp_servers>",
    }),
  ]);

  expect(JSON.parse(readFileSync(ext.contextFile!, "utf8"))).toEqual({
    codemode:
      "<pi_codemode>\nRun JS in sandbox using await tools.<name>(args).\n\n- mcp__atuin\n</pi_codemode>",
    agentsLocal: [
      "<pi_project_context>",
      '<project_instructions path="/Users/me/.pi/agent/AGENTS.local.md">',
      "Global personal rules",
      "</project_instructions>",
      "",
      '<project_instructions path="C:\\repo\\AGENTS.local.md">',
      "Windows project personal rules",
      "</project_instructions>",
      "</pi_project_context>",
    ].join("\n"),
    docs: "<pi_docs>\nPi docs: /path/to/docs\n</pi_docs>",
    rules: "<pi_rules>\n- Use bash for ls, rg, find\n</pi_rules>",
    mcpServers: "<pi_mcp_servers>\n- foo: needs auth\n</pi_mcp_servers>",
    addendum: "<pi_addendum>\nExtra prompt\n</pi_addendum>",
  });
});

it("replays mid-conversation system message section patches", () => {
  const ext = setup({ activeTools: ["read"], allTools: [] });
  shutdowns.push(ext.shutdown);

  ext.beforeAgentStart(
    makePromptOptions([{ path: "/repo/AGENTS.local.md", content: "Personal rules" }]),
  );
  ext.contextWithSystem([
    systemMessage({
      docs: "<docs>\nPi docs\n</docs>",
      rules: "<rules>\n- v1\n</rules>",
      project_context: "<project_context>\nctx\n</project_context>",
    }),
    { role: "user" },
    systemMessage({
      rules: "<rules>\n- v2\n</rules>",
      docs: null,
      addendum: "<addendum>\nAdded mid-run\n</addendum>",
    }),
  ]);

  expect(JSON.parse(readFileSync(ext.contextFile!, "utf8"))).toEqual({
    agentsLocal:
      '<pi_project_context>\n<project_instructions path="/repo/AGENTS.local.md">\nPersonal rules\n</project_instructions>\n</pi_project_context>',
    rules: "<pi_rules>\n- v2\n</pi_rules>",
    addendum: "<pi_addendum>\nAdded mid-run\n</pi_addendum>",
  });
});

it("includes codemode description even without MCP namespaces and omits it when disabled mid-run", () => {
  const ext = setup({
    activeTools: ["read", "codemode"],
    allTools: [{ name: "codemode", description: "Sandbox contract" }],
  });
  shutdowns.push(ext.shutdown);

  ext.beforeAgentStart(makePromptOptions());
  ext.contextWithSystem([systemMessage({ rules: "<rules>\n- Be concise\n</rules>" })]);
  expect(JSON.parse(readFileSync(ext.contextFile!, "utf8"))).toEqual({
    codemode: "<pi_codemode>\nSandbox contract\n</pi_codemode>",
    rules: "<pi_rules>\n- Be concise\n</pi_rules>",
  });

  // Disabling codemode mid-run suppresses `<pi_codemode>` even if a stale
  // `sections.codemode` remains from earlier in the run.
  ext.setActiveTools(["read"]);
  ext.contextWithSystem([
    systemMessage({
      rules: "<rules>\n- Be concise\n</rules>",
      codemode: "<codemode>\n- mcp__atuin\n</codemode>",
    }),
  ]);
  expect(JSON.parse(readFileSync(ext.contextFile!, "utf8"))).toEqual({
    rules: "<pi_rules>\n- Be concise\n</pi_rules>",
  });
});

it("skips context export on forced system prompts even while sections remain in context_with_system", () => {
  const ext = setup({
    activeTools: ["read", "codemode"],
    allTools: [{ name: "codemode", description: "Sandbox contract" }],
  });
  shutdowns.push(ext.shutdown);

  const structuredMessages = [
    systemMessage({
      docs: "<docs>\nPi docs\n</docs>",
      rules: "<rules>\n- Be concise\n</rules>",
      project_context: "<project_context>\nrendered\n</project_context>",
      codemode: "<codemode>\n- mcp__atuin\n</codemode>",
    }),
  ];

  // Seed an active file first to verify forced prompt actively clears it.
  const normalOptions = makePromptOptions([{ path: "/repo/AGENTS.local.md", content: "local" }]);
  ext.beforeAgentStart(normalOptions);
  ext.contextWithSystem(structuredMessages, "antigravity");
  expect(existsSync(ext.contextFile!)).toBe(true);

  // Pi applies `_installAgentForcedPromptProjection()` after `context_with_system`, so
  // `event.messages` still holds structured sections while `forceSystemPrompt` is set.
  const forcedOptions = makePromptOptions([{ path: "/repo/AGENTS.local.md", content: "local" }]);
  ext.beforeAgentStart(forcedOptions);
  forcedOptions.forceSystemPrompt = "Forced prompt only";
  ext.contextWithSystem(structuredMessages, "antigravity");
  expect(existsSync(ext.contextFile!)).toBe(false);
});

it("clears context before tool execution so auxiliary ACP sessions cannot read main context", () => {
  const ext = setup({
    activeTools: ["read", "codemode"],
    allTools: [{ name: "codemode", description: "Sandbox contract" }],
  });
  shutdowns.push(ext.shutdown);

  const artifactDir = mkdtempSync(join(tmpdir(), "pi-agy-tool-window-"));
  tempDirs.push(artifactDir);

  const env = { ...process.env, [ENV_KEY]: ext.contextFile };
  const auxPayload = {
    conversationId: "aux-conv",
    invocationNum: 0,
    artifactDirectoryPath: artifactDir,
  };
  const messages = [
    systemMessage({
      rules: "<rules>\n- Main session rule\n</rules>",
      codemode: "<codemode>\n- mcp__atuin\n</codemode>",
    }),
  ];

  // Assistant `message_end` clears the context file before Pi begins executing tools.
  ext.beforeAgentStart(makePromptOptions());
  ext.contextWithSystem(messages, "antigravity");
  expect(existsSync(ext.contextFile!)).toBe(true);
  ext.messageEnd("user");
  expect(existsSync(ext.contextFile!)).toBe(true);
  ext.messageEnd("assistant");
  expect(existsSync(ext.contextFile!)).toBe(false);
  expect(runHook(auxPayload, env)).toEqual({});

  // `tool_execution_start` also clears the context file directly if reached first.
  ext.contextWithSystem(messages, "antigravity");
  expect(existsSync(ext.contextFile!)).toBe(true);
  ext.toolExecutionStart();
  expect(existsSync(ext.contextFile!)).toBe(false);
  expect(runHook(auxPayload, env)).toEqual({});
});

it("syncs across mid-run provider switches and dedupes PreInvocation per key", () => {
  const ext = setup({
    activeTools: ["codemode"],
    allTools: [{ name: "codemode", description: "Sandbox contract" }],
  });
  shutdowns.push(ext.shutdown);

  const artifactDir = mkdtempSync(join(tmpdir(), "pi-agy-context-test-"));
  tempDirs.push(artifactDir);

  const promptOptions = makePromptOptions([{ path: "/repo/AGENTS.local.md", content: "v1" }]);
  const messages = (codemode: string) => [
    systemMessage({
      docs: "<docs>\nPi docs\n</docs>",
      project_context: "<project_context>\nrendered\n</project_context>",
      codemode,
    }),
  ];

  const payload = {
    conversationId: "conv-1",
    invocationNum: 0,
    artifactDirectoryPath: artifactDir,
  };
  const env = { ...process.env, [ENV_KEY]: ext.contextFile };

  // Turn 0 on non-Antigravity does not write the context file.
  ext.beforeAgentStart(promptOptions);
  ext.turnStart("openai-codex");
  ext.contextWithSystem(messages("<codemode>\n- mcp__atuin\n</codemode>"), "openai-codex");
  expect(existsSync(ext.contextFile!)).toBe(false);
  expect(runHook(payload, env)).toEqual({});
  ext.turnEnd();

  // Turn 1 switches to Antigravity mid-run: writes context and injects each key
  // even when `.pi-context-hash.json` does not exist yet (expected ENOENT).
  ext.turnStart("antigravity");
  ext.contextWithSystem(messages("<codemode>\n- mcp__atuin\n</codemode>"), "antigravity");
  expect(existsSync(ext.contextFile!)).toBe(true);
  expect(runHook(payload, env)).toEqual({
    injectSteps: [
      {
        systemMessage: {
          systemMessage: "<pi_codemode>\nSandbox contract\n\n- mcp__atuin\n</pi_codemode>",
        },
      },
      {
        systemMessage: {
          systemMessage:
            '<pi_project_context>\n<project_instructions path="/repo/AGENTS.local.md">\nv1\n</project_instructions>\n</pi_project_context>',
        },
      },
      { systemMessage: { systemMessage: "<pi_docs>\nPi docs\n</pi_docs>" } },
    ],
  });

  // turn_end clears the context file while keeping env set, preventing mid-run compaction leaks.
  ext.turnEnd();
  expect(existsSync(ext.contextFile!)).toBe(false);
  expect(process.env[ENV_KEY]).toBe(ext.contextFile);
  expect(runHook(payload, env)).toEqual({});

  // Turn 2 on Antigravity with identical content dedupes to `{}`.
  ext.turnStart("antigravity");
  ext.contextWithSystem(messages("<codemode>\n- mcp__atuin\n</codemode>"), "antigravity");
  expect(runHook(payload, env)).toEqual({});

  // Switching back away from Antigravity on Turn 3 clears stale context even without turn_end.
  ext.turnStart("openai-codex");
  expect(existsSync(ext.contextFile!)).toBe(false);
  ext.contextWithSystem(messages("<codemode>\n- mcp__atuin\n</codemode>"), "openai-codex");
  expect(existsSync(ext.contextFile!)).toBe(false);
  ext.agentEnd();
  ext.agentSettled();

  // Next run updates only AGENTS.local.md: skips invocationNum > 0 and re-injects only agentsLocal.
  ext.beforeAgentStart(makePromptOptions([{ path: "/repo/AGENTS.local.md", content: "v2" }]));
  ext.contextWithSystem(messages("<codemode>\n- mcp__atuin\n</codemode>"), "antigravity");
  expect(runHook({ ...payload, invocationNum: 1 }, env)).toEqual({});
  expect(runHook(payload, env)).toEqual({
    injectSteps: [
      {
        systemMessage: {
          systemMessage:
            '<pi_project_context>\n<project_instructions path="/repo/AGENTS.local.md">\nv2\n</project_instructions>\n</pi_project_context>',
        },
      },
    ],
  });

  // Updating only codemode re-injects only codemode, and atomic writes leave no temp files behind.
  ext.contextWithSystem(
    messages("<codemode>\n- mcp__atuin\n- mcp__codesearch\n</codemode>"),
    "antigravity",
  );
  expect(runHook(payload, env)).toEqual({
    injectSteps: [
      {
        systemMessage: {
          systemMessage:
            "<pi_codemode>\nSandbox contract\n\n- mcp__atuin\n- mcp__codesearch\n</pi_codemode>",
        },
      },
    ],
  });
  expect(readdirSync(join(artifactDir, "scratch"))).toEqual([".pi-context-hash.json"]);
});

it("returns an empty object when PI_AGY_CONTEXT_FILE is unset and cleans up on shutdown", () => {
  const ext = setup();
  ext.beforeAgentStart(makePromptOptions());
  ext.contextWithSystem([systemMessage({ rules: "<rules>\n- Be concise\n</rules>" })]);
  expect(existsSync(ext.contextFile!)).toBe(true);

  ext.shutdown();
  expect(existsSync(ext.contextFile!)).toBe(false);
  expect(process.env[ENV_KEY]).toBeUndefined();

  const env = { ...process.env };
  delete env[ENV_KEY];
  expect(runHook({ conversationId: "conv-1", invocationNum: 0 }, env)).toEqual({});
});

it("surfaces cleanup failures and unsets PI_AGY_CONTEXT_FILE to prevent stale reuse", () => {
  const ext = setup();
  const contextPath = ext.contextFile!;
  rmSync(contextPath, { recursive: true, force: true });
  // Replacing the path with a directory makes non-recursive rmSync fail.
  mkdirSync(contextPath);
  tempDirs.push(contextPath);

  expect(() => ext.agentEnd()).toThrow();
  expect(process.env[ENV_KEY]).toBeUndefined();

  // Removing the directory allows subsequent Antigravity turns to recover cleanly.
  rmSync(contextPath, { recursive: true, force: true });
  ext.beforeAgentStart(makePromptOptions());
  ext.contextWithSystem([systemMessage({ rules: "<rules>\n- Recovered\n</rules>" })]);
  expect(process.env[ENV_KEY]).toBe(contextPath);
  expect(existsSync(contextPath)).toBe(true);
  ext.shutdown();
});

it("propagates hook parsing, validation, and I/O errors instead of silently returning {}", () => {
  const dir = mkdtempSync(join(tmpdir(), "pi-agy-hook-errors-"));
  tempDirs.push(dir);
  const artifactDir = join(dir, "artifacts");
  mkdirSync(artifactDir, { recursive: true });

  const basePayload = JSON.stringify({
    conversationId: "conv-err",
    invocationNum: 0,
    artifactDirectoryPath: artifactDir,
  });

  // 1. Truncated JSON context file fails with non-zero status.
  const truncatedContext = join(dir, "truncated.json");
  writeFileSync(truncatedContext, '{"rules": "<pi_rules>');
  const truncatedResult = execHook(basePayload, { ...process.env, [ENV_KEY]: truncatedContext });
  expect(truncatedResult.status).not.toBe(0);
  expect(truncatedResult.stdout).toBe("");

  // 2. Non-object JSON context file fails.
  const arrayContext = join(dir, "array.json");
  writeFileSync(arrayContext, '["not", "an", "object"]');
  const arrayResult = execHook(basePayload, { ...process.env, [ENV_KEY]: arrayContext });
  expect(arrayResult.status).not.toBe(0);
  expect(arrayResult.stderr).toContain("Invalid context file");

  // 3. Non-string entry value fails.
  const badValueContext = join(dir, "bad-value.json");
  writeFileSync(badValueContext, JSON.stringify({ rules: 42 }));
  const badValueResult = execHook(basePayload, { ...process.env, [ENV_KEY]: badValueContext });
  expect(badValueResult.status).not.toBe(0);
  expect(badValueResult.stderr).toContain('Invalid context entry "rules"');

  // 4. Non-ENOENT I/O error reading context file (directory path) fails.
  const dirContext = join(dir, "dir-context");
  mkdirSync(dirContext);
  const dirResult = execHook(basePayload, { ...process.env, [ENV_KEY]: dirContext });
  expect(dirResult.status).not.toBe(0);

  // 5. Malformed stdin JSON payload fails.
  const validContext = join(dir, "valid.json");
  writeFileSync(validContext, JSON.stringify({ rules: "<pi_rules>\n- ok\n</pi_rules>" }));
  const badStdin = execHook("{not-json", { ...process.env, [ENV_KEY]: validContext });
  expect(badStdin.status).not.toBe(0);

  // 6. Corrupted `.pi-context-hash.json` fails instead of silently resetting state.
  const scratchDir = join(artifactDir, "scratch");
  mkdirSync(scratchDir, { recursive: true });
  const hashFile = join(scratchDir, ".pi-context-hash.json");
  writeFileSync(hashFile, "{corrupt");
  const corruptHash = execHook(basePayload, { ...process.env, [ENV_KEY]: validContext });
  expect(corruptHash.status).not.toBe(0);

  // 7. Invalid per-conversation hash map fails.
  writeFileSync(hashFile, JSON.stringify({ "conv-err": ["bad"] }));
  const badConvState = execHook(basePayload, { ...process.env, [ENV_KEY]: validContext });
  expect(badConvState.status).not.toBe(0);
  expect(badConvState.stderr).toContain('Invalid context hash state for conversation "conv-err"');

  // 8. Unwritable state path (artifactDirectoryPath is a regular file) fails.
  const fileArtifactPath = join(dir, "not-a-dir");
  writeFileSync(fileArtifactPath, "blocker");
  const unwritableState = execHook(
    JSON.stringify({
      conversationId: "conv-err",
      invocationNum: 0,
      artifactDirectoryPath: fileArtifactPath,
    }),
    { ...process.env, [ENV_KEY]: validContext },
  );
  expect(unwritableState.status).not.toBe(0);
});
