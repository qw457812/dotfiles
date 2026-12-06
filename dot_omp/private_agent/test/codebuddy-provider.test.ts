import { afterEach, beforeEach, expect, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { streamSimple } from "@oh-my-pi/pi-ai";
import type {
	ExtensionAPI,
	ExtensionCommandContext,
	ExtensionContext,
	SessionCompactEvent,
} from "@oh-my-pi/pi-coding-agent";
import { ModelRegistry } from "@oh-my-pi/pi-coding-agent/config/model-registry";
import { AuthStorage } from "@oh-my-pi/pi-coding-agent/session/auth-storage";
import codebuddy from "../extensions/codebuddy-provider/index.js";
import { KEY_PREFIX, encodeAuth, refresh } from "../extensions/codebuddy-provider/auth.js";
import { startCodeBuddyStatus } from "../extensions/codebuddy-provider/status.js";

const PROVIDER = "codebuddy";
const TOKEN_ENV = "CODEBUDDY_AUTH_TOKEN";
const SOURCE = "ext://codebuddy-test";
const ENDPOINT = "https://copilot.tencent.com";
const originalFetch = globalThis.fetch;
const MODEL = { id: "fixture-chat", name: "Fixture Chat", supportsReasoning: true };
const json = (data: unknown, code = 0) => Response.json({ code, data });
function credentials(expires: number) {
	const credential = {
		type: "oauth" as const,
		access: "old-access",
		refresh: "old-refresh",
		expires,
		userId: "account-1",
		orgId: "enterprise-1",
		department: "engineering",
		domain: "fixture.codebuddy.cn",
	};
	return { ...credential, access: encodeAuth(credential) };
}

let registry: ModelRegistry;
let auth: AuthStorage;
let dir: string;
let savedEnv: string | undefined;
let compact: ((event: SessionCompactEvent, ctx: ExtensionContext) => unknown) | undefined;
let modelPicker: Parameters<ExtensionAPI["registerCommand"]>[1]["handler"] | undefined;
let respond: (request: Request, url: URL) => Response;
let requests: Request[];

function mockFetch(...[input, init]: Parameters<typeof fetch>) {
	const request = input instanceof Request ? new Request(input, init) : new Request(String(input), init);
	requests.push(request);
	return Promise.resolve(respond(request, new URL(request.url)));
}

function backend(route: typeof respond): void {
	respond = route;
}

function register(): void {
	const api = {
		registerProvider: (...[id, config]: Parameters<ExtensionAPI["registerProvider"]>) =>
			registry.registerProvider(id, config, SOURCE),
		registerCommand(...[name, config]: Parameters<ExtensionAPI["registerCommand"]>) {
			if (name === "codebuddy-models") modelPicker = config.handler;
		},
		on(event: string, handler: typeof compact) {
			if (event === "session_compact") compact = handler;
		},
	};
	codebuddy(api as unknown as ExtensionAPI);
}

beforeEach(async () => {
	savedEnv = process.env[TOKEN_ENV];
	delete process.env[TOKEN_ENV];
	requests = [];
	compact = undefined;
	modelPicker = undefined;
	globalThis.fetch = Object.assign(mockFetch, { preconnect() {} });
	backend(() => Response.json({ message: "Unexpected outbound request" }, { status: 400 }));
	dir = await mkdtemp(join(tmpdir(), "omp-codebuddy-test-"));
	auth = await AuthStorage.create(":memory:", { usageFetch: globalThis.fetch });
	registry = new ModelRegistry(auth, join(dir, "models.yml"), { fetch: globalThis.fetch });
});

afterEach(async () => {
	globalThis.fetch = originalFetch;
	if (savedEnv === undefined) delete process.env[TOKEN_ENV];
	else process.env[TOKEN_ENV] = savedEnv;
	registry.unregisterProvider(PROVIDER);
	auth.close();
	await rm(dir, { recursive: true, force: true });
});

test("without credentials, CodeBuddy models are unavailable and discovery sends no request", async () => {
	register();
	await registry.refreshProvider(PROVIDER, "online");

	expect(await registry.getApiKeyForProvider(PROVIDER)).toBeUndefined();
	expect(registry.getAvailable().some(model => model.provider === PROVIDER)).toBe(false);
	expect(requests).toEqual([]);
});

test("the environment token enables discovery but does not override a stored OAuth login", async () => {
	process.env[TOKEN_ENV] = "ck_manual-token";
	register();
	backend(() => json({ models: [MODEL] }));

	await registry.refreshProvider(PROVIDER, "online");
	await auth.credentials.set(PROVIDER, credentials(Date.now() + 600_000));
	await registry.refreshProvider(PROVIDER, "online");

	expect(requests.map(request => request.headers.get("authorization"))).toEqual([
		"Bearer ck_manual-token",
		"Bearer old-access",
	]);
	expect(registry.getAvailable().some(model => model.provider === PROVIDER && model.id === MODEL.id)).toBe(true);
});

test("formerly bundled models use live credits and the same catalog is available after an offline restart", async () => {
	process.env[TOKEN_ENV] = "ck_catalog-fixture-key";
	register();
	const liveModel = { ...MODEL, id: "glm-5.3", name: "Live GLM", credits: "x0.42" };
	const configUrl = `${ENDPOINT}/v3/config`;
	backend(() => new Response(null, { status: 503 }));
	await registry.refreshProvider(PROVIDER, "online");
	expect(registry.getAvailable().filter(model => model.provider === PROVIDER)).toEqual([]);

	backend(() => json({ models: [liveModel] }));
	await registry.refreshProvider(PROVIDER, "online");
	expect(registry.find(PROVIDER, liveModel.id)?.name).toBe("Live GLM (x0.42)");
	expect(requests.map(request => request.url)).toEqual([configUrl, configUrl]);

	registry.unregisterProvider(PROVIDER);
	registry = new ModelRegistry(auth, join(dir, "models.yml"), { fetch: globalThis.fetch });
	register();
	await registry.refreshProvider(PROVIDER, "offline");
	expect(
		registry
			.getAvailable()
			.filter(model => model.provider === PROVIDER)
			.map(model => model.name),
	).toEqual(["Live GLM (x0.42)"]);
	expect(requests).toHaveLength(2);

	backend(() => json({ models: [MODEL] }));
	await registry.refreshProvider(PROVIDER, "online");
	expect(
		registry
			.getAvailable()
			.filter(model => model.provider === PROVIDER)
			.map(model => model.id),
	).toEqual([MODEL.id]);
});

test("the CodeBuddy picker replaces a stale account catalog before offering models", async () => {
	process.env[TOKEN_ENV] = "ck_catalog-fixture-key";
	register();
	const permitted = { ...MODEL, credits: "x0.13" };
	backend(() => json({ models: [permitted, { id: "glm-5.4", name: "GLM", credits: "x0.69" }] }));
	await registry.refreshProvider(PROVIDER, "online");

	backend(() => json({ models: [permitted] }));
	const choices: string[][] = [];
	const ctx = {
		hasUI: true,
		modelRegistry: registry,
		models: { list: () => registry.getAvailable() },
		ui: {
			select: async (_title: string, options: string[]) => {
				choices.push(options);
				return undefined;
			},
		},
	} as unknown as ExtensionCommandContext;
	await modelPicker?.("", ctx);
	await modelPicker?.("", ctx);

	expect(choices).toEqual([["fixture-chat  x0.13"], ["fixture-chat  x0.13"]]);
	expect(registry.find(PROVIDER, "glm-5.4")).toBeUndefined();
	expect(requests.map(request => request.url)).toEqual([`${ENDPOINT}/v3/config`, `${ENDPOINT}/v3/config`]);
});

test.each([
	["a non-JSON OAuth blob", `${KEY_PREFIX}not-json`],
	["an OAuth blob without an access token", `${KEY_PREFIX}{"domain":"fixture.codebuddy.cn"}`],
])("rejects %s without sending it over the network", async (_label, access) => {
	register();
	const stored = { ...credentials(Date.now() + 600_000), access };
	await auth.credentials.set(PROVIDER, stored);

	await registry.refreshProvider(PROVIDER, "online");
	expect(registry.getProviderDiscoveryState(PROVIDER)?.error).toContain("Invalid CodeBuddy OAuth credential format");
	expect(registry.getAvailable().some(model => model.provider === PROVIDER)).toBe(false);
	expect(await auth.usage.reports({ provider: PROVIDER })).toEqual([]);
	await expect(refresh(stored)).rejects.toThrow("Invalid CodeBuddy OAuth credential format");
	expect(requests).toEqual([]);
});

test("uses any bare bearer as an opaque token, deriving identity from its JWT", async () => {
	process.env[TOKEN_ENV] = ["e30", Buffer.from(JSON.stringify({ sub: "jwt-user" })).toString("base64url"), "sig"].join(
		".",
	);
	register();
	backend(() => json({ models: [MODEL] }));

	await registry.refreshProvider(PROVIDER, "online");

	expect(requests).toHaveLength(1);
	expect(requests[0].headers.get("authorization")).toBe(`Bearer ${process.env[TOKEN_ENV]}`);
	expect(requests[0].headers.get("x-user-id")).toBe("jwt-user");
	expect(registry.getAvailable().some(model => model.provider === PROVIDER && model.id === MODEL.id)).toBe(true);
});

test("login polls a pending authorization and stores the selected enterprise account", async () => {
	register();
	let polls = 0;
	let accountPolls = 0;
	backend((_request, url) => {
		switch (url.pathname) {
			case "/v2/plugin/auth/state":
				return json({ state: "a&b", auth_url: "/authorize" });
			case "/v2/plugin/auth/token":
				return ++polls === 1
					? json(null, 11217)
					: json({ accessToken: "new-access", refreshToken: "new-refresh", expiresIn: 1800 });
			case "/v2/plugin/login/account":
				return ++accountPolls === 1 ? json(null, 12151) : json({ uid: "account-1" });
			case "/v2/plugin/accounts":
				return json({
					accounts: [
						{ uid: "other-account" },
						{ uid: "account-1", enterprise_id: "enterprise-1", lastLogin: true },
					],
				});
			case "/v3/config":
				return json({ models: [MODEL] });
			default:
				return new Response(null, { status: 404 });
		}
	});
	const authorizationUrls: string[] = [];
	await auth.oauth.login(PROVIDER, {
		onAuth: ({ url }) => {
			authorizationUrls.push(url);
		},
		onPrompt: async () => {
			throw new Error("CodeBuddy must not ask for a pasted redirect");
		},
	});
	await registry.refreshProvider(PROVIDER, "online");

	expect(authorizationUrls).toEqual([`${ENDPOINT}/authorize`]);
	expect(requests.filter(request => request.url.includes("/auth/token?")).map(request => request.url)).toEqual([
		`${ENDPOINT}/v2/plugin/auth/token?state=a%26b`,
		`${ENDPOINT}/v2/plugin/auth/token?state=a%26b`,
	]);
	const accountPoll = requests.filter(request => request.url.includes("/login/account?"));
	expect(accountPoll.map(request => request.url)).toEqual([
		`${ENDPOINT}/v2/plugin/login/account?state=a%26b`,
		`${ENDPOINT}/v2/plugin/login/account?state=a%26b`,
	]);
	expect(accountPoll[0].headers.get("authorization")).toBe("Bearer new-access");
	expect(accountPoll[0].headers.get("x-no-user-id")).toBe("true");
	expect(accountPoll[0].headers.get("x-no-enterprise-id")).toBe("true");
	const discovery = requests.find(request => request.url === `${ENDPOINT}/v3/config`);
	expect(discovery?.headers.get("authorization")).toBe("Bearer new-access");
	expect(discovery?.headers.get("x-enterprise-id")).toBe("enterprise-1");
	expect(auth.credentials.getOAuth(PROVIDER)).toMatchObject({
		refresh: "new-refresh",
		accountId: "account-1",
		orgId: "enterprise-1",
	});
});

test("discovery uses the rotated enterprise credential even when the profile endpoint fails", async () => {
	register();
	await auth.credentials.set(PROVIDER, credentials(Date.now() - 60_000));
	let refreshes = 0;
	backend((_request, url) => {
		switch (url.pathname) {
			case "/v2/plugin/auth/token/refresh":
				return ++refreshes === 1
					? json({ access_token: "new-access", refresh_token: "new-refresh", expiresIn: 1800 })
					: json({ access_token: "next-access", refresh_token: "next-refresh", expiresIn: 1800 });
			case "/v2/plugin/accounts":
				return new Response(null, { status: 503 });
			case "/v3/config":
				return json({
					models: [
						{ ...MODEL, credits: "x0.5 credits", reasoning: { supportedEfforts: ["high", "low"] } },
						{ id: "image-model", name: "Image", tags: ["text-to-image"] },
						{ id: "no-tools", name: "No tools", supportsToolCall: false },
						{ id: "web-chat", name: "Web Chat" },
					],
					agents: [
						{ name: "web", models: ["web-chat"] },
						{ name: "cli", models: ["image-model", "no-tools", MODEL.id] },
					],
				});
			default:
				return new Response(null, { status: 404 });
		}
	});

	await registry.getApiKeyForProvider(PROVIDER);
	await registry.refreshProvider(PROVIDER, "online");

	const rotate = requests.find(request => request.url === `${ENDPOINT}/v2/plugin/auth/token/refresh`);
	expect(rotate?.headers.get("x-refresh-token")).toBe("old-refresh");
	expect(auth.credentials.getOAuth(PROVIDER)?.refresh).toBe("new-refresh");
	const discovery = requests.find(request => request.url === `${ENDPOINT}/v3/config`);
	expect(discovery?.headers.get("authorization")).toBe("Bearer new-access");
	expect(discovery?.headers.get("x-user-id")).toBe("account-1");
	expect(discovery?.headers.get("x-tenant-id")).toBe("enterprise-1");
	expect(discovery?.headers.get("x-department-info")).toBe("engineering");
	expect(discovery?.headers.get("x-domain")).toBe("fixture.codebuddy.cn");
	expect(registry.find(PROVIDER, MODEL.id)).toMatchObject({
		name: "Fixture Chat (x0.5 credits)",
		thinking: { efforts: ["low", "high"] },
	});
	for (const filtered of ["image-model", "no-tools", "web-chat"])
		expect(registry.find(PROVIDER, filtered)).toBeUndefined();

	await registry.getApiKeyForProvider(PROVIDER, undefined, { forceRefresh: true });
	const refreshRequests = requests.filter(request => request.url === `${ENDPOINT}/v2/plugin/auth/token/refresh`);
	expect(refreshRequests.map(request => request.headers.get("authorization"))).toEqual([
		"Bearer old-access",
		"Bearer new-access",
	]);
	expect(refreshRequests[1]?.headers.get("x-refresh-token")).toBe("new-refresh");
	expect(auth.credentials.getOAuth(PROVIDER)?.refresh).toBe("next-refresh");
});

test("streams CodeBuddy SSE, sends the selected effort, and rotates the conversation after compaction", async () => {
	register();
	await auth.credentials.set(PROVIDER, credentials(Date.now() + 600_000));
	backend((_request, url) => {
		if (url.pathname === "/v3/config") return json({ models: [MODEL] });
		if (url.href !== `${ENDPOINT}/v2/chat/completions`) return new Response(null, { status: 404 });
		return new Response(
			[
				'data: {"id":"chunk","object":"chat.completion.chunk","choices":[{"index":0,"delta":{"content":"OK"},"finish_reason":null}]}',
				'data: {"id":"chunk","object":"chat.completion.chunk","choices":[{"index":0,"delta":{},"finish_reason":"stop"}]}',
				"data: [DONE]",
			].join("\n\n") + "\n\n",
			{ headers: { "content-type": "text/event-stream" } },
		);
	});
	await registry.refreshProvider(PROVIDER, "online");
	const model = registry.find(PROVIDER, MODEL.id)!;
	const sessionId = "fixture-session";
	const apiKey = await registry.getApiKey(model, sessionId);
	const context = { messages: [{ role: "user" as const, content: "Say OK", timestamp: 0 }] };
	const stream = (reasoning?: NonNullable<typeof model.thinking>["efforts"][number]) =>
		streamSimple(model, context, {
			apiKey,
			sessionId,
			reasoning,
			disableReasoning: reasoning === undefined,
			fetch: globalThis.fetch,
		}).result();

	expect(await stream(model.thinking?.efforts.at(-1))).toMatchObject({
		stopReason: "stop",
		content: [{ type: "text", text: "OK" }],
	});
	expect((await stream()).stopReason).toBe("stop");
	await compact?.(
		{ type: "session_compact" } as SessionCompactEvent,
		{
			sessionManager: { getSessionId: () => sessionId },
		} as ExtensionContext,
	);
	expect((await stream()).stopReason).toBe("stop");

	const [first, second, third] = requests.filter(request => request.url === `${ENDPOINT}/v2/chat/completions`);
	expect(first.headers.get("authorization")).toBe("Bearer old-access");
	expect(first.headers.get("x-user-id")).toBe("account-1");
	expect(first.headers.get("x-enterprise-id")).toBe("enterprise-1");
	const firstBody = await first.json();
	expect(firstBody).toMatchObject({ model: MODEL.id, reasoning_effort: "high" });
	expect(firstBody).not.toHaveProperty("thinking");
	const offBody = (await second.json()) as Record<string, unknown>;
	expect(offBody.reasoning_effort).toBe("none");
	expect(offBody).not.toHaveProperty("thinking");
	const conversation = first.headers.get("x-conversation-id");
	expect(conversation).toMatch(/^[a-f0-9]{32}$/);
	expect(second.headers.get("x-conversation-id")).toBe(conversation);
	expect(third.headers.get("x-conversation-id")).not.toBe(conversation);
	expect(new Set([first, second, third].map(request => request.headers.get("x-request-id"))).size).toBe(3);
});

test("reports enterprise credits and the reset timestamp through omp usage", async () => {
	register();
	await auth.credentials.set(PROVIDER, credentials(Date.now() + 600_000));
	backend(() => json({ credit: 12.5, limitNum: 50, cycleResetTime: "2099-04-05 06:07:08+08:00" }));

	const reports = await auth.usage.reports({ provider: PROVIDER, baseUrlResolver: () => `${ENDPOINT}/v2` });

	expect(requests).toHaveLength(1);
	const [request] = requests;
	expect(request.url).toBe("https://www.codebuddy.cn/v2/billing/meter/get-enterprise-user-usage");
	expect(request.method).toBe("POST");
	expect(request.headers.get("authorization")).toBe("Bearer old-access");
	expect(request.headers.get("x-enterprise-id")).toBe("enterprise-1");
	expect(await request.json()).toEqual({});
	expect(reports).toMatchObject([
		{
			provider: PROVIDER,
			limits: [
				{
					scope: { provider: PROVIDER, accountId: "account-1", orgId: "enterprise-1", shared: true },
					window: { resetsAt: Date.UTC(2099, 3, 4, 22, 7, 8) },
					amount: { used: 12.5, limit: 50, remaining: 37.5, usedFraction: 0.25, unit: "credits" },
					status: "ok",
				},
			],
		},
	]);
});

test("uses an opaque environment token and reports an exhausted cycle without inventing a reset", async () => {
	process.env[TOKEN_ENV] = "ck_fixture";
	register();
	backend(() => json({ credit: 31, limitNum: 30, cycleResetTime: "invalid" }));

	const reports = await auth.usage.reports({ provider: PROVIDER });

	expect(requests).toHaveLength(1);
	expect(requests[0].headers.get("authorization")).toBe("Bearer ck_fixture");
	expect(requests[0].headers.has("x-enterprise-id")).toBe(false);
	const limit = reports?.[0]?.limits[0];
	expect(limit).toMatchObject({ amount: { used: 31, limit: 30, remaining: 0, usedFraction: 1 }, status: "exhausted" });
	expect(limit?.window).not.toHaveProperty("resetsAt");
});

test.each([
	{ code: 0, credit: 0, limitNum: 0 },
	{ code: 1001, credit: 1, limitNum: 50 },
])("does not publish a quota for an unusable meter response %j", async ({ code, credit, limitNum }) => {
	process.env[TOKEN_ENV] = "ck_fixture";
	register();
	backend(() => json({ credit, limitNum }, code));

	expect(await auth.usage.reports({ provider: PROVIDER })).toEqual([]);
	expect(requests).toHaveLength(1);
});

test("never sends the usage credential from a custom model gateway to CodeBuddy", async () => {
	process.env[TOKEN_ENV] = "ck_gateway-token";
	register();
	const reports = await auth.usage.reports({
		provider: PROVIDER,
		baseUrlResolver: () => "https://gateway.example.test/v2",
	});

	expect(reports).toEqual([]);
	expect(requests).toEqual([]);
});

test.each([
	{ resetIn: 475_200_000, suffix: "/10000 5d" },
	{ resetIn: undefined, suffix: "/10000" },
])("status line styles 2028.36$suffix only while CodeBuddy is active", async ({ resetIn, suffix }) => {
	process.env[TOKEN_ENV] = "ck_status-fixture-key";
	register();
	const cycleResetTime = resetIn === undefined ? undefined : new Date(Date.now() + resetIn).toISOString();
	backend(() => json({ credit: 2028.36, limitNum: 10000, cycleResetTime }));
	let activeProvider = "openai-codex";
	let update: (() => Promise<void>) | undefined;
	const statuses: Array<string | undefined> = [];
	startCodeBuddyStatus({
		mode: "tui",
		agent: { kind: "main" },
		get model() {
			return { provider: activeProvider };
		},
		modelRegistry: registry,
		sessionManager: { getSessionId: () => "status-fixture" },
		ui: {
			setStatus: (_key: string, text: string | undefined) => statuses.push(text),
			theme: { fg: (color: string, text: string) => `\x1b[${color === "accent" ? 36 : 90}m${text}\x1b[39m` },
		},
		setInterval: (callback: () => Promise<void>) => {
			update = callback;
		},
	} as unknown as ExtensionContext);

	await update?.();
	expect(requests).toEqual([]);
	activeProvider = PROVIDER;
	await update?.();
	await update?.();
	const expected = `\x1b[36m2028.36\x1b[39m\x1b[90m${suffix}\x1b[39m`;
	expect(statuses).toEqual([expected]);
	expect(requests).toHaveLength(1);
	activeProvider = "openai-codex";
	await update?.();
	expect(statuses).toEqual([expected, undefined]);
	expect(requests).toHaveLength(1);
});
