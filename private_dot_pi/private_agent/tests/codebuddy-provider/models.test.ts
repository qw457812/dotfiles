import {
  type AnyModel,
  type Provider,
  InMemoryModelsStore,
  createModels,
  normalizeContext,
} from "@earendil-works/pi-ai";
import type {
  ExtensionAPI,
  ExtensionCommandContext,
  ExtensionContext,
  ModelSelectEvent,
  SessionStartEvent,
} from "@earendil-works/pi-coding-agent";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  CHAT_BASE_URL,
  PROVIDER,
  USER_AGENT,
} from "../../extensions/codebuddy-provider/constants.js";
import register from "../../extensions/codebuddy-provider/index.js";
import { fetchLiveModels } from "../../extensions/codebuddy-provider/live-models.js";
import {
  type ChatModelConfig,
  getCodebuddyModelOptions,
  isCodebuddyModel,
  parseCodebuddyCredits,
  toCodebuddyModel,
} from "../../extensions/codebuddy-provider/models.js";

// Every CodeBuddy model comes from /v3/config; this stands in for one live row.
const CHAT_CONFIG: ChatModelConfig = {
  id: "glm",
  name: "GLM",
  reasoning: true,
  input: ["text", "image"],
  cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
  contextWindow: 1_000_000,
  maxTokens: 32_000,
  compat: {
    supportsDeveloperRole: false,
    supportsReasoningEffort: true,
    maxTokensField: "max_tokens",
    thinkingFormat: "openai",
  },
};
const chat = toCodebuddyModel(CHAT_CONFIG);

afterEach(() => vi.unstubAllGlobals());

describe("CodeBuddy credits parsing", () => {
  it.each([
    ["Model (x0.11 credits)", { label: "x0.11 credits", multiplier: "x0.11", rate: 0.11 }],
    ["Model (x0.00 credits)", { label: "x0.00 credits", multiplier: "x0.00", rate: 0 }],
    ["Model (preview) (x1.62)", { label: "x1.62", multiplier: "x1.62", rate: 1.62 }],
    ["Model", undefined],
    ["Model (xunknown credits)", undefined],
    ["Model (x0.11 credits) preview", undefined],
  ])("parses %s", (name, expected) => {
    expect(parseCodebuddyCredits(name)).toEqual(expected);
  });
});

