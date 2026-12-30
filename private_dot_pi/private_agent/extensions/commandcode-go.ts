/**
 * Pair with `git:github.com/patlux/pi-commandcode-provider@0137ace`.
 * Go-only adapter:
 * - rewrites `/alpha/generate` to `/v1/generate` with a current CLI version
 * - short-circuits `/provider/v1` inference POSTs with `403 upgrade_required`
 * - filters `/provider/v1/models` to visible Go models from `?view=client`
 * - registers `/commandcode-go-models` to browse and switch Go models
 */

import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";

const WRAPPED = Symbol.for("pi.commandcode-go.fetch");
const DEFAULT_ORIGIN = "https://api.commandcode.ai";
const DEFAULT_CLI_VERSION = "1.96.2";
const LEGACY_GENERATE_PATH = "/alpha/generate";
const GENERATE_PATH = "/v1/generate";
const MODELS_PATH = "/provider/v1/models";
const INFERENCE_PATH = /^\/provider\/v1\/(?:chat\/completions|responses|messages)$/;
const MODELS_LOOKUP_TIMEOUT_MS = 5_000;

interface GoModel {
  id: string;
  name: string;
}

function providerOrigin(): string {
  const base = process.env.COMMANDCODE_API_BASE?.trim();
  return (base && URL.parse(base)?.origin) || DEFAULT_ORIGIN;
}

function resolveVersion(): string {
  const version = process.env.COMMANDCODE_CLI_VERSION?.trim();
  return version && /^\d+\.\d+\.\d+$/.test(version) ? version : DEFAULT_CLI_VERSION;
}

function syntheticUpgradeRequired(): Response {
  return new Response(
    JSON.stringify({
      error: {
        code: "upgrade_required",
        message: "Go plan key; routing directly to /v1/generate",
      },
    }),
    { status: 403, statusText: "Forbidden", headers: { "content-type": "application/json" } },
  );
}

function fetchClientModels(
  fetchImpl: typeof fetch,
  baseUrl: URL,
  signal?: AbortSignal | null,
): Promise<Response> {
  const clientUrl = new URL(baseUrl.href);
  clientUrl.searchParams.set("view", "client");
  const timeout = AbortSignal.timeout(MODELS_LOOKUP_TIMEOUT_MS);
  return fetchImpl(clientUrl.href, {
    headers: { accept: "application/json" },
    signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
  });
}

function extractGoModels(body: unknown): GoModel[] {
  if (!body || typeof body !== "object") {
    throw new Error("Expected Command Code ?view=client response to be an object");
  }
  const { data } = body as { data?: unknown };
  if (!Array.isArray(data)) {
    throw new Error("Expected Command Code ?view=client response data to be an array");
  }
  const models = new Map<string, GoModel>();
  for (const row of data) {
    if (!row || typeof row !== "object") continue;
    const { id, name, category, minimumPlan, hidden } = row as {
      id?: unknown;
      name?: unknown;
      category?: unknown;
      minimumPlan?: unknown;
      hidden?: unknown;
    };
    if (
      typeof id === "string" &&
      category === "opensource" &&
      minimumPlan === "individual-go" &&
      !hidden &&
      !models.has(id)
    ) {
      models.set(id, { id, name: typeof name === "string" && name.trim() ? name : id });
    }
  }
  return [...models.values()].sort((a, b) => a.id.localeCompare(b.id));
}

async function fetchGoModels(): Promise<GoModel[]> {
  const response = await fetchClientModels(
    globalThis.fetch,
    new URL(MODELS_PATH, providerOrigin()),
  );
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  return extractGoModels(await response.json());
}

