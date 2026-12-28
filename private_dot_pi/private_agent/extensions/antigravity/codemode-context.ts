/**
 * Export Pi's rendered `<codemode>` namespace summary for Antigravity's
 * `PreInvocation` hook (`~/.gemini/config/hooks/pi-context.mjs`).
 *
 * `pi-antigravity` bridges Pi's tools without forwarding Pi's system prompt
 * by default (`ANTIGRAVITY_FORWARD_PI_RULES` defaults to `off`),
 * and `pi.getMcpServers()` omits servers from `mcp.json`. Passing the file
 * path via `PI_AGY_CODEMODE_FILE` lets `agy acp` (which inherits `process.env`)
 * inject just the `<codemode>` block without affecting standalone `agy` runs.
 */

import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const CODEMODE_BLOCK_RE = /<codemode>[\s\S]*?<\/codemode>/;
const ENV_KEY = "PI_AGY_CODEMODE_FILE";

export default function (pi: ExtensionAPI) {
  const contextFile = join(tmpdir(), `pi-agy-codemode-${process.pid}.txt`);
  let lastWritten: string | undefined;

  process.env[ENV_KEY] = contextFile;

  pi.on("agent_start", (_event, ctx) => {
    try {
      const match = ctx.getSystemPrompt()?.match(CODEMODE_BLOCK_RE);
      if (!match) {
        if (lastWritten !== undefined) {
          rmSync(contextFile, { force: true });
          lastWritten = undefined;
        }
        return;
      }
      const next = `${match[0]}\n`;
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
