/**
 * Pair with `omp plugin install 'github:patlux/pi-commandcode-provider#0137ace'`.
 * Go-only adapter:
 * - rewrites `/alpha/generate` to `/v1/generate` with a current CLI version
 * - short-circuits `/provider/v1` inference POSTs with `403 upgrade_required`
 * - filters `/provider/v1/models` to visible Go models from `?view=client`
 * - registers `/commandcode-go-models` to browse and switch Go models
 */

import type { ExtensionAPI } from "@oh-my-pi/pi-coding-agent";

const WRAPPED = Symbol.for("omp.commandcode-go.fetch");
const DEFAULT_ORIGIN = "https://api.commandcode.ai";
const DEFAULT_CLI_VERSION = "1.96.2";
const LEGACY_GENERATE_PATH = "/alpha/generate";
const GENERATE_PATH = "/v1/generate";
const MODELS_PATH = "/provider/v1/models";
const INFERENCE_PATH = /^\/provider\/v1\/(?:chat\/completions|responses|messages)$/;
const MODELS_LOOKUP_TIMEOUT_MS = 5_000;
const TOKEN_MIX = {
	cacheRead: 0.899,
	cacheWrite: 0.025,
	input: 0.07,
	output: 0.006,
};

function weightedCost(cost: { input: number; output: number; cacheRead: number; cacheWrite: number }): number {
	// patlux stores unpriced cacheWrite as 0; match pareto-frontier's input-rate fallback.
	const cacheWrite = cost.cacheWrite || cost.input;
	return (
		TOKEN_MIX.cacheRead * cost.cacheRead +
		TOKEN_MIX.cacheWrite * cacheWrite +
		TOKEN_MIX.input * cost.input +
		TOKEN_MIX.output * cost.output
	);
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

function extractGoModelIds(body: unknown): Set<string> {
	if (!body || typeof body !== "object") {
		throw new Error("Expected Command Code ?view=client response to be an object");
	}
	const { data } = body as { data?: unknown };
	if (!Array.isArray(data)) {
		throw new Error("Expected Command Code ?view=client response data to be an array");
	}
	const ids = new Set<string>();
	for (const row of data) {
		if (!row || typeof row !== "object") continue;
		const { id, category, minimumPlan, hidden } = row as {
			id?: unknown;
			category?: unknown;
			minimumPlan?: unknown;
			hidden?: unknown;
		};
		if (typeof id === "string" && category === "opensource" && minimumPlan === "individual-go" && !hidden) {
			ids.add(id);
		}
	}
	return ids;
}

// Omp merges built-in non-Go commandcode models (compatConfig without commandCodeWire) into ctx.models.list().
function hasCommandCodeWire(model: { compatConfig?: unknown }): boolean {
	return Boolean(
		model.compatConfig &&
		typeof model.compatConfig === "object" &&
		"commandCodeWire" in model.compatConfig &&
		model.compatConfig.commandCodeWire,
	);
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
		const callerSignal = init?.signal ?? request?.signal;
		const clientUrl = new URL(url.href);
		clientUrl.searchParams.set("view", "client");
		const timeout = AbortSignal.timeout(MODELS_LOOKUP_TIMEOUT_MS);
		const [listResult, clientResult] = await Promise.allSettled([
			fetchImpl(input, init),
			fetchImpl(clientUrl.href, {
				headers: { accept: "application/json" },
				signal: callerSignal ? AbortSignal.any([callerSignal, timeout]) : timeout,
			}),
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
				clientResult.status === "rejected" ? String(clientResult.reason) : `HTTP ${clientResult.value.status}`;
			if (clientResult.status === "fulfilled") void clientResult.value.body?.cancel();
			// Network/HTTP failures of ?view=client remain fail-open so catalog loading stays usable.
			console.warn(`[commandcode-go] ?view=client failed (${reason}); returning unfiltered /provider/v1/models`);
			return listResponse;
		}

		let goIds: Set<string>;
		try {
			goIds = extractGoModelIds(await clientResult.value.json());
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
			row => row && typeof row === "object" && typeof row.id === "string" && goIds.has(row.id),
		);
		if (filtered.length === 0) {
			throw new Error("Command Code /provider/v1/models matched no visible Go models from ?view=client");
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

	// Omp supplies a per-request fetch to the plugin, including on its generate fallback.
	const wrap: typeof fetch = Object.assign(
		async (input: string | URL | Request, init?: RequestInit) => {
			const request = input instanceof Request ? input : undefined;
			const url = URL.parse(input instanceof Request ? input.url : input instanceof URL ? input.href : input);
			if (url?.origin !== providerOrigin()) return fetchImpl(input, init);

			const method = (init?.method ?? request?.method ?? "GET").toUpperCase();

			if (method === "POST" && url.pathname === LEGACY_GENERATE_PATH) {
				url.pathname = GENERATE_PATH;
				const headers = new Headers(init?.headers ?? request?.headers);
				headers.set("x-command-code-version", resolveVersion());
				const target = request ? new Request(url.href, request) : input instanceof URL ? url : url.href;
				return fetchImpl(target, { ...init, headers });
			}

			if (method === "POST" && INFERENCE_PATH.test(url.pathname)) {
				return syntheticUpgradeRequired();
			}

			if (method === "GET" && url.pathname === MODELS_PATH && !url.searchParams.has("view")) {
				return filterModels(input, init, url);
			}

			return fetchImpl(input, init);
		},
		{ preconnect: fetchImpl.preconnect },
	);
	Object.defineProperty(wrap, WRAPPED, { value: true });
	globalThis.fetch = wrap;
}

export default function commandCodeGo(omp: ExtensionAPI): void {
	// Opt out of Omp's startup-deferral queue so globalThis.fetch is wrapped before
	// pi-commandcode-provider runs its eager catalog refresh:
	// https://github.com/can1357/oh-my-pi/blob/b07ddb6ca52430f54152e66b4212a3b8d524171b/packages/coding-agent/src/extensibility/extensions/startup-deferral.ts#L76-L88
	omp.registerMessageRenderer("commandcode-go.eager", () => undefined);
	installFetchAdapter();

	// Omp skips #applyModelOverrides when registerProvider() updates a materialized snapshot:
	// https://github.com/can1357/oh-my-pi/blob/b07ddb6ca52430f54152e66b4212a3b8d524171b/packages/coding-agent/src/config/model-registry.ts#L6322-L6340
	let unsubscribeOverrides: (() => void) | undefined;
	omp.on("session_start", (_event, ctx) => {
		unsubscribeOverrides?.();
		const hasCommandCodeRegistration = (changes: readonly { kind: string; name?: string }[]) =>
			changes.some(change => change.kind === "register" && change.name === "commandcode");
		const subscription = ctx.modelRegistry.subscribeMirror(batch => {
			if (hasCommandCodeRegistration(batch.changes)) void ctx.modelRegistry.reapplyModelPolicies();
		});
		unsubscribeOverrides = subscription.unsubscribe;
		if (hasCommandCodeRegistration(subscription.snapshot.changes)) {
			void ctx.modelRegistry.reapplyModelPolicies();
		}
	});
	omp.on("session_shutdown", () => {
		unsubscribeOverrides?.();
		unsubscribeOverrides = undefined;
	});

	omp.registerCommand("commandcode-go-models", {
		description: "List or select Command Code Go models (optional filter)",
		handler: async (args, ctx) => {
			const query = args.trim().toLowerCase();
			const catalog = ctx.models
				.list()
				.filter(model => model.provider === "commandcode" && hasCommandCodeWire(model))
				.map(model => ({ model, cost: weightedCost(model.cost) }))
				.sort((a, b) => a.cost - b.cost || a.model.id.localeCompare(b.model.id));
			if (!catalog.length) {
				ctx.ui.notify("No Command Code Go models are registered. Try /commandcode-refresh.", "warning");
				return;
			}

			const entries = query
				? catalog.filter(
						({ model }) => model.id.toLowerCase().includes(query) || model.name.toLowerCase().includes(query),
					)
				: catalog;
			if (!entries.length) {
				ctx.ui.notify("No matching Command Code Go models.", "info");
				return;
			}

			const idWidth = Math.max(...entries.map(({ model }) => model.id.length));
			const choices = entries.map(({ model, cost }) => ({
				model,
				label: `${model.id.padEnd(idWidth)} $${cost.toFixed(4)}`,
			}));
			const title = `Command Code Go (${choices.length}/${catalog.length})`;
			if (!ctx.hasUI) {
				ctx.ui.notify([title, ...choices.map(choice => choice.label)].join("\n"), "info");
				return;
			}

			const selected = await ctx.ui.select(
				title,
				choices.map(choice => choice.label),
			);
			const choice = choices.find(item => item.label === selected);
			if (!choice) return;

			if (await omp.setModel(choice.model)) {
				ctx.ui.notify(`Switched to commandcode/${choice.model.id}`, "info");
			} else {
				ctx.ui.notify("Command Code credentials are unavailable. Run /login commandcode.", "error");
			}
		},
	});
}