describe("CodeBuddy chat models", () => {
  it("preserves the live row's metadata and thinking levels", () => {
    expect(toCodebuddyModel(CHAT_CONFIG)).toMatchObject({
      ...CHAT_CONFIG,
      provider: PROVIDER,
      api: "openai-completions",
      baseUrl: CHAT_BASE_URL,
    });
    expect(toCodebuddyModel({ ...CHAT_CONFIG, baseUrl: "https://example.com" }).baseUrl).toBe(
      "https://example.com",
    );
  });

  it("accepts implicit and explicit chat models only for the CodeBuddy API", () => {
    expect(isCodebuddyModel(chat)).toBe(true);
    expect(isCodebuddyModel({ ...chat, type: "chat" })).toBe(true);
    expect(isCodebuddyModel({ ...chat, provider: "other" })).toBe(false);
    expect(isCodebuddyModel({ ...chat, api: "other-chat-api", compat: undefined })).toBe(false);
  });

  it("rejects image and classifier entries even with matching provider and API", () => {
    const mixed: AnyModel[] = [
      chat,
      { ...chat, type: "image", output: ["image"] },
      { ...chat, type: "classifier", compat: undefined },
    ];
    expect(mixed.filter(isCodebuddyModel)).toEqual([chat]);
  });

  it.each([
    ["x0.79 credits", "GLM (x0.79 credits)"],
    ["x0.00 credits", "GLM (x0.00 credits)"],
    ["x1.62", "GLM (x1.62)"],
    ["  x0.06 credits  ", "GLM (x0.06 credits)"],
    [undefined, "GLM"],
    ["", "GLM"],
    ["   ", "GLM"],
  ])("displays credits %j without changing token costs", async (credits, name) => {
    vi.stubGlobal(
      "fetch",
      vi.fn(
        async () =>
          new Response(
            JSON.stringify({
              code: 0,
              data: { models: [{ id: "glm", name: "GLM", credits }] },
            }),
          ),
      ),
    );

    const models = await fetchLiveModels({ accessToken: "test-token" });
    expect(models[0]).toMatchObject({
      id: "glm",
      name,
      cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
    });
  });

  it("lists only CodeBuddy models by numeric credits, with unknown rates last", () => {
    const models: AnyModel[] = [
      { ...chat, id: "expensive", name: "Expensive (x10.00 credits)" },
      { ...chat, id: "unknown", name: "Unknown" },
      { ...chat, id: "cheap", name: "Cheap (x0.05 credits)" },
      { ...chat, id: "free", name: "Free (x0.00 credits)" },
      { ...chat, id: "paid", name: "Paid (x1.62)" },
      { ...chat, id: "other", provider: "other" },
      { ...chat, id: "image", type: "image", output: ["image"] },
    ];
    const options = getCodebuddyModelOptions(models);
    expect(options.map((option) => option.label)).toEqual([
      "free       x0.00 credits",
      "cheap      x0.05 credits",
      "paid       x1.62",
      "expensive  x10.00 credits",
      "unknown    credits unknown",
    ]);
    expect(options.map((option) => option.model)).toEqual([
      models[3],
      models[2],
      models[4],
      models[0],
      models[1],
    ]);
    expect(getCodebuddyModelOptions([])).toEqual([]);
  });

  it("preserves live-model filtering, agent order and reasoning allowlists", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(
        async () =>
          new Response(
            JSON.stringify({
              code: 0,
              data: {
                agents: [{ name: "cli", models: ["reasoning", "image", "plain"] }],
                models: [
                  { id: "plain", name: "Plain", supportsReasoning: false },
                  { id: "image", name: "Image", tags: ["text-to-image"] },
                  { id: "no-tools", name: "No tools", supportsToolCall: false },
                  {
                    id: "reasoning",
                    name: "Reasoning",
                    supportsReasoning: true,
                    supportsImages: true,
                    maxInputTokens: 12345,
                    maxOutputTokens: 2345,
                    reasoning: { canDisableThinking: false, supportedEfforts: ["high", "max"] },
                  },
                ],
              },
            }),
          ),
      ),
    );
    const models = await fetchLiveModels({ accessToken: "test-token" });
    expect(models.map((model) => model.id)).toEqual(["reasoning", "plain"]);
    expect(models.every(isCodebuddyModel)).toBe(true);
    expect(models[0]).toMatchObject({
      reasoning: true,
      input: ["text", "image"],
      contextWindow: 12345,
      maxTokens: 2345,
      thinkingLevelMap: {
        off: null,
        minimal: null,
        low: null,
        medium: null,
        high: "high",
        xhigh: null,
        max: "max",
      },
      compat: { thinkingFormat: "openai" },
    });
    expect(models[1].thinkingLevelMap).toBeUndefined();
  });
});

describe("CodeBuddy reasoning-only models", () => {
  it("disables off even when canDisableThinking otherwise permits it", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(
        async () =>
          new Response(
            JSON.stringify({
              code: 0,
              data: {
                models: [
                  {
                    id: "deepseek-v4-pro",
                    name: "DeepSeek",
                    supportsReasoning: true,
                    onlyReasoning: true,
                    canDisableThinking: true,
                  },
                ],
              },
            }),
          ),
      ),
    );
    const models = await fetchLiveModels({ accessToken: "test-token" });
    expect(models[0].thinkingLevelMap).toEqual({ off: null });
  });

  it("maps off to the gateway's reasoning_effort none when thinking is disableable", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(
        async () =>
          new Response(
            JSON.stringify({
              code: 0,
              data: {
                models: [
                  {
                    id: "disableable",
                    name: "Disableable",
                    supportsReasoning: true,
                    canDisableThinking: true,
                  },
                ],
              },
            }),
          ),
      ),
    );
    const models = await fetchLiveModels({ accessToken: "test-token" });
    expect(models[0].thinkingLevelMap).toEqual({ off: "none" });
  });
});

