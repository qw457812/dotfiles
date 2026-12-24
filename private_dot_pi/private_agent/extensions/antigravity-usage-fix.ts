/**
 * Work around pi-antigravity reporting the cumulative per-turn ACP bill as
 * `usage.totalTokens` and `input + cacheRead` exceeding the context window (#178).
 *
 * Pi extensions cannot see ACP `usage_update.used`, so this local workaround
 * estimates context from the batch-averaged cache read and clamps the
 * billing-shaped input fields before Pi checks overflow/compaction. Cost is
 * left based on the original raw counts. Only Pi-bridged `toolUse` batches are
 * visible here, and this workaround should be removed once #178 is fixed.
 */

import type { Usage } from "@earendil-works/pi-ai";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";

const ANTIGRAVITY_PROVIDER = "antigravity";

export function correctAntigravityUsage(
  usage: Usage,
  toolBatches: number,
  contextWindow: number,
): Usage {
  if (toolBatches <= 0 || !Number.isFinite(usage.totalTokens) || usage.totalTokens <= 0) {
    return usage;
  }

  const input = usage.input;
  const output = usage.output;
  const cacheRead = usage.cacheRead;
  const cacheWrite = usage.cacheWrite;
  const totalTokens = input + output + cacheWrite + Math.ceil(cacheRead / (toolBatches + 1));
  const corrected: Usage = {
    ...usage,
    totalTokens,
    cost: { ...usage.cost },
  };

  if (contextWindow > 0 && totalTokens > 0 && totalTokens <= contextWindow) {
    const rawInput = input + cacheRead;
    if (rawInput > contextWindow) {
      const nonInput = Math.max(0, output) + Math.max(0, cacheWrite);
      const target = nonInput < totalTokens ? totalTokens - nonInput : totalTokens;
      const scaledInput = Math.min(target, Math.max(0, Math.round((input / rawInput) * target)));
      corrected.input = scaledInput;
      corrected.cacheRead = target - scaledInput;
    }
  }

  return corrected;
}

export default function (pi: ExtensionAPI) {
  let toolBatches = 0;

  pi.on("agent_start", () => {
    toolBatches = 0;
  });

  pi.on("message_end", (event, ctx) => {
    const message = event.message;
    if (message.role !== "assistant" || message.provider !== ANTIGRAVITY_PROVIDER) {
      return;
    }

    if (message.stopReason === "toolUse") {
      toolBatches += 1;
      return;
    }

    if (message.stopReason !== "stop" && message.stopReason !== "length") {
      return;
    }

    const corrected = correctAntigravityUsage(
      message.usage,
      toolBatches,
      ctx.model?.contextWindow ?? 0,
    );
    if (corrected === message.usage) return;

    return {
      message: {
        ...message,
        usage: corrected,
      },
    };
  });
}
