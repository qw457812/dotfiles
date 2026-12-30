import type { ExtensionAPI, ExtensionCommandContext } from "@oh-my-pi/pi-coding-agent";
import { expect, spyOn, test } from "bun:test";
import commandCodeGo from "../extensions/commandcode-go.js";

const origin = "https://api.commandcode.ai";
const legacy = `${origin}/alpha/generate?tag=keep`;
const chatUrl = `${origin}/provider/v1/chat/completions`;
const modelsUrl = `${origin}/provider/v1/models`;
const clientModelsUrl = `${modelsUrl}?view=client`;

type CommandHandler = (args: string, ctx: ExtensionCommandContext) => Promise<void>;

async function withAdapter(
	run: (harness: {
		calls: Request[];
		wrapped: typeof fetch;
		commands: Map<string, CommandHandler>;
		switched: Array<{ provider: string; id: string }>;
	}) => Promise<void>,
	handler: (request: Request, init?: RequestInit) => Promise<Response> = async () => new Response("ok"),
) {
	const originalFetch = globalThis.fetch;
	const originalVersion = process.env.COMMANDCODE_CLI_VERSION;
	const originalBase = process.env.COMMANDCODE_API_BASE;
	const calls: Request[] = [];
	const commands = new Map<string, CommandHandler>();
	const switched: Array<{ provider: string; id: string }> = [];
	globalThis.fetch = Object.assign(
		async (input: string | URL | Request, init?: RequestInit) => {
			const request = input instanceof Request ? new Request(input, init) : new Request(input.toString(), init);
			calls.push(request);
			return handler(request, init);
		},
		{ preconnect: originalFetch.preconnect },
	);
	delete process.env.COMMANDCODE_CLI_VERSION;
	delete process.env.COMMANDCODE_API_BASE;
	try {
		commandCodeGo({
			registerMessageRenderer: () => {},
			registerCommand: (name: string, options: { handler: CommandHandler }) => {
				commands.set(name, options.handler);
			},
			setModel: async (model: { provider: string; id: string }) => {
				switched.push(model);
				return true;
			},
		} as unknown as ExtensionAPI);
		await run({ calls, wrapped: globalThis.fetch, commands, switched });
	} finally {
		globalThis.fetch = originalFetch;
		if (originalVersion === undefined) delete process.env.COMMANDCODE_CLI_VERSION;
		else process.env.COMMANDCODE_CLI_VERSION = originalVersion;
		if (originalBase === undefined) delete process.env.COMMANDCODE_API_BASE;
		else process.env.COMMANDCODE_API_BASE = originalBase;
	}
}

function makeCtx(overrides?: {
	hasUI?: boolean;
	select?: (title: string, options: string[]) => Promise<string | undefined>;
	models?: Array<{ provider: string; id: string; name: string; compatConfig?: Record<string, unknown> | null }>;
}) {
	const notifications: Array<{ message: string; type?: string }> = [];
	const selections: Array<{ title: string; options: string[] }> = [];
	const ctx = {
		hasUI: overrides?.hasUI ?? true,
		ui: {
			notify: (message: string, type?: string) => {
				notifications.push({ message, type });
			},
			select: async (title: string, options: string[]) => {
				selections.push({ title, options });
				return overrides?.select?.(title, options);
			},
		},
		models: {
			list: () => overrides?.models ?? [],
		},
	} as unknown as ExtensionCommandContext;
	return { ctx, notifications, selections };
}

test("migrates the Go fallback without losing its query, body, credentials, or cancellation", async () => {
	await withAdapter(async ({ calls }) => {
		const controller = new AbortController();
		await fetch(legacy, {
			method: "POST",
			headers: { Authorization: "Bearer test", "X-Command-Code-Version": "1.88.3" },
			body: '{"model":"go"}',
			signal: controller.signal,
		});
		const request = calls[0]!;
		expect(request.url).toBe(`${origin}/v1/generate?tag=keep`);
		expect(request.headers.get("authorization")).toBe("Bearer test");
		expect(request.headers.get("x-command-code-version")).toBe("1.96.2");
		expect(await request.text()).toBe('{"model":"go"}');
		controller.abort();
		expect(request.signal.aborted).toBe(true);
	});
});