function installFetchAdapter(): void {
  const fetchImpl = globalThis.fetch;
  if (WRAPPED in fetchImpl) return;

  const filterModels = async (
    input: string | URL | Request,
    init: RequestInit | undefined,
    url: URL,
  ): Promise<Response> => {
    const request = input instanceof Request ? input : undefined;
    const [listResult, clientResult] = await Promise.allSettled([
      fetchImpl(input, init),
      fetchClientModels(fetchImpl, url, init?.signal ?? request?.signal),
    ]);
    if (listResult.status === "rejected") {
      if (clientResult.status === "fulfilled") void clientResult.value.body?.cancel();
      throw listResult.reason;
    }
    const listResponse = listResult.value;
    if (!listResponse.ok) {
      if (clientResult.status === "fulfilled") void clientResult.value.body?.cancel();
      return listResponse;
    }
    if (clientResult.status === "rejected" || !clientResult.value.ok) {
      const reason =
        clientResult.status === "rejected"
          ? String(clientResult.reason)
          : `HTTP ${clientResult.value.status}`;
      if (clientResult.status === "fulfilled") void clientResult.value.body?.cancel();
      // Network/HTTP failures of ?view=client remain fail-open so catalog loading stays usable.
      console.warn(
        `[commandcode-go] ?view=client failed (${reason}); returning unfiltered /provider/v1/models`,
      );
      return listResponse;
    }

    let goIds: Set<string>;
    try {
      goIds = new Set(extractGoModels(await clientResult.value.json()).map((m) => m.id));
    } catch (error) {
      // Cancel the unused list body before rethrowing parse/schema errors with endpoint context.
      void listResponse.body?.cancel();
      const message = error instanceof Error ? error.message : String(error);
      throw new Error(`Failed to read Command Code ?view=client response: ${message}`, {
        cause: error,
      });
    }
    if (goIds.size === 0) {
      void listResponse.body?.cancel();
      throw new Error("Command Code ?view=client returned no visible Go models");
    }
    const listBody: unknown = await listResponse.json();
    if (!listBody || typeof listBody !== "object") {
      throw new Error("Expected Command Code /provider/v1/models response to be an object");
    }
    const { object, data } = listBody as { object?: unknown; data?: unknown };
    if (object !== "list" || !Array.isArray(data)) {
      throw new Error("Unexpected Command Code /provider/v1/models response shape");
    }
    const filtered = data.filter(
      (row) => row && typeof row === "object" && typeof row.id === "string" && goIds.has(row.id),
    );
    if (filtered.length === 0) {
      throw new Error(
        "Command Code /provider/v1/models matched no visible Go models from ?view=client",
      );
    }

    const headers = new Headers(listResponse.headers);
    headers.delete("content-length");
    headers.delete("content-encoding");
    headers.set("content-type", "application/json");
    return new Response(JSON.stringify({ ...listBody, data: filtered }), {
      status: listResponse.status,
      statusText: listResponse.statusText,
      headers,
    });
  };

  const wrap: typeof fetch = async (input, init) => {
    const request = input instanceof Request ? input : undefined;
    const url = URL.parse(
      input instanceof Request ? input.url : input instanceof URL ? input.href : input,
    );
    if (url?.origin !== providerOrigin()) return fetchImpl(input, init);
    const method = (init?.method ?? request?.method ?? "GET").toUpperCase();

    if (method === "POST" && url.pathname === LEGACY_GENERATE_PATH) {
      url.pathname = GENERATE_PATH;
      const headers = new Headers(init?.headers ?? request?.headers);
      headers.set("x-command-code-version", resolveVersion());
      const target = request
        ? new Request(url.href, request)
        : input instanceof URL
          ? url
          : url.href;
      return fetchImpl(target, { ...init, headers });
    }

    if (method === "POST" && INFERENCE_PATH.test(url.pathname)) {
      return syntheticUpgradeRequired();
    }

    if (method === "GET" && url.pathname === MODELS_PATH && !url.searchParams.has("view")) {
      return filterModels(input, init, url);
    }

    return fetchImpl(input, init);
  };

  Object.defineProperty(wrap, WRAPPED, { value: true });
  globalThis.fetch = wrap;
}

export default function commandCodeGo(pi: ExtensionAPI): void {
  installFetchAdapter();

  pi.registerCommand("commandcode-go-models", {
    description: "List or select Command Code Go models (optional filter)",
    handler: async (args, ctx) => {
      const query = args.trim().toLowerCase();
      let catalog: GoModel[];
      try {
        catalog = await fetchGoModels();
      } catch (error) {
        ctx.ui.notify(`Unable to load Command Code Go models: ${String(error)}`, "warning");
        return;
      }

      const models = query
        ? catalog.filter(
            ({ id, name }) =>
              id.toLowerCase().includes(query) || name.toLowerCase().includes(query),
          )
        : catalog;
      if (!models.length) {
        ctx.ui.notify("No matching Command Code Go models.", "info");
        return;
      }

      const title = `Command Code Go (${models.length}/${catalog.length})`;
      if (!ctx.hasUI) {
        ctx.ui.notify(
          [title, ...models.map(({ id, name }) => `${id} — ${name}`)].join("\n"),
          "info",
        );
        return;
      }

      const choices = models.map((model) => ({ model, label: `${model.id} — ${model.name}` }));
      const selected = await ctx.ui.select(
        title,
        choices.map((choice) => choice.label),
      );
      const choice = choices.find((item) => item.label === selected);
      if (!choice) return;

      const registered = ctx.modelRegistry.find("commandcode", choice.model.id);
      if (!registered) {
        ctx.ui.notify(
          `Model commandcode/${choice.model.id} is not registered. Try /commandcode-refresh.`,
          "warning",
        );
        return;
      }
      if (await pi.setModel(registered)) {
        ctx.ui.notify(`Switched to commandcode/${choice.model.id}`, "info");
      } else {
        ctx.ui.notify("Command Code credentials are unavailable. Run /login commandcode.", "error");
      }
    },
  });
}
