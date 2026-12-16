// Pi's general MCP client requires a handshake before tools/call. This client
// supports stateless calls and preserves Retry-After for provider cooldowns.

import { Type, type Static } from "typebox";
import { Value } from "typebox/value";

import { HttpCallError, McpToolError, RequestCancelledError } from "./providers/types";

// Use Pi's supported versions. Stateless calls advertise the latest; after
// initialize, use the negotiated version (MCP 2025-06-18 lifecycle and transports).
export const SUPPORTED_PROTOCOL_VERSIONS = [
  "2025-11-25",
  "2025-06-18",
  "2025-03-26",
  "2024-11-05",
] as const;

export const LATEST_PROTOCOL_VERSION = SUPPORTED_PROTOCOL_VERSIONS[0];

class McpSchemaError extends Error {
  override name = "McpSchemaError";
}

export interface McpCallResult {
  text: string;
  /** Provider-specific payload; the MCP envelope does not validate its shape. */
  structuredContent?: unknown;
}

export class McpRpcError extends Error {
  override name = "McpRpcError";
  readonly code: number | undefined;
  constructor(message: string, code?: number) {
    super(message);
    this.code = code;
  }
}

export class McpTimeoutError extends Error {
  override name = "McpTimeoutError";
  constructor(
    message: string,
    readonly label: string,
    readonly timeoutMs: number,
  ) {
    super(message);
  }
}

function buildRequest(toolName: string, args: Record<string, unknown>) {
  return {
    jsonrpc: "2.0" as const,
    id: 1 as const,
    method: "tools/call" as const,
    params: {
      name: toolName,
      arguments: args,
    },
  };
}

const McpResultSchema = Type.Object(
  {
    // Accept omitted envelope metadata for successful provider responses.
    id: Type.Optional(Type.Union([Type.String(), Type.Number(), Type.Null()])),
    jsonrpc: Type.Optional(Type.Literal("2.0")),
    result: Type.Object(
      {
        // Accept non-text blocks without validating fields this client does not consume.
        content: Type.Optional(
          Type.Array(
            Type.Object(
              {
                type: Type.String(),
                text: Type.Optional(Type.String()),
              },
              { additionalProperties: true },
            ),
          ),
        ),
        isError: Type.Optional(Type.Boolean()),
        structuredContent: Type.Optional(Type.Unknown()),
      },
      { additionalProperties: true },
    ),
  },
  { additionalProperties: true },
);

type McpResult = Static<typeof McpResultSchema>;

const McpErrorSchema = Type.Object(
  {
    // Require the version marker to distinguish JSON-RPC errors from proxy JSON.
    jsonrpc: Type.Literal("2.0"),
    id: Type.Optional(Type.Union([Type.String(), Type.Number(), Type.Null()])),
    error: Type.Object(
      {
        code: Type.Integer(),
        message: Type.String(),
      },
      { additionalProperties: true },
    ),
  },
  { additionalProperties: true },
);

type McpError = Static<typeof McpErrorSchema>;

function extractText(data: unknown, tool: string): McpCallResult | undefined {
  if (Value.Check(McpErrorSchema, data)) {
    const { error } = data as McpError;
    throw new McpRpcError(`MCP RPC error ${error.code}: ${error.message}`, error.code);
  }

  if (!Value.Check(McpResultSchema, data)) {
    throw new McpSchemaError("MCP response does not match expected schema");
  }

  const { content, isError, structuredContent } = (data as McpResult).result;
  if (isError) {
    const message = content
      ?.flatMap((item) => (item.type === "text" && item.text ? [item.text] : []))
      .join("\n");
    throw new McpToolError(message || `${tool} returned an error`);
  }
  if (!content) throw new McpSchemaError("MCP response does not match expected schema");

  for (const item of content) {
    if (item.type === "text" && item.text) return { text: item.text, structuredContent };
  }

  // MCP permits empty content alongside structuredContent.
  if (structuredContent !== undefined && structuredContent !== null) {
    return { text: "", structuredContent };
  }
}

function* responsePayloads(body: string): Generator<Record<string, unknown>, void> {
  const payload = (raw: string) => {
    const trimmed = raw.trim();
    if (!trimmed.startsWith("{")) return undefined;
    const data = JSON.parse(trimmed) as Record<string, unknown>;
    // A server can send requests and notifications ahead of the response on the same stream.
    return "method" in data ? undefined : data;
  };

  const direct = payload(body);
  if (direct) yield direct;

  const lines = `${body.replace(/\r\n?/g, "\n")}\n\n`.split("\n");
  const data: string[] = [];
  let hasData = false;
  for (const line of lines) {
    if (line === "") {
      if (hasData) {
        const event = payload(data.join("\n"));
        data.length = 0;
        hasData = false;
        if (event) yield event;
      }
      continue;
    }
    if (line.startsWith(":")) continue;
    const colon = line.indexOf(":");
    const field = colon === -1 ? line : line.slice(0, colon);
    if (field !== "data") continue;
    data.push(colon === -1 ? "" : line.slice(colon + 1).replace(/^ /, ""));
    hasData = true;
  }
}