test("uses valid version overrides, respects RequestInit header precedence, and preserves URL inputs", async () => {
	await withAdapter(async ({ calls }) => {
		process.env.COMMANDCODE_CLI_VERSION = " 1.100.3 ";
		await fetch(new Request(legacy, { method: "POST", body: "request body", headers: { "x-old": "old" } }), {
			headers: { "x-new": "new" },
		});
		const request = calls[0]!;
		expect(request.url).toBe(`${origin}/v1/generate?tag=keep`);
		expect(request.headers.get("x-command-code-version")).toBe("1.100.3");
		expect(request.headers.get("x-old")).toBeNull();
		expect(request.headers.get("x-new")).toBe("new");
		expect(await request.text()).toBe("request body");

		process.env.COMMANDCODE_CLI_VERSION = "invalid";
		const input = new URL(legacy);
		await fetch(input, { method: "POST" });
		expect(calls[1]?.headers.get("x-command-code-version")).toBe("1.96.2");
		expect(input.href).toBe(legacy);
	});
});

test("immediately short-circuits Provider API inference POSTs without network I/O", async () => {
	await withAdapter(
		async ({ calls }) => {
			for (const path of ["chat/completions", "responses", "messages"]) {
				const response = await fetch(`${origin}/provider/v1/${path}`, { method: "POST", body: '{"model":"x"}' });
				expect(response.status).toBe(403);
				expect(await response.json()).toMatchObject({ error: { code: "upgrade_required" } });
			}
			expect(calls).toHaveLength(0);
		},
		async () => {
			throw new Error("unexpected upstream call");
		},
	);
});

test("filters /provider/v1/models to visible Go models and fails open with a warning on ?view=client HTTP or network errors", async () => {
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
	let clientResponse: () => Promise<Response> = async () =>
		Response.json({
			data: [
				{ id: goRow.id, name: goRow.name, category: "opensource", minimumPlan: "individual-go" },
				{ id: proRow.id, name: proRow.name, category: "premium", minimumPlan: "individual-provider" },
				{
					id: hiddenRow.id,
					name: hiddenRow.name,
					category: "opensource",
					minimumPlan: "individual-go",
					hidden: true,
				},
			],
		});
	const warn = spyOn(console, "warn").mockImplementation(() => {});
	try {
		await withAdapter(
			async ({ calls }) => {
				const filtered = await fetch(modelsUrl);
				expect(filtered.headers.get("content-length")).toBeNull();
				expect(filtered.headers.get("content-encoding")).toBeNull();
				expect(await filtered.json()).toEqual({ object: "list", data: [goRow] });

				clientResponse = async () => new Response("down", { status: 503 });
				const fallback = await fetch(modelsUrl);
				expect(await fallback.json()).toEqual({ object: "list", data: [goRow, proRow, hiddenRow] });
				expect(warn.mock.calls.at(-1)?.[0]).toContain("HTTP 503");

				clientResponse = async () => {
					throw new Error("socket closed");
				};
				const networkFallback = await fetch(modelsUrl);
				expect(await networkFallback.json()).toEqual({ object: "list", data: [goRow, proRow, hiddenRow] });
				expect(warn.mock.calls.at(-1)?.[0]).toContain("socket closed");
				expect(calls.map(request => request.url)).toEqual([
					modelsUrl,
					clientModelsUrl,
					modelsUrl,
					clientModelsUrl,
					modelsUrl,
					clientModelsUrl,
				]);
			},
			async request => {
				if (request.url === clientModelsUrl) return clientResponse();
				return Response.json(
					{ object: "list", data: [goRow, proRow, hiddenRow] },
					{ headers: { "content-length": "999", "content-encoding": "gzip" } },
				);
			},
		);
	} finally {
		warn.mockRestore();
	}
});

