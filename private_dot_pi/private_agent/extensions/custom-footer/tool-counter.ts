// Ref: https://github.com/disler/pi-vs-claude-code/blob/32dfe122cb6d444e91c68b32597274a725d81fa3/extensions/tool-counter.ts

import type {
  ExtensionContext,
  Theme,
  ToolExecutionEndEvent,
} from "@earendil-works/pi-coding-agent";
import { sliceByColumn, visibleWidth } from "@earendil-works/pi-tui";

const MAX_COMPACT_NAME_WIDTH = 18;
const MIN_TRUNCATED_WIDTH = 3;
const COMPACT_TAIL_WIDTH = Math.floor((MAX_COMPACT_NAME_WIDTH - 1) / 2);
const COMPACT_HEAD_WIDTH = MAX_COMPACT_NAME_WIDTH - 1 - COMPACT_TAIL_WIDTH;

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

interface McpChild {
  name: string;
  counts: ToolCounts;
  totalCalls: number;
  width: number;
}

interface TallyEntry {
  name: string;
  nameWidth: number;
  shortName: string;
  shortNameWidth: number;
  counts: ToolCounts;
  countsWidth: number;
  totalCalls: number;
  priority: number;
  mcpTools?: McpChild[];
  mcpDetailWidth?: number;
}

function countsPlainWidth({ success, error }: ToolCounts): number {
  return (success ? 1 + String(success).length : 0) + (error ? 1 + String(error).length : 0);
}

function formatCounts({ success, error }: ToolCounts, theme: Pick<Theme, "fg">): string {
  return (
    (success ? ` ${theme.fg("dim", String(success))}` : "") +
    (error ? ` ${theme.fg("error", String(error))}` : "")
  );
}

function createEntry(
  name: string,
  counts: ToolCounts,
  priority: number,
  mcpTools?: McpChild[],
): TallyEntry {
  const nameWidth = visibleWidth(name);
  const shortName =
    nameWidth > MAX_COMPACT_NAME_WIDTH
      ? `${sliceByColumn(name, 0, COMPACT_HEAD_WIDTH, true)}…${sliceByColumn(name, nameWidth - COMPACT_TAIL_WIDTH, COMPACT_TAIL_WIDTH, true)}`
      : name;
  const countsWidth = countsPlainWidth(counts);
  const mcpDetailWidth = mcpTools
    ? nameWidth +
      2 +
      mcpTools.reduce((sum, child) => sum + child.width, Math.max(0, mcpTools.length - 1))
    : undefined;
  return {
    name,
    nameWidth,
    shortName,
    shortNameWidth: shortName === name ? nameWidth : visibleWidth(shortName),
    counts,
    countsWidth,
    totalCalls: counts.success + counts.error,
    priority,
    mcpTools,
    mcpDetailWidth,
  };
}

