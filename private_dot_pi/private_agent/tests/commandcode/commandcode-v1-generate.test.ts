import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import v1Generate from "../../extensions/commandcode/v1-generate.ts";

const pi = {} as ExtensionAPI;
const base = "https://api.commandcode.ai";
const fetchImpl = vi.fn<typeof fetch>();

beforeEach(() => {
  fetchImpl.mockReset().mockResolvedValue(new Response());
  vi.stubGlobal("fetch", fetchImpl);
  v1Generate(pi);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("Command Code v1 generate endpoint", () => {
  it("rewrites the legacy endpoint and forwards query and init unchanged", async () => {
    const init = {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: '{"model":"example"}',
      signal: new AbortController().signal,
    };

    await fetch(`${base}/alpha/generate?tag=a%2Bb&tag=c`, init);

    expect(fetchImpl).toHaveBeenCalledExactlyOnceWith(`${base}/v1/generate?tag=a%2Bb&tag=c`, init);
    expect(fetchImpl.mock.calls[0][1]).toBe(init);
  });

  it("rewrites URL inputs without mutating them", async () => {
    const input = new URL(`${base}/alpha/generate`);

    await fetch(input);

    expect(fetchImpl).toHaveBeenCalledExactlyOnceWith(new URL(`${base}/v1/generate`), undefined);
    expect(input.href).toBe(`${base}/alpha/generate`);
  });

  it("preserves a Request's method, headers, body, query and abort signal", async () => {
    const controller = new AbortController();
    const input = new Request(`${base}/alpha/generate?stream=true`, {
      method: "POST",
      headers: { "content-type": "text/plain" },
      body: "payload",
      signal: controller.signal,
    });

    await fetch(input);

    const [request] = fetchImpl.mock.calls[0];
    expect(request).toBeInstanceOf(Request);
    if (!(request instanceof Request)) throw new Error("Expected a Request");
    expect(request.url).toBe(`${base}/v1/generate?stream=true`);
    expect(request.method).toBe("POST");
    expect(request.headers.get("content-type")).toBe("text/plain");
    expect(await request.text()).toBe("payload");
    controller.abort();
    expect(request.signal.aborted).toBe(true);
  });

  it.each([
    `${base}/v1/generate`,
    `${base}/alpha/generate/extra`,
    `${base}/proxy/alpha/generate`,
    "https://example.com/alpha/generate",
    "http://api.commandcode.ai/alpha/generate",
    "https://api.commandcode.ai:8443/alpha/generate",
    `${base}/models?next=/alpha/generate`,
  ])("passes %s through unchanged", async (url) => {
    const input = new Request(url);

    await fetch(input);

    expect(fetchImpl).toHaveBeenCalledExactlyOnceWith(input, undefined);
    expect(fetchImpl.mock.calls[0][0]).toBe(input);
  });

  it("does not wrap fetch twice", async () => {
    const wrapped = globalThis.fetch;

    v1Generate(pi);

    expect(globalThis.fetch).toBe(wrapped);
    await fetch(`${base}/alpha/generate`);
    expect(fetchImpl).toHaveBeenCalledExactlyOnceWith(`${base}/v1/generate`, undefined);
  });
});
