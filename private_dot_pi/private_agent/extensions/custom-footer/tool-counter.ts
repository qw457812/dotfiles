// Ref: https://github.com/disler/pi-vs-claude-code/blob/32dfe122cb6d444e91c68b32597274a725d81fa3/extensions/tool-counter.ts

import type {
  ExtensionContext,
  Theme,
  ToolExecutionEndEvent,
} from "@earendil-works/pi-coding-agent";
import { sliceByColumn, visibleWidth } from "@earendil-works/pi-tui";

const MAX_COMPACT_NAME_WIDTH = 18;

const toolOrder = new Map([
  ["read", 0],
  ["write", 1],
  ["edit", 2],
  ["bash", 3],
  ["codemode", 4],
  ["websearch", 5],
  ["web-search", 5],
  ["webfetch", 6],
  ["web-fetch", 6],
]);

type ToolCounts = { success: number; error: number };

export interface ToolCounterTracker {
  onToolExecutionEnd(event: ToolExecutionEndEvent): void;
  onSessionStart(ctx: ExtensionContext): void;
  onSessionTree(ctx: ExtensionContext): void;
  getToolTally(theme: Pick<Theme, "fg">, width: number): string | null;
}

export function createToolCounter(): ToolCounterTracker {
  let counts: Record<string, ToolCounts> = {};

  function count(name: string, isError: boolean): void {
    const c = (counts[name] ??= { success: 0, error: 0 });
    c[isError ? "error" : "success"]++;
  }

  function restoreBranch(ctx: ExtensionContext): void {
    counts = {};
    for (const entry of ctx.sessionManager.getBranch()) {
      if (entry.type !== "message") continue;
      const message = entry.message;
      if (message.role !== "toolResult") continue;
      count(message.toolName, message.isError);
      for (const call of message.nestedCalls?.calls ?? []) {
        count(call.name, call.status !== "ok");
      }
    }
  }

  return {
    onToolExecutionEnd(event) {
      count(event.toolName, event.isError);
    },

    onSessionStart: restoreBranch,
    onSessionTree: restoreBranch,

    getToolTally(theme, width) {
      function formatCounts({ success, error }: ToolCounts) {
        return (
          (success ? ` ${theme.fg("dim", String(success))}` : "") +
          (error ? ` ${theme.fg("error", String(error))}` : "")
        );
      }

      const items: { name: string; priority: number; suffix: string; tools?: string }[] = [];
      const groups = new Map<string, ToolCounts & { tools: [string, ToolCounts][] }>();
      for (const [name, tally] of Object.entries(counts)) {
        const mcp = /^mcp__(.+?)__(.+)$/.exec(name);
        if (!mcp) {
          items.push({
            name,
            priority: toolOrder.get(name) ?? toolOrder.size,
            suffix: formatCounts(tally),
          });
          continue;
        }

        const [, server, tool] = mcp;
        let group = groups.get(server);
        if (!group) {
          group = { success: 0, error: 0, tools: [] };
          groups.set(server, group);
        }
        group.success += tally.success;
        group.error += tally.error;
        group.tools.push([tool, tally]);
      }

      for (const [name, group] of groups) {
        const tools = group.tools
          .sort(([a], [b]) => a.localeCompare(b))
          .map(([tool, tally]) => theme.fg("dim", tool) + formatCounts(tally))
          .join(" ");
        items.push({ name, priority: toolOrder.size, suffix: formatCounts(group), tools });
      }
      items.sort((a, b) => a.priority - b.priority || a.name.localeCompare(b.name));

      const fullWidth = items.reduce(
        (total, { name, suffix }) => total + visibleWidth(name) + visibleWidth(suffix),
        Math.max(0, items.length - 1),
      );
      const tailWidth = Math.floor((MAX_COMPACT_NAME_WIDTH - 1) / 2);
      const headWidth = MAX_COMPACT_NAME_WIDTH - 1 - tailWidth;
      let remaining = width;
      const shown: { compact: string; detail?: string }[] = [];
      for (const { name, suffix, tools } of items) {
        const nameWidth = visibleWidth(name);
        const displayName =
          fullWidth > width && nameWidth > MAX_COMPACT_NAME_WIDTH
            ? `${sliceByColumn(name, 0, headWidth, true)}…${sliceByColumn(name, nameWidth - tailWidth, tailWidth, true)}`
            : name;
        const label = theme.fg(tools ? "syntaxComment" : "dim", displayName);
        const compact = label + suffix;
        const size = visibleWidth(compact) + (shown.length ? 1 : 0);
        if (size > remaining) break;
        shown.push({
          compact,
          detail: tools ? label + theme.fg("dim", "[") + tools + theme.fg("dim", "]") : undefined,
        });
        remaining -= size;
      }

      const hidden = items.length - shown.length;
      let overflow = "";
      if (hidden) {
        const space = shown.length ? 1 : 0;
        const label = `+${hidden}`;
        if (space + label.length <= remaining) overflow = label;
        else if (space + 1 <= remaining) overflow = "+";
        if (overflow) remaining -= space + overflow.length;
      }

      // Fit more groups before spending columns on their tool names.
      const parts = shown.map(({ compact, detail }) => {
        if (!detail) return compact;
        const extra = visibleWidth(detail) - visibleWidth(compact);
        if (extra > remaining) return compact;
        remaining -= extra;
        return detail;
      });
      if (overflow) parts.push(theme.fg("accent", overflow));
      return parts.join(" ") || null;
    },
  };
}
