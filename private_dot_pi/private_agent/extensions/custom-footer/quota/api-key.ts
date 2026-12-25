import type { ModelRegistry } from "@earendil-works/pi-coding-agent";
import { formatDecimal, formatRemaining } from "../utils.js";
import { createSource, fetchJson, joinParts, readNum, type Source, type Theme } from "./index.js";

interface SyntheticQuota {
  rollingFiveHourLimit: {
    max: number;
    remaining: number;
    nextTickAt: string;
  };
  weeklyTokenLimit: {
    nextRegenAt: string;
    percentRemaining: number;
  };
}

// https://docs.neuralwatt.com/api/quota
interface NeuralwattQuota {
  balance: {
    total_credits_usd: number;
    credits_used_usd: number;
  };
  daily_free_energy?: {
    kwh_included: number;
    kwh_used: number;
    reset_at: string;
  } | null;
}

interface ZaiQuota {
  data: {
    limits: Array<{
      type: "TOKENS_LIMIT" | "TIME_LIMIT";
      percentage: number;
      nextResetTime?: number;
    }>;
  };
}

interface DeepSeekQuota {
  balance_infos: Array<{
    currency: "CNY" | "USD";
    total_balance: string;
  }>;
}

interface CrofQuota {
  credits: number;
}

interface HyperQuota {
  balance?: number;
}

interface CoralbricksQuota {
  balance?: number;
}

// https://www.lyber.ai/docs/api/credits/
interface LyberQuota {
  available_micro_usdc: number;
}

interface SmartaipiQuota {
  credits: number;
  free_credits: number;
}

function apiKeyAuth(provider: string) {
  return async (modelRegistry: ModelRegistry): Promise<string | null> =>
    (await modelRegistry.getApiKeyForProvider(provider)) ?? null;
}

