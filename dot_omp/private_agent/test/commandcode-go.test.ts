import { expect, test } from "bun:test";
import commandCodeGo from "../extensions/commandcode-go.js";

const origin = "https://api.commandcode.ai";
const legacy = `${origin}/alpha/generate?tag=keep`;

async function withAdapter(run: (calls: Request[]) => Promise<void>) {
	const originalFetch = globalThis.fetch;
	const originalVersion = process.env.COMMANDCODE_CLI_VERSION;
	const calls: Request[] = [];
	globalThis.fetch = Object.assign(
		async (input: string | URL | Request, init?: RequestInit) => {
			calls.push(input instanceof Request ? new Request(input, init) : new Request(input.toString(), init));
			return new Response("ok");
		},
		{ preconnect: originalFetch.preconnect },
	);
	delete process.env.COMMANDCODE_CLI_VERSION;
	try {
		commandCodeGo();
		await run(calls);
	} finally {
		globalThis.fetch = originalFetch;
		if (originalVersion === undefined) delete process.env.COMMANDCODE_CLI_VERSION;
		else process.env.COMMANDCODE_CLI_VERSION = originalVersion;
	}
}

test("migrates the Go fallback without losing its query, body, credentials, or cancellation", async () => {
	await withAdapter(async calls => {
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

test("uses valid version overrides and respects RequestInit header precedence", async () => {
	await withAdapter(async calls => {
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
		await fetch(new URL(legacy), { method: "POST" });
		expect(calls[1]?.headers.get("x-command-code-version")).toBe("1.96.2");
	});
});

test("leaves discovery, other origins, other methods, and the current route alone", async () => {
	await withAdapter(async calls => {
		const inputs = [
			[`${origin}/provider/v1/models`, "GET"],
			[`${origin}/provider/v1/chat/completions`, "POST"],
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
