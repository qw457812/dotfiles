/**
 * Export Pi-only prompt context for Antigravity's `PreInvocation` hook
 * (`~/.gemini/config/hooks/pi-context.mjs`).
 *
 * `pi-antigravity` bridges Pi's tools without forwarding Pi's system prompt
 * (`ANTIGRAVITY_FORWARD_PI_RULES` defaults to `off`), hides Lazy MCP tool
 * descriptions behind an inline-schema-only prompt, and `agy` ignores
 * `AGENTS.local.md`. Writing a single JSON map to `PI_AGY_CONTEXT_FILE` only
 * across the Antigravity model request (`context_with_system` -> assistant
 * `message_end` / `tool_execution_start` / `turn_end` / `agent_end`) keeps
 * standalone `agy` runs and idle or tool-time auxiliary ACP sessions
 * unaffected.
 */

import { getCurrentSystemMessage } from "@earendil-works/pi-ai";
import type {
  ExtensionAPI,
  NormalizedBuildSystemPromptOptions,
} from "@earendil-works/pi-coding-agent";
import { rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { writeFileAtomically } from "./atomic-write.ts";

const ANTIGRAVITY_PROVIDER = "antigravity";
const ENV_KEY = "PI_AGY_CONTEXT_FILE";

function unwrapSection(section: string | undefined, tag: string): string | undefined {
  if (!section) return undefined;
  const open = `<${tag}>\n`;
  const close = `\n</${tag}>`;
  const body =
    section.startsWith(open) && section.endsWith(close)
      ? section.slice(open.length, -close.length)
      : section;
  return body.trim() ? body : undefined;
}

function wrapSection(tag: string, body: string): string {
  return `<${tag}>\n${body}\n</${tag}>`;
}

function buildContextEntries(
  pi: ExtensionAPI,
  sections: Record<string, string | null>,
  contextFiles: ReadonlyArray<{ path: string; content: string }>,
): Record<string, string> {
  const entries: Record<string, string> = {};

  if (pi.getActiveTools().includes("codemode")) {
    const codemodeDescription = pi
      .getAllTools()
      .find((tool) => tool.name === "codemode")
      ?.description?.trim();
    const codemodeBody = unwrapSection(sections.codemode ?? undefined, "codemode");
    const codemodeParts = [
      ...(codemodeDescription ? [codemodeDescription] : []),
      ...(codemodeBody ? [codemodeBody] : []),
    ];
    if (codemodeParts.length > 0) {
      entries.codemode = wrapSection("pi_codemode", codemodeParts.join("\n\n"));
    }
  }

  if (sections.project_context) {
    const agentsLocalBlocks = contextFiles
      .filter(
        (file) =>
          file.path.split(/[/\\]/).pop() === "AGENTS.local.md" && file.content.trim().length > 0,
      )
      .map(
        ({ path, content }) =>
          `<project_instructions path="${path}">\n${content}\n</project_instructions>`,
      );
    if (agentsLocalBlocks.length > 0) {
      entries.agentsLocal = wrapSection("pi_project_context", agentsLocalBlocks.join("\n\n"));
    }
  }

  const docs = unwrapSection(sections.docs ?? undefined, "docs");
  if (docs) entries.docs = wrapSection("pi_docs", docs);

  const rules = unwrapSection(sections.rules ?? undefined, "rules");
  if (rules) entries.rules = wrapSection("pi_rules", rules);

  const mcpServers = unwrapSection(sections.mcp_servers ?? undefined, "mcp_servers");
  if (mcpServers) entries.mcpServers = wrapSection("pi_mcp_servers", mcpServers);

  const addendum = unwrapSection(sections.addendum ?? undefined, "addendum");
  if (addendum) entries.addendum = wrapSection("pi_addendum", addendum);

  return entries;
}

export default function (pi: ExtensionAPI) {
  const contextFile = join(tmpdir(), `pi-agy-context-${process.pid}.json`);
  let runSystemPromptOptions: NormalizedBuildSystemPromptOptions | undefined;

  const clearContextFile = () => {
    try {
      rmSync(contextFile, { force: true });
    } catch (error) {
      if (process.env[ENV_KEY] === contextFile) {
        delete process.env[ENV_KEY];
      }
      try {
        writeFileSync(contextFile, "{}", "utf8");
      } catch {
        // Preserve the original unlink failure after best-effort neutralization.
      }
      throw error;
    }
  };

  process.env[ENV_KEY] = contextFile;

  pi.on("session_start", () => {
    runSystemPromptOptions = undefined;
    clearContextFile();
  });

  pi.on("before_agent_start", (event) => {
    runSystemPromptOptions = event.systemPromptOptions;
  });

  pi.on("turn_start", (_event, ctx) => {
    if (ctx.model?.provider !== ANTIGRAVITY_PROVIDER) {
      clearContextFile();
    }
  });

  pi.on("context_with_system", (event, ctx) => {
    if (
      ctx.model?.provider !== ANTIGRAVITY_PROVIDER ||
      runSystemPromptOptions?.forceSystemPrompt !== undefined
    ) {
      clearContextFile();
      return;
    }
    const sections = getCurrentSystemMessage(event.messages)?.sections;
    if (!sections) {
      clearContextFile();
      return;
    }
    const entries = buildContextEntries(pi, sections, runSystemPromptOptions?.contextFiles ?? []);
    if (Object.keys(entries).length === 0) {
      clearContextFile();
      return;
    }
    writeFileAtomically(contextFile, JSON.stringify(entries));
    process.env[ENV_KEY] = contextFile;
  });

  pi.on("message_end", (event) => {
    if (event.message.role === "assistant") {
      clearContextFile();
    }
  });

  pi.on("tool_execution_start", () => {
    clearContextFile();
  });

  pi.on("turn_end", () => {
    clearContextFile();
  });

  pi.on("agent_end", () => {
    clearContextFile();
  });

  pi.on("agent_settled", () => {
    runSystemPromptOptions = undefined;
  });

  pi.on("session_shutdown", () => {
    runSystemPromptOptions = undefined;
    try {
      clearContextFile();
    } finally {
      if (process.env[ENV_KEY] === contextFile) {
        delete process.env[ENV_KEY];
      }
    }
  });
}