interface McpCallOptions {
  url: string;
  tool: string;
  args: Record<string, unknown>;
  /** Request timeout in milliseconds. */
  timeout?: number;
  headers?: Record<string, string>;
  signal?: AbortSignal;
  protocolVersion?: string;
}

export interface McpRequestOptions {
  url: string;
  /** JSON-RPC requests carry an id; notifications do not. */
  message: unknown;
  /** Name used in error messages, usually the tool or handshake phase. */
  label: string;
  /** Request timeout in milliseconds. */
  timeout?: number;
  headers?: Record<string, string>;
  signal?: AbortSignal;
  protocolVersion?: string;
}

export interface McpRawResponse {
  status: number;
  headers: Headers;
  body: string;
}

export const MAX_RESPONSE_BYTES = 256 * 1024;

class McpResponseTooLargeError extends Error {
  override name = "McpResponseTooLargeError";
}

async function readBoundedBody(response: Response, label: string): Promise<string> {
  const exceeded = () =>
    new McpResponseTooLargeError(`${label} response exceeded ${MAX_RESPONSE_BYTES} bytes`);

  const declared = Number(response.headers.get("content-length"));
  if (Number.isFinite(declared) && declared > MAX_RESPONSE_BYTES) {
    await response.body?.cancel().catch(() => {});
    throw exceeded();
  }
  if (!response.body) return "";

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let body = "";
  let bytes = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      bytes += value.byteLength;
      if (bytes > MAX_RESPONSE_BYTES) {
        await reader.cancel().catch(() => {});
        throw exceeded();
      }
      body += decoder.decode(value, { stream: true });
    }
    return body + decoder.decode();
  } finally {
    reader.releaseLock();
  }
}

// Initialization can use either JSON or SSE, just like a tool call.
export function parseJsonRpcEnvelope(body: string): Record<string, unknown> | undefined {
  for (const envelope of responsePayloads(body)) {
    if ("result" in envelope || "error" in envelope) return envelope;
  }
}

// TinyFish also uses this raw path for handshake replies that aren't CallToolResult.
export async function mcpRequest(options: McpRequestOptions): Promise<McpRawResponse> {
  const {
    url,
    message,
    label,
    timeout = 25_000,
    headers = {},
    signal,
    protocolVersion = LATEST_PROTOCOL_VERSION,
  } = options;

  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), timeout);

  // An abort listener does not fire for a signal that was already aborted.
  if (signal?.aborted) controller.abort();

  const onExternalAbort = () => controller.abort();
  signal?.addEventListener("abort", onExternalAbort, { once: true });

  try {
    const response = await fetch(url, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json, text/event-stream",
        // MCP 2025-06-18 requires the header on requests after initialization.
        "MCP-Protocol-Version": protocolVersion,
        ...headers,
      },
      body: JSON.stringify(message),
      signal: controller.signal,
    });

    if (!response.ok) {
      // A stalled error body must not delay failover or replace the HTTP error.
      void response.body?.cancel().catch(() => {});
      controller.signal.throwIfAborted();
      throw new HttpCallError(
        `MCP request to ${label} failed: HTTP ${response.status} ${response.statusText}`,
        response.status,
        response.headers.get("retry-after") ?? undefined,
      );
    }

    return {
      status: response.status,
      headers: response.headers,
      body: await readBoundedBody(response, label),
    };
  } catch (err: any) {
    if (err.name === "AbortError") {
      if (signal?.aborted) {
        throw new RequestCancelledError(`MCP request to ${label} was cancelled`);
      }
      throw new McpTimeoutError(
        `MCP request to ${label} timed out after ${timeout}ms`,
        label,
        timeout,
      );
    }
    throw err;
  } finally {
    clearTimeout(timeoutId);
    signal?.removeEventListener("abort", onExternalAbort);
  }
}

export async function mcpCall(options: McpCallOptions): Promise<McpCallResult | undefined> {
  const { url, tool, args, timeout, headers, signal, protocolVersion } = options;
  const { body } = await mcpRequest({
    url,
    label: tool,
    message: buildRequest(tool, args),
    timeout,
    headers,
    signal,
    protocolVersion,
  });
  const response = responsePayloads(body).next();
  if (!response.done) return extractText(response.value, tool);
}
