/**
 * REA stays unexposed until `/rea`: no `mcp.json` entry, and the bundled skill
 * (loaded via `resources_discover`) is hidden by skill-visibility.ts.
 *
 * `/rea [task]` registers the MCP server for this session and loads the skill.
 * Enablement is persisted as a session entry and restored from the active branch
 * on session start and `/tree` navigation; `JAVA_HOME` is pinned to the mise
 * JDK 25 REA's Ghidra bridge requires.
 */

import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";
import { existsSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";

const SERVER_NAME = "rea";
const ENTRY_TYPE = "rea.enabled";
const SKILL_NAME = "reverse-engineer-anything";
const SKILL_COMMAND = `/skill:${SKILL_NAME}`;
export const JAVA_HOME = join(homedir(), ".local", "share", "mise", "installs", "java", "zulu-25");

export function reaCommand(execPath: string = process.execPath): string {
  return join(dirname(execPath), "rea");
}

export function reaSkillPath(execPath: string = process.execPath): string {
  return join(
    dirname(execPath),
    "..",
    "lib",
    "node_modules",
    "rea-agents",
    "skills",
    SKILL_NAME,
    "SKILL.md",
  );
}

export function wasEnabled(entries: readonly { type: string; customType?: string }[]): boolean {
  return entries.some((entry) => entry.type === "custom" && entry.customType === ENTRY_TYPE);
}

export default function (pi: ExtensionAPI) {
  let enabled = false;

  function enable(ctx: ExtensionContext): boolean {
    if (enabled) return true;
    const reaPath = reaCommand();
    if (!existsSync(reaPath)) {
      ctx.ui.notify(
        `rea: command not found at ${reaPath}. Run: npm install --global rea-agents`,
        "error",
      );
      return false;
    }
    if (!existsSync(JAVA_HOME)) {
      ctx.ui.notify(
        `rea: JDK 25+ not found at ${JAVA_HOME}. Run: mise install java@zulu-25 (non-Java analysis still works).`,
        "warning",
      );
    }
    try {
      pi.registerMcpServer(SERVER_NAME, {
        type: "stdio",
        command: process.execPath,
        args: [reaPath, "mcp"],
        env: { JAVA_HOME },
      });
    } catch (error) {
      ctx.ui.notify(`rea: failed to register MCP server: ${String(error)}`, "error");
      return false;
    }
    enabled = true;
    return true;
  }

  function restore(ctx: ExtensionContext): void {
    if (!wasEnabled(ctx.sessionManager.getBranch())) {
      if (!enabled) return;
      pi.unregisterMcpServer(SERVER_NAME);
      enabled = false;
      return;
    }
    if (enabled) return;
    if (!enable(ctx)) return;
    if (ctx.hasUI) ctx.ui.notify("rea: MCP server restored for this session", "info");
  }

  pi.on("resources_discover", () => {
    const skillPath = reaSkillPath();
    return existsSync(skillPath) ? { skillPaths: [skillPath] } : {};
  });

  pi.on("session_start", (_event, ctx) => restore(ctx));
  pi.on("session_tree", (_event, ctx) => restore(ctx));

  pi.registerCommand("rea", {
    description: "Enable REA MCP server and skill for this session",
    handler: async (args, ctx) => {
      if (!enabled) {
        if (!enable(ctx)) return;
        pi.appendEntry(ENTRY_TYPE);
        ctx.ui.notify("rea: MCP server registered for this session; loading skill", "info");
      }
      const task = args.trim();
      const message = task ? `${SKILL_COMMAND} ${task}` : SKILL_COMMAND;
      if (ctx.isIdle()) {
        pi.sendUserMessage(message, { expandPromptTemplates: true });
      } else {
        pi.sendUserMessage(message, { expandPromptTemplates: true, deliverAs: "followUp" });
      }
    },
  });
}