function buildEntries(counts: Record<string, ToolCounts>): TallyEntry[] {
  const entries: TallyEntry[] = [];
  const groups = new Map<string, ToolCounts & { tools: McpChild[] }>();

  for (const [name, tally] of Object.entries(counts)) {
    const mcp = /^mcp__(.+?)__(.+)$/.exec(name);
    if (!mcp) {
      entries.push(createEntry(name, tally, toolOrder.get(name) ?? Infinity));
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
    group.tools.push({
      name: tool,
      counts: tally,
      totalCalls: tally.success + tally.error,
      width: visibleWidth(tool) + countsPlainWidth(tally),
    });
  }

  for (const [server, group] of groups) {
    group.tools.sort((a, b) => b.totalCalls - a.totalCalls || a.name.localeCompare(b.name));
    entries.push(
      createEntry(server, { success: group.success, error: group.error }, Infinity, group.tools),
    );
  }

  entries.sort(
    (a, b) =>
      a.priority - b.priority ||
      (a.priority === Infinity ? b.totalCalls - a.totalCalls : 0) ||
      a.name.localeCompare(b.name),
  );
  return entries;
}

function formatCompact(entry: TallyEntry, displayName: string, theme: Pick<Theme, "fg">): string {
  return (
    theme.fg(entry.mcpTools ? "syntaxComment" : "dim", displayName) +
    formatCounts(entry.counts, theme)
  );
}

function formatMcpDetail(
  entry: TallyEntry,
  mcpTools: McpChild[],
  theme: Pick<Theme, "fg">,
): string {
  const children = mcpTools
    .map((child) => theme.fg("dim", child.name) + formatCounts(child.counts, theme))
    .join(" ");
  return (
    theme.fg("syntaxComment", entry.name) + theme.fg("dim", "[") + children + theme.fg("dim", "]")
  );
}

function formatTruncated(
  entry: TallyEntry,
  theme: Pick<Theme, "fg">,
  maxWidth: number,
): string | null {
  const budget = maxWidth - 1;
  if (budget <= 0) return null;

  const nameColor = entry.mcpTools ? "syntaxComment" : "dim";
  const ellipsis = theme.fg("dim", "…");
  if (budget <= entry.nameWidth) {
    const clipped = sliceByColumn(entry.name, 0, budget, true).trimEnd();
    return clipped ? theme.fg(nameColor, clipped) + ellipsis : null;
  }

  let out = theme.fg(nameColor, entry.name);
  let left = budget - entry.nameWidth;
  for (const [value, color] of [
    [entry.counts.success, "dim"],
    [entry.counts.error, "error"],
  ] as const) {
    if (!value) continue;
    // Skip trailing space if not even one digit fits after it.
    if (left <= 1) break;
    const text = String(value).slice(0, left - 1);
    out += ` ${theme.fg(color, text)}`;
    left -= 1 + text.length;
  }
  return out + ellipsis;
}

function formatToolTally(
  entries: TallyEntry[],
  theme: Pick<Theme, "fg">,
  width: number,
): string | null {
  if (entries.length === 0 || width <= 0) return null;

  const fullWidth = entries.reduce(
    (total, entry) => total + entry.nameWidth + entry.countsWidth,
    entries.length - 1,
  );
  // Only expand MCP tool details when every entry already fits at full name.
  if (fullWidth <= width) {
    let remaining = width - fullWidth;
    return entries
      .map((entry) => {
        if (entry.mcpTools && entry.mcpDetailWidth !== undefined) {
          const extra = entry.mcpDetailWidth - (entry.nameWidth + entry.countsWidth);
          if (extra <= remaining) {
            remaining -= extra;
            return formatMcpDetail(entry, entry.mcpTools, theme);
          }
        }
        return formatCompact(entry, entry.name, theme);
      })
      .join(" ");
  }

  let remaining = width;
  const shown: { entry: TallyEntry; useFullName: boolean }[] = [];
  for (const entry of entries) {
    const size = entry.shortNameWidth + entry.countsWidth + (shown.length ? 1 : 0);
    if (size > remaining) break;
    shown.push({ entry, useFullName: entry.shortName === entry.name });
    remaining -= size;
  }

  const hidden = entries.length - shown.length;
  let overflow = "";
  let overflowSize = 0;
  if (hidden > 0) {
    const space = shown.length ? 1 : 0;
    const label = `+${hidden}`;
    if (space + label.length <= remaining) {
      overflow = label;
      overflowSize = space + label.length;
    } else if (space + 1 <= remaining) {
      overflow = "+";
      overflowSize = space + 1;
    }
    remaining -= overflowSize;
  }

  // Restore full names before spending spare columns on a truncated next entry.
  for (const item of shown) {
    if (item.useFullName) continue;
    const extra = item.entry.nameWidth - item.entry.shortNameWidth;
    if (extra <= remaining) {
      item.useFullName = true;
      remaining -= extra;
    }
  }

  let truncatedPart: string | null = null;
  const nextEntry = hidden > 0 ? entries[shown.length] : undefined;
  if (nextEntry) {
    const nextHidden = hidden - 1;
    const nextOverflow = nextHidden > 0 ? `+${nextHidden}` : "";
    const nextOverflowSize = nextOverflow ? 1 + nextOverflow.length : 0;
    const leadSpace = shown.length ? 1 : 0;
    const avail = remaining + overflowSize - leadSpace - nextOverflowSize;
    if (avail >= MIN_TRUNCATED_WIDTH) {
      truncatedPart = formatTruncated(nextEntry, theme, avail);
      if (truncatedPart) overflow = nextOverflow;
    }
  }

  const parts = shown.map(({ entry, useFullName }) =>
    formatCompact(entry, useFullName ? entry.name : entry.shortName, theme),
  );
  if (truncatedPart) parts.push(truncatedPart);
  if (overflow) parts.push(theme.fg("accent", overflow));
  return parts.join(" ") || null;
}

export interface ToolCounterTracker {
  onToolExecutionEnd(event: ToolExecutionEndEvent): void;
  onSessionStart(ctx: ExtensionContext): void;
  onSessionTree(ctx: ExtensionContext): void;
  getToolTally(theme: Pick<Theme, "fg">, width: number): string | null;
}

export function createToolCounter(): ToolCounterTracker {
  let counts: Record<string, ToolCounts> = {};
  let cachedEntries: TallyEntry[] | undefined;

  function count(name: string, isError: boolean): void {
    const c = (counts[name] ??= { success: 0, error: 0 });
    c[isError ? "error" : "success"]++;
    cachedEntries = undefined;
  }

  function restoreBranch(ctx: ExtensionContext): void {
    counts = {};
    cachedEntries = undefined;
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
      cachedEntries ??= buildEntries(counts);
      return formatToolTally(cachedEntries, theme, width);
    },
  };
}