test("throws on malformed catalogs or empty Go intersections instead of silently returning unfiltered models", async () => {
	let listResponse: () => Promise<Response> = async () =>
		Response.json({ object: "list", data: [{ id: "a", name: "A", context_length: 1000 }] });
	let clientResponse: () => Promise<Response> = async () => new Response("not json");
	await withAdapter(
		async () => {
			await expect(fetch(modelsUrl)).rejects.toThrow("Failed to read Command Code ?view=client");

			clientResponse = async () => Response.json({ items: [] });
			await expect(fetch(modelsUrl)).rejects.toThrow(
				"Expected Command Code ?view=client response data to be an array",
			);

			clientResponse = async () =>
				Response.json({
					data: [{ id: "a", category: "renamed", minimumPlan: "individual-go" }],
				});
			await expect(fetch(modelsUrl)).rejects.toThrow("Command Code ?view=client returned no visible Go models");

			clientResponse = async () =>
				Response.json({
					data: [{ id: "other", category: "opensource", minimumPlan: "individual-go" }],
				});
			await expect(fetch(modelsUrl)).rejects.toThrow(
				"Command Code /provider/v1/models matched no visible Go models from ?view=client",
			);

			listResponse = async () => Response.json({ object: "error", data: [] });
			await expect(fetch(modelsUrl)).rejects.toThrow("Unexpected Command Code /provider/v1/models response shape");
		},
		async request => {
			if (request.url === clientModelsUrl) return clientResponse();
			return listResponse();
		},
	);
});

test("leaves other origins, methods, paths, and ?view=client alone, wraps only once, and re-registers the command", async () => {
	await withAdapter(async ({ calls, wrapped }) => {
		const registered: string[] = [];
		const renderers: string[] = [];
		commandCodeGo({
			registerMessageRenderer: (customType: string) => {
				renderers.push(customType);
			},
			registerCommand: (name: string) => {
				registered.push(name);
			},
		} as unknown as ExtensionAPI);
		expect(globalThis.fetch).toBe(wrapped);
		expect(registered).toEqual(["commandcode-go-models"]);
		expect(renderers).toEqual(["commandcode-go.eager"]);
		const inputs = [
			[clientModelsUrl, "GET"],
			[chatUrl, "GET"],
			[`${origin}/v1/generate`, "POST"],
			[legacy, "GET"],
			["https://example.com/alpha/generate", "POST"],
			["https://api.commandcode.ai:8443/alpha/generate", "POST"],
		] as const;
		for (const [url, method] of inputs) await fetch(url, { method });
		expect(
			calls.map(request => [request.url, request.method, request.headers.get("x-command-code-version")]),
		).toEqual(inputs.map(([url, method]) => [url, method, null]));
	});
});

test("lists and switches local Command Code Go models via /commandcode-go-models without network I/O", async () => {
	await withAdapter(
		async ({ calls, commands, switched }) => {
			const handler = commands.get("commandcode-go-models")!;
			const empty = makeCtx();
			await handler("", empty.ctx);
			expect(empty.notifications).toEqual([
				{
					message: "No Command Code Go models are registered. Try /commandcode-refresh.",
					type: "warning",
				},
			]);

			const ember = {
				provider: "commandcode",
				id: "meta/muse-ember-1.1",
				name: "Muse Ember 1.1 (CC)",
				compatConfig: { commandCodeWire: "openai-responses" },
			};
			const ergo = {
				provider: "commandcode",
				id: "amazon/ergo-1.0",
				name: "Ergo 1.0 (CC)",
				compatConfig: { commandCodeWire: "openai-responses" },
			};
			const builtInPro = {
				provider: "commandcode",
				id: "claude-opus-5-5",
				name: "Claude Opus 5.5",
				compatConfig: null,
			};
			const otherProvider = {
				provider: "openai",
				id: "gpt-6",
				name: "GPT-6",
				compatConfig: { commandCodeWire: "openai-responses" },
			};

			const headless = makeCtx({ hasUI: false, models: [ember, builtInPro, otherProvider, ergo] });
			await handler("", headless.ctx);
			expect(headless.notifications).toEqual([
				{
					message:
						"Command Code Go (2/2)\namazon/ergo-1.0 — Ergo 1.0 (CC)\nmeta/muse-ember-1.1 — Muse Ember 1.1 (CC)",
					type: "info",
				},
			]);

			const interactive = makeCtx({
				models: [ember, builtInPro, otherProvider, ergo],
				select: async (_title, options) => options[0],
			});
			await handler("ember", interactive.ctx);
			expect(interactive.selections).toEqual([
				{ title: "Command Code Go (1/2)", options: ["meta/muse-ember-1.1 — Muse Ember 1.1 (CC)"] },
			]);
			expect(switched).toEqual([ember]);
			expect(interactive.notifications.at(-1)).toEqual({
				message: "Switched to commandcode/meta/muse-ember-1.1",
				type: "info",
			});
			expect(calls).toHaveLength(0);
		},
		async () => {
			throw new Error("unexpected network call");
		},
	);
});
