import { getAgentDir } from "@earendil-works/pi-coding-agent";
import { join } from "node:path";
import { formatDecimal, formatRemaining } from "../utils.js";
import { createSource, fetchJson, joinParts, readJson, type Source, type Theme } from "./index.js";

const PI_AGENT_AUTH_PATH = join(getAgentDir(), "auth.json");
const MINUTE_MS = 60_000;
const FETCH_TIMEOUT_MS = 15_000;

interface CopilotQuota {
  quota_snapshots: {
    premium_interactions: {
      entitlement: number;
      remaining: number;
    };
  };
  quota_reset_date_utc: string;
}

interface CodexQuotaWindow {
  used_percent: number;
  reset_at: number;
}

interface CodexQuota {
  quota: {
    rate_limit?: {
      primary_window?: CodexQuotaWindow | null;
      secondary_window?: CodexQuotaWindow | null;
    } | null;
    rate_limit_reset_credits?: {
      available_count?: number;
    } | null;
  } | null;
  reset: {
    available_count?: number;
    credits?: Array<{
      status?: string;
      expires_at?: string | null;
    }> | null;
  } | null;
}

interface CodebuddyQuota {
  code: number;
  data: {
    credit: number;
    limitNum: number;
    cycleResetTime: string;
  };
}

interface CommandCodeQuotaWindow {
  used: number;
  cap: number;
  resetAt?: number | string | null;
}

interface CommandCodeQuota {
  quota: {
    credits?: {
      monthlyCredits?: number;
      purchasedCredits?: number;
      freeCredits?: number;
    };
    windowLimits?: {
      fiveHour?: CommandCodeQuotaWindow;
      weekly?: CommandCodeQuotaWindow;
    };
  };
  sub?: {
    currentPeriodEnd?: string;
  } | null;
}

interface CodebuddyQuotaAuth {
  access: string;
  enterpriseId?: string;
}

// https://github.com/mikeyobrien/pi-provider-kiro/blob/0899ed9c823e3bea592f642472f134f4439e4fee/src/usage.ts
interface KiroQuota {
  usageBreakdownList: Array<{
    currentUsageWithPrecision: number;
    usageLimitWithPrecision: number;
    nextDateReset: number;
  }>;
}

interface KiroQuotaAuth {
  access: string;
  region: string;
  profileArn: string;
}

async function readAuth<T = Record<string, unknown>>(provider: string): Promise<T | null> {
  const auth = await readJson<Record<string, T>>(PI_AGENT_AUTH_PATH);
  return auth?.[provider] ?? null;
}

