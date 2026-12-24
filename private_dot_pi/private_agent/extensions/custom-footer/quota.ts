import { getAgentDir, type ModelRegistry } from "@earendil-works/pi-coding-agent";
import type { TUI } from "@earendil-works/pi-tui";
import { getCookies, toCookieHeader } from "@steipete/sweet-cookie";
import { execFile } from "node:child_process";
import { createReadStream, type Dirent } from "node:fs";
import { mkdir, readdir, readFile, stat, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import readline from "node:readline";
import { promisify } from "node:util";
import { formatDecimal, formatTokens } from "./utils.js";

const execFileAsync = promisify(execFile);

const CACHE_DIR = join(homedir(), ".cache", "pi-agent-footer");
const PI_AGENT_AUTH_PATH = join(getAgentDir(), "auth.json");
const PI_AGENT_SESSIONS_DIR = join(getAgentDir(), "sessions");
const IS_TERMUX = Boolean(process.env.TERMUX_VERSION);

const SECOND_MS = 1000;
const MINUTE_MS = 60 * SECOND_MS;
const HOUR_MS = 60 * MINUTE_MS;
const DAY_MS = 24 * HOUR_MS;
const FETCH_TIMEOUT_MS = 15 * SECOND_MS;
const BASE_RETRY_DELAY_MS = 30 * SECOND_MS;
const MAX_RETRY_DELAY_MS = 4 * MINUTE_MS;

interface Theme {
  fg(color: string, text: string): string;
}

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

// Xiaomi MiMo pay-as-you-go
interface XiaomiQuota {
  code: number;
  data?: {
    balance: string;
    currency: string;
  };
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

interface AntigravityQuota {
  status?: string;
  command?: {
    data?: {
      groups?: Array<{
        name?: string;
        buckets?: Array<{
          remaining_fraction?: number;
          reset_time?: string | null;
        }>;
      }>;
    };
  };
}

interface GoogleDeveloperQuota {
  remaining: number;
  granted: number;
  currency: string;
  expiresAt?: number;
}

// Fire Pass V2 is unlimited
interface FirepassUsage {
  tokens: number;
  cost: number;
}

interface CachedValue<T> {
  value: T;
  updatedAt: number;
}

interface SourceConfig<T, A = string> {
  cacheTtlMs: number;
  getAuth: (modelRegistry: ModelRegistry) => Promise<A | null>;
  fetch: (auth: A) => Promise<T | null>;
  format: (quota: T, theme: Theme) => string | null;
}

interface Source {
  get(theme: Theme): string | null;
  refresh(tui: TUI, modelRegistry: ModelRegistry): Promise<void>;
}

function fresh<T>(cache: CachedValue<T> | null, ttlMs: number): CachedValue<T> | null {
  if (!cache || !Number.isFinite(cache.updatedAt) || Date.now() - cache.updatedAt >= ttlMs) {
    return null;
  }

  return cache;
}

async function readJson<T>(path: string): Promise<T | null> {
  try {
    const content = await readFile(path, "utf-8");
    return JSON.parse(content) as T;
  } catch {
    return null;
  }
}

async function fetchJson<T>(url: string, token: string): Promise<T | null> {
  try {
    const resp = await fetch(url, {
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
      headers: { Authorization: `Bearer ${token}` },
    });
    if (!resp.ok) return null;
    return (await resp.json()) as T;
  } catch {
    return null;
  }
}

function cachePath(provider: string): string {
  return join(CACHE_DIR, `${provider}-quota.json`);
}

async function readCache<T>(provider: string, ttlMs: number): Promise<CachedValue<T> | null> {
  const cached = await readJson<CachedValue<T>>(cachePath(provider));
  return cached?.value ? fresh(cached, ttlMs) : null;
}

async function writeCache<T>(provider: string, value: T): Promise<void> {
  const path = cachePath(provider);
  await mkdir(CACHE_DIR, { recursive: true });
  await writeFile(
    path,
    JSON.stringify({ value, updatedAt: Date.now() } satisfies CachedValue<T>),
    "utf-8",
  );
}

async function readAuth<T = Record<string, unknown>>(provider: string): Promise<T | null> {
  const auth = await readJson<Record<string, T>>(PI_AGENT_AUTH_PATH);
  return auth?.[provider] ?? null;
}

function formatRemaining(
  date: string | number,
  { coarse = false }: { coarse?: boolean } = {},
): string {
  const time = typeof date === "number" ? date : new Date(date).getTime();
  if (!Number.isFinite(time)) return "?";

  const diff = time - Date.now();

  if (diff < SECOND_MS) {
    return diff <= 0 ? "0s" : "<1s";
  }

  const days = Math.floor(diff / DAY_MS);
  const hours = Math.floor((diff % DAY_MS) / HOUR_MS);
  const minutes = Math.floor((diff % HOUR_MS) / MINUTE_MS);
  const seconds = Math.floor((diff % MINUTE_MS) / SECOND_MS);

  if (days > 0) {
    return hours > 0 && !coarse ? `${days}d${hours}h` : `${days}d`;
  }
  if (hours > 0) {
    return minutes > 0 && !coarse ? `${hours}h${minutes}m` : `${hours}h`;
  }
  if (minutes > 0) {
    return `${minutes}m`;
  }
  return `${seconds}s`;
}

function joinParts(
  parts: Array<string | null | undefined | false>,
  separator = " ",
): string | null {
  const filtered = parts.filter((part): part is string => Boolean(part));
  return filtered.length > 0 ? filtered.join(separator) : null;
}

function toLocalDayKey(d: Date): string {
  const yyyy = d.getFullYear();
  const mm = String(d.getMonth() + 1).padStart(2, "0");
  const dd = String(d.getDate()).padStart(2, "0");
  return `${yyyy}-${mm}-${dd}`;
}

function readNum(v: unknown): number | null {
  if (typeof v === "number") return Number.isFinite(v) ? v : null;
  if (typeof v === "string") {
    const trimmed = v.trim();
    if (!trimmed) return null;
    const n = Number(trimmed);
    return Number.isFinite(n) ? n : null;
  }
  return null;
}

function formatMoney(amount: number, currency: string): string {
  const symbol =
    currency === "USD"
      ? "$"
      : currency === "EUR"
        ? "€"
        : currency === "JPY" || currency === "CNY"
          ? "¥"
          : `${currency} `;
  const formatted = currency === "JPY" ? Math.round(amount).toString() : formatDecimal(amount, 2);
  return `${symbol}${formatted}`;
}

function parseGoogleMoney(value: unknown): { currency: string; amount: number } | null {
  if (!Array.isArray(value) || value.length < 2) return null;
  const currency = value[0];
  if (typeof currency !== "string" || !/^[A-Z]{3}$/.test(currency)) return null;
  const units = value[1] == null ? 0 : readNum(value[1]);
  const nanos = value.length > 2 && value[2] != null ? readNum(value[2]) : 0;
  if (units === null || nanos === null) return null;
  return { currency, amount: units + nanos / 1e9 };
}

function parseGoogleDate(value: unknown): number | undefined {
  const seconds = Array.isArray(value) ? value[0] : undefined;
  return typeof seconds === "number" && Number.isFinite(seconds) && seconds > 0
    ? seconds * 1000
    : undefined;
}

function googlePageValue(html: string, key: string): string | undefined {
  const literal = html.match(new RegExp(`"${key}":("(?:[^"\\\\]|\\\\.)*")`))?.[1];
  if (!literal) return undefined;
  try {
    const value = JSON.parse(literal);
    return typeof value === "string" ? value : undefined;
  } catch {
    return undefined;
  }
}

function findGoogledeveloperResult(text: string, rpcId: string): unknown {
  for (const line of text.split("\n")) {
    if (!line.startsWith("[")) continue;
    let parsed: unknown;
    try {
      parsed = JSON.parse(line);
    } catch {
      continue;
    }
    if (!Array.isArray(parsed)) continue;
    for (const entry of parsed) {
      if (!Array.isArray(entry) || entry[0] !== "wrb.fr" || entry[1] !== rpcId) continue;
      if (typeof entry[2] !== "string") return null;
      try {
        return JSON.parse(entry[2]);
      } catch {
        return null;
      }
    }
  }
  return null;
}

async function fetchGoogleDeveloper(
  url: string,
  cookie: string,
  init: { method?: string; headers?: Record<string, string>; body?: string } = {},
): Promise<Response | null> {
  try {
    const resp = await fetch(url, {
      method: init.method,
      body: init.body,
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
      headers: {
        "User-Agent":
          "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36",
        "Accept-Language": "en-US,en;q=0.9",
        ...init.headers,
        Cookie: cookie,
      },
    });
    return resp.ok ? resp : null;
  } catch {
    return null;
  }
}

async function getGoogleDeveloperCookie(): Promise<string | null> {
  const manual = process.env.GOOGLE_DEVELOPER_COOKIE?.trim();
  if (manual) return manual.replace(/^Cookie:\s*/i, "");
  try {
    const { cookies } = await getCookies({
      url: "https://me.developers.google.com/benefits",
      origins: ["https://google.com/", "https://www.google.com/"],
      timeoutMs: 10_000,
    });
    return toCookieHeader(cookies, { dedupeByName: true }) || null;
  } catch {
    return null;
  }
}

async function fetchGoogleDeveloperQuota(cookie: string): Promise<GoogleDeveloperQuota | null> {
  const origin = "https://me.developers.google.com";
  const emails: string[] = [];

  for (let account = 0; account < 8; account += 1) {
    const page = await fetchGoogleDeveloper(`${origin}/benefits?authuser=${account}`, cookie, {
      headers: { Accept: "text/html" },
    });
    if (!page) break;

    const html = await page.text();
    const token = googlePageValue(html, "SNlM0e");
    const email = googlePageValue(html, "oPEP7c");
    if (!token || !email || emails.includes(email)) break;
    emails.push(email);

    const response = await fetchGoogleDeveloper(
      `${origin}/_/GoogleDeveloperProfile/data/batchexecute?rpcids=Ro0AYc&source-path=%2Fbenefits&hl=en&authuser=${account}&rt=c`,
      cookie,
      {
        method: "POST",
        headers: {
          Accept: "*/*",
          "Content-Type": "application/x-www-form-urlencoded;charset=UTF-8",
          Origin: origin,
          Referer: `${origin}/benefits`,
        },
        body: new URLSearchParams({
          "f.req": JSON.stringify([[["Ro0AYc", "[]", null, "generic"]]]),
          at: token,
        }).toString(),
      },
    );
    if (!response) break;

    const result = findGoogledeveloperResult(await response.text(), "Ro0AYc");
    const list = Array.isArray(result) ? result[0] : null;
    if (!Array.isArray(list)) continue;

    let currency: string | undefined;
    let granted = 0;
    let remaining = 0;
    let expiresAt: number | undefined;
    const now = Date.now();

    for (const rawBenefit of list) {
      if (!Array.isArray(rawBenefit) || rawBenefit[0] !== 19) continue;
      const offer = Array.isArray(rawBenefit[9]) ? rawBenefit[9] : [];
      const billing = Array.isArray(offer[6]) ? offer[6] : [];
      if (billing[1] === null || billing[1] === undefined) continue;

      const expiry = parseGoogleDate(offer[1]);
      if (expiry !== undefined && expiry <= now) continue;

      const grantedMoney = parseGoogleMoney(billing[0]);
      const remainingMoney = parseGoogleMoney(billing[1]);
      if (
        !grantedMoney ||
        !remainingMoney ||
        grantedMoney.amount <= 0 ||
        remainingMoney.currency !== grantedMoney.currency
      ) {
        continue;
      }
      if (currency && currency !== grantedMoney.currency) return null;

      currency = grantedMoney.currency;
      granted += grantedMoney.amount;
      const balance = Math.max(0, remainingMoney.amount);
      remaining += balance;
      if (balance > 0 && expiry !== undefined && (expiresAt === undefined || expiry < expiresAt)) {
        expiresAt = expiry;
      }
    }

    if (currency) {
      return {
        currency,
        granted,
        remaining,
        ...(expiresAt !== undefined ? { expiresAt } : {}),
      };
    }
  }

  return null;
}

// alternative: `firectl --api-key $FIREWORKS_API_KEY billing export-metrics --start-time "2026-05-16" --end-time "2026-05-17"`
async function getDailyFirepassUsage(): Promise<FirepassUsage> {
  const today = toLocalDayKey(new Date());
  const seenEntries = new Set<string>();
  let tokens = 0;
  let cost = 0;

  async function walk(dir: string) {
    let entries: Dirent[] = [];
    try {
      entries = await readdir(dir, { withFileTypes: true });
    } catch {
      return;
    }

    for (const ent of entries) {
      const p = join(dir, ent.name);
      if (ent.isDirectory()) {
        await walk(p);
        continue;
      }
      if (!ent.isFile() || !ent.name.endsWith(".jsonl")) continue;

      try {
        const st = await stat(p);
        const mtimeDate = toLocalDayKey(new Date(st.mtime));
        if (mtimeDate !== today) continue;
      } catch {
        continue;
      }

      try {
        const stream = createReadStream(p, { encoding: "utf8" });
        const rl = readline.createInterface({ input: stream, crlfDelay: Infinity });
        try {
          for await (const line of rl) {
            if (!line.trim()) continue;
            let entry: any;
            try {
              entry = JSON.parse(line);
            } catch {
              continue;
            }

            if (entry.type !== "message") continue;
            const msg = entry.message;
            if (!msg || msg.role !== "assistant") continue;
            if (msg.provider !== "firepass") continue;
            const usage = msg.usage;
            if (!usage) continue;

            // Tokens: prefer direct total, fall back to sum of parts
            const total = readNum(usage.totalTokens);
            let t = 0;
            if (total !== null) {
              t = total;
            } else {
              const input = readNum(usage.input) ?? 0;
              const output = readNum(usage.output) ?? 0;
              const cacheRead = readNum(usage.cacheRead) ?? 0;
              const cacheWrite = readNum(usage.cacheWrite) ?? 0;
              t = input + output + cacheRead + cacheWrite;
            }
            t = Number.isFinite(t) ? t : 0;

            // Cost
            const c = readNum(usage.cost?.total) ?? 0;

            const entryTs = entry.timestamp || msg.timestamp;
            if (!entryTs) continue;
            const entryDate = toLocalDayKey(new Date(entryTs));
            if (entryDate === today) {
              // Forked history must not inflate daily usage; timestamps distinguish short-ID collisions across sessions.
              if (typeof entry.id === "string" && entry.id) {
                const key = JSON.stringify([entry.id, entryTs]);
                if (seenEntries.has(key)) continue;
                seenEntries.add(key);
              }
              tokens += t;
              cost += c;
            }
          }
        } finally {
          rl.close();
          stream.destroy();
        }
      } catch {
        // Skip unreadable files
        continue;
      }
    }
  }

  await walk(PI_AGENT_SESSIONS_DIR);
  return { tokens, cost };
}

function createSource<T, A = string>(provider: string, config: SourceConfig<T, A>): Source {
  let cache: CachedValue<T> | null = null;
  let fetching = false;
  let nextRetryAt = 0;
  let retryDelayMs = BASE_RETRY_DELAY_MS;

  async function load(modelRegistry: ModelRegistry): Promise<CachedValue<T> | null> {
    const cached =
      fresh(cache, config.cacheTtlMs) ?? (await readCache<T>(provider, config.cacheTtlMs));
    if (cached) {
      nextRetryAt = 0;
      retryDelayMs = BASE_RETRY_DELAY_MS;
      return cached;
    }

    const auth = await config.getAuth(modelRegistry);
    if (!auth) {
      nextRetryAt = Date.now() + BASE_RETRY_DELAY_MS;
      retryDelayMs = BASE_RETRY_DELAY_MS;
      return null;
    }

    const quota = await config.fetch(auth);
    if (!quota) {
      nextRetryAt = Date.now() + retryDelayMs;
      retryDelayMs = Math.min(retryDelayMs * 2, MAX_RETRY_DELAY_MS);
      return null;
    }

    retryDelayMs = BASE_RETRY_DELAY_MS;

    const next = { value: quota, updatedAt: Date.now() };
    try {
      await writeCache(provider, quota);
    } catch {
      // Keep the in-memory value even if the disk cache cannot be updated.
    }

    return next;
  }

  return {
    get(theme: Theme): string | null {
      const cached = fresh(cache, config.cacheTtlMs);
      if (!cached) return null;
      try {
        return config.format(cached.value, theme);
      } catch {
        // A quota formatter must never interrupt terminal rendering.
        return null;
      }
    },
    async refresh(tui: TUI, modelRegistry: ModelRegistry): Promise<void> {
      if (fetching || fresh(cache, config.cacheTtlMs)) {
        return;
      }
      if (Date.now() < nextRetryAt) {
        return;
      }

      fetching = true;
      try {
        const next = await load(modelRegistry);
        if (!next) {
          return;
        }

        cache = next;
        nextRetryAt = 0;
        tui.requestRender();
      } catch {
        nextRetryAt = Date.now() + retryDelayMs;
        retryDelayMs = Math.min(retryDelayMs * 2, MAX_RETRY_DELAY_MS);
      } finally {
        fetching = false;
      }
    },
  };
}

const sources: Record<string, Source> = {
  synthetic: createSource("synthetic", {
    cacheTtlMs: MINUTE_MS,
    async getAuth(modelRegistry): Promise<string | null> {
      return (await modelRegistry.getApiKeyForProvider("synthetic")) ?? null;
    },
    async fetch(apiKey: string): Promise<SyntheticQuota | null> {
      const data = await fetchJson<SyntheticQuota>("https://api.synthetic.new/v2/quotas", apiKey);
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
  neuralwatt: createSource("neuralwatt", {
    cacheTtlMs: MINUTE_MS,
    async getAuth(modelRegistry): Promise<string | null> {
      return (await modelRegistry.getApiKeyForProvider("neuralwatt")) ?? null;
    },
    async fetch(apiKey: string): Promise<NeuralwattQuota | null> {
      return fetchJson<NeuralwattQuota>("https://api.neuralwatt.com/v1/quota", apiKey);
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
    cacheTtlMs: MINUTE_MS,
    async getAuth(modelRegistry): Promise<string | null> {
      return (await modelRegistry.getApiKeyForProvider("zai")) ?? null;
    },
    async fetch(apiKey: string): Promise<ZaiQuota | null> {
      const data = await fetchJson<ZaiQuota>(
        "https://api.z.ai/api/monitor/usage/quota/limit",
        apiKey,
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
    cacheTtlMs: MINUTE_MS,
    async getAuth(modelRegistry): Promise<string | null> {
      return (await modelRegistry.getApiKeyForProvider("deepseek")) ?? null;
    },
    async fetch(apiKey: string): Promise<DeepSeekQuota | null> {
      return fetchJson<DeepSeekQuota>("https://api.deepseek.com/user/balance", apiKey);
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
  xiaomi: createSource<XiaomiQuota, string>("xiaomi", {
    cacheTtlMs: MINUTE_MS,
    // TODO: get cookie from browser
    // https://github.com/steipete/CodexBar
    // https://github.com/steipete/sweet-cookie
    // https://github.com/glide-browser/glide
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
  crofai: createSource("crofai", {
    cacheTtlMs: MINUTE_MS,
    async getAuth(modelRegistry): Promise<string | null> {
      return (await modelRegistry.getApiKeyForProvider("crofai")) ?? null;
    },
    async fetch(apiKey: string): Promise<CrofQuota | null> {
      return fetchJson<CrofQuota>("https://crof.ai/usage_api/", apiKey);
    },
    format(quota: CrofQuota, theme: Theme): string | null {
      return theme.fg("accent", `$${formatDecimal(quota.credits, 2)}`);
    },
  }),
  smartaipi: createSource("smartaipi", {
    cacheTtlMs: MINUTE_MS,
    async getAuth(): Promise<string | null> {
      return process.env.SMART_AIPI_TOKEN || null;
    },
    async fetch(token: string): Promise<SmartaipiQuota | null> {
      // https://www.npmjs.com/package/@smart-aipi/mcp
      return fetchJson<SmartaipiQuota>("https://smartaipi.com/api/usage", token);
    },
    format(quota: SmartaipiQuota, theme: Theme): string | null {
      return theme.fg("accent", `$${formatDecimal((quota.credits + quota.free_credits) / 100, 2)}`);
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
  firepass: createSource("firepass", {
    cacheTtlMs: IS_TERMUX ? 5 * MINUTE_MS : MINUTE_MS,
    async getAuth(): Promise<string | null> {
      return "-";
    },
    async fetch(_auth: string): Promise<FirepassUsage | null> {
      return await getDailyFirepassUsage();
    },
    format(data: FirepassUsage, theme: Theme): string | null {
      return joinParts(
        [
          theme.fg("accent", formatTokens(data.tokens)),
          data.cost > 0
            ? theme.fg(
                "dim",
                `$${formatDecimal(data.cost, data.cost < 0.01 ? 4 : data.cost < 1 ? 3 : 2)}`,
              )
            : null,
        ],
        theme.fg("dim", "/"),
      );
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
  hyper: createSource("hyper", {
    cacheTtlMs: MINUTE_MS,
    async getAuth(modelRegistry): Promise<string | null> {
      return (await modelRegistry.getApiKeyForProvider("hyper")) ?? null;
    },
    // https://github.com/charmbracelet/pi-hyper-provider/blob/e9c2a25d33539a3d935a596ee68284223938faa1/src/credits.ts
    async fetch(apiKey: string): Promise<HyperQuota | null> {
      return fetchJson<HyperQuota>("https://hyper.charm.land/v1/credits", apiKey);
    },
    format(quota: HyperQuota, theme: Theme): string | null {
      if (typeof quota.balance !== "number") return null;
      return theme.fg("accent", formatDecimal(quota.balance, 2));
    },
  }),
  coralbricks: createSource("coralbricks", {
    cacheTtlMs: MINUTE_MS,
    async getAuth(modelRegistry): Promise<string | null> {
      return (await modelRegistry.getApiKeyForProvider("coralbricks")) ?? null;
    },
    async fetch(apiKey: string): Promise<CoralbricksQuota | null> {
      return fetchJson<CoralbricksQuota>("https://inference.coralbricks.ai/v1/quota", apiKey);
    },
    format(quota: CoralbricksQuota, theme: Theme): string | null {
      if (typeof quota.balance !== "number") return null;
      return theme.fg("accent", `$${formatDecimal(quota.balance, 2)}`);
    },
  }),
  lyber: createSource("lyber", {
    cacheTtlMs: MINUTE_MS,
    async getAuth(modelRegistry): Promise<string | null> {
      return (await modelRegistry.getApiKeyForProvider("lyber")) ?? null;
    },
    async fetch(apiKey: string): Promise<LyberQuota | null> {
      return fetchJson<LyberQuota>("https://api.lyber.ai/v1/credits", apiKey);
    },
    format(quota: LyberQuota, theme: Theme): string | null {
      const available = readNum(quota.available_micro_usdc);
      return available === null
        ? null
        : theme.fg("accent", `$${formatDecimal(available / 1_000_000, 2)}`);
    },
  }),
  googledeveloper: createSource<GoogleDeveloperQuota>("googledeveloper", {
    cacheTtlMs: 5 * MINUTE_MS,
    async getAuth() {
      return await getGoogleDeveloperCookie();
    },
    async fetch(cookie) {
      return await fetchGoogleDeveloperQuota(cookie);
    },
    format(quota, theme) {
      return `${theme.fg("accent", formatMoney(quota.remaining, quota.currency))}${theme.fg(
        "dim",
        `/${formatMoney(quota.granted, quota.currency)}${quota.expiresAt !== undefined ? `/${formatRemaining(quota.expiresAt, { coarse: true })}` : ""}`,
      )}`;
    },
  }),
  antigravity: createSource<AntigravityQuota>("antigravity", {
    cacheTtlMs: MINUTE_MS,
    async getAuth() {
      // Mirrors pi-antigravity's ACP_BIN env lookup:
      // https://github.com/Rahularya01/pi-antigravity/blob/c888ef63f7027cffa2480c7380b2e81601ad4e7b/src/acp/transport.ts#L56
      // https://github.com/Rahularya01/pi-antigravity/blob/c888ef63f7027cffa2480c7380b2e81601ad4e7b/src/utils/util.ts#L4-L6
      return process.env.ANTIGRAVITY_ACP_BIN?.trim() || process.env.NOAGY_ACP_BIN?.trim() || "agy";
    },
    async fetch(binary) {
      const { stdout } = await execFileAsync(binary, ["usage", "--json"], {
        encoding: "utf8",
        timeout: FETCH_TIMEOUT_MS,
      });
      const usage = JSON.parse(stdout) as AntigravityQuota | null;
      return usage?.status === "SUCCESS" ? usage : null;
    },
    format(quota, theme) {
      const groups = quota.command?.data?.groups;
      if (!Array.isArray(groups)) return null;

      return joinParts(
        groups.map((group) => {
          if (!group || typeof group.name !== "string" || !Array.isArray(group.buckets)) {
            return null;
          }
          const buckets = group.buckets.flatMap((bucket) => {
            const remaining = bucket?.remaining_fraction;
            if (
              typeof remaining !== "number" ||
              !Number.isFinite(remaining) ||
              remaining < 0 ||
              remaining > 1
            ) {
              return [];
            }
            const used = formatDecimal((1 - remaining) * 100, 1);
            const resetAt =
              typeof bucket?.reset_time === "string" ? Date.parse(bucket.reset_time) : NaN;
            return [
              theme.fg("accent", `${used}%`) +
                (Number.isFinite(resetAt) ? theme.fg("dim", `/${formatRemaining(resetAt)}`) : ""),
            ];
          });
          if (buckets.length === 0) return null;

          return joinParts([
            groups.length > 1 &&
              theme.fg("dim", group.name.replace(/\s+models?$/i, "").replace(/\s+and\s+/gi, "/")),
            ...buckets,
          ]);
        }),
      );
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

export function getQuota(
  provider: string | undefined,
  tui: TUI,
  theme: Theme,
  modelRegistry: ModelRegistry,
): string | null {
  const sourceKey =
    provider === "openai"
      ? "openai-codex"
      : provider === "google" || provider === "google-vertex"
        ? "googledeveloper"
        : provider;
  const source = sourceKey ? sources[sourceKey] : null;
  if (!source) {
    return null;
  }

  const quota = source.get(theme);
  void source.refresh(tui, modelRegistry);
  return quota;
}
