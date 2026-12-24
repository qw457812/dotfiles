import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, rmSync } from "node:fs";
import { resolve } from "node:path";
import { afterEach, expect, it } from "vitest";
import antigravityCodemodeContext from "../extensions/antigravity-codemode-context.ts";

const HOOK_SCRIPT = resolve(
  import.meta.dirname,
  "../../../dot_gemini/config/hooks/pi-codemode-context.mjs",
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

let activeShutdown: (() => void) | undefined;

afterEach(() => {
  activeShutdown?.();
  activeShutdown = undefined;
  delete process.env[ENV_KEY];
});

it("extracts only the <codemode> block", () => {
  const { agentStart, shutdown, contextFile } = setup();
  activeShutdown = shutdown;
  expect(contextFile).toBeTruthy();

  const codemode = [
    "<codemode>",
    'Namespaces of tools scripts can call; a namespace is not a tool, api("<namespace>") shows its tools:',
    "- mcp__atuin: Atuin records terminal commands.",
    "- mcp__codesearch",
    "</codemode>",
  ].join("\n");

  agentStart(
    `<rules>\n- Use read\n</rules>\n\n<model>DeepSeek</model>\n\n<cwd>/tmp</cwd>\n\n${codemode}`,
  );

  const written = readFileSync(contextFile!, "utf8");
  expect(written).toBe(`${codemode}\n`);

  const hookOutput = JSON.parse(
    execFileSync(process.execPath, [HOOK_SCRIPT], {
      env: { ...process.env, [ENV_KEY]: contextFile },
      encoding: "utf8",
    }),
  ) as { injectSteps: Array<{ systemMessage: { systemMessage: string } }> };

  expect(hookOutput).toEqual({
    injectSteps: [
      {
        systemMessage: {
          systemMessage: written.trim(),
        },
      },
    ],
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
  const output = execFileSync(process.execPath, [HOOK_SCRIPT], {
    env,
    encoding: "utf8",
  });
  expect(output).toBe("{}");
});

it("cleans up the file and env var on session_shutdown", () => {
  const { agentStart, shutdown, contextFile } = setup();

  agentStart("<codemode>\n- mcp__codesearch\n</codemode>");
  expect(existsSync(contextFile!)).toBe(true);

  shutdown();
  expect(existsSync(contextFile!)).toBe(false);
  expect(process.env[ENV_KEY]).toBeUndefined();
  rmSync(contextFile!, { force: true });
});
