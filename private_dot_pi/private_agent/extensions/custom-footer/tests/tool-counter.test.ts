import {
  type ExtensionContext,
  SessionManager,
  type ToolExecutionEndEvent,
} from "@earendil-works/pi-coding-agent";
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

  it("orders built-ins and web aliases before other tools", () => {
    const counter = createToolCounter();
    counter.onSessionStart(
      toolCounterCtx(
        [
          "zeta",
          "web-fetch",
          "websearch",
          "codemode",
          "bash",
          "edit",
          "write",
          "alpha",
          "read",
        ].map((name) => toolResult(name)),
      ),
    );
    expect(counter.getToolTally(plainTheme(), 100)).toBe(
      "read 1 write 1 edit 1 bash 1 codemode 1 websearch 1 web-fetch 1 alpha 1 zeta 1",
    );

    counter.onSessionStart(
      toolCounterCtx(["webfetch", "web-search"].map((name) => toolResult(name))),
    );
    expect(counter.getToolTally(plainTheme(), 100)).toBe("web-search 1 webfetch 1");
  });

  it("groups MCP tools and expands details only after fitting whole groups", () => {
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
  });

  it("shortens only top-level labels and only when the full summaries do not fit", () => {
    const counter = createToolCounter();
    const tool = "alpha_hhhhhhhhhhh_terminal";
    const server = "bravo_zzzzzzzzzzz_endpoint";
    const child = "get_the_complete_configuration";
    counter.onSessionStart(
      toolCounterCtx([
        toolResult(tool),
        toolResult(`mcp__${server}__${child}`),
        toolResult(`mcp__${server}__${child}`, true),
      ]),
    );
    expect(counter.getToolTally(plainTheme(), 100)).toBe(`${tool} 1 ${server}[${child} 1 1]`);
    expect(counter.getToolTally(plainTheme(), 59)).toBe(`${tool} 1 ${server} 1 1`);
    expect(counter.getToolTally(plainTheme(), 58)).toBe(
      "alpha_hhh…terminal 1 bravo_zzz…endpoint 1 1",
    );
    expect(counter.getToolTally(plainTheme(), 23)).toBe("alpha_hhh…terminal 1 +1");
  });

  it("stops at the first item that does not fit, even if a later item would fit", () => {
    const counter = createToolCounter();
    const tools = Array.from({ length: 10 }, () => [toolResult("read"), toolResult("write")]);
    counter.onSessionStart(toolCounterCtx([...tools.flat(), toolResult("edit")]));
    expect(counter.getToolTally(plainTheme(), 14)).toBe("read 10 +2");

    counter.onSessionStart(
      toolCounterCtx([
        toolResult("read"),
        toolResult("mcp__a_very_long_server__query"),
        toolResult("mcp__db__query"),
      ]),
    );
    expect(counter.getToolTally(plainTheme(), 15)).toBe("read 1 +2");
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
    expect(counter.getToolTally(theme, 9)).toBe("read 1 \x1b[36m+2\x1b[0m");
    expect(counter.getToolTally(theme, 8)).toBe("read 1 \x1b[36m+\x1b[0m");
    expect(counter.getToolTally(plainTheme(), 7)).toBe("read 1");
    expect(counter.getToolTally(plainTheme(), 6)).toBe("read 1");
  });

  it("yields no tally for an empty session", () => {
    const counter = createToolCounter();
    counter.onSessionStart(toolCounterCtx([]));
    expect(counter.getToolTally(plainTheme(), 100)).toBeNull();
  });
});