export function createApiKeySources(): Record<string, Source> {
  return {
    synthetic: createSource("synthetic", {
      getAuth: apiKeyAuth("synthetic"),
      async fetch(apiKey: string, signal: AbortSignal): Promise<SyntheticQuota | null> {
        const data = await fetchJson<SyntheticQuota>(
          "https://api.synthetic.new/v2/quotas",
          apiKey,
          signal,
        );
        return data?.rollingFiveHourLimit ? data : null;
      },
      format(quota: SyntheticQuota, theme: Theme): string | null {
        const fiveHour = quota.rollingFiveHourLimit;
        const weekly = quota.weeklyTokenLimit;
        return joinParts([
          `${theme.fg("accent", `${Math.round(fiveHour.max - fiveHour.remaining)}`)}${theme.fg("dim", `/${fiveHour.max}/${formatRemaining(fiveHour.nextTickAt)}`)}`,
          `${theme.fg("accent", `${formatDecimal(100 - weekly.percentRemaining, 1)}%`)}${theme.fg("dim", `/${formatRemaining(weekly.nextRegenAt)}`)}`,
        ]);
      },
    }),
    neuralwatt: createSource("neuralwatt", {
      getAuth: apiKeyAuth("neuralwatt"),
      async fetch(apiKey: string, signal: AbortSignal): Promise<NeuralwattQuota | null> {
        return fetchJson<NeuralwattQuota>("https://api.neuralwatt.com/v1/quota", apiKey, signal);
      },
      format(quota: NeuralwattQuota, theme: Theme): string | null {
        const { balance, daily_free_energy: free } = quota;
        return joinParts([
          free && Number.isFinite(free.kwh_used) && Number.isFinite(free.kwh_included)
            ? `${theme.fg("accent", `${formatDecimal(free.kwh_used * 1000, 2)}Wh`)}${theme.fg(
                "dim",
                `/${formatDecimal(free.kwh_included * 1000, 2)}Wh/${formatRemaining(free.reset_at)}`,
              )}`
            : null,
          `${theme.fg("accent", `$${formatDecimal(balance.credits_used_usd, 2)}`)}${theme.fg("dim", `/$${formatDecimal(balance.total_credits_usd, 2)}`)}`,
        ]);
      },
    }),
    zai: createSource("zai", {
      getAuth: apiKeyAuth("zai"),
      async fetch(apiKey: string, signal: AbortSignal): Promise<ZaiQuota | null> {
        const data = await fetchJson<ZaiQuota>(
          "https://api.z.ai/api/monitor/usage/quota/limit",
          apiKey,
          signal,
        );
        return data?.data?.limits ? data : null;
      },
      format(quota: ZaiQuota, theme: Theme): string | null {
        const tokens: string[] = [];
        const mcp: string[] = [];
        for (const limit of quota.data.limits) {
          if (limit.type === "TOKENS_LIMIT") {
            tokens.push(
              limit.nextResetTime
                ? `${theme.fg("accent", `${limit.percentage}%`)}${theme.fg("dim", `/${formatRemaining(limit.nextResetTime)}`)}`
                : theme.fg("accent", `${limit.percentage}%`),
            );
          } else if (limit.type === "TIME_LIMIT" && limit.percentage > 0) {
            mcp.push(theme.fg("muted", `${limit.percentage}%`));
          }
        }
        return joinParts([...tokens, ...mcp]);
      },
    }),
    deepseek: createSource("deepseek", {
      getAuth: apiKeyAuth("deepseek"),
      async fetch(apiKey: string, signal: AbortSignal): Promise<DeepSeekQuota | null> {
        return fetchJson<DeepSeekQuota>("https://api.deepseek.com/user/balance", apiKey, signal);
      },
      format(quota: DeepSeekQuota, theme: Theme): string | null {
        return joinParts(
          quota.balance_infos
            .filter((b) => parseFloat(b.total_balance) > 0)
            .map((b) => {
              const symbol = b.currency === "CNY" ? "¥" : "$";
              return `${theme.fg("accent", `${symbol}${parseFloat(b.total_balance).toFixed(2)}`)}`;
            }),
        );
      },
    }),
    crofai: createSource("crofai", {
      getAuth: apiKeyAuth("crofai"),
      async fetch(apiKey: string, signal: AbortSignal): Promise<CrofQuota | null> {
        return fetchJson<CrofQuota>("https://crof.ai/usage_api/", apiKey, signal);
      },
      format(quota: CrofQuota, theme: Theme): string | null {
        return theme.fg("accent", `$${formatDecimal(quota.credits, 2)}`);
      },
    }),
    smartaipi: createSource("smartaipi", {
      async getAuth(): Promise<string | null> {
        return process.env.SMART_AIPI_TOKEN || null;
      },
      async fetch(token: string, signal: AbortSignal): Promise<SmartaipiQuota | null> {
        // https://www.npmjs.com/package/@smart-aipi/mcp
        return fetchJson<SmartaipiQuota>("https://smartaipi.com/api/usage", token, signal);
      },
      format(quota: SmartaipiQuota, theme: Theme): string | null {
        return theme.fg(
          "accent",
          `$${formatDecimal((quota.credits + quota.free_credits) / 100, 2)}`,
        );
      },
    }),
    hyper: createSource("hyper", {
      getAuth: apiKeyAuth("hyper"),
      // https://github.com/charmbracelet/pi-hyper-provider/blob/e9c2a25d33539a3d935a596ee68284223938faa1/src/credits.ts
      async fetch(apiKey: string, signal: AbortSignal): Promise<HyperQuota | null> {
        return fetchJson<HyperQuota>("https://hyper.charm.land/v1/credits", apiKey, signal);
      },
      format(quota: HyperQuota, theme: Theme): string | null {
        if (typeof quota.balance !== "number") return null;
        return theme.fg("accent", formatDecimal(quota.balance, 2));
      },
    }),
    coralbricks: createSource("coralbricks", {
      getAuth: apiKeyAuth("coralbricks"),
      async fetch(apiKey: string, signal: AbortSignal): Promise<CoralbricksQuota | null> {
        return fetchJson<CoralbricksQuota>(
          "https://inference.coralbricks.ai/v1/quota",
          apiKey,
          signal,
        );
      },
      format(quota: CoralbricksQuota, theme: Theme): string | null {
        if (typeof quota.balance !== "number") return null;
        return theme.fg("accent", `$${formatDecimal(quota.balance, 2)}`);
      },
    }),
    lyber: createSource("lyber", {
      getAuth: apiKeyAuth("lyber"),
      async fetch(apiKey: string, signal: AbortSignal): Promise<LyberQuota | null> {
        return fetchJson<LyberQuota>("https://api.lyber.ai/v1/credits", apiKey, signal);
      },
      format(quota: LyberQuota, theme: Theme): string | null {
        const available = readNum(quota.available_micro_usdc);
        return available === null
          ? null
          : theme.fg("accent", `$${formatDecimal(available / 1_000_000, 2)}`);
      },
    }),
  };
}
