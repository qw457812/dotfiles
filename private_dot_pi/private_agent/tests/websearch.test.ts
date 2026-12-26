// Golden checks ported from OpenCode's core websearch and tool-websearch tests.
// See the mirror README for the test command.
import type { Mock } from "vitest";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { mkdtemp, readdir, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

import type {
  ProviderID,
  WebSearchInput,
  WebSearchProvider,
} from "../extensions/websearch/providers/types";

async function captureError(promise: Promise<unknown>): Promise<any> {
  try {
    await promise;
  } catch (err) {
    return err;
  }
  throw new Error("expected the call to fail, but it resolved");
}

// Reload the modules after stubbing env because forced selection is cached on import.
async function loadWebsearch(provider: string) {
  vi.stubEnv("PI_WEBSEARCH_PROVIDER", provider);
  vi.resetModules();
  const types = await import("../extensions/websearch/providers/types");
  const selection = await import("../extensions/websearch/selection");
  const index = await import("../extensions/websearch/index");
  const mcpClient = await import("../extensions/websearch/mcp-client");
  return {
    HttpCallError: types.HttpCallError,
    RequestCancelledError: types.RequestCancelledError,
    McpTimeoutError: mcpClient.McpTimeoutError,
    McpToolError: types.McpToolError,
    MAX_RESPONSE_BYTES: mcpClient.MAX_RESPONSE_BYTES,
    parseJsonRpcEnvelope: mcpClient.parseJsonRpcEnvelope,
    createWebSearchService: selection.createWebSearchService,
    WebSearchProviderError: selection.WebSearchProviderError,
    activate: index.default as unknown as (pi: unknown) => void,
  };
}

type Mods = Awaited<ReturnType<typeof loadWebsearch>>;

interface FakeState {
  calls: string[];
  mode?: Error;
}

function state(): FakeState {
  return { calls: [] };
}

function fakeProvider(id: ProviderID, providerState: FakeState): WebSearchProvider {
  return {
    id,
    label: id,
    async execute(input: WebSearchInput) {
      providerState.calls.push(input.query);
      if (providerState.mode instanceof Error) throw providerState.mode;
      return [{ url: `https://${id}.example/`, title: id, content: "hit" }];
    },
  };
}

function activateTool(
  mods: Mods,
  fetchImpl: (url: string, init?: RequestInit) => Response | Promise<Response>,
) {
  const entries: Array<{ customType: string; data: unknown }> = [];
  let tool: any;
  mods.activate({
    on() {},
    registerTool(definition: any) {
      tool = definition;
    },
    appendEntry(customType: string, data: unknown) {
      entries.push({ customType, data });
    },
  });
  const fetchMock = vi.fn(fetchImpl);
  vi.stubGlobal("fetch", fetchMock);
  return {
    run: (query: string, signal?: AbortSignal) =>
      tool.execute("call-1", { query }, signal, undefined, {
        sessionManager: { getSessionId: () => "golden-session" },
      }),
    entries,
    fetchMock: fetchMock as Mock<(url: string, init?: RequestInit) => Response | Promise<Response>>,
  };
}

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe("selection (random routing)", () => {
  let mods: Mods;

  beforeEach(async () => {
    mods = await loadWebsearch("random");
  });

  it("fails over on rate limits with random and keeps the replacement after cooldown", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(0);
    const exa = state();
    const parallel = state();
    const svc = mods.createWebSearchService([
      fakeProvider("exa", exa),
      fakeProvider("parallel", parallel),
    ]);
    svc.restoreAffinity("s1", "exa");
    const affinityLog: string[] = [];
    const onAffinityChange = (id: string) => affinityLog.push(id);

    const first = await svc.query({ query: "first" }, { sessionID: "s1", onAffinityChange });
    expect(first).toMatchObject({ provider: "exa", attempts: 1 });

    exa.mode = new mods.HttpCallError("rate limited", 429);
    const progress: string[] = [];
    const retry = await svc.query(
      { query: "retry" },
      { sessionID: "s1", onProvider: (id) => progress.push(id), onAffinityChange },
    );
    expect(retry).toMatchObject({ provider: "parallel", attempts: 2 });
    expect(progress).toEqual(["exa", "parallel"]);
    expect(exa.calls).toEqual(["first", "retry"]);
    expect(parallel.calls).toEqual(["retry"]);

    exa.mode = undefined;
    vi.advanceTimersByTime(59_000);
    const cooling = await svc.query({ query: "cooling" }, { sessionID: "s1", onAffinityChange });
    expect(cooling.provider).toBe("parallel");
    expect(exa.calls).toHaveLength(2);

    vi.advanceTimersByTime(1_000);
    const sticky = await svc.query(
      { query: "still sticky" },
      { sessionID: "s1", onAffinityChange },
    );
    expect(sticky.provider).toBe("parallel");

    parallel.mode = new mods.HttpCallError("rate limited", 429);
    const recovered = await svc.query(
      { query: "recovered" },
      { sessionID: "s1", onAffinityChange },
    );
    expect(recovered).toMatchObject({ provider: "exa", attempts: 2 });
    // Only affinity changes should append entries; resume and sticky hits must not.
    expect(affinityLog).toEqual(["parallel", "exa"]);
  });

  it("fails promptly when all providers are cooling down without asking for a provider", async () => {
    const exa = state();
    const parallel = state();
    const tavily = state();
    const rate = new mods.HttpCallError("rate limited", 429, "120");
    exa.mode = parallel.mode = tavily.mode = rate;
    const svc = mods.createWebSearchService([
      fakeProvider("exa", exa),
      fakeProvider("parallel", parallel),
      fakeProvider("tavily", tavily),
    ]);

    const first = await captureError(svc.query({ query: "limited" }, { sessionID: "s1" }));
    expect(first).toBeInstanceOf(mods.WebSearchProviderError);
    expect(first).toMatchObject({ attempts: 3, cause: { status: 429 } });
    expect([exa.calls, parallel.calls, tavily.calls]).toEqual([
      ["limited"],
      ["limited"],
      ["limited"],
    ]);

    const second = await captureError(svc.query({ query: "still limited" }, { sessionID: "s2" }));
    expect(second).toBeInstanceOf(mods.WebSearchProviderError);
    expect(second).toMatchObject({ attempts: 0, cause: { status: 429 } });
    expect([exa.calls, parallel.calls, tavily.calls]).toEqual([
      ["limited"],
      ["limited"],
      ["limited"],
    ]);
  });

  it.each([402, 432, "tool error"] as const)(
    "fails over on %s and cools the failed provider for 15 minutes",
    async (failure) => {
      vi.useFakeTimers();
      vi.setSystemTime(0);
      const exa = state();
      const parallel = state();
      exa.mode =
        typeof failure === "number"
          ? new mods.HttpCallError("quota exceeded", failure, "1")
          : new mods.McpToolError("keyless quota exceeded");
      const svc = mods.createWebSearchService([
        fakeProvider("exa", exa),
        fakeProvider("parallel", parallel),
      ]);
      svc.restoreAffinity("s1", "exa");

      await expect(svc.query({ query: "retry" }, { sessionID: "s1" })).resolves.toMatchObject({
        provider: "parallel",
        attempts: 2,
      });

      exa.mode = undefined;
      parallel.mode = new mods.HttpCallError("rate limited", 429, "0");
      vi.advanceTimersByTime(15 * 60_000 - 1);
      await expect(svc.query({ query: "early" }, { sessionID: "s1" })).rejects.toMatchObject({
        provider: "parallel",
        attempts: 1,
        cause: parallel.mode,
      });
      expect(exa.calls).toEqual(["retry"]);

      vi.advanceTimersByTime(1);
      await expect(svc.query({ query: "recovered" }, { sessionID: "s1" })).resolves.toMatchObject({
        provider: "exa",
        attempts: 2,
      });
    },
  );

  it.each([401, 403, 500])("does not fail over on HTTP %i", async (status) => {
    const exa = state();
    const parallel = state();
    exa.mode = new mods.HttpCallError("provider failure", status);
    const svc = mods.createWebSearchService([
      fakeProvider("exa", exa),
      fakeProvider("parallel", parallel),
    ]);
    svc.restoreAffinity("s1", "exa");

    await expect(svc.query({ query: "stop" }, { sessionID: "s1" })).rejects.toMatchObject({
      provider: "exa",
      attempts: 1,
      cause: exa.mode,
    });
    expect(parallel.calls).toEqual([]);
  });

  describe.each(["exa", "tavily"] as const)("%s HTTP transport", (id) => {
    let svc: ReturnType<Mods["createWebSearchService"]>;
    let backup: FakeState;

    beforeEach(async () => {
      const provider =
        id === "exa"
          ? (await import("../extensions/websearch/providers/exa")).exaProvider
          : (await import("../extensions/websearch/providers/tavily")).tavilyProvider;
      backup = state();
      svc = mods.createWebSearchService([provider, fakeProvider("parallel", backup)]);
      svc.restoreAffinity("s1", id);
    });

    it.each([402, 429, 432])(
      "fails over on HTTP %i without waiting for the body",
      async (status) => {
        const cancel = vi.fn(() => new Promise<void>(() => {}));
        vi.stubGlobal("fetch", () => new Response(new ReadableStream({ cancel }), { status }));

        await expect(svc.query({ query: "retry" }, { sessionID: "s1" })).resolves.toMatchObject({
          provider: "parallel",
          attempts: 2,
        });
        expect(cancel).toHaveBeenCalledTimes(1);
        expect(backup.calls).toEqual(["retry"]);
      },
    );

    it("does not fail over if the user cancels before the HTTP error is handled", async () => {
      const controller = new AbortController();
      const cancel = vi.fn();
      vi.stubGlobal("fetch", () => {
        queueMicrotask(() => controller.abort());
        return new Response(new ReadableStream({ cancel }), { status: 429 });
      });

      const err = await captureError(
        svc.query({ query: "cancel" }, { sessionID: "s1", signal: controller.signal }),
      );
      expect(err).toBeInstanceOf(mods.RequestCancelledError);
      expect(cancel).toHaveBeenCalledTimes(1);
      expect(backup.calls).toEqual([]);
    });
  });

  it("tries each provider only once per query even with a zero cooldown", async () => {
    const exa = state();
    const parallel = state();
    const rate = new mods.HttpCallError("rate limited", 429, "0");
    exa.mode = parallel.mode = rate;
    const svc = mods.createWebSearchService([
      fakeProvider("exa", exa),
      fakeProvider("parallel", parallel),
    ]);

    const err = await captureError(svc.query({ query: "limited" }, { sessionID: "s1" }));
    expect(err).toBeInstanceOf(mods.WebSearchProviderError);
    expect(err.cause).toBeInstanceOf(mods.HttpCallError);
    expect([exa.calls.length, parallel.calls.length]).toEqual([1, 1]);
  });

  // Match upstream's epoch clock for the HTTP-date Retry-After case.
  const cooldownTable: Array<[string | undefined, number]> = [
    ["120", 120_000],
    ["Thu, 01 Jan 1970 00:02:00 GMT", 120_000],
    [undefined, 60_000],
    ["invalid", 60_000],
    ["", 60_000],
    ["-1", 60_000],
  ];

  it.each(cooldownTable)(
    "respects Retry-After %j and recovers after cooldown",
    async (header, millis) => {
      vi.useFakeTimers();
      vi.setSystemTime(0);
      const exa = state();
      exa.mode = new mods.HttpCallError("rate limited", 429, header);
      const svc = mods.createWebSearchService([fakeProvider("exa", exa)]);

      const limited = await captureError(svc.query({ query: "limited" }, { sessionID: "s1" }));
      expect(limited).toBeInstanceOf(mods.WebSearchProviderError);
      expect(limited.cause).toBeInstanceOf(mods.HttpCallError);

      exa.mode = undefined;
      vi.advanceTimersByTime(millis - 1);
      const early = await captureError(svc.query({ query: "early" }, { sessionID: "s1" }));
      expect(early).toBeInstanceOf(mods.WebSearchProviderError);
      expect(early.cause).toBeInstanceOf(mods.HttpCallError);
      expect(exa.calls).toHaveLength(1);

      vi.advanceTimersByTime(1);
      const recovered = await svc.query({ query: "recovered" }, { sessionID: "s1" });
      expect(recovered.provider).toBe("exa");
      expect(exa.calls).toHaveLength(2);
    },
  );

  it("includes every available provider in random routing regardless of credentials", async () => {
    const picked = new Set<string>();
    let badAffinity = 0;
    for (let i = 0; i < 200; i++) {
      const states: Record<ProviderID, FakeState> = {
        exa: state(),
        parallel: state(),
        firecrawl: state(),
        perplexity: state(),
        tavily: state(),
        tinyfish: state(),
      };
      const svc = mods.createWebSearchService(
        (Object.keys(states) as ProviderID[]).map((id) => fakeProvider(id, states[id])),
      );
      let affinities = 0;
      const out = await svc.query(
        { query: "q" },
        { sessionID: `s${i}`, onAffinityChange: () => affinities++ },
      );
      picked.add(out.provider);
      if (affinities !== 1) badAffinity++;
    }
    expect([...picked].sort()).toEqual([
      "exa",
      "firecrawl",
      "parallel",
      "perplexity",
      "tavily",
      "tinyfish",
    ]);
    expect(badAffinity).toBe(0);
  });

  it("ignores unavailable providers in random routing and skips unavailable restored affinity", async () => {
    vi.stubEnv("PERPLEXITY_API_KEY", "");
    const { perplexityProvider } = await import("../extensions/websearch/providers/perplexity");
    const exa = state();
    const fetchMock = vi.fn(() => {
      throw new Error("should not call perplexity without a key");
    });
    vi.stubGlobal("fetch", fetchMock);
    const svc = mods.createWebSearchService([perplexityProvider, fakeProvider("exa", exa)]);
    svc.restoreAffinity("s1", "perplexity");
    const affinityLog: string[] = [];

    const out = await svc.query(
      { query: "q" },
      { sessionID: "s1", onAffinityChange: (id) => affinityLog.push(id) },
    );
    expect(out).toMatchObject({ provider: "exa", attempts: 1 });
    expect(affinityLog).toEqual(["exa"]);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("shares cooldowns without sending a peer back to the rate-limited provider", async () => {
    const exa = state();
    const parallel = state();
    exa.mode = new mods.HttpCallError("rate limited", 429, "120");
    const svc = mods.createWebSearchService([
      fakeProvider("exa", exa),
      fakeProvider("parallel", parallel),
    ]);
    svc.restoreAffinity("s1", "exa");

    const first = await svc.query({ query: "first" }, { sessionID: "s1" });
    expect(first.provider).toBe("parallel");
    const peer = await svc.query({ query: "peer" }, { sessionID: "s2" });
    expect(peer.provider).toBe("parallel");
    expect(exa.calls).toEqual(["first"]);
  });
});

describe("tool (random routing)", () => {
  let mods: Mods;

  beforeEach(async () => {
    mods = await loadWebsearch("random");
  });

  it("reports rate limiting on the first call and the cooldown state on later calls", async () => {
    const tool = activateTool(
      mods,
      () => new Response(null, { status: 429, headers: { "Retry-After": "120" } }),
    );

    vi.spyOn(Math, "random").mockReturnValue(0);
    vi.stubEnv("PERPLEXITY_API_KEY", "");
    vi.stubEnv("TINYFISH_API_KEY", "");
    for (const [query, provider, attempts, text] of [
      ["first", "tinyfish", 5, "Web search rate limited (HTTP 429)"],
      ["cooling", "exa", 0, "All web search providers are cooling down. No request was sent."],
    ] as const) {
      const result = await tool.run(query);
      expect(result).toMatchObject({
        isError: true,
        content: [{ type: "text", text }],
        details: { provider, attempts },
      });
      expect(result).not.toHaveProperty("structuredContent");
    }

    expect(tool.fetchMock).toHaveBeenCalledTimes(5);
    const hosts = tool.fetchMock.mock.calls.map(([url]) => new URL(url).host);
    expect([...new Set(hosts)].sort()).toEqual([
      "agent.tinyfish.ai",
      "api.tavily.com",
      "mcp.exa.ai",
      "mcp.firecrawl.dev",
      "search.parallel.ai",
    ]);
  });

  it("does not save a long cached MCP error again while all providers are cooling down", async () => {
    const directory = await mkdtemp(join(tmpdir(), "pi-websearch-cooldown-test-"));
    try {
      for (const key of ["TMPDIR", "TMP", "TEMP"]) vi.stubEnv(key, directory);
      vi.spyOn(Math, "random").mockReturnValue(0);
      vi.stubEnv("PERPLEXITY_API_KEY", "");
      vi.stubEnv("TINYFISH_API_KEY", "");
      const message = "x".repeat(70_000);
      const tool = activateTool(mods, (url) => {
        if (new URL(url).hostname === "api.tavily.com") return new Response(null, { status: 432 });
        return Response.json({
          result: { isError: true, content: [{ type: "text", text: message }] },
        });
      });
      const first = await tool.run("first");
      expect(first.details).toMatchObject({ provider: "tinyfish", attempts: 5 });
      expect(await readFile(first.details.fullOutputPath, "utf8")).toBe(
        `Web search failed: ${message}`,
      );
      const files = await readdir(directory);
      expect(files).toHaveLength(1);

      const later = [await tool.run("second"), await tool.run("third")];
      expect(tool.fetchMock).toHaveBeenCalledTimes(5);
      expect(await readdir(directory)).toEqual(files);
      for (const result of later) {
        expect(result).toEqual({
          isError: true,
          content: [
            {
              type: "text",
              text: "All web search providers are cooling down. No request was sent.",
            },
          ],
          details: { provider: "exa", attempts: 0 },
        });
      }
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  });
});

describe("tool (forced provider)", () => {
  let mods: Mods;

  beforeEach(async () => {
    mods = await loadWebsearch("tavily");
  });

  const httpFailures: Array<[number, string]> = [
    [402, "Web search request failed (HTTP 402)"],
    [403, "Web search request failed (HTTP 403)"],
    [432, "Web search request failed (HTTP 432)"],
    [429, "Web search rate limited (HTTP 429)"],
    [401, "Web search authentication failed (HTTP 401)"],
  ];

  it.each(httpFailures)(
    "reports safe HTTP failures with the attempted provider (HTTP %i)",
    async (status, message) => {
      const tool = activateTool(mods, () => new Response(null, { status }));
      const result = await tool.run("golden query");
      expect(result).toMatchObject({
        isError: true,
        content: [{ type: "text", text: message }],
        details: { provider: "tavily", attempts: 1 },
      });
      expect(result).not.toHaveProperty("structuredContent");
      expect(tool.fetchMock).toHaveBeenCalledTimes(1);
    },
  );

  it("wraps network failures in v2's fallback message", async () => {
    const tool = activateTool(mods, () => {
      throw new Error("boom");
    });
    const err = await captureError(tool.run("golden query"));
    expect(err.message).toBe("Unable to search the web for golden query");
    expect(err.cause.message).toBe("boom");
  });

  it("formats structured results as markdown", async () => {
    const tool = activateTool(
      mods,
      () =>
        new Response(
          JSON.stringify({
            results: [
              { url: "https://example.com/a", title: "Example", content: "example content" },
            ],
          }),
          { status: 200 },
        ),
    );
    const out = await tool.run("golden query");
    expect(out.content[0].text).toBe("## [Example](https://example.com/a)\n\nexample content");
    expect(out.structuredContent).toStrictEqual([
      { url: "https://example.com/a", title: "Example", content: "example content" },
    ]);
    expect(out.details).toMatchObject({ provider: "tavily", attempts: 1 });
    expect(tool.entries).toEqual([]);
  });

  it.each([
    ["missing", { title: "Missing URL" }],
    ["non-string", { url: 123, title: "Invalid URL" }],
  ])("rejects a search hit with a %s URL", async (_kind, hit) => {
    const tool = activateTool(
      mods,
      () => new Response(JSON.stringify({ results: [{ url: "https://example.com/a" }, hit] })),
    );

    await expect(tool.run("golden query")).rejects.toMatchObject({
      message: "Unable to search the web for golden query",
      cause: { name: "InvalidWebSearchOutputError" },
    });
  });

  it("returns the placeholder for empty results", async () => {
    const tool = activateTool(
      mods,
      () => new Response(JSON.stringify({ results: [] }), { status: 200 }),
    );
    const out = await tool.run("golden query");
    expect(out.content[0].text).toBe("No search results found. Please try a different query.");
    expect(out.structuredContent).toEqual([]);
  });

  it("keeps the truncated results when the full output cannot be saved", async () => {
    const missing = join(tmpdir(), "pi-websearch-missing-temp-dir");
    vi.stubEnv("TMPDIR", missing);
    vi.stubEnv("TMP", missing);
    vi.stubEnv("TEMP", missing);
    const content = `${"x".repeat(1024)}\n`.repeat(1024);
    const tool = activateTool(
      mods,
      () =>
        new Response(
          JSON.stringify({
            results: [
              {
                url: "https://example.com/a",
                title: "Example",
                content,
              },
              { url: "https://example.com/b" },
            ],
          }),
          { status: 200 },
        ),
    );

    const out = await tool.run("golden query");

    expect(out.details.truncation.truncated).toBe(true);
    expect(out.details.fullOutputPath).toBeUndefined();
    expect(out.details.fullOutputError).toMatch(/ENOENT/);
    expect(out.content[0].text).toMatch(/## \[Example\]\(https:\/\/example\.com\/a\)/);
    expect(out.content[0].text).toContain("Could not save the full output: ENOENT");
    expect(out.content[0].text).not.toContain("https://example.com/b");
    expect(out.structuredContent).toStrictEqual([
      { url: "https://example.com/a", title: "Example", content },
      { url: "https://example.com/b" },
    ]);
  });

  it("keeps its plain message for user cancellation", async () => {
    const tool = activateTool(mods, () => {
      throw Object.assign(new Error("The operation was aborted"), { name: "AbortError" });
    });
    const controller = new AbortController();
    controller.abort();
    const err = await captureError(tool.run("golden query", controller.signal));
    expect(err).toBeInstanceOf(mods.RequestCancelledError);
    expect(err.message).toBe("Tavily request was cancelled");
  });

  it("reads compact and multiline SSE data fields as complete MCP responses", () => {
    const compact = 'data:{"id":1,"result":{"value":"compact"}}\n\n';
    const multiline =
      'event: message\r\ndata: {"id":1,\r\ndata:"result":{"value":"split"}}\r\n\r\n';
    const result = (body: string) => mods.parseJsonRpcEnvelope(body)?.result;
    expect(result(compact)).toEqual({ value: "compact" });
    expect(result(multiline)).toEqual({ value: "split" });
    expect(result(compact.trimEnd())).toEqual({ value: "compact" });
  });

  // A provider can return cancellation-like text without a user abort.
  it("wraps provider errors that merely imitate cancellation", async () => {
    const tool = activateTool(mods, () => {
      throw new Error("quota was cancelled");
    });
    const err = await captureError(tool.run("golden query"));
    expect(err.message).toBe("Unable to search the web for golden query");
    expect(err.cause.message).toBe("quota was cancelled");
  });
});

describe("tool (forced MCP provider)", () => {
  let mods: Mods;

  beforeEach(async () => {
    mods = await loadWebsearch("exa");
  });

  it("wraps JSON-RPC errors whose message imitates cancellation", async () => {
    const tool = activateTool(
      mods,
      () =>
        new Response(
          JSON.stringify({
            jsonrpc: "2.0",
            id: 1,
            error: { code: -32000, message: "Search request was cancelled" },
          }),
          { status: 200 },
        ),
    );
    const err = await captureError(tool.run("golden query"));
    expect(err.message).toBe("Unable to search the web for golden query");
    expect(err.cause.name).toBe("McpRpcError");
    expect(err.cause.code).toBe(-32000);
  });

  it("wraps tool-execution errors whose text imitates cancellation", async () => {
    const tool = activateTool(
      mods,
      () =>
        new Response(
          JSON.stringify({
            jsonrpc: "2.0",
            id: 1,
            result: { content: [{ type: "text", text: "Search was cancelled" }], isError: true },
          }),
          { status: 200 },
        ),
    );
    const result = await tool.run("golden query");
    expect(result).toMatchObject({
      isError: true,
      content: [{ type: "text", text: "Web search failed: Search was cancelled" }],
      details: { provider: "exa", attempts: 1 },
    });
    expect(result).not.toHaveProperty("structuredContent");
    expect(tool.fetchMock).toHaveBeenCalledTimes(1);
  });

  it("keeps its plain message for user cancellation over MCP", async () => {
    const tool = activateTool(mods, () => {
      throw Object.assign(new Error("The operation was aborted"), { name: "AbortError" });
    });
    const controller = new AbortController();
    controller.abort();
    const err = await captureError(tool.run("golden query", controller.signal));
    expect(err).toBeInstanceOf(mods.RequestCancelledError);
    expect(err.message).toBe("MCP request to web_search_exa was cancelled");
  });

  it("skips server notifications and requests before the SSE tools/call response", async () => {
    const events = [
      {
        jsonrpc: "2.0",
        method: "notifications/message",
        params: { level: "info", data: "searching" },
      },
      { jsonrpc: "2.0", id: 7, method: "ping" },
      {
        jsonrpc: "2.0",
        id: 1,
        result: {
          content: [
            { type: "text", text: "URL: https://example.com/a\nTitle: Example\nText:\nhello" },
          ],
        },
      },
    ];
    const body = events
      .map((event) => `event: message\ndata: ${JSON.stringify(event)}\n\n`)
      .join("");
    const tool = activateTool(mods, () => new Response(body));
    const out = await tool.run("golden query");

    expect(out.content[0].text).toBe("## [Example](https://example.com/a)\n\nhello");
  });

  it("propagates MCP tool errors that carry no text", async () => {
    const tool = activateTool(
      mods,
      () =>
        new Response(
          JSON.stringify({
            jsonrpc: "2.0",
            id: 1,
            result: { content: [], isError: true, structuredContent: { results: [] } },
          }),
          { status: 200 },
        ),
    );
    const result = await tool.run("golden query");
    expect(result).toMatchObject({
      isError: true,
      content: [{ type: "text", text: "Web search failed: web_search_exa returned an error" }],
      details: { provider: "exa", attempts: 1 },
    });
    expect(result).not.toHaveProperty("structuredContent");
  });

  it("bounds a single-line MCP error and saves the full message", async () => {
    const providerMessage = "x".repeat(70_000) + "TAIL";
    const tool = activateTool(mods, () =>
      Response.json({
        result: { content: [{ type: "text", text: providerMessage }], isError: true },
      }),
    );
    const result = await tool.run("golden query");
    const path = result.details.fullOutputPath;
    try {
      expect(result).toMatchObject({
        isError: true,
        details: { provider: "exa", attempts: 1, truncation: { firstLineExceedsLimit: true } },
      });
      expect(result).not.toHaveProperty("structuredContent");
      expect(result.content[0].text).toBe(
        `Web search failed.\n\n[First line exceeds the 50.0KB limit. Full output: ${path}. Use bash to read the start of the file.]`,
      );
      expect(await readFile(path, "utf8")).toBe(`Web search failed: ${providerMessage}`);
    } finally {
      if (path) await rm(dirname(path), { recursive: true, force: true });
    }
  });

  it("keeps the timeout while reading a successful response body", async () => {
    vi.useFakeTimers();
    const tool = activateTool(
      mods,
      (_url, init) =>
        new Response(
          new ReadableStream({
            start(controller) {
              init?.signal?.addEventListener("abort", () => controller.error(init.signal?.reason));
            },
          }),
        ),
    );

    const pending = captureError(tool.run("golden query"));
    await vi.advanceTimersByTimeAsync(25_001);
    const err = await pending;

    expect(err.message).toBe("Unable to search the web for golden query");
    expect(err.cause).toBeInstanceOf(mods.McpTimeoutError);
    expect(tool.fetchMock).toHaveBeenCalledTimes(1);
  });
});

// TinyFish request sequence follows upstream; status fixtures reflect the hosted endpoint.
describe("tool (forced tinyfish provider)", () => {
  let mods: Mods;

  beforeEach(async () => {
    mods = await loadWebsearch("tinyfish");
  });

  interface Scripted {
    status?: number;
    headers?: Record<string, string>;
    body?: string;
  }

  function scriptedFetch(steps: Scripted[]) {
    const calls: Array<{ url: string; init: RequestInit | undefined }> = [];
    const fetchImpl = (url: string, init?: RequestInit) => {
      calls.push({ url, init });
      const step = steps.shift();
      if (!step) throw new Error("unexpected extra request");
      return new Response(step.body ?? null, {
        status: step.status ?? 200,
        headers: step.headers,
      });
    };
    return { fetchImpl, calls };
  }

  const json = (value: unknown) => JSON.stringify(value);

  const initializeResult = json({
    jsonrpc: "2.0",
    id: 1,
    result: {
      protocolVersion: "2025-11-25",
      capabilities: { tools: { listChanged: false } },
      serverInfo: { name: "tinyfish", version: "0.1.1" },
    },
  });

  const searchResult = (query: string) =>
    json({
      jsonrpc: "2.0",
      id: 1,
      result: {
        content: [
          {
            type: "text",
            text: json({
              query,
              results: [{ url: "https://example.com/t", title: "Tiny", snippet: "tiny content" }],
            }),
          },
        ],
      },
    });

  it("runs the MCP session handshake for keyed requests", async () => {
    vi.stubEnv("TINYFISH_API_KEY", "tinyfish-secret");
    const { fetchImpl, calls } = scriptedFetch([
      { body: initializeResult, headers: { "mcp-session-id": "ses_tinyfish" } },
      { status: 204 },
      { body: searchResult("golden query") },
    ]);
    const tool = activateTool(mods, fetchImpl);
    const out = await tool.run("golden query");

    expect(calls).toHaveLength(3);
    const bodies = calls.map(({ init }) => JSON.parse(String(init?.body)));
    const headers = calls.map(({ init }) => (init?.headers ?? {}) as Record<string, string>);

    expect(bodies[0]).toMatchObject({
      method: "initialize",
      params: { protocolVersion: "2025-11-25", clientInfo: { name: "pi" } },
    });
    expect(headers[0]).toMatchObject({
      "X-API-Key": "tinyfish-secret",
      "MCP-Protocol-Version": "2025-11-25",
    });
    expect(headers[0]["X-TinyFish-Access-Mode"]).toBeUndefined();

    expect(bodies[1]).toEqual({ jsonrpc: "2.0", method: "notifications/initialized" });
    expect(headers[1]["Mcp-Session-Id"]).toBe("ses_tinyfish");

    expect(bodies[2]).toMatchObject({
      method: "tools/call",
      params: { name: "search", arguments: { query: "golden query" } },
    });
    expect(headers[2]["Mcp-Session-Id"]).toBe("ses_tinyfish");

    // Subsequent requests must advertise the server's negotiated version.
    expect(headers[1]["MCP-Protocol-Version"]).toBe("2025-11-25");
    expect(headers[2]["MCP-Protocol-Version"]).toBe("2025-11-25");

    expect(out.content[0].text).toBe("## [Tiny](https://example.com/t)\n\ntiny content");
    expect(out.details).toMatchObject({ provider: "tinyfish", attempts: 1 });
  });

  it("skips the handshake for keyless requests", async () => {
    vi.stubEnv("TINYFISH_API_KEY", "");
    const { fetchImpl, calls } = scriptedFetch([{ body: searchResult("golden query") }]);
    const tool = activateTool(mods, fetchImpl);
    const out = await tool.run("golden query");

    expect(calls).toHaveLength(1);
    const headers = (calls[0].init?.headers ?? {}) as Record<string, string>;
    expect(headers["X-TinyFish-Access-Mode"]).toBe("keyless");
    expect(headers["X-API-Key"]).toBeUndefined();
    expect(headers["Mcp-Session-Id"]).toBeUndefined();
    expect(headers["MCP-Protocol-Version"]).toBe("2025-11-25");
    expect(out.details.provider).toBe("tinyfish");
  });

  it("propagates MCP tool errors that carry no text", async () => {
    vi.stubEnv("TINYFISH_API_KEY", "");
    const { fetchImpl } = scriptedFetch([
      {
        body: json({
          jsonrpc: "2.0",
          id: 1,
          result: { content: [], isError: true, structuredContent: { results: [] } },
        }),
      },
    ]);
    const tool = activateTool(mods, fetchImpl);
    const result = await tool.run("golden query");
    expect(result).toMatchObject({
      isError: true,
      content: [{ type: "text", text: "Web search failed: search returned an error" }],
      details: { provider: "tinyfish", attempts: 1 },
    });
    expect(result).not.toHaveProperty("structuredContent");
  });

  it("fails when initialize returns no Mcp-Session-Id", async () => {
    vi.stubEnv("TINYFISH_API_KEY", "tinyfish-secret");
    const { fetchImpl, calls } = scriptedFetch([{ body: initializeResult }]);
    const tool = activateTool(mods, fetchImpl);
    const err = await captureError(tool.run("golden query"));

    expect(err.message).toBe("Unable to search the web for golden query");
    expect(err.cause.message).toBe(
      "TinyFish MCP initialize did not return an Mcp-Session-Id header",
    );
    expect(calls).toHaveLength(1);
  });

  it("fails fast when initialize returns no protocolVersion", async () => {
    vi.stubEnv("TINYFISH_API_KEY", "tinyfish-secret");
    const { fetchImpl, calls } = scriptedFetch([
      {
        body: json({ jsonrpc: "2.0", id: 1, result: { capabilities: {} } }),
        headers: { "mcp-session-id": "ses_tinyfish" },
      },
    ]);
    const tool = activateTool(mods, fetchImpl);
    const err = await captureError(tool.run("golden query"));

    expect(err.cause.message).toBe("TinyFish MCP initialize returned no protocolVersion");
    expect(calls).toHaveLength(1);
  });

  // Ports Pi's MCP client check for an older negotiated protocol version.
  it("accepts a server that answers with an older protocol version", async () => {
    vi.stubEnv("TINYFISH_API_KEY", "tinyfish-secret");
    const older = json({
      jsonrpc: "2.0",
      id: 1,
      result: {
        protocolVersion: "2025-06-18",
        capabilities: { tools: { listChanged: false } },
        serverInfo: { name: "tinyfish", version: "0.1.1" },
      },
    });
    const { fetchImpl, calls } = scriptedFetch([
      { body: older, headers: { "mcp-session-id": "ses_tinyfish" } },
      { status: 204 },
      { body: searchResult("golden query") },
    ]);
    const tool = activateTool(mods, fetchImpl);
    await tool.run("golden query");

    const headers = calls.map(({ init }) => (init?.headers ?? {}) as Record<string, string>);
    expect(headers[1]["MCP-Protocol-Version"]).toBe("2025-06-18");
    expect(headers[2]["MCP-Protocol-Version"]).toBe("2025-06-18");
  });

  it("rejects a protocol version it does not support", async () => {
    vi.stubEnv("TINYFISH_API_KEY", "tinyfish-secret");
    const { fetchImpl, calls } = scriptedFetch([
      {
        body: json({
          jsonrpc: "2.0",
          id: 1,
          result: {
            protocolVersion: "1999-01-01",
            capabilities: {},
            serverInfo: { name: "tinyfish", version: "0.1.1" },
          },
        }),
        headers: { "mcp-session-id": "ses_tinyfish" },
      },
    ]);
    const tool = activateTool(mods, fetchImpl);
    const err = await captureError(tool.run("golden query"));

    expect(err.cause.message).toBe(
      "TinyFish MCP server selected unsupported protocol version 1999-01-01",
    );
    expect(calls).toHaveLength(1);
  });

  it("surfaces a JSON-RPC error from initialize", async () => {
    vi.stubEnv("TINYFISH_API_KEY", "tinyfish-secret");
    const { fetchImpl } = scriptedFetch([
      {
        body: json({
          jsonrpc: "2.0",
          id: 1,
          error: { code: -32602, message: "Unsupported protocol version" },
        }),
      },
    ]);
    const tool = activateTool(mods, fetchImpl);
    const err = await captureError(tool.run("golden query"));

    expect(err.cause.message).toBe("TinyFish MCP initialize failed: Unsupported protocol version");
  });

  it("surfaces a 429 during initialize as a rate limit", async () => {
    vi.stubEnv("TINYFISH_API_KEY", "tinyfish-secret");
    const { fetchImpl, calls } = scriptedFetch([
      { status: 429, headers: { "Retry-After": "120" } },
    ]);
    const tool = activateTool(mods, fetchImpl);
    const result = await tool.run("golden query");

    expect(result).toMatchObject({
      isError: true,
      content: [{ type: "text", text: "Web search rate limited (HTTP 429)" }],
      details: { provider: "tinyfish", attempts: 1 },
    });
    expect(calls).toHaveLength(1);
  });

  it("reports keyed searches rejected without a session", async () => {
    vi.stubEnv("TINYFISH_API_KEY", "tinyfish-secret");
    const { fetchImpl } = scriptedFetch([
      { body: initializeResult, headers: { "mcp-session-id": "ses_tinyfish" } },
      { status: 204 },
      {
        status: 400,
        body: json({
          jsonrpc: "2.0",
          id: 1,
          error: { code: -32600, message: "Missing required Mcp-Session-Id header" },
        }),
      },
    ]);
    const tool = activateTool(mods, fetchImpl);
    const result = await tool.run("golden query");

    expect(result).toMatchObject({
      isError: true,
      content: [{ type: "text", text: "Web search request failed (HTTP 400)" }],
      details: { provider: "tinyfish", attempts: 1 },
    });
  });

  it("does not re-initialize on a 404 session-not-found (v2 parity)", async () => {
    vi.stubEnv("TINYFISH_API_KEY", "tinyfish-secret");
    const { fetchImpl, calls } = scriptedFetch([
      { body: initializeResult, headers: { "mcp-session-id": "ses_tinyfish" } },
      { status: 204 },
      {
        status: 404,
        body: json({
          jsonrpc: "2.0",
          id: 1,
          error: { code: -32001, message: "Session not found; send a new initialize request" },
        }),
      },
    ]);
    const tool = activateTool(mods, fetchImpl);
    const result = await tool.run("golden query");

    expect(result).toMatchObject({
      isError: true,
      content: [{ type: "text", text: "Web search request failed (HTTP 404)" }],
      details: { provider: "tinyfish", attempts: 1 },
    });
    expect(calls).toHaveLength(3);
  });

  // MCP 2025-06-18 allows an SSE response even during initialize.
  it("parses an initialize response delivered over SSE", async () => {
    vi.stubEnv("TINYFISH_API_KEY", "tinyfish-secret");
    const { fetchImpl, calls } = scriptedFetch([
      {
        body: `event: message\ndata: ${initializeResult}\n\n`,
        headers: { "mcp-session-id": "ses_tinyfish" },
      },
      { status: 204 },
      { body: searchResult("golden query") },
    ]);
    const tool = activateTool(mods, fetchImpl);
    const out = await tool.run("golden query");

    expect(calls).toHaveLength(3);
    expect(out.details.provider).toBe("tinyfish");
  });

  it("fails cleanly when initialize returns unparseable JSON", async () => {
    vi.stubEnv("TINYFISH_API_KEY", "tinyfish-secret");
    const { fetchImpl } = scriptedFetch([
      { body: "null", headers: { "mcp-session-id": "ses_tinyfish" } },
    ]);
    const tool = activateTool(mods, fetchImpl);
    const err = await captureError(tool.run("golden query"));

    expect(err.cause.message).toBe("TinyFish MCP initialize returned no JSON-RPC payload");
  });

  it("rejects a response body over the 256 KiB cap", async () => {
    vi.stubEnv("TINYFISH_API_KEY", "");
    const tool = activateTool(
      mods,
      () => new Response("x".repeat(mods.MAX_RESPONSE_BYTES + 1), { status: 200 }),
    );
    const err = await captureError(tool.run("golden query"));

    expect(err.cause.message).toBe(`search response exceeded ${mods.MAX_RESPONSE_BYTES} bytes`);
  });

  it("reports the handshake timeout with the shared budget", async () => {
    vi.stubEnv("TINYFISH_API_KEY", "tinyfish-secret");
    vi.useFakeTimers();
    let requests = 0;
    const tool = activateTool(mods, (_url, init) => {
      requests++;
      return new Promise<Response>((_resolve, reject) => {
        init?.signal?.addEventListener("abort", () => {
          reject(Object.assign(new Error("aborted"), { name: "AbortError" }));
        });
      });
    });

    const pending = captureError(tool.run("golden query"));
    await vi.advanceTimersByTimeAsync(25_001);
    const err = await pending;

    expect(err.cause.message).toBe("TinyFish initialize request timed out");
    expect(err.cause.cause).toBeInstanceOf(mods.McpTimeoutError);
    expect(requests).toBe(1);
  });
});

describe("tool (forced firecrawl provider)", () => {
  let mods: Mods;

  beforeEach(async () => {
    mods = await loadWebsearch("firecrawl");
  });

  it("propagates MCP tool errors that carry no text", async () => {
    const tool = activateTool(
      mods,
      () =>
        new Response(
          JSON.stringify({
            jsonrpc: "2.0",
            id: 1,
            result: { content: [], isError: true, structuredContent: { success: false } },
          }),
          { status: 200 },
        ),
    );
    const result = await tool.run("golden query");
    expect(result).toMatchObject({
      isError: true,
      content: [{ type: "text", text: "Web search failed: firecrawl_search returned an error" }],
      details: { provider: "firecrawl", attempts: 1 },
    });
    expect(result).not.toHaveProperty("structuredContent");
  });

  it("accepts results without an unused success flag", async () => {
    const tool = activateTool(mods, () =>
      Response.json({
        result: {
          content: [
            {
              type: "text",
              text: JSON.stringify({ data: { web: [{ url: "https://example.com/a" }] } }),
            },
          ],
        },
      }),
    );

    expect((await tool.run("golden query")).structuredContent).toEqual([
      { url: "https://example.com/a" },
    ]);
  });
});

describe("tool (forced perplexity provider)", () => {
  let mods: Mods;

  beforeEach(async () => {
    mods = await loadWebsearch("perplexity");
  });

  it("sends the API key, integration header, and maps results without leaking the key", async () => {
    vi.stubEnv("PERPLEXITY_API_KEY", "perplexity-env-secret");
    const tool = activateTool(mods, () =>
      Response.json({
        id: "search_1",
        results: [
          {
            url: "https://effect.website",
            title: "Effect",
            snippet: "Effect documentation",
            date: "2026-07-25",
            last_updated: "2026-07-26",
          },
          {
            url: "https://effect.website/docs",
            title: "Effect Docs",
            snippet: "Getting started",
            date: null,
            last_updated: "2026-07-26",
          },
          {
            url: "https://effect.website/empty",
            title: "Empty Snippet",
            snippet: "",
          },
        ],
      }),
    );

    const out = await tool.run("effect typescript");

    expect(out.details).toMatchObject({ provider: "perplexity", attempts: 1 });
    expect(out.structuredContent).toStrictEqual([
      {
        url: "https://effect.website",
        title: "Effect",
        published: Date.parse("2026-07-25"),
        content: "Effect documentation",
      },
      {
        url: "https://effect.website/docs",
        title: "Effect Docs",
        content: "Getting started",
      },
      {
        url: "https://effect.website/empty",
        title: "Empty Snippet",
      },
    ]);
    expect(JSON.stringify(out)).not.toContain("perplexity-env-secret");
    expect(tool.fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = tool.fetchMock.mock.calls[0];
    expect(url).toBe("https://api.perplexity.ai/search");
    const headers = (init?.headers ?? {}) as Record<string, string>;
    expect(headers["Authorization"]).toBe("Bearer perplexity-env-secret");
    expect(headers["X-Pplx-Integration"]).toMatch(/^pi\//);
    expect(JSON.parse(String(init?.body))).toEqual({
      query: "effect typescript",
      max_results: 8,
    });
  });

  it("fails without making a request when PERPLEXITY_API_KEY is missing", async () => {
    vi.stubEnv("PERPLEXITY_API_KEY", "");
    const tool = activateTool(mods, () => Response.json({ results: [] }));

    const err = await captureError(tool.run("effect typescript"));

    expect(err.message).toBe("Unable to search the web for effect typescript");
    expect(err.cause.message).toBe("Set PERPLEXITY_API_KEY to use Perplexity web search");
    expect(tool.fetchMock).not.toHaveBeenCalled();
  });

  it("cancels the error body on HTTP 429 without waiting for EOF", async () => {
    vi.stubEnv("PERPLEXITY_API_KEY", "perplexity-env-secret");
    const cancel = vi.fn(() => new Promise<void>(() => {}));
    const tool = activateTool(
      mods,
      () => new Response(new ReadableStream({ cancel }), { status: 429 }),
    );

    const out = await tool.run("effect typescript");

    expect(out).toMatchObject({
      isError: true,
      content: [{ type: "text", text: "Web search rate limited (HTTP 429)" }],
      details: { provider: "perplexity", attempts: 1 },
    });
    expect(cancel).toHaveBeenCalledTimes(1);
  });

  it("rejects malformed Perplexity responses", async () => {
    vi.stubEnv("PERPLEXITY_API_KEY", "perplexity-env-secret");
    const tool = activateTool(mods, () =>
      Response.json({ results: [{ url: "https://example.com", title: "No snippet" }] }),
    );

    const err = await captureError(tool.run("effect typescript"));

    expect(err.message).toBe("Unable to search the web for effect typescript");
    expect(err.cause.message).toBe("Perplexity response does not match expected schema");
  });

  it("keeps its plain message for user cancellation", async () => {
    vi.stubEnv("PERPLEXITY_API_KEY", "perplexity-env-secret");
    const tool = activateTool(mods, () => {
      throw Object.assign(new Error("The operation was aborted"), { name: "AbortError" });
    });
    const controller = new AbortController();
    controller.abort();

    const err = await captureError(tool.run("effect typescript", controller.signal));

    expect(err).toBeInstanceOf(mods.RequestCancelledError);
    expect(err.message).toBe("Perplexity request was cancelled");
  });
});

describe("tool (forced parallel provider)", () => {
  let mods: Mods;

  beforeEach(async () => {
    mods = await loadWebsearch("parallel");
  });

  it("propagates MCP tool errors that carry no text", async () => {
    const tool = activateTool(
      mods,
      () =>
        new Response(
          JSON.stringify({
            jsonrpc: "2.0",
            id: 1,
            result: { content: [], isError: true, structuredContent: { results: [] } },
          }),
          { status: 200 },
        ),
    );
    const result = await tool.run("golden query");
    expect(result).toMatchObject({
      isError: true,
      content: [{ type: "text", text: "Web search failed: web_search returned an error" }],
      details: { provider: "parallel", attempts: 1 },
    });
    expect(result).not.toHaveProperty("structuredContent");
  });
});
