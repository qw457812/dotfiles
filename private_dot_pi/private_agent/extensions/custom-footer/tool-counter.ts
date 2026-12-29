// Ref: https://github.com/disler/pi-vs-claude-code/blob/32dfe122cb6d444e91c68b32597274a725d81fa3/extensions/tool-counter.ts

import type {
  ExtensionContext,
  Theme,
  ToolExecutionEndEvent,
} from "@earendil-works/pi-coding-agent";
import { visibleWidth } from "@earendil-works/pi-tui";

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

      const items: { name: string; priority: number; compact: string; detail?: string }[] = [];
      const groups = new Map<string, ToolCounts & { tools: [string, ToolCounts][] }>();
      for (const [name, tally] of Object.entries(counts)) {
        const mcp = /^mcp__(.+?)__(.+)$/.exec(name);
        if (!mcp) {
          items.push({
            name,
            priority: toolOrder.get(name) ?? toolOrder.size,
            compact: theme.fg("dim", name) + formatCounts(tally),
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
        const label = theme.fg("syntaxComment", name);
        const tools = group.tools
          .sort(([a], [b]) => a.localeCompare(b))
          .map(([tool, tally]) => theme.fg("dim", tool) + formatCounts(tally));
        items.push({
          name,
          priority: toolOrder.size,
          compact: label + formatCounts(group),
          detail: label + theme.fg("dim", "[") + tools.join(" ") + theme.fg("dim", "]"),
        });
      }
      items.sort((a, b) => a.priority - b.priority || a.name.localeCompare(b.name));

      let remaining = width;
      const shown: typeof items = [];
      for (const item of items) {
        const size = visibleWidth(item.compact) + (shown.length ? 1 : 0);
        if (size > remaining) break;
        shown.push(item);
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
