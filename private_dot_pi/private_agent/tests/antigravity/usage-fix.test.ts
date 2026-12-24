import type { AssistantMessage, Usage } from "@earendil-works/pi-ai";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { expect, it } from "vitest";
import antigravityUsageFix, {
  correctAntigravityUsage,
} from "../../extensions/antigravity/usage-fix.ts";

function usage(overrides: Partial<Usage> = {}): Usage {
  return {
    input: 0,
    output: 0,
    cacheRead: 0,
    cacheWrite: 0,
    totalTokens: 0,
    cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 },
    ...overrides,
  };
}

function assistant(overrides: Partial<AssistantMessage> = {}): AssistantMessage {
  return {
    role: "assistant",
    content: [],
    api: "antigravity-api" as AssistantMessage["api"],
    provider: "antigravity",
    model: "gemini-4-neon",
    usage: usage(),
    stopReason: "stop",
    timestamp: 1,
    ...overrides,
  };
}

function setup(contextWindow = 1_048_576) {
  const handlers = new Map<string, (event: unknown, ctx?: unknown) => unknown>();
  const api = {
    on(event: string, handler: (event: unknown, ctx?: unknown) => unknown) {
      handlers.set(event, handler);
      return () => {
        handlers.delete(event);
      };
    },
  } as unknown as ExtensionAPI;
  antigravityUsageFix(api);
  const ctx = { model: { provider: "antigravity", contextWindow } };
  return {
    call(event: string, payload?: unknown) {
      return handlers.get(event)?.(payload, ctx);
    },
  };
}

it("uses per-inference cache read average and preserves raw cost", () => {
  const { call } = setup();
  call("agent_start");
  call("message_end", {
    type: "message_end",
    message: assistant({ stopReason: "toolUse" }),
  });
  const raw = usage({
    input: 21573,
    output: 619,
    cacheRead: 16870,
    totalTokens: 39062,
    cost: { input: 0.01, output: 0.005, cacheRead: 0.001, cacheWrite: 0, total: 0.01976625 },
  });
  const result = call("message_end", {
    type: "message_end",
    message: assistant({ usage: raw }),
  }) as { message: AssistantMessage };

  expect(result.message.usage.totalTokens).toBe(21573 + 619 + Math.ceil(16870 / 2));
  expect(result.message.usage.cost.total).toBe(0.01976625);
});

it("includes cacheWrite in the corrected totalTokens", () => {
  const corrected = correctAntigravityUsage(
    usage({ input: 20, output: 5, cacheRead: 100, cacheWrite: 15, totalTokens: 140 }),
    1,
    1000,
  );

  expect(corrected.totalTokens).toBe(20 + 5 + 15 + 50);
});

it("excludes cacheWrite when scaling input and cacheRead to fit the window", () => {
  const corrected = correctAntigravityUsage(
    usage({ input: 20, output: 5, cacheRead: 240, cacheWrite: 10, totalTokens: 275 }),
    3,
    100,
  );

  expect(corrected.totalTokens).toBe(20 + 5 + 10 + 60);
  expect(corrected.cacheWrite).toBe(10);
  expect(corrected.input + corrected.cacheRead).toBe(80);
});

it("scales input and cacheRead when the corrected total fits the window", () => {
  const corrected = correctAntigravityUsage(
    usage({ input: 20, output: 5, cacheRead: 240, totalTokens: 265 }),
    3,
    100,
  );

  expect(corrected.totalTokens).toBe(20 + 5 + 60);
  expect(corrected.input + corrected.cacheRead).toBeLessThanOrEqual(100);
  expect(corrected.input + corrected.cacheRead).toBe(80);
});

it("leaves genuine overflow untouched", () => {
  const raw = usage({ input: 80, output: 10, cacheRead: 240, totalTokens: 330 });
  const corrected = correctAntigravityUsage(raw, 1, 100);

  expect(corrected.totalTokens).toBe(210);
  expect(corrected.input).toBe(80);
  expect(corrected.cacheRead).toBe(240);
});

it("ignores non-antigravity and single-inference messages", () => {
  const { call } = setup();
  call("agent_start");
  const single = assistant({
    usage: usage({ input: 20, output: 5, cacheRead: 30, totalTokens: 55 }),
  });
  expect(call("message_end", { type: "message_end", message: single })).toBeUndefined();

  const other = assistant({
    provider: "openai",
    usage: usage({ input: 20, output: 5, cacheRead: 30, totalTokens: 55 }),
  });
  expect(call("message_end", { type: "message_end", message: other })).toBeUndefined();
});

it("resets tool batch count on a new agent run", () => {
  const { call } = setup();
  call("agent_start");
  call("message_end", { type: "message_end", message: assistant({ stopReason: "toolUse" }) });
  call("agent_start");
  const raw = usage({ input: 20, output: 5, cacheRead: 30, totalTokens: 55 });
  expect(
    call("message_end", { type: "message_end", message: assistant({ usage: raw }) }),
  ).toBeUndefined();
});
