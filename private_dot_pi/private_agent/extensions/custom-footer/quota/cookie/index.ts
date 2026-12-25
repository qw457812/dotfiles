import { formatDecimal, formatRemaining } from "../../utils.js";
import { createSource, joinParts, type Source, type Theme } from "../index.js";
import {
  fetchGoogleDeveloperQuota,
  formatGoogleDeveloperQuota,
  getGoogleDeveloperQuotaAuth,
  type GoogleDeveloperQuota,
  type GoogleDeveloperQuotaAuth,
} from "./googledeveloper.js";

const MINUTE_MS = 60_000;
const FETCH_TIMEOUT_MS = 15_000;

// Xiaomi MiMo pay-as-you-go
interface XiaomiQuota {
  code: number;
  data?: {
    balance: string;
    currency: string;
  };
}

interface FreemodelQuotaWindow {
  usedCents: number;
  limitCents: number;
  resetsAt?: number;
}

interface FreemodelQuota {
  totalRequests?: number;
  totalTokens?: number;
  todayCacheReadTokens?: number;
  todayCacheWriteTokens?: number;
  window5h?: FreemodelQuotaWindow;
  windowWeek?: FreemodelQuotaWindow;
}

export function createCookieSources(): Record<string, Source> {
  return {
    xiaomi: createSource<XiaomiQuota, string>("xiaomi", {
      cacheTtlMs: MINUTE_MS,
      // TODO: get cookie from browser, see https://github.com/steipete/CodexBar
      async getAuth(): Promise<string | null> {
        // Manual cookie import
        // 1. Open `https://platform.xiaomimimo.com/#/console/balance`
        // 2. Copy a `Cookie:` header from your browser’s Network tab
        return process.env.XIAOMI_MIMO_COOKIE || null;
      },
      async fetch(cookie: string): Promise<XiaomiQuota | null> {
        // Ref: https://github.com/steipete/CodexBar/blob/ad33b32773bd6087cbb932ff60ae493008063cc4/Sources/CodexBarCore/Providers/MiMo/MiMoUsageFetcher.swift
        try {
          const resp = await fetch("https://platform.xiaomimimo.com/api/v1/balance", {
            signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
            headers: {
              Accept: "application/json, text/plain, */*",
              "Accept-Language": "en-US,en;q=0.9",
              Cookie: cookie,
              Origin: "https://platform.xiaomimimo.com",
              Referer: "https://platform.xiaomimimo.com/#/console/balance",
              "User-Agent":
                "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36",
              "x-timeZone": "UTC+01:00",
            },
          });
          if (!resp.ok) return null;
          const json = (await resp.json()) as XiaomiQuota;
          if (!json?.data || json.code !== 0) return null;
          return json;
        } catch {
          return null;
        }
      },
      format(quota: XiaomiQuota, theme: Theme): string | null {
        const { currency, balance } = quota.data!;
        const symbol = currency === "CNY" ? "¥" : "$";
        return theme.fg("accent", `${symbol}${formatDecimal(parseFloat(balance), 2)}`);
      },
    }),
    freemodel: createSource<FreemodelQuota, string>("freemodel", {
      cacheTtlMs: MINUTE_MS,
      async getAuth(): Promise<string | null> {
        return process.env.FREEMODEL_COOKIE || null;
      },
      async fetch(cookie: string): Promise<FreemodelQuota | null> {
        // Ref: https://github.com/zhezzma/freemodel-proxy/blob/30e40671127b6fd8538fac220246f7a309a8e0cc/src/usage.js#L64-L73
        try {
          const resp = await fetch("https://freemodel.dev/api/usage", {
            method: "GET",
            signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
            headers: {
              accept: "*/*",
              "cache-control": "no-cache",
              pragma: "no-cache",
              cookie,
              referer: "https://freemodel.dev/dashboard/usage",
            },
          });
          if (!resp.ok) return null;

          const json = (await resp.json()) as FreemodelQuota;
          return json?.window5h || json?.windowWeek ? json : null;
        } catch {
          return null;
        }
      },
      format(quota: FreemodelQuota, theme: Theme): string | null {
        const formatWindow = (w: FreemodelQuotaWindow | undefined): string | null => {
          if (!w) return null;

          const resetAt =
            typeof w.resetsAt === "number" && Number.isFinite(w.resetsAt)
              ? formatRemaining(w.resetsAt * 1000)
              : "?";
          return `${theme.fg("accent", `$${formatDecimal(w.usedCents / 100, 2)}`)}${theme.fg("dim", `/$${formatDecimal(w.limitCents / 100, 2)}/${resetAt}`)}`;
        };

        return joinParts([formatWindow(quota.window5h), formatWindow(quota.windowWeek)]);
      },
    }),
    googledeveloper: createSource<GoogleDeveloperQuota, GoogleDeveloperQuotaAuth>(
      "googledeveloper",
      {
        cacheTtlMs: 5 * MINUTE_MS,
        async getAuth() {
          return getGoogleDeveloperQuotaAuth();
        },
        async fetch(auth) {
          return fetchGoogleDeveloperQuota(auth, FETCH_TIMEOUT_MS);
        },
        format: formatGoogleDeveloperQuota,
      },
    ),
  };
}
