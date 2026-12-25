import { getCookies, toCookieHeader, type BrowserName } from "@steipete/sweet-cookie";

const ORIGIN = "https://me.developers.google.com";
const BENEFITS_URL = `${ORIGIN}/benefits`;
const RPC_ID = "Ro0AYc";
const MAX_ACCOUNTS = 8;
const COOKIE_TIMEOUT_MS = 10_000;
const DEFAULT_BROWSERS: readonly BrowserName[] = ["chrome", "firefox"];
const USER_AGENT =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36";

export interface GoogleDeveloperQuota {
  currency: string;
  granted: number;
  remaining: number;
  expiresAt?: number;
}

export type GoogleDeveloperAuth = { cookie: string } | { browser: true };

type HttpResult = { kind: "ok"; text: string } | { kind: "denied" } | { kind: "abort" };
type RpcResult = { kind: "ok"; payload: unknown } | { kind: "rpc-error" } | { kind: "invalid" };
type CreditSummary =
  | { kind: "ok"; quota: GoogleDeveloperQuota }
  | { kind: "none" }
  | { kind: "invalid" };
type SessionResult =
  | { kind: "ok"; quota: GoogleDeveloperQuota }
  | { kind: "rejected" }
  | { kind: "no-credit" }
  | { kind: "abort" };

const moneyFormatters = new Map<string, Intl.NumberFormat>();

export function formatMoney(amount: number, currency: string): string {
  let formatter = moneyFormatters.get(currency);
  if (!formatter) {
    formatter = new Intl.NumberFormat("en-US", {
      style: "currency",
      currency,
      currencyDisplay: "narrowSymbol",
      minimumFractionDigits: 0,
      useGrouping: false,
    });
    moneyFormatters.set(currency, formatter);
  }
  return formatter.format(amount);
}