const cheap = { ...chat, id: "cheap", name: "Cheap (x0.05 credits)" };
const expensive = { ...chat, id: "expensive", name: "Expensive (x10 credits)" };

function setupPicker({
  selection,
  hasUI = true,
  models = [expensive, cheap],
  authenticated = true,
}: {
  selection?: string;
  hasUI?: boolean;
  models?: (typeof cheap)[];
  authenticated?: boolean;
} = {}) {
  const pi = {
    registerProvider: vi.fn(),
    registerCommand: vi.fn(),
    on: vi.fn(),
    setModel: vi.fn().mockResolvedValue(authenticated),
  };
  register(pi as unknown as ExtensionAPI);
  const handler = pi.registerCommand.mock.calls[0][1].handler;
  const ctx = {
    hasUI,
    modelRegistry: { getAll: () => models },
    ui: { select: vi.fn().mockResolvedValue(selection), notify: vi.fn() },
  };
  return { pi, ctx, run: () => handler("", ctx as unknown as ExtensionCommandContext) };
}

describe("CodeBuddy model catalog restoration", () => {
  it("restores CodeBuddy models before network access and replaces them after refresh", async () => {
    const { pi } = setupPicker();
    const provider = pi.registerProvider.mock.calls[0][0] as Provider<"openai-completions">;
    const modelsStore = new InMemoryModelsStore();
    const stored = {
      models: [cheap, { ...expensive, provider: "other" }],
      checkedAt: 0,
    };
    await modelsStore.write(PROVIDER, stored);
    const models = createModels({
      modelsStore,
      authContext: {
        env: async (name) => (name === "CODEBUDDY_AUTH_TOKEN" ? "test-token" : undefined),
        fileExists: async () => false,
      },
    });
    models.setProvider(provider);
    const fetch = vi.fn(async () =>
      new Response(JSON.stringify({ code: 0, data: { models: [{ id: "live", name: "Live" }] } })),
    );
    vi.stubGlobal("fetch", fetch);

    expect((await models.refresh({ allowNetwork: false })).errors.size).toBe(0);
    expect(provider.getModels().map((model) => model.id)).toEqual([cheap.id]);
    expect(await modelsStore.read(PROVIDER)).toEqual(stored);
    expect(fetch).not.toHaveBeenCalled();

    expect((await models.refresh({ allowNetwork: true })).errors.size).toBe(0);
    expect(provider.getModels().map((model) => model.id)).toEqual(["live"]);
    expect(fetch).toHaveBeenCalledTimes(1);
  });
});

describe("CodeBuddy ambient authentication", () => {
  it("discovers models through Pi using only CODEBUDDY_AUTH_TOKEN", async () => {
    const { pi } = setupPicker();
    const provider = pi.registerProvider.mock.calls[0][0] as Provider<"openai-completions">;
    const env = vi.fn(async (name: string) =>
      name === "CODEBUDDY_AUTH_TOKEN" ? "ambient-token" : undefined,
    );
    const models = createModels({ authContext: { env, fileExists: async () => false } });
    models.setProvider(provider);
    const fetch = vi.fn(
      async (_url: unknown, _init?: RequestInit) =>
        new Response(
          JSON.stringify({
            code: 0,
            data: { models: [{ id: "live", name: "Live", credits: "x0.15" }] },
          }),
        ),
    );
    vi.stubGlobal("fetch", fetch);
    const result = await models.refresh({ allowNetwork: true });
    expect(result.errors.size).toBe(0);
    expect(env).toHaveBeenCalledWith("CODEBUDDY_AUTH_TOKEN");
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(fetch.mock.calls[0][1]).toMatchObject({
      headers: { Authorization: "Bearer ambient-token" },
    });
    expect(models.getModel(PROVIDER, "live")?.name).toBe("Live (x0.15)");
  });
});

