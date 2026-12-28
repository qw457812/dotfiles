/**
 * Export Pi's rendered `AGENTS.local.md` project instructions for Antigravity's
 * `PreInvocation` hook (`~/.gemini/config/hooks/pi-context.mjs`).
 *
 * `agy` natively discovers `AGENTS.md` and `GEMINI.md` but ignores
 * `AGENTS.local.md`, and `pi-antigravity` does not forward Pi's system prompt
 * by default (`ANTIGRAVITY_FORWARD_PI_RULES` defaults to `off`).
 * Passing the file path via `PI_AGY_AGENTS_LOCAL_FILE` injects only the
 * `AGENTS.local.md` blocks (avoiding duplicate `AGENTS.md` tokens) without
 * affecting standalone `agy` runs.
 */

import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const PROJECT_CONTEXT_RE = /<project_context>([\s\S]*?)<\/project_context>/;
const AGENTS_LOCAL_BLOCK_RE =
  /<project_instructions path="(?:[^"]*[/\\])?AGENTS\.local\.md">[\s\S]*?<\/project_instructions>/g;
const ENV_KEY = "PI_AGY_AGENTS_LOCAL_FILE";

export default function (pi: ExtensionAPI) {
  const contextFile = join(tmpdir(), `pi-agy-agents-local-${process.pid}.txt`);
  let lastWritten: string | undefined;

  process.env[ENV_KEY] = contextFile;

  pi.on("agent_start", (_event, ctx) => {
    try {
      const projectContext = ctx.getSystemPrompt()?.match(PROJECT_CONTEXT_RE)?.[1];
      const blocks = projectContext?.match(AGENTS_LOCAL_BLOCK_RE);
      if (!blocks || blocks.length === 0) {
        if (lastWritten !== undefined) {
          rmSync(contextFile, { force: true });
          lastWritten = undefined;
        }
        return;
      }
      const next = `${blocks.join("\n\n")}\n`;
      if (next === lastWritten) return;
      writeFileSync(contextFile, next, "utf8");
      lastWritten = next;
    } catch {
      // Best-effort: never fail a Pi turn over the Antigravity context cache.
    }
  });

  pi.on("session_shutdown", () => {
    try {
      rmSync(contextFile, { force: true });
    } catch {
      // Ignore cleanup failures during shutdown.
    }
    lastWritten = undefined;
    if (process.env[ENV_KEY] === contextFile) {
      delete process.env[ENV_KEY];
    }
  });
}