function safeJsonParse(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

function parseSafeInt(value: unknown): number | null {
  if (value === null || value === undefined) return 0;
  return typeof value === "number" && Number.isSafeInteger(value) ? value : null;
}

// Google Money arrays omit zero units and nanos (e.g. ["EUR"] means €0).
function parseMoney(value: unknown): { currency: string; amount: number } | null {
  if (!Array.isArray(value) || value.length < 1) return null;
  const [currency, units, nanos] = value;
  if (typeof currency !== "string" || !/^[A-Z]{3}$/.test(currency)) return null;
  const whole = parseSafeInt(units);
  const fraction = parseSafeInt(nanos);
  if (whole === null || fraction === null) return null;
  return { currency, amount: whole + fraction / 1e9 };
}

function parseTimestamp(value: unknown): number | undefined {
  const seconds = Array.isArray(value) ? value[0] : undefined;
  return typeof seconds === "number" && Number.isSafeInteger(seconds) && seconds > 0
    ? seconds * 1000
    : undefined;
}

function readPageValue(html: string, key: string): string | undefined {
  const literal = html.match(new RegExp(`"${key}":("(?:[^"\\\\]|\\\\.)*")`))?.[1];
  if (!literal) return undefined;
  const value = safeJsonParse(literal);
  return typeof value === "string" ? value : undefined;
}

function parseBatchExecutePayload(text: string): RpcResult {
  for (const line of text.split("\n")) {
    if (!line.startsWith("[")) continue;
    const chunk = safeJsonParse(line);
    if (!Array.isArray(chunk)) return { kind: "invalid" };
    for (const entry of chunk) {
      if (!Array.isArray(entry) || entry[0] !== "wrb.fr" || entry[1] !== RPC_ID) continue;
      if (typeof entry[2] !== "string") return { kind: "rpc-error" };
      const payload = safeJsonParse(entry[2]);
      return payload === undefined ? { kind: "invalid" } : { kind: "ok", payload };
    }
  }
  return { kind: "invalid" };
}

function summarizeCredits(payload: unknown, now = Date.now()): CreditSummary {
  if (!Array.isArray(payload)) return { kind: "invalid" };
  const benefits = payload[0] ?? [];
  if (!Array.isArray(benefits)) return { kind: "invalid" };

  let currency: string | undefined;
  let granted = 0;
  let remaining = 0;
  let expiresAt: number | undefined;

  for (const benefit of benefits) {
    if (!Array.isArray(benefit)) return { kind: "invalid" };
    // Benefit type 19 is the monthly Gen AI & Cloud credit for Google AI Pro/Ultra.
    if (benefit[0] !== 19) continue;

    const offer = benefit[9] ?? [];
    if (!Array.isArray(offer)) return { kind: "invalid" };
    const billing = offer[6] ?? [];
    if (!Array.isArray(billing)) return { kind: "invalid" };
    if (billing[1] === null || billing[1] === undefined) continue;

    const expiry = parseTimestamp(offer[1]);
    if (expiry !== undefined && expiry <= now) continue;

    const grantedMoney = parseMoney(billing[0]);
    const remainingMoney = parseMoney(billing[1]);
    if (
      !grantedMoney ||
      !remainingMoney ||
      grantedMoney.amount <= 0 ||
      remainingMoney.currency !== grantedMoney.currency
    ) {
      return { kind: "invalid" };
    }
    if (currency && currency !== grantedMoney.currency) return { kind: "invalid" };

    currency = grantedMoney.currency;
    granted += grantedMoney.amount;
    const balance = Math.max(0, remainingMoney.amount);
    remaining += balance;
    if (balance > 0 && expiry !== undefined && (expiresAt === undefined || expiry < expiresAt)) {
      expiresAt = expiry;
    }
  }

  if (!currency) return { kind: "none" };
  return {
    kind: "ok",
    quota: {
      currency,
      granted,
      remaining,
      ...(expiresAt !== undefined ? { expiresAt } : {}),
    },
  };
}

async function requestText(
  url: string,
  cookie: string,
  timeoutMs: number,
  init: { method?: string; headers?: Record<string, string>; body?: string } = {},
): Promise<HttpResult> {
  try {
    const resp = await fetch(url, {
      method: init.method,
      body: init.body,
      redirect: "manual",
      signal: AbortSignal.timeout(timeoutMs),
      headers: {
        "User-Agent": USER_AGENT,
        "Accept-Language": "en-US,en;q=0.9",
        ...init.headers,
        Cookie: cookie,
      },
    });
    if (resp.status === 200) return { kind: "ok", text: await resp.text() };
    if ((resp.status >= 300 && resp.status < 400) || resp.status === 401 || resp.status === 403) {
      return { kind: "denied" };
    }
    return { kind: "abort" };
  } catch {
    return { kind: "abort" };
  }
}

// Ref: https://github.com/steipete/CodexBar/blob/27646758e744a8002b567ec13bbfb94835a7cdc4/Sources/CodexBarCore/Resources/Plugins/googledeveloper.ts
async function fetchSessionQuota(cookie: string, timeoutMs: number): Promise<SessionResult> {
  const seenEmails = new Set<string>();
  let signedIn = false;

  for (let account = 0; account < MAX_ACCOUNTS; account += 1) {
    const page = await requestText(`${BENEFITS_URL}?authuser=${account}`, cookie, timeoutMs, {
      headers: { Accept: "text/html" },
    });
    if (page.kind === "abort") return { kind: "abort" };
    if (page.kind === "denied") return { kind: signedIn ? "no-credit" : "rejected" };

    const token = readPageValue(page.text, "SNlM0e");
    const email = readPageValue(page.text, "oPEP7c");
    if (!token || !email || seenEmails.has(email)) {
      return { kind: signedIn ? "no-credit" : "rejected" };
    }

    const rpc = await requestText(
      `${ORIGIN}/_/GoogleDeveloperProfile/data/batchexecute?rpcids=${RPC_ID}&source-path=%2Fbenefits&hl=en&authuser=${account}&rt=c`,
      cookie,
      timeoutMs,
      {
        method: "POST",
        headers: {
          Accept: "*/*",
          "Content-Type": "application/x-www-form-urlencoded",
          Origin: ORIGIN,
          Referer: BENEFITS_URL,
        },
        body: new URLSearchParams({
          "f.req": JSON.stringify([[[RPC_ID, "[]", null, "generic"]]]),
          at: token,
        }).toString(),
      },
    );
    if (rpc.kind === "abort") return { kind: "abort" };
    if (rpc.kind === "denied") return { kind: signedIn ? "no-credit" : "rejected" };

    signedIn = true;
    seenEmails.add(email);

    const parsed = parseBatchExecutePayload(rpc.text);
    if (parsed.kind === "invalid") return { kind: "abort" };
    if (parsed.kind === "rpc-error") continue;

    const summary = summarizeCredits(parsed.payload);
    if (summary.kind === "invalid") return { kind: "abort" };
    if (summary.kind === "ok") return { kind: "ok", quota: summary.quota };
  }

  return { kind: signedIn ? "no-credit" : "rejected" };
}

async function readBrowserCookie(browser?: BrowserName): Promise<string | null> {
  try {
    const { cookies } = await getCookies({
      url: BENEFITS_URL,
      origins: ["https://google.com/"],
      mode: "first",
      timeoutMs: COOKIE_TIMEOUT_MS,
      ...(browser ? { browsers: [browser] } : {}),
    });
    return toCookieHeader(cookies, { dedupeByName: true }) || null;
  } catch {
    return null;
  }
}

export function getGoogleDeveloperAuth(): GoogleDeveloperAuth {
  const manual = process.env.GOOGLE_DEVELOPER_COOKIE?.trim().replace(/^Cookie:\s*/i, "");
  return manual ? { cookie: manual } : { browser: true };
}

export async function fetchGoogleDeveloperQuota(
  auth: GoogleDeveloperAuth,
  timeoutMs: number,
): Promise<GoogleDeveloperQuota | null> {
  if ("cookie" in auth) {
    const result = await fetchSessionQuota(auth.cookie, timeoutMs);
    return result.kind === "ok" ? result.quota : null;
  }

  if (process.env.SWEET_COOKIE_BROWSERS?.trim() || process.env.SWEET_COOKIE_SOURCES?.trim()) {
    const cookie = await readBrowserCookie();
    if (!cookie) return null;
    const result = await fetchSessionQuota(cookie, timeoutMs);
    return result.kind === "ok" ? result.quota : null;
  }

  for (const browser of DEFAULT_BROWSERS) {
    const cookie = await readBrowserCookie(browser);
    if (!cookie) continue;
    const result = await fetchSessionQuota(cookie, timeoutMs);
    if (result.kind === "ok") return result.quota;
    if (result.kind !== "rejected") return null;
  }

  return null;
}
