import type { ExtensionAPI, ExtensionCommandContext } from "@earendil-works/pi-coding-agent";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import commandCodeGo from "../extensions/commandcode-go.ts";

const origin = "https://api.commandcode.ai";
const legacy = `${origin}/alpha/generate?tag=a%2Bb&tag=c`;
const chatUrl = `${origin}/provider/v1/chat/completions`;
const modelsUrl = `${origin}/provider/v1/models`;
const clientModelsUrl = `${modelsUrl}?view=client`;

let calls: Request[];
let commands: Map<
  string,
  { description: string; handler: (args: string, ctx: ExtensionCommandContext) => Promise<void> }
>;
let setModel: ReturnType<typeof vi.fn>;

function setup(handler: (request: Request, init?: RequestInit) => Promise<Response>) {
  const impl = vi.fn<typeof fetch>(async (input, init) => {
    const request =
      input instanceof Request ? new Request(input, init) : new Request(input.toString(), init);
    calls.push(request);
    return handler(request, init);
  });
  vi.stubGlobal("fetch", impl);
  commandCodeGo({
    registerCommand: (
      name: string,
      options: {
        description: string;
        handler: (args: string, ctx: ExtensionCommandContext) => Promise<void>;
      },
    ) => {
      commands.set(name, options);
    },
    setModel,
  } as unknown as ExtensionAPI);
  return impl;
}

function makeCtx(overrides?: {
  hasUI?: boolean;
  select?: (title: string, options: string[]) => Promise<string | undefined>;
  models?: Map<string, { provider: string; id: string }>;
}) {
  const notifications: Array<{ message: string; type?: string }> = [];
  const select = vi.fn(overrides?.select ?? (async () => undefined));
  const ctx = {
    hasUI: overrides?.hasUI ?? true,
    ui: {
      notify: (message: string, type?: string) => {
        notifications.push({ message, type });
      },
      select,
    },
    modelRegistry: {
      find: (provider: string, id: string) =>
        provider === "commandcode" ? overrides?.models?.get(id) : undefined,
    },
  } as unknown as ExtensionCommandContext;
  return { ctx, notifications, select };
}

