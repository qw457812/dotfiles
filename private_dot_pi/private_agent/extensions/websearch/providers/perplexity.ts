// Perplexity uses REST rather than the bounded MCP reader; see README.md for the size caveat.

import { VERSION } from "@earendil-works/pi-coding-agent";
import { Type, type Static } from "typebox";
import { Value } from "typebox/value";

import {
  HttpCallError,
  RequestCancelledError,
  type ProviderCallContext,
  type WebSearchInput,
  type WebSearchProvider,
  type WebSearchResult,
} from "./types";

const PERPLEXITY_ENDPOINT = "https://api.perplexity.ai/search";

const REQUEST_TIMEOUT_MS = 25_000;

const PI_VERSION = `pi/${VERSION}`;

const PerplexityResponseSchema = Type.Object(
  {
    results: Type.Array(
      Type.Object(
        {
          title: Type.String(),
          url: Type.String(),
          snippet: Type.String(),
          date: Type.Optional(Type.Union([Type.String(), Type.Null()])),
        },
        { additionalProperties: true },
      ),
    ),
  },
  { additionalProperties: true },
);

type PerplexitySearchResponse = Static<typeof PerplexityResponseSchema>;

export const perplexityProvider: WebSearchProvider = {
  id: "perplexity",
  label: "Perplexity",
  isAvailable: () => Boolean(process.env.PERPLEXITY_API_KEY),
  async execute(input: WebSearchInput, ctx: ProviderCallContext): Promise<WebSearchResult[]> {
    const apiKey = process.env.PERPLEXITY_API_KEY;
    if (!apiKey) {
      throw new Error("Set PERPLEXITY_API_KEY to use Perplexity web search");
    }

    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
    if (ctx.signal?.aborted) controller.abort();
    const onExternalAbort = () => controller.abort();
    ctx.signal?.addEventListener("abort", onExternalAbort, { once: true });

    try {
      const response = await fetch(PERPLEXITY_ENDPOINT, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Accept: "application/json",
          "User-Agent": PI_VERSION,
          "X-Pplx-Integration": PI_VERSION,
          Authorization: `Bearer ${apiKey}`,
        },
        body: JSON.stringify({
          query: input.query,
          max_results: 8,
        }),
        signal: controller.signal,
      });
      if (!response.ok) {
        void response.body?.cancel().catch(() => {});
        controller.signal.throwIfAborted();
        throw new HttpCallError(
          `Perplexity request failed: HTTP ${response.status} ${response.statusText}`,
          response.status,
          response.headers.get("retry-after") ?? undefined,
        );
      }
      const responseJson: unknown = await response.json();
      if (!Value.Check(PerplexityResponseSchema, responseJson)) {
        throw new Error("Perplexity response does not match expected schema");
      }
      return (responseJson as PerplexitySearchResponse).results.map((item) => {
        const published = item.date ? Date.parse(item.date) : undefined;
        return {
          url: item.url,
          title: item.title,
          ...(item.snippet ? { content: item.snippet } : {}),
          ...(published !== undefined && Number.isFinite(published) ? { published } : {}),
        };
      });
    } catch (err: any) {
      if (err.name === "AbortError") {
        if (ctx.signal?.aborted) {
          throw new RequestCancelledError("Perplexity request was cancelled");
        }
        throw new Error(`Perplexity request timed out after ${REQUEST_TIMEOUT_MS}ms`);
      }
      throw err;
    } finally {
      clearTimeout(timeoutId);
      ctx.signal?.removeEventListener("abort", onExternalAbort);
    }
  },
};
