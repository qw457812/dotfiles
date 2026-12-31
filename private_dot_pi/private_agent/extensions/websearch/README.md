# Pi WebSearch

Search the web from Pi with Exa, Firecrawl, Parallel, Perplexity, Tavily, or TinyFish. Mirrors [OpenCode websearch at `42619c8d02`](https://github.com/anomalyco/opencode/tree/42619c8d02dfe0f18d72fccc4fed97157943f76b) (`dev`, 2026-12-30).

## Usage

The tool accepts one required parameter, `query`. Set `PI_WEBSEARCH_PROVIDER` to a provider ID below to force it, or leave it unset (or set it to `random`) for session-sticky random selection. Exa, Firecrawl, Parallel, Tavily, and TinyFish are eligible for random routing even without a key; keyless requests depend on each provider's free tier. Perplexity requires `PERPLEXITY_API_KEY` and joins random routing only while that variable is non-empty.

| Provider ID | API key environment variable | Transport |
| --- | --- | --- |
| `exa` | `EXA_API_KEY` | MCP over HTTPS |
| `firecrawl` | `FIRECRAWL_API_KEY` | MCP over HTTPS |
| `parallel` | `PARALLEL_API_KEY` | MCP over HTTPS |
| `perplexity` | `PERPLEXITY_API_KEY` (required) | REST |
| `tavily` | `TAVILY_API_KEY` | REST |
| `tinyfish` | `TINYFISH_API_KEY` | MCP over HTTPS |

**Random** routing sticks to one provider per session and restores it on resume. HTTP 429 triggers failover with a `Retry-After` cooldown (60 seconds if missing or invalid). HTTP 402/432 and MCP tool errors (`isError: true`) trigger a 15-minute cooldown. The query immediately tries another available provider, and the session keeps the new selection. If all attempts fail, the call reports the last attempted provider's error; if all providers are already cooling down, it fails without making a request. Authentication, network, and JSON-RPC errors do not trigger failover.

HTTP failures are classified from the response headers without waiting for the error body. **Forced** routing makes one attempt with the chosen provider, bypassing cooldown and failover.

TinyFish makes one `tools/call` without a key. With a key, each search negotiates a session (`initialize` → `notifications/initialized` → `tools/call` with `Mcp-Session-Id`). MCP tool errors are reported as `Web search failed: <provider message>` (or a tool-name fallback if no text is present); JSON-RPC errors are separate.

**Known limitation (shared with pinned upstream):** the MCP client caps each response at 256 KiB, but the REST paths (Perplexity and Tavily) read successful response bodies without a byte cap. Large responses can consume memory while being read and parsed, and their hits are copied into the codemode sandbox before scripts can filter them. Codemode's final output budget does not protect these steps. If a bounded response is needed, force an MCP provider. A future REST cap should reject oversized bodies during streaming, not truncate the hits.

## Output

**Direct calls** display Markdown with linked titles, dates when present, and snippets. If output exceeds 2000 lines or 50 KiB, the preview links to a file containing the full Markdown. If saving fails, the preview remains available, and the notice and `details.fullOutputError` report why. If the first line alone is too large, the notice suggests using `bash` to read the start of the saved file.

HTTP failures and MCP tool errors return a failed tool result with the same preview limit and spill behavior. Pi retains `details.provider` and `details.attempts`. When all providers are already cooling down, Pi reports that no request was sent, without displaying or saving the cached error. In that case `attempts` is zero and `provider` identifies the prior failure used by the router, not a provider contacted by the current call. Cancellation and unexpected exceptions still throw.

**Codemode** returns an array of hits in provider order: `{ url: string; title?: string; published?: number; content?: string }[]`. `published` is Unix time in milliseconds. No hits returns `[]`. The Markdown preview budget does not trim these hits; codemode's own output budget applies to what the script sends back to the model. Failed searches have no structured output and reject with the error text, rather than resolving to `[]`.

Malformed hits fail the call with `Unable to search the web for <query>`; they are not dropped from an otherwise successful result.

```js
const hits = await tools.websearch({ query: "Pi release notes" });
text(hits.map(({ url, title }) => ({ url, title })));
```

## Differences from Upstream

- **Providers and exposure:** Claude Agent is omitted because it depends on OpenCode's account and runtime. Pi controls direct and codemode availability, without OpenCode's catalog pinning.
- **Configuration:** credentials and provider choice come from environment variables rather than integration connections, consent, or managed policy. Perplexity checks `PERPLEXITY_API_KEY` dynamically instead of subscribing to upstream's `credential.switched` events. The description does not claim a provider picker. Random affinity is written to a `websearch.selection` session entry for resume, not to a global provider preference.
- **MCP transport:** the client uses TypeBox and AbortController instead of Effect. It parses complete SSE events and skips server requests and notifications when extracting a response, and continues to accept tool responses that omit envelope metadata. It sends Pi's `MCP-Protocol-Version` header on each request and uses the negotiated version after TinyFish initialization. Streamable HTTP specifies 202 for an accepted notification; TinyFish has been observed returning 204, which the client also accepts. Parallel, Perplexity, Tavily, Firecrawl, and TinyFish identify as Pi; TinyFish also does so in `clientInfo`, and Perplexity does so in `X-Pplx-Integration`.
- **Provider parsing:** missing TinyFish `results` or Firecrawl `data.web` fails rather than becoming an empty result. Neither OpenCode nor Pi requires a `success` flag when `data.web` is present.
- **Cooldown-only failures:** OpenCode reports a cached provider error when no provider can be tried. Pi reports the cooldown state instead and does not create a duplicate output file.
- **Preview storage:** the tool uses Pi's bracket notices and a local Markdown temp file; a failed save does not fail the search. User cancellation bypasses generic error wrapping.

## Verification

From the chezmoi root, run `cd private_dot_pi/private_agent && npm exec -- vitest --run tests/websearch.test.ts`.

## Drift Notes

- `42619c8d02`: no upstream changes to `websearch`, its providers, shared HTTP body helper, schema, tests, or docs. Location routing in `PluginHost` (`d5ff58d5cd`), tool metadata re-encoding (`99ba3b9f95`), and unrelated Claude Agent runtime fixes (none touching `websearch.ts`) are out of scope. Unmerged `manual-claude-search` is a direction signal only (Claude Agent is omitted).

- `d348fa4018`: ported Perplexity (`1f29ebaedc`) as a key-gated REST provider (`PERPLEXITY_API_KEY`), with `isAvailable` filtering in random routing and golden checks covering headers, mapping, missing-key failure, HTTP 429 cancellation, schema validation, and unavailable restored affinity. Configuration error messages for `ProviderRequiredError`/`DisabledError` (`5a2b95b2f1`) remain upstream-only because Pi has no integration-picker or disabled mode. Claude Agent changes (`0d554fb455`, `41cf27661a`, `2da8802ae8`) and docs (`195848e957`, `fff3221dcd`, `7abb5d2c44`, `97fe1c3953`) are out of scope. Unmerged `stable-websearch-description`, `websearch-request-errors`, and `ws-fallback-cooldown` are direction signals.

- `bd7edc7f0b`: ported complete SSE event parsing (`9bb8cb0028`) with compact, multiline, and undelimited regression checks. Hosted OpenCode's 402 billing message (`cd2bce2785`) remains upstream-only because the `opencode` provider is omitted; other providers keep the generic 402 error.

- `b8c9dafa77`: ported SSE response filtering (`0081ffabb4`), typed MCP tool errors (`31a291bd03`), and random quota/provider-error failover (`1a5b3804ac`). Shared response parsing and Firecrawl's relaxed schema follow `e243abbfa8`; Parallel already ignored the removed metadata. Effect provider registration, config/flag observers, Code Mode pinning/idempotency, and account-backed or hosted search remain upstream-only.

- `c85b83eb08`: ported the flat hit array (`8a30e585a6`) and small-field-first ordering (`5756d59a68`); provider metadata stays separate. Claude Agent (`8bae58e7b9`) is deliberately omitted. OpenCode's Code Mode exposure, pinning, and plugin readiness changes remain upstream-only. Unmerged `websearch-*` branches are direction signals.
- `ba06ff9e0b`: ported TinyFish's keyed session handshake (`86755e1cea`). Golden checks cover observed server behavior, including HTTP 204 for the initialization notification.