export function createOAuthSources(): Record<string, Source> {
  return {
    "github-copilot": createSource("github-copilot", {
      cacheTtlMs: MINUTE_MS,
      async getAuth(): Promise<string | null> {
        // curl -s "https://api.github.com/copilot_internal/user" -H "Authorization: Bearer $(jq -r '.[] | select(.oauth_token) | .oauth_token' ~/.config/github-copilot/apps.json | head -1)"
        return (await readAuth<{ refresh?: string }>("github-copilot"))?.refresh ?? null;
      },
      async fetch(token: string): Promise<CopilotQuota | null> {
        return fetchJson<CopilotQuota>("https://api.github.com/copilot_internal/user", token);
      },
      format(quota: CopilotQuota, theme: Theme): string | null {
        const premium = quota.quota_snapshots.premium_interactions;
        return `${theme.fg("accent", `${premium.entitlement - premium.remaining}`)}${theme.fg("dim", `/${premium.entitlement} ${formatRemaining(quota.quota_reset_date_utc)}`)}`;
      },
    }),
    "openai-codex": createSource("openai-codex", {
      cacheTtlMs: MINUTE_MS,
      async getAuth(modelRegistry): Promise<string | null> {
        // curl -s -H "Authorization: Bearer $(cat ~/.codex/auth.json | jq -r '.tokens.access_token')" "https://chatgpt.com/backend-api/wham/usage" | jq .
        return (await modelRegistry.getApiKeyForProvider("openai-codex")) ?? null;
      },
      async fetch(token: string): Promise<CodexQuota | null> {
        const quota = await fetchJson<CodexQuota["quota"]>(
          "https://chatgpt.com/backend-api/wham/usage",
          token,
        );
        if (!quota) {
          return null;
        }
        const reset =
          quota.rate_limit_reset_credits?.available_count !== 0
            ? await fetchJson<CodexQuota["reset"]>(
                "https://chatgpt.com/backend-api/wham/rate-limit-reset-credits",
                token,
              )
            : null;
        return { quota, reset };
      },
      format(quota: CodexQuota, theme: Theme): string | null {
        const rateLimit = quota.quota?.rate_limit;
        if (!rateLimit) {
          return null;
        }

        const formatWindow = (window: CodexQuotaWindow | null | undefined): string | null =>
          window
            ? `${theme.fg("accent", `${window.used_percent}%`)}${theme.fg("dim", `/${formatRemaining(window.reset_at * 1000)}`)}`
            : null;

        const resetCount =
          quota.reset?.available_count ?? quota.quota?.rate_limit_reset_credits?.available_count;
        const resetExpiresAt = (quota.reset?.credits ?? [])
          .filter((credit) => credit.status === "available" && credit.expires_at)
          .map((credit) => Date.parse(credit.expires_at!))
          .filter((expiresAt): expiresAt is number => Number.isFinite(expiresAt))
          .sort((a, b) => a - b);

        return joinParts([
          formatWindow(rateLimit.primary_window),
          formatWindow(rateLimit.secondary_window),
          resetCount !== undefined && resetCount > 0
            ? [
                theme.fg("accent", `${resetCount}`),
                ...resetExpiresAt.map((expiresAt, index) =>
                  theme.fg("dim", formatRemaining(expiresAt, { coarse: index > 0 })),
                ),
              ].join(theme.fg("dim", "/"))
            : null,
        ]);
      },
    }),
    // Ref: https://github.com/patlux/pi-commandcode-provider/blob/96356698fa046f0e14cd9bdf622454aa8ff4750a/src/quota.ts
    commandcode: createSource("commandcode", {
      cacheTtlMs: MINUTE_MS,
      async getAuth(modelRegistry): Promise<string | null> {
        return (await modelRegistry.getApiKeyForProvider("commandcode")) ?? null;
      },
      async fetch(token: string): Promise<CommandCodeQuota | null> {
        const [quota, sub] = await Promise.all([
          fetchJson<CommandCodeQuota["quota"]>(
            "https://api.commandcode.ai/v1/billing/credits",
            token,
          ),
          fetchJson<{ data?: CommandCodeQuota["sub"] }>(
            "https://api.commandcode.ai/v1/billing/subscriptions",
            token,
          ),
        ]);
        return quota ? { quota, sub: sub?.data ?? null } : null;
      },
      format(quota: CommandCodeQuota, theme: Theme): string | null {
        const credits =
          (quota.quota.credits?.monthlyCredits ?? 0) +
          (quota.quota.credits?.purchasedCredits ?? 0) +
          (quota.quota.credits?.freeCredits ?? 0);

        const formatWindow = (window: CommandCodeQuotaWindow | undefined): string | null => {
          if (!window || !Number.isFinite(window.used) || !Number.isFinite(window.cap)) return null;
          const resetAt =
            window.resetAt !== undefined && window.resetAt !== null
              ? formatRemaining(window.resetAt)
              : "?";
          return `${theme.fg("accent", formatDecimal(window.used, 2))}${theme.fg("dim", `/${window.cap}/${resetAt}`)}`;
        };

        return joinParts([
          formatWindow(quota.quota.windowLimits?.fiveHour),
          formatWindow(quota.quota.windowLimits?.weekly),
          joinParts(
            [
              theme.fg("accent", formatDecimal(credits, 2)),
              quota.sub?.currentPeriodEnd
                ? theme.fg("dim", formatRemaining(quota.sub.currentPeriodEnd))
                : null,
            ],
            theme.fg("dim", "/"),
          ),
        ]);
      },
    }),
    codebuddy: createSource<CodebuddyQuota, CodebuddyQuotaAuth>("codebuddy", {
      cacheTtlMs: MINUTE_MS,
      async getAuth(modelRegistry): Promise<CodebuddyQuotaAuth | null> {
        try {
          const authResult = await modelRegistry.getProviderAuth("codebuddy");
          const access = authResult?.auth.apiKey;
          if (!access) return null;
          const enterpriseId =
            Object.entries(authResult?.auth.headers ?? {}).find(
              ([name]) => name.toLowerCase() === "x-enterprise-id",
            )?.[1] || undefined;
          return { access, enterpriseId };
        } catch {
          return null;
        }
      },
      async fetch(auth): Promise<CodebuddyQuota | null> {
        try {
          // https://www.codebuddy.cn/profile/usage
          // Opaque `ck_` keys need the /v2 prefix; the unprefixed route 401s them at the
          // gateway while still accepting OAuth JWTs.
          const resp = await fetch(
            "https://www.codebuddy.cn/v2/billing/meter/get-enterprise-user-usage",
            {
              method: "POST",
              signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
              headers: {
                Authorization: `Bearer ${auth.access}`,
                ...(auth.enterpriseId ? { "X-Enterprise-Id": auth.enterpriseId } : {}),
              },
              body: "{}",
            },
          );
          if (!resp.ok) return null;
          const json = (await resp.json()) as CodebuddyQuota;
          if (!json?.data || json.code !== 0) return null;
          return json;
        } catch {
          return null;
        }
      },
      format(quota: CodebuddyQuota, theme: Theme): string | null {
        const { credit, limitNum, cycleResetTime } = quota.data;
        return joinParts([
          `${theme.fg("accent", formatDecimal(credit, 2))}${theme.fg("dim", `/${formatDecimal(limitNum, 2)}`)}`,
          theme.fg("dim", formatRemaining(Date.parse(cycleResetTime.replace(" ", "T")))),
        ]);
      },
    }),
    kiro: createSource<KiroQuota, KiroQuotaAuth>("kiro", {
      cacheTtlMs: MINUTE_MS,
      async getAuth(modelRegistry): Promise<KiroQuotaAuth | null> {
        const access = await modelRegistry.getApiKeyForProvider("kiro");
        if (!access) return null;
        // Read provider metadata only after Pi has refreshed the stored credential.
        const stored = await readAuth<{ region?: string; profileArn?: string }>("kiro");
        const region = stored?.region?.trim().toLowerCase();
        if (!region || !stored?.profileArn) return null;
        return { access, region, profileArn: stored.profileArn };
      },
      // https://github.com/mikeyobrien/pi-provider-kiro/blob/0899ed9c823e3bea592f642472f134f4439e4fee/src/management.ts#L340-L366
      async fetch(auth): Promise<KiroQuota | null> {
        try {
          const url = new URL(`https://management.${auth.region}.kiro.dev/Get-Usage-Limits`);
          url.search = new URLSearchParams({
            profileArn: auth.profileArn,
            origin: "KIRO_CLI",
            resourceType: "CREDIT",
            isEmailRequired: "false",
          }).toString();
          const resp = await fetch(url, {
            method: "GET",
            signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
            headers: {
              Accept: "application/json",
              Authorization: `Bearer ${auth.access}`,
            },
          });
          if (!resp.ok) return null;
          const quota = (await resp.json()) as KiroQuota;
          return Array.isArray(quota?.usageBreakdownList) ? quota : null;
        } catch {
          return null;
        }
      },
      format(quota: KiroQuota, theme: Theme): string | null {
        return joinParts(
          quota.usageBreakdownList.map((b) =>
            joinParts([
              `${theme.fg("accent", formatDecimal(b.currentUsageWithPrecision, 2))}${theme.fg("dim", `/${formatDecimal(b.usageLimitWithPrecision, 2)}`)}`,
              theme.fg("dim", formatRemaining(b.nextDateReset * 1000)),
            ]),
          ),
        );
      },
    }),
  };
}