describe("CodeBuddy CLI header parity", () => {
  const catalogBody = () =>
    new Response(JSON.stringify({ code: 0, data: { models: [{ id: "live", name: "Live" }] } }));
  // Minimal unsigned JWT; only the payload segment matters for subject decoding.
  const oauthToken = (claims: Record<string, unknown>) =>
    ["e30", Buffer.from(JSON.stringify(claims)).toString("base64url"), "sig"].join(".");

  it.each([
    ["an opaque CODEBUDDY_AUTH_TOKEN", "ck_opaque.token", "anonymous"],
    ["an OAuth JWT", oauthToken({ sub: "user-123" }), "user-123"],
  ])("sends a non-empty X-User-Id for %s", async (_label, token, userId) => {
    const fetch = vi.fn(async (_url: string | URL | Request, _init?: RequestInit) => catalogBody());
    vi.stubGlobal("fetch", fetch);
    await fetchLiveModels({ accessToken: token });
    expect(new Headers(fetch.mock.calls[0][1]?.headers).get("x-user-id")).toBe(userId);
  });

  it("forwards the enterprise identity the credential carries", async () => {
    // A logged-in CodeBuddy CN session sends X-Enterprise-Id on /v3/config, so the
    // catalog request must keep forwarding it.
    const fetch = vi.fn(async (_url: string | URL | Request, _init?: RequestInit) => catalogBody());
    vi.stubGlobal("fetch", fetch);
    await fetchLiveModels({
      accessToken: "ck_opaque.token",
      modelHeaders: {
        "X-User-Id": "anonymous",
        "X-Enterprise-Id": "enterprise",
        "X-Department-Info": "department",
      },
    });
    const headers = new Headers(fetch.mock.calls[0][1]?.headers);
    expect(headers.get("x-user-id")).toBe("anonymous");
    expect(headers.get("x-enterprise-id")).toBe("enterprise");
    // The CLI mirrors the enterprise id into X-Tenant-Id on /v3/config.
    expect(headers.get("x-tenant-id")).toBe("enterprise");
    expect(headers.get("x-department-info")).toBe("department");
  });

  it("sends no department header when the account has no department name", async () => {
    const fetch = vi.fn(async (_url: string | URL | Request, _init?: RequestInit) => catalogBody());
    vi.stubGlobal("fetch", fetch);
    await fetchLiveModels({
      accessToken: "ck_opaque.token",
      modelHeaders: { "X-User-Id": "anonymous", "X-Enterprise-Id": "enterprise" },
    });
    const headers = new Headers(fetch.mock.calls[0][1]?.headers);
    expect(headers.get("x-enterprise-id")).toBe("enterprise");
    expect(headers.get("x-tenant-id")).toBe("enterprise");
    expect(headers.get("x-department-info")).toBeNull();
  });

  it("sends no enterprise header when the credential has none", async () => {
    const fetch = vi.fn(async (_url: string | URL | Request, _init?: RequestInit) => catalogBody());
    vi.stubGlobal("fetch", fetch);
    await fetchLiveModels({ accessToken: "ck_opaque.token" });
    const headers = new Headers(fetch.mock.calls[0][1]?.headers);
    expect(headers.get("x-user-id")).toBe("anonymous");
    expect(headers.get("x-enterprise-id")).toBeNull();
    expect(headers.get("x-tenant-id")).toBeNull();
    // /v3/config carries X-Product but, unlike chat requests, no X-Agent-Runtime.
    expect(headers.get("x-product")).toBe("SaaS");
    expect(headers.get("x-agent-runtime")).toBeNull();
    expect(headers.get("user-agent")).toBe(USER_AGENT);
    expect(headers.get("x-product-version")).toBeNull();
  });

  it("forwards enterprise identity onto chat requests", async () => {
    const fetch = vi.fn(
      async (_url: string | URL | Request, _init?: RequestInit) =>
        new Response("data: [DONE]\n\n", {
          headers: { "content-type": "text/event-stream" },
        }),
    );
    vi.stubGlobal("fetch", fetch);
    const provider = setupPicker().pi.registerProvider.mock
      .calls[0][0] as Provider<"openai-completions">;
    await provider
      .streamSimple(
        chat,
        normalizeContext({
          messages: [{ role: "user", content: "Say OK", timestamp: 0 }],
        }),
        {
          apiKey: "ck_opaque.token",
          maxTokens: 8,
          maxRetries: 0,
          headers: {
            "X-Enterprise-Id": "enterprise",
            "X-Department-Info": "department",
          },
        },
      )
      .result();

    const headers = new Headers(fetch.mock.calls[0][1]?.headers);
    expect(headers.get("x-user-id")).toBe("anonymous");
    expect(headers.get("x-enterprise-id")).toBe("enterprise");
    expect(headers.get("x-tenant-id")).toBe("enterprise");
    expect(headers.get("x-department-info")).toBe("department");
  });

  it("omits enterprise identity from chat requests when the caller supplies none", async () => {
    const fetch = vi.fn(
      async (_url: string | URL | Request, _init?: RequestInit) =>
        new Response("data: [DONE]\n\n", {
          headers: { "content-type": "text/event-stream" },
        }),
    );
    vi.stubGlobal("fetch", fetch);
    const provider = setupPicker().pi.registerProvider.mock
      .calls[0][0] as Provider<"openai-completions">;
    await provider
      .streamSimple(
        chat,
        normalizeContext({
          messages: [{ role: "user", content: "Say OK", timestamp: 0 }],
        }),
        { apiKey: "ck_opaque.token", maxTokens: 8, maxRetries: 0 },
      )
      .result();

    const headers = new Headers(fetch.mock.calls[0][1]?.headers);
    expect(headers.get("x-user-id")).toBe("anonymous");
    expect(headers.get("x-enterprise-id")).toBeNull();
    expect(headers.get("x-tenant-id")).toBeNull();
    // Absent, not empty: the CLI only sets this header when a department name exists.
    expect(headers.get("x-department-info")).toBeNull();
  });

  it("forwards X-Agent-Purpose on chat requests", async () => {
    const fetch = vi.fn(
      async (_url: string | URL | Request, _init?: RequestInit) =>
        new Response("data: [DONE]\n\n", {
          headers: { "content-type": "text/event-stream" },
        }),
    );
    vi.stubGlobal("fetch", fetch);
    const provider = setupPicker().pi.registerProvider.mock
      .calls[0][0] as Provider<"openai-completions">;
    await provider
      .streamSimple(
        chat,
        normalizeContext({
          messages: [{ role: "user", content: "Say OK", timestamp: 0 }],
        }),
        {
          apiKey: "ck_opaque.token",
          maxTokens: 8,
          maxRetries: 0,
          headers: { "X-Agent-Purpose": "person_agent" },
        },
      )
      .result();

    const headers = new Headers(fetch.mock.calls[0][1]?.headers);
    expect(headers.get("x-agent-purpose")).toBe("person_agent");
    expect(headers.get("x-agent-intent")).toBe("craft");
  });

  it("applies the CLI's default session classification when nothing overrides it", async () => {
    const fetch = vi.fn(
      async (_url: string | URL | Request, _init?: RequestInit) =>
        new Response("data: [DONE]\n\n", {
          headers: { "content-type": "text/event-stream" },
        }),
    );
    vi.stubGlobal("fetch", fetch);
    const provider = setupPicker().pi.registerProvider.mock
      .calls[0][0] as Provider<"openai-completions">;
    await provider
      .streamSimple(
        chat,
        normalizeContext({
          messages: [{ role: "user", content: "Say OK", timestamp: 0 }],
        }),
        { apiKey: "ck_opaque.token", maxTokens: 8, maxRetries: 0 },
      )
      .result();

    const headers = new Headers(fetch.mock.calls[0][1]?.headers);
    // The CLI omits this when no purpose is active; it is never defaulted here.
    expect(headers.get("x-agent-purpose")).toBeNull();
    expect(headers.get("x-agent-type")).toBe("main");
    expect(headers.get("x-agent-runtime")).toBe("other");
    expect(headers.get("x-agent-core")).toBe("agent-cli");
    expect(headers.get("x-product")).toBeNull();
    expect(headers.get("x-requested-with")).toBeNull();
    expect(headers.get("x-product-version")).toBeNull();
    expect(headers.get("user-agent")).toBe(USER_AGENT);
  });
});

