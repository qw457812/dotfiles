import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { afterEach, expect, it } from "vitest";
import agentsLocalContext from "../../extensions/antigravity/agents-local-context.ts";
import codemodeContext from "../../extensions/antigravity/codemode-context.ts";

const HOOK_SCRIPT = resolve(
  import.meta.dirname,
  "../../../../dot_gemini/config/hooks/pi-context.mjs",
);

const CODEMODE_ENV = "PI_AGY_CODEMODE_FILE";
const AGENTS_LOCAL_ENV = "PI_AGY_AGENTS_LOCAL_FILE";

function setup(extension: (pi: ExtensionAPI) => void, envKey: string) {
  const handlers = new Map<string, (event: unknown, ctx?: unknown) => unknown>();
  const api = {
    on: (event: string, callback: (event: unknown, ctx?: unknown) => unknown) => {
      handlers.set(event, callback);
    },
  } as unknown as ExtensionAPI;
  extension(api);
  return {
    agentStart: (systemPrompt: string) =>
      handlers.get("agent_start")?.(
        { type: "agent_start" },
        { getSystemPrompt: () => systemPrompt },
      ),
    shutdown: () => handlers.get("session_shutdown")?.({}),
    contextFile: process.env[envKey],
  };
}

function runHook(
  payload: Record<string, unknown>,
  env: NodeJS.ProcessEnv = process.env,
): Record<string, unknown> {
  const raw = execFileSync(process.execPath, [HOOK_SCRIPT], {
    env,
    input: JSON.stringify(payload),
    encoding: "utf8",
  });
  return JSON.parse(raw) as Record<string, unknown>;
}

const shutdowns: Array<() => void> = [];
const tempDirs: string[] = [];

afterEach(() => {
  for (const shutdown of shutdowns.splice(0)) shutdown();
  delete process.env[CODEMODE_ENV];
  delete process.env[AGENTS_LOCAL_ENV];
  for (const dir of tempDirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

it("extracts only AGENTS.local.md blocks from <project_context>", () => {
  const local = setup(agentsLocalContext, AGENTS_LOCAL_ENV);
  shutdowns.push(local.shutdown);

  const globalLocal =
    '<project_instructions path="/Users/me/.pi/agent/AGENTS.local.md">\nGlobal personal rules\n</project_instructions>';
  const projectLocal =
    '<project_instructions path="/repo/AGENTS.local.md">\nProject personal rules\n</project_instructions>';
  const native =
    '<project_instructions path="/repo/AGENTS.md">\nShared repo rules\n</project_instructions>';
  const decoy =
    '<project_instructions path="/repo/AGENTS.local.md">\nNot project context\n</project_instructions>';

  local.agentStart(
    `<rules>\n${decoy}\n</rules>\n\n<project_context>\nProject-specific instructions and guidelines:\n\n${native}\n\n${globalLocal}\n\n${projectLocal}\n</project_context>`,
  );

  expect(readFileSync(local.contextFile!, "utf8")).toBe(`${globalLocal}\n\n${projectLocal}\n`);
});

it("dedupes codemode and AGENTS.local.md independently", () => {
  const codemode = setup(codemodeContext, CODEMODE_ENV);
  const local = setup(agentsLocalContext, AGENTS_LOCAL_ENV);
  shutdowns.push(codemode.shutdown, local.shutdown);

  const artifactDir = mkdtempSync(join(tmpdir(), "pi-agy-local-test-"));
  tempDirs.push(artifactDir);

  const codemodeV1 = "<codemode>\n- mcp__atuin\n</codemode>";
  const localV1 =
    '<project_instructions path="/repo/AGENTS.local.md">\nv1\n</project_instructions>';
  const prompt = (cm: string, al: string) =>
    `<project_context>\n${al}\n</project_context>\n\n${cm}`;

  codemode.agentStart(prompt(codemodeV1, localV1));
  local.agentStart(prompt(codemodeV1, localV1));

  const payload = {
    conversationId: "conv-1",
    invocationNum: 0,
    artifactDirectoryPath: artifactDir,
  };
  const env = {
    ...process.env,
    [CODEMODE_ENV]: codemode.contextFile,
    [AGENTS_LOCAL_ENV]: local.contextFile,
  };

  // First turn injects both as separate steps.
  expect(runHook(payload, env)).toEqual({
    injectSteps: [
      { systemMessage: { systemMessage: codemodeV1 } },
      { systemMessage: { systemMessage: localV1 } },
    ],
  });

  // Unchanged turn injects nothing.
  expect(runHook(payload, env)).toEqual({});

  // Updating only AGENTS.local.md re-injects only AGENTS.local.md.
  const localV2 =
    '<project_instructions path="/repo/AGENTS.local.md">\nv2\n</project_instructions>';
  codemode.agentStart(prompt(codemodeV1, localV2));
  local.agentStart(prompt(codemodeV1, localV2));
  expect(runHook({ ...payload, invocationNum: 1 }, env)).toEqual({});
  expect(runHook(payload, env)).toEqual({
    injectSteps: [{ systemMessage: { systemMessage: localV2 } }],
  });

  // Updating only codemode re-injects only codemode.
  const codemodeV2 = "<codemode>\n- mcp__atuin\n- mcp__codesearch\n</codemode>";
  codemode.agentStart(prompt(codemodeV2, localV2));
  local.agentStart(prompt(codemodeV2, localV2));
  expect(runHook(payload, env)).toEqual({
    injectSteps: [{ systemMessage: { systemMessage: codemodeV2 } }],
  });
});

it("removes the context file when AGENTS.local.md disappears and cleans up on shutdown", () => {
  const local = setup(agentsLocalContext, AGENTS_LOCAL_ENV);

  local.agentStart(
    '<project_context>\n<project_instructions path="/repo/AGENTS.local.md">\nhi\n</project_instructions>\n</project_context>',
  );
  expect(existsSync(local.contextFile!)).toBe(true);

  local.agentStart(
    '<project_context>\n<project_instructions path="/repo/AGENTS.md">\nshared\n</project_instructions>\n</project_context>',
  );
  expect(existsSync(local.contextFile!)).toBe(false);

  local.shutdown();
  expect(process.env[AGENTS_LOCAL_ENV]).toBeUndefined();
});

it("returns an empty object when neither env var is set", () => {
  const env = { ...process.env };
  delete env[CODEMODE_ENV];
  delete env[AGENTS_LOCAL_ENV];
  expect(runHook({ conversationId: "conv-1", invocationNum: 0 }, env)).toEqual({});
});
