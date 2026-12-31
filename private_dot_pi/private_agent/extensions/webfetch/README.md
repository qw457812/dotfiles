# Pi WebFetch

Fetch HTTP(S) content as Markdown, plain text, or HTML in Pi. Mirrors [OpenCode webfetch at `42619c8d02`](https://github.com/anomalyco/opencode/tree/42619c8d02dfe0f18d72fccc4fed97157943f76b) (`dev`, 2026-12-30). The standalone tool and renderer were removed upstream in `ee240a06fb`; this mirror retains them and pins [`html-markdown.ts`](html-markdown.ts) to `ee240a06fb^` (`8e905cd584`).

## Usage

Install dependencies with `npm install` in this directory.

| Parameter | Meaning |
| --- | --- |
| `url` | Required HTTP(S) URL. Credentials are rejected; fragments are stripped. |
| `format` | `"markdown"` (default), `"text"`, or `"html"`. Applies to HTML responses; other textual responses pass through. |
| `timeout` | Request and body-reading deadline in seconds, including redirects and retry. Defaults to 30; must be greater than 0 and at most 120. |

The tool validates each redirect target and follows up to 10 hops. It rejects binary images and other non-textual responses; SVG passes through as text. Direct calls and codemode scripts see actionable errors for invalid URLs, HTTP status codes, timeouts, unsupported media, oversized responses, and redirect limits. If the request or response stream fails, the error is `Transport error (GET <url>)` for the failed hop. Unexpected errors use `Unable to fetch <url>` without exposing the original exception to the model.

## Output

**Direct calls** show converted text. If it exceeds 2000 lines or 50 KiB, the preview includes a path to the full conversion. Like Pi's `read`, the preview keeps whole lines; if the first line alone exceeds the byte limit, the notice suggests using `bash` to read the start of the saved file. If saving fails, the preview remains available, and the notice and `details.fullOutputError` report why.

**Codemode** returns `{ contentType, output }`. `contentType` is the original response header (or `""`), not the format of the conversion. `output` is the converted text before preview truncation, with no continuation notice.

```js
const { output } = await tools.webfetch({ url: "https://example.com", format: "text" });
text(output.slice(0, 1000));
```

The HTTP response body is capped at 5 MiB while streaming. Separately, Markdown conversion has its own size budget and can silently omit the tail. Both the temp file and codemode result contain the conversion as produced, not the raw HTTP body or any omitted Markdown.

## Differences from Upstream

- **Tool exposure:** OpenCode removed the standalone `webfetch` tool and `html-markdown.ts` (`ee240a06fb`) after moving HTTP fetching to Code Mode's permission-checked global `fetch()`, without automatic Markdown conversion. Pi's sandbox has no global `fetch()`, so this mirror keeps `webfetch`, exposes `tools.webfetch()`, and reuses the last upstream structured result shape.
- **Permission:** the mirror has no OpenCode permission prompt, saved site rule, or per-hop authorization check. URL validation still applies at every hop.
- **Preview storage:** Pi uses its own bracket notices and a temporary file rather than OpenCode's managed storage. A failed save is nonfatal.
- **Errors:** Pi reproduces OpenCode's session-facing messages for known failures. HTTP errors include the failed request URL, but not the remote status text or body. Unlike OpenCode's session unwrapping, Pi keeps the generic fallback for unexpected exceptions and only echoes well-formed MIME names. User cancellation keeps its own message.
- **Runtime:** async/await and TypeBox instead of Effect.

## Verification

From the chezmoi root, run `npm --prefix private_dot_pi/private_agent/extensions/webfetch test`. Keep [`html-markdown.ts`](html-markdown.ts) byte-identical to `ee240a06fb^` (`8e905cd584`), the last upstream commit containing the renderer; it is exempt from formatting.

## Drift Notes

- `42619c8d02`: no relevant upstream changes to `webfetch` or [`html-markdown.ts`](html-markdown.ts) (verified byte-identical to `ee240a06fb^`). Code Mode's `fetch` description gating when `webfetch` is denied (`8aca4939fa`) is availability plumbing only, since Pi has no `webfetch` permission policy and retains standalone `webfetch`. `codemode/fetch.ts` changes for `file()` body streaming (`957d30acf1`, extracting `dropsBody` with no change to GET redirects) and `opencode://` permission and guards (`fda77de18c`, `596e727164`, `f1659b3e4e`) are out of scope.

- `d348fa4018`: ported the Markdown prose escaping fix (`8e905cd584`) by syncing [`html-markdown.ts`](html-markdown.ts) byte-identically to `ee240a06fb^` and adding its golden check. Upstream removed the standalone `webfetch` tool and renderer (`21fca10890`, reverted in `a426a4e1bd`, removed again in `ee240a06fb`); Pi retains them because its sandbox has no global `fetch()`. Internal export cleanup (`bd3006ee13`) and `codemode/fetch.ts` changes (`fafe77b58f`, `cd01985d40`, `c75f361db7`, `ecdcd33a71`) are out of scope. Unmerged `codemode-webfetch` is a direction signal.

- `bd7edc7f0b`: no relevant upstream changes to webfetch, html-markdown, or its shared helpers.

- `b8c9dafa77`: synced the byte-identical renderer's UTF-8 slicing optimization (`d2942d9702`) and added a Unicode boundary regression. The shared MIME helper (`2014096611`) does not change webfetch behavior; Pi retains its local equivalent.

- `c85b83eb08`: ported `{ contentType, output }` (`d9d0a46d46`), removed the local binary-image attachment branch, and verified the renderer is unchanged. Site-scoped permission persistence (`c6df401531`) remains upstream-only. Unmerged `codemode-webfetch` and `web-fetch` are direction signals.
