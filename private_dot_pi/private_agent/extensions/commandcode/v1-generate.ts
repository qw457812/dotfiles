import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";

const WRAPPED = Symbol.for("pi.commandcode.v1-generate");
const COMMANDCODE_ORIGIN = "https://api.commandcode.ai";

export default function (_pi: ExtensionAPI) {
  const fetchImpl = globalThis.fetch;
  if (WRAPPED in fetchImpl) return;

  const wrap: typeof fetch = async (input, init) => {
    const address = input instanceof Request ? input.url : input;
    if (!URL.canParse(address)) return fetchImpl(input, init);

    const url = new URL(address);
    if (url.origin !== COMMANDCODE_ORIGIN || url.pathname !== "/alpha/generate") {
      return fetchImpl(input, init);
    }

    url.pathname = "/v1/generate";
    if (input instanceof Request) return fetchImpl(new Request(url, input), init);
    return fetchImpl(typeof input === "string" ? url.href : url, init);
  };

  Object.defineProperty(wrap, WRAPPED, { value: true });
  globalThis.fetch = wrap;
}
