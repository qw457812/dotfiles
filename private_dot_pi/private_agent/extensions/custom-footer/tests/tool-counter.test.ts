import {
  type ExtensionContext,
  SessionManager,
  type ToolExecutionEndEvent,
} from "@earendil-works/pi-coding-agent";
import { visibleWidth } from "@earendil-works/pi-tui";
import { describe, expect, it } from "vitest";
import { createToolCounter } from "../tool-counter.js";

function toolCounterCtx(entries: unknown[]) {
  return {
    sessionManager: { getBranch: () => entries },
  } as unknown as ExtensionContext;
}

function toolResult(toolName: string, isError = false, nestedCalls?: unknown) {
  return {
    type: "message",
    message: {
      role: "toolResult",
      toolName,
      isError,
      ...(nestedCalls === undefined ? {} : { nestedCalls }),
    },
  };
}

function plainTheme() {
  const fg = (_color: string, text: string) => text;
  return { fg };
}

describe("custom footer tool tally", () => {
  it("counts top-level tool results by name and error state", () => {
    const counter = createToolCounter();
    counter.onSessionStart(
      toolCounterCtx([
        { type: "model_change" },
        toolResult("bash"),
        toolResult("bash"),
        toolResult("bash", true),
        toolResult("read"),
        { type: "message", message: { role: "user" } },
        { type: "message", message: { role: "assistant" } },
      ]),
    );
    expect(counter.getToolTally(plainTheme(), 100)).toBe("read 1 bash 2 1");
  });

  it("counts nested calls, mapping ok to success and error/unfinished to error", () => {
    const counter = createToolCounter();
    counter.onSessionStart(
      toolCounterCtx([
        toolResult("codemode", false, {
          complete: true,
          calls: [
            { name: "read", status: "ok" },
            { name: "read", status: "ok" },
            { name: "bash", status: "error" },
            { name: "write", status: "unfinished" },
          ],
        }),
      ]),
    );
    expect(counter.getToolTally(plainTheme(), 100)).toBe("read 2 write 1 bash 1 codemode 1");
  });

  it("rebuilds the tally on navigation without losing compacted tool history", () => {
    const counter = createToolCounter();
    const sessionManager = SessionManager.inMemory();
    const ctx = { sessionManager } as unknown as ExtensionContext;
    const appendResult = (toolName: string) =>
      sessionManager.appendMessage({
        role: "toolResult",
        toolCallId: toolName,
        toolName,
        content: [],
        isError: false,
        timestamp: 1,
      });

    const shared = appendResult("read");
    appendResult("bash");
    const compacted = sessionManager.appendCompaction("Summary", null, 1000);
    counter.onSessionStart(ctx);
    expect(counter.getToolTally(plainTheme(), 100)).toBe("read 1 bash 1");

    sessionManager.branch(shared);
    const other = appendResult("edit");
    counter.onSessionTree(ctx);
    expect(counter.getToolTally(plainTheme(), 100)).toBe("read 1 edit 1");

    sessionManager.branch(compacted);
    counter.onSessionTree(ctx);
    expect(counter.getToolTally(plainTheme(), 100)).toBe("read 1 bash 1");

    sessionManager.branch(other);
    counter.onSessionTree(ctx);
    expect(counter.getToolTally(plainTheme(), 100)).toBe("read 1 edit 1");
  });

  it("keeps counts made after hydrate", () => {
    const counter = createToolCounter();
    counter.onSessionStart(toolCounterCtx([toolResult("bash")]));
    counter.onToolExecutionEnd({ toolName: "read", isError: false } as ToolExecutionEndEvent);
    counter.onToolExecutionEnd({ toolName: "read", isError: true } as ToolExecutionEndEvent);
    expect(counter.getToolTally(plainTheme(), 100)).toBe("read 1 1 bash 1");
  });

  it("orders built-ins and web aliases first, then others by call count descending", () => {
    const counter = createToolCounter();
    counter.onSessionStart(
      toolCounterCtx(
        [
          "zeta",
          "zeta",
          "web-fetch",
          "websearch",
          "codemode",
          "bash",
          "edit",
          "write",
          "alpha",
          "beta",
          "read",
        ].map((name) => toolResult(name)),
      ),
    );
    expect(counter.getToolTally(plainTheme(), 120)).toBe(
      "read 1 write 1 edit 1 bash 1 codemode 1 websearch 1 web-fetch 1 zeta 2 alpha 1 beta 1",
    );

    counter.onSessionStart(
      toolCounterCtx([
        toolResult("webfetch"),
        toolResult("web-search"),
        toolResult("mcp__sqlcl__run"),
        toolResult("mcp__sqlcl__run"),
        toolResult("mcp__sqlcl__run", true),
        toolResult("mcp__nacos__get"),
      ]),
    );
    expect(counter.getToolTally(plainTheme(), 100)).toBe(
      "web-search 1 webfetch 1 sqlcl[run 2 1] nacos[get 1]",
    );
  });

  it("groups MCP tools and expands details only when every entry fits at full name", () => {
    const counter = createToolCounter();
    counter.onSessionStart(
      toolCounterCtx([
        toolResult("mcp__nacos_int__list_configs"),
        toolResult("mcp__nacos_int__get_config"),
        toolResult("mcp__nacos_int__get_config", true),
        toolResult("mcp__nacos_uat__get_config"),
      ]),
    );
    const theme = {
      fg: (color: string, text: string) =>
        color === "syntaxComment"
          ? `\x1b[35m${text}\x1b[0m`
          : color === "error"
            ? `\x1b[31m${text}\x1b[0m`
            : text,
    };
    expect(counter.getToolTally(theme, 100)).toBe(
      "\x1b[35mnacos_int\x1b[0m[get_config 1 \x1b[31m1\x1b[0m list_configs 1] \x1b[35mnacos_uat\x1b[0m[get_config 1]",
    );
    expect(counter.getToolTally(theme, 25)).toBe(
      "\x1b[35mnacos_int\x1b[0m 2 \x1b[31m1\x1b[0m \x1b[35mnacos_uat\x1b[0m 1",
    );

    // Do not spend spare columns on MCP details when an entry is shortened or hidden.
    const longServer = "analytics_primary_db_cluster_a";
    counter.onSessionStart(
      toolCounterCtx([
        toolResult(`mcp__${longServer}__q`),
        toolResult(`mcp__${longServer}__q`),
        toolResult("mcp__nacos_uat__q"),
      ]),
    );
    expect(counter.getToolTally(plainTheme(), 43)).toBe("analytics…luster_a 2 nacos_uat 1");
    expect(counter.getToolTally(plainTheme(), 44)).toBe(`${longServer} 2 nacos_uat 1`);
    expect(counter.getToolTally(plainTheme(), 47)).toBe(`${longServer}[q 2] nacos_uat 1`);
  });

  it("restores full names before truncating the next entry into spare space", () => {
    const counter = createToolCounter();
    const alpha = "alpha_hhhhhhhhhhh_terminal";
    const bravo = "bravo_zzzzzzzzzzz_endpoint";
    const child = "get_the_complete_configuration";
    counter.onSessionStart(
      toolCounterCtx([toolResult(alpha), toolResult(`mcp__${bravo}__${child}`)]),
    );
    // Full summaries width: 28 + 1 + 28 = 57; shortened summaries width: 20 + 1 + 20 = 41.
    expect(counter.getToolTally(plainTheme(), 100)).toBe(`${alpha} 1 ${bravo}[${child} 1]`);
    expect(counter.getToolTally(plainTheme(), 57)).toBe(`${alpha} 1 ${bravo} 1`);
    expect(counter.getToolTally(plainTheme(), 56)).toBe(`${alpha} 1 bravo_zzz…endpoint 1`);
    expect(counter.getToolTally(plainTheme(), 41)).toBe(
      "alpha_hhh…terminal 1 bravo_zzz…endpoint 1",
    );
    // Width 40 cannot fit both compact entries: restore alpha's full name, then truncate bravo.
    expect(counter.getToolTally(plainTheme(), 40)).toBe(`${alpha} 1 bravo_zzzz…`);
    expect(counter.getToolTally(plainTheme(), 31)).toBe(`${alpha} 1 +1`);
    expect(counter.getToolTally(plainTheme(), 30)).toBe("alpha_hhh…terminal 1 bravo_zz…");
    expect(counter.getToolTally(plainTheme(), 23)).toBe("alpha_hhh…terminal 1 +1");
  });

  it("stops at the first item that does not fit and truncates it instead of skipping ahead", () => {
    const counter = createToolCounter();
    const tools = Array.from({ length: 10 }, () => [toolResult("read"), toolResult("write")]);
    counter.onSessionStart(toolCounterCtx([...tools.flat(), toolResult("edit")]));
    expect(counter.getToolTally(plainTheme(), 13)).toBe("read 10 +2");
    expect(counter.getToolTally(plainTheme(), 14)).toBe("read 10 wr… +1");

    counter.onSessionStart(
      toolCounterCtx([
        toolResult("read"),
        toolResult("mcp__a_very_long_server__query"),
        toolResult("mcp__db__query"),
      ]),
    );
    expect(counter.getToolTally(plainTheme(), 12)).toBe("read 1 +2");
    expect(counter.getToolTally(plainTheme(), 15)).toBe("read 1 a_ve… +1");
  });

  it("truncates cleanly across counts without trailing spaces and preserves colors", () => {
    const counter = createToolCounter();
    counter.onSessionStart(
      toolCounterCtx([
        toolResult("read"),
        ...Array.from({ length: 1409 }, () => toolResult("mcp__sqlcl__run")),
        ...Array.from({ length: 5 }, () => toolResult("mcp__sqlcl__run", true)),
      ]),
    );
    const theme = {
      fg: (color: string, text: string) =>
        color === "syntaxComment"
          ? `\x1b[35m${text}\x1b[0m`
          : color === "error"
            ? `\x1b[31m${text}\x1b[0m`
            : color === "dim"
              ? `\x1b[2m${text}\x1b[0m`
              : text,
    };
    // "read 1" (6) + space (1) + truncated "sqlcl 1409 5"
    expect(counter.getToolTally(plainTheme(), 13)).toBe("read 1 sqlcl…");
    // Width 14 leaves 7 cols for "sqlcl 1409 5": skip the space before "1409" instead of "sqlcl …".
    expect(counter.getToolTally(plainTheme(), 14)).toBe("read 1 sqlcl…");
    expect(counter.getToolTally(plainTheme(), 15)).toBe("read 1 sqlcl 1…");
    expect(counter.getToolTally(plainTheme(), 18)).toBe("read 1 sqlcl 1409…");
    expect(counter.getToolTally(theme, 15)).toBe(
      "\x1b[2mread\x1b[0m \x1b[2m1\x1b[0m \x1b[35msqlcl\x1b[0m \x1b[2m1\x1b[0m\x1b[2m…\x1b[0m",
    );
  });

  it("shows a full overflow count, just a plus, or no marker without dropping visible items", () => {
    const counter = createToolCounter();
    counter.onSessionStart(
      toolCounterCtx([
        toolResult("read"),
        toolResult("mcp__nacos_int__get_config"),
        toolResult("mcp__nacos_int__list_configs"),
        toolResult("mcp__nacos_uat__get_config"),
      ]),
    );
    const theme = {
      fg: (color: string, text: string) => (color === "accent" ? `\x1b[36m${text}\x1b[0m` : text),
    };
    expect(counter.getToolTally(theme, 13)).toBe("read 1 na… \x1b[36m+1\x1b[0m");
    expect(counter.getToolTally(theme, 12)).toBe("read 1 \x1b[36m+2\x1b[0m");
    expect(counter.getToolTally(theme, 9)).toBe("read 1 \x1b[36m+2\x1b[0m");
    expect(counter.getToolTally(theme, 8)).toBe("read 1 \x1b[36m+\x1b[0m");
    expect(counter.getToolTally(plainTheme(), 7)).toBe("read 1");
    expect(counter.getToolTally(plainTheme(), 6)).toBe("read 1");
    expect(counter.getToolTally(theme, 2)).toBe("\x1b[36m+3\x1b[0m");
    expect(counter.getToolTally(theme, 1)).toBe("\x1b[36m+\x1b[0m");
    expect(counter.getToolTally(plainTheme(), 0)).toBeNull();
  });

  it("never exceeds the requested width across narrow and wide layouts", () => {
    const counter = createToolCounter();
    counter.onSessionStart(
      toolCounterCtx([
        toolResult("read"),
        toolResult("bash", true),
        toolResult("中文超长工具名称测试专用"),
        toolResult("mcp__reporting_primary_db_cluster_a__execute_sql"),
        toolResult("mcp__reporting_primary_db_cluster_a__execute_sql"),
        toolResult("mcp__sqlcl__run"),
        toolResult("mcp__sqlcl__run", true),
        toolResult("mcp__nacos_int__get_config"),
        toolResult("mcp__nacos_int__list_configs"),
      ]),
    );
    for (let width = 0; width <= 200; width++) {
      const tally = counter.getToolTally(plainTheme(), width);
      expect(visibleWidth(tally ?? "")).toBeLessThanOrEqual(width);
    }
  });

  it("yields no tally for an empty session", () => {
    const counter = createToolCounter();
    counter.onSessionStart(toolCounterCtx([]));
    expect(counter.getToolTally(plainTheme(), 100)).toBeNull();
  });
});