beforeEach(() => {
  calls = [];
  commands = new Map();
  setModel = vi.fn(async () => true);
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe("Command Code Go adapter", () => {
  it("rewrites /alpha/generate POSTs to /v1/generate and overrides the CLI version", async () => {
    setup(async () => new Response("ok"));
    const controller = new AbortController();

    await fetch(legacy, {
      method: "POST",
      headers: { Authorization: "Bearer test", "X-Command-Code-Version": "1.88.3" },
      body: '{"model":"go"}',
      signal: controller.signal,
    });

    const request = calls[0];
    expect(request.url).toBe(`${origin}/v1/generate?tag=a%2Bb&tag=c`);
    expect(request.headers.get("authorization")).toBe("Bearer test");
    expect(request.headers.get("x-command-code-version")).toBe("1.96.2");
    expect(await request.text()).toBe('{"model":"go"}');
    controller.abort();
    expect(request.signal.aborted).toBe(true);
  });

  it("supports COMMANDCODE_CLI_VERSION, RequestInit header precedence, and URL immutability", async () => {
    setup(async () => new Response("ok"));
    vi.stubEnv("COMMANDCODE_CLI_VERSION", " 1.100.3 ");

    await fetch(
      new Request(legacy, { method: "POST", body: "payload", headers: { "x-old": "old" } }),
      { headers: { "x-new": "new" } },
    );
    expect(calls[0].url).toBe(`${origin}/v1/generate?tag=a%2Bb&tag=c`);
    expect(calls[0].headers.get("x-command-code-version")).toBe("1.100.3");
    expect(calls[0].headers.get("x-old")).toBeNull();
    expect(calls[0].headers.get("x-new")).toBe("new");
    expect(await calls[0].text()).toBe("payload");

    vi.stubEnv("COMMANDCODE_CLI_VERSION", "1.96.2-beta");
    const input = new URL(`${origin}/alpha/generate`);
    await fetch(input, { method: "POST" });
    expect(calls[1].url).toBe(`${origin}/v1/generate`);
    expect(calls[1].headers.get("x-command-code-version")).toBe("1.96.2");
    expect(input.href).toBe(`${origin}/alpha/generate`);
  });

  it("immediately short-circuits Provider API inference POSTs without network I/O", async () => {
    setup(async () => {
      throw new Error("unexpected upstream call");
    });

    for (const path of ["chat/completions", "responses", "messages"]) {
      const response = await fetch(`${origin}/provider/v1/${path}`, {
        method: "POST",
        body: '{"model":"x"}',
      });
      expect(response.status).toBe(403);
      expect(await response.json()).toMatchObject({ error: { code: "upgrade_required" } });
    }
    expect(calls).toHaveLength(0);
  });

  it("filters /provider/v1/models to visible Go models while preserving original rows", async () => {
    const goRow = {
      id: "meta/muse-ember-1.1",
      name: "Muse Ember 1.1",
      context_length: 1_048_576,
      supported_endpoints: ["/chat/completions", "/responses"],
    };
    const proRow = {
      id: "claude-opus-5-5",
      name: "Claude Opus 5.5",
      context_length: 1_000_000,
      supported_endpoints: ["/messages"],
    };
    const hiddenRow = {
      id: "meta/muse-ember-1.1:free",
      name: "Muse Ember 1.1 Free",
      context_length: 1_048_576,
      supported_endpoints: ["/chat/completions"],
    };

    setup(async (request) => {
      if (request.url === clientModelsUrl) {
        return Response.json({
          data: [
            {
              id: goRow.id,
              name: goRow.name,
              category: "opensource",
              minimumPlan: "individual-go",
            },
            {
              id: proRow.id,
              name: proRow.name,
              category: "premium",
              minimumPlan: "individual-provider",
            },
            {
              id: hiddenRow.id,
              name: hiddenRow.name,
              category: "opensource",
              minimumPlan: "individual-go",
              hidden: true,
            },
          ],
        });
      }
      return Response.json(
        { object: "list", data: [goRow, proRow, hiddenRow] },
        { headers: { "content-length": "999", "content-encoding": "gzip" } },
      );
    });

    const response = await fetch(modelsUrl);
    expect(response.headers.get("content-length")).toBeNull();
    expect(response.headers.get("content-encoding")).toBeNull();
    expect(await response.json()).toEqual({ object: "list", data: [goRow] });
    expect(calls.map((request) => request.url)).toEqual([modelsUrl, clientModelsUrl]);
  });

  it("fails open with a warning on ?view=client HTTP or network errors", async () => {
    const listBody = { object: "list", data: [{ id: "a", name: "A", context_length: 1000 }] };
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    let clientResponse: () => Promise<Response> = async () => new Response("nope", { status: 503 });

    setup(async (request) => {
      if (request.url === clientModelsUrl) return clientResponse();
      return Response.json(listBody);
    });

    expect(await (await fetch(modelsUrl)).json()).toEqual(listBody);
    expect(warn).toHaveBeenCalledWith(expect.stringContaining("HTTP 503"));

    clientResponse = async () => {
      throw new Error("socket closed");
    };
    expect(await (await fetch(modelsUrl)).json()).toEqual(listBody);
    expect(warn).toHaveBeenCalledWith(expect.stringContaining("socket closed"));
  });

  it("throws on malformed catalogs or empty Go intersections instead of silently returning unfiltered models", async () => {
    let listResponse: () => Promise<Response> = async () =>
      Response.json({ object: "list", data: [{ id: "a", name: "A", context_length: 1000 }] });
    let clientResponse: () => Promise<Response> = async () => new Response("not json");

    setup(async (request) => {
      if (request.url === clientModelsUrl) return clientResponse();
      return listResponse();
    });

    await expect(fetch(modelsUrl)).rejects.toThrow("Failed to read Command Code ?view=client");

    clientResponse = async () => Response.json({ items: [] });
    await expect(fetch(modelsUrl)).rejects.toThrow(
      "Expected Command Code ?view=client response data to be an array",
    );

    clientResponse = async () =>
      Response.json({
        data: [{ id: "a", category: "renamed", minimumPlan: "individual-go" }],
      });
    await expect(fetch(modelsUrl)).rejects.toThrow(
      "Command Code ?view=client returned no visible Go models",
    );

    clientResponse = async () =>
      Response.json({
        data: [{ id: "other", category: "opensource", minimumPlan: "individual-go" }],
      });
    await expect(fetch(modelsUrl)).rejects.toThrow(
      "Command Code /provider/v1/models matched no visible Go models from ?view=client",
    );

    listResponse = async () => Response.json({ object: "error", data: [] });
    await expect(fetch(modelsUrl)).rejects.toThrow(
      "Unexpected Command Code /provider/v1/models response shape",
    );
  });

  it("passes other origins, ports, paths, and methods through, wraps only once, and re-registers the command", async () => {
    const impl = setup(async () => new Response("ok"));
    const wrapped = globalThis.fetch;
    const registerCommand = vi.fn();
    commandCodeGo({ registerCommand } as unknown as ExtensionAPI);
    expect(globalThis.fetch).toBe(wrapped);
    expect(registerCommand).toHaveBeenCalledWith("commandcode-go-models", expect.any(Object));

    const inputs = [
      [clientModelsUrl, "GET"],
      [`${origin}/v1/generate`, "POST"],
      [legacy, "GET"],
      [modelsUrl, "POST"],
      ["https://example.com/alpha/generate", "POST"],
      ["https://api.commandcode.ai:8443/provider/v1/models", "GET"],
      ["https://api.commandcode.ai/provider/v1/models/extra", "GET"],
      [chatUrl, "GET"],
    ] as const;
    for (const [url, method] of inputs) await fetch(url, { method });

    expect(impl).toHaveBeenCalledTimes(inputs.length);
    expect(
      calls.map((request) => [
        request.url,
        request.method,
        request.headers.get("x-command-code-version"),
      ]),
    ).toEqual(inputs.map(([url, method]) => [url, method, null]));
  });

  it("lists and switches Go models via /commandcode-go-models", async () => {
    setup(async () =>
      Response.json({
        data: [
          {
            id: "meta/muse-ember-1.1",
            name: "Muse Ember 1.1",
            category: "opensource",
            minimumPlan: "individual-go",
          },
          {
            id: "amazon/ergo-1.0",
            name: "Ergo 1.0",
            category: "opensource",
            minimumPlan: "individual-go",
          },
          {
            id: "claude-opus-5-5",
            name: "Claude Opus 5.5",
            category: "premium",
            minimumPlan: "individual-provider",
          },
          {
            id: "hidden/model",
            name: "Hidden",
            category: "opensource",
            minimumPlan: "individual-go",
            hidden: true,
          },
        ],
      }),
    );

    const command = commands.get("commandcode-go-models");
    expect(command).toBeDefined();

    const headless = makeCtx({ hasUI: false });
    await command!.handler("", headless.ctx);
    expect(headless.notifications).toEqual([
      {
        message:
          "Command Code Go (2/2)\namazon/ergo-1.0 — Ergo 1.0\nmeta/muse-ember-1.1 — Muse Ember 1.1",
        type: "info",
      },
    ]);

    const registered = { provider: "commandcode", id: "meta/muse-ember-1.1" };
    const interactive = makeCtx({
      models: new Map([[registered.id, registered]]),
      select: async (_title, options) => options[0],
    });
    await command!.handler("ember", interactive.ctx);
    expect(interactive.select).toHaveBeenCalledWith("Command Code Go (1/2)", [
      "meta/muse-ember-1.1 — Muse Ember 1.1",
    ]);
    expect(setModel).toHaveBeenCalledWith(registered);
    expect(interactive.notifications.at(-1)).toEqual({
      message: "Switched to commandcode/meta/muse-ember-1.1",
      type: "info",
    });

    const missing = makeCtx({ select: async (_title, options) => options[0] });
    await command!.handler("ergo", missing.ctx);
    expect(missing.notifications.at(-1)).toEqual({
      message: "Model commandcode/amazon/ergo-1.0 is not registered. Try /commandcode-refresh.",
      type: "warning",
    });
  });
});