describe("CodeBuddy credits status", () => {
  function setupStatus(model: AnyModel | undefined, hasUI = true) {
    const { pi } = setupPicker();
    let activeModel = model;
    const ctx = {
      get model() {
        return activeModel;
      },
      hasUI,
      ui: { setStatus: vi.fn(), theme: { fg: vi.fn((_color, text) => `dim:${text}`) } },
    };
    const emit = (event: "session_start" | "model_select", selected = model) => {
      const handler = pi.on.mock.calls.find(([name]) => name === event)![1];
      let payload: SessionStartEvent | ModelSelectEvent;
      if (event === "session_start") {
        payload = { type: event, reason: "startup" };
      } else {
        if (!selected || selected.type === "image" || selected.type === "classifier") {
          throw new Error("model_select requires a chat model");
        }
        // Pi updates the active model before emitting model_select; ctx.model is a getter.
        activeModel = selected;
        payload = { type: event, model: selected, previousModel: undefined, source: "set" };
      }
      return handler(payload, ctx as unknown as ExtensionContext);
    };
    const provider = pi.registerProvider.mock.calls[0][0] as Provider<"openai-completions">;
    const shutdown = () => {
      const handler = pi.on.mock.calls.find(([name]) => name === "session_shutdown")![1];
      handler({ type: "session_shutdown" }, ctx as unknown as ExtensionContext);
    };
    return { ctx, emit, provider, shutdown };
  }

  async function refreshCatalog(
    provider: Provider<"openai-completions">,
    models: { id: string; name: string; credits?: string }[],
    { accepted = true } = {},
  ) {
    vi.stubGlobal(
      "fetch",
      vi.fn(
        async () =>
          new Response(JSON.stringify({ code: 0, data: { models } })),
      ),
    );
    await provider.refreshModels!({
      stored: { models: [{ ...chat, id: "stale", name: "Stale (x9.99 credits)" }], checkedAt: 0 },
      credential: { type: "api_key", key: "test-token" },
      allowNetwork: true,
      signal: new AbortController().signal,
      publish: async (publication) => {
        if (accepted) publication.update?.();
        return accepted;
      },
    });
  }

  it("publishes the live catalog even when a stored one exists", async () => {
    const { ctx, emit, provider } = setupStatus({ ...cheap, name: "Cheap" });
    await refreshCatalog(provider, [cheap]);
    emit("session_start");
    expect(ctx.ui.setStatus).toHaveBeenLastCalledWith("codebuddy-model-credits", "dim:x0.05");
  });

  it("updates credits after live publication without a model selection event", async () => {
    const { ctx, emit, provider } = setupStatus(cheap);
    emit("session_start");
    await refreshCatalog(provider, [{ id: cheap.id, name: "Cheap", credits: "x0.15 credits" }]);
    expect(ctx.model).toBe(cheap);
    expect(ctx.ui.setStatus).toHaveBeenLastCalledWith("codebuddy-model-credits", "dim:x0.15");
  });

  it("uses the published catalog on later model selection", async () => {
    const { ctx, emit, provider } = setupStatus(cheap);
    emit("session_start");
    await refreshCatalog(provider, [{ ...cheap, name: "Cheap (x0.15 credits)" }]);
    emit("model_select", cheap);
    expect(ctx.ui.setStatus).toHaveBeenLastCalledWith("codebuddy-model-credits", "dim:x0.15");
  });

  it("clears credits when the published model loses its rate or disappears", async () => {
    const { ctx, emit, provider } = setupStatus(cheap);
    emit("session_start");
    await refreshCatalog(provider, [{ ...cheap, name: "Cheap" }]);
    expect(ctx.ui.setStatus).toHaveBeenLastCalledWith("codebuddy-model-credits", undefined);
    await refreshCatalog(provider, [expensive]);
    expect(ctx.ui.setStatus).toHaveBeenLastCalledWith("codebuddy-model-credits", undefined);
  });

  it("does not apply a rejected publication", async () => {
    const { ctx, emit, provider } = setupStatus(cheap);
    emit("session_start");
    await refreshCatalog(provider, [{ ...cheap, name: "Cheap (x0.15 credits)" }], {
      accepted: false,
    });
    expect(ctx.ui.setStatus).toHaveBeenCalledExactlyOnceWith(
      "codebuddy-model-credits",
      "dim:x0.05",
    );
  });

  it("does not restore credits for another provider or update a shut down UI", async () => {
    const { ctx, emit, provider, shutdown } = setupStatus(cheap);
    emit("session_start");
    emit("model_select", { ...cheap, provider: "other" });
    await refreshCatalog(provider, [cheap]);
    expect(ctx.ui.setStatus).toHaveBeenLastCalledWith("codebuddy-model-credits", undefined);
    shutdown();
    ctx.ui.setStatus.mockClear();
    await refreshCatalog(provider, [cheap]);
    expect(ctx.ui.setStatus).not.toHaveBeenCalled();
  });

  it.each(["x0.11 credits", "x0.00 credits", "x1.62"])(
    "shows only the multiplier on session start: %s",
    (credits) => {
      const { ctx, emit } = setupStatus({ ...chat, name: `Model (${credits})` });
      emit("session_start");
      expect(ctx.ui.setStatus).toHaveBeenCalledExactlyOnceWith(
        "codebuddy-model-credits",
        `dim:${credits.split(" ")[0]}`,
      );
    },
  );

  it("updates from the selected model and clears stale credits", () => {
    const { ctx, emit } = setupStatus(cheap);
    emit("session_start");
    emit("model_select", expensive);
    expect(ctx.ui.setStatus).toHaveBeenLastCalledWith("codebuddy-model-credits", "dim:x10");
    emit("model_select", { ...cheap, provider: "other" });
    expect(ctx.ui.setStatus).toHaveBeenLastCalledWith("codebuddy-model-credits", undefined);
    emit("model_select", { ...cheap, name: "Unknown" });
    expect(ctx.ui.setStatus).toHaveBeenLastCalledWith("codebuddy-model-credits", undefined);
  });

  it("clears the status when no model is selected", () => {
    const { ctx, emit } = setupStatus(undefined);
    emit("session_start");
    expect(ctx.ui.setStatus).toHaveBeenCalledExactlyOnceWith("codebuddy-model-credits", undefined);
  });

  it("does not access status UI in non-interactive mode", () => {
    const { ctx, emit } = setupStatus(cheap, false);
    emit("session_start");
    emit("model_select", expensive);
    expect(ctx.ui.setStatus).not.toHaveBeenCalled();
  });
});

