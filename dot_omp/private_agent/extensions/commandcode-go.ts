/**
 * Pair with `omp plugin install 'github:patlux/pi-commandcode-provider#0137ace'`.
 * The plugin handles the Provider API's `403 upgrade_required` by falling back to `/alpha/generate`.
 * This extension only adapts that fallback request; the plugin removed the fallback in v0.8.0.
 */
const WRAPPED = Symbol.for("omp.commandcode-go.fetch");
const ORIGIN = "https://api.commandcode.ai";
const DEFAULT_VERSION = "1.96.2";

export default function commandCodeGo(): void {
	const fetchImpl = globalThis.fetch;
	if (WRAPPED in fetchImpl) return;

	// Omp supplies a per-request fetch to the plugin, including on its generate fallback.
	const wrap: typeof fetch = Object.assign(
		(input: string | URL | Request, init?: RequestInit) => {
			const request = input instanceof Request ? input : undefined;
			if ((init?.method ?? request?.method)?.toUpperCase() !== "POST") return fetchImpl(input, init);

			const url = URL.parse(request?.url ?? input.toString());
			if (url?.origin !== ORIGIN || url.pathname !== "/alpha/generate") return fetchImpl(input, init);

			const version = process.env.COMMANDCODE_CLI_VERSION?.trim();
			const headers = new Headers(init?.headers ?? request?.headers);
			headers.set("x-command-code-version", version && /^\d+\.\d+\.\d+$/.test(version) ? version : DEFAULT_VERSION);
			url.pathname = "/v1/generate";
			return fetchImpl(request ? new Request(url.href, request) : url, { ...init, headers });
		},
		{ preconnect: fetchImpl.preconnect },
	);
	Object.defineProperty(wrap, WRAPPED, { value: true });
	globalThis.fetch = wrap;
}
