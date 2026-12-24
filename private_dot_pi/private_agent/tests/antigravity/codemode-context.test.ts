import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { afterEach, expect, it } from "vitest";
import antigravityCodemodeContext from "../../extensions/antigravity/codemode-context.ts";

const HOOK_SCRIPT = resolve(
  import.meta.dirname,
  "../../../../dot_gemini/config/hooks/pi-codemode-context.mjs",
);

const ENV_KEY = "PI_AGY_CODEMODE_FILE";

function setup() {
  const handlers = new Map<string, (event: unknown, ctx?: unknown) => unknown>();
  const api = {
    on: (event: string, callback: (event: unknown, ctx?: unknown) => unknown) => {
      handlers.set(event, callback);
    },
  } as unknown as ExtensionAPI;
  antigravityCodemodeContext(api);
  return {
    agentStart: (systemPrompt: string) =>
      handlers.get("agent_start")?.(
        { type: "agent_start" },
        { getSystemPrompt: () => systemPrompt },
      ),
    shutdown: () => handlers.get("session_shutdown")?.({}),
    contextFile: process.env[ENV_KEY],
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

let activeShutdown: (() => void) | undefined;
const tempDirs: string[] = [];

afterEach(() => {
  activeShutdown?.();
  activeShutdown = undefined;
  delete process.env[ENV_KEY];
  for (const dir of tempDirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

it("extracts only the <codemode> block and dedupes PreInvocation by hash", () => {
  const { agentStart, shutdown, contextFile } = setup();
  activeShutdown = shutdown;
  expect(contextFile).toBeTruthy();

  const artifactDir = mkdtempSync(join(tmpdir(), "pi-agy-hook-test-"));
  tempDirs.push(artifactDir);

  const codemodeV1 = [
    "<codemode>",
    'Namespaces of tools scripts can call; a namespace is not a tool, api("<namespace>") shows its tools:',
    "- mcp__atuin: Atuin records terminal commands.",
    "</codemode>",
  ].join("\n");

  agentStart(
    `<rules>\n- Use read\n</rules>\n\n<model>DeepSeek</model>\n\n<cwd>/tmp</cwd>\n\n${codemodeV1}`,
  );
  expect(readFileSync(contextFile!, "utf8")).toBe(`${codemodeV1}\n`);

  const payload = {
    conversationId: "conv-1",
    invocationNum: 0,
    artifactDirectoryPath: artifactDir,
  };
  const env = { ...process.env, [ENV_KEY]: contextFile };

  // First invocation injects <codemode>.
  expect(runHook(payload, env)).toEqual({
    injectSteps: [{ systemMessage: { systemMessage: codemodeV1 } }],
  });

  // Same content on next turn is skipped.
  expect(runHook(payload, env)).toEqual({});

  // Follow-up invocation within a turn is skipped even when content changes.
  const updated = codemodeV1.replace("</codemode>", "- mcp__codesearch\n</codemode>");
  agentStart(updated);
  expect(runHook({ ...payload, invocationNum: 1 }, env)).toEqual({});

  // Next user turn injects the updated <codemode>.
  expect(runHook(payload, env)).toEqual({
    injectSteps: [{ systemMessage: { systemMessage: updated } }],
  });
});

it("removes the context file when <codemode> disappears", () => {
  const { agentStart, shutdown, contextFile } = setup();
  activeShutdown = shutdown;

  agentStart("<codemode>\n- mcp__atuin\n</codemode>");
  expect(existsSync(contextFile!)).toBe(true);

  agentStart("<rules>\n- no codemode\n</rules>");
  expect(existsSync(contextFile!)).toBe(false);
});

it("returns an empty object when PI_AGY_CODEMODE_FILE is unset", () => {
  const env = { ...process.env };
  delete env[ENV_KEY];
  expect(runHook({ conversationId: "conv-1", invocationNum: 0 }, env)).toEqual({});
});

it("cleans up the file and env var on session_shutdown", () => {
  const { agentStart, shutdown, contextFile } = setup();

  agentStart("<codemode>\n- mcp__codesearch\n</codemode>");
  expect(existsSync(contextFile!)).toBe(true);

  shutdown();
  expect(existsSync(contextFile!)).toBe(false);
  expect(process.env[ENV_KEY]).toBeUndefined();
});