describe("/codebuddy-models picker", () => {
  it("shows models by credits and switches to the selected model", async () => {
    const { pi, ctx, run } = setupPicker({ selection: "cheap      x0.05 credits" });
    await run();
    expect(ctx.ui.select).toHaveBeenCalledWith("Select CodeBuddy model (lowest credits first)", [
      "cheap      x0.05 credits",
      "expensive  x10 credits",
    ]);
    expect(pi.setModel).toHaveBeenCalledWith(cheap);
    expect(ctx.ui.notify).toHaveBeenCalledWith("Switched to codebuddy/cheap", "info");
  });

  it("leaves the active model unchanged on cancellation", async () => {
    const { pi, ctx, run } = setupPicker();
    await run();
    expect(pi.setModel).not.toHaveBeenCalled();
    expect(ctx.ui.notify).not.toHaveBeenCalled();
  });

  it.each([{ hasUI: false }, { models: [] }])(
    "does not open a picker when unavailable: %j",
    async (options) => {
      const { pi, ctx, run } = setupPicker(options);
      await run();
      expect(ctx.ui.select).not.toHaveBeenCalled();
      expect(pi.setModel).not.toHaveBeenCalled();
      if (options.hasUI === false) {
        expect(ctx.ui.notify).not.toHaveBeenCalled();
      } else {
        expect(ctx.ui.notify).toHaveBeenCalledWith("No CodeBuddy models available.", "warning");
      }
    },
  );

  it("reports missing credentials without announcing a successful switch", async () => {
    const { ctx, run } = setupPicker({
      selection: "cheap      x0.05 credits",
      authenticated: false,
    });
    await run();
    expect(ctx.ui.notify).toHaveBeenCalledExactlyOnceWith(
      "CodeBuddy credentials unavailable. Please run /login codebuddy first.",
      "error",
    );
  });
});
