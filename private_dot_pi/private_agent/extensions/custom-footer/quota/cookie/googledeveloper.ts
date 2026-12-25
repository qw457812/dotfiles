import type { Theme } from "@earendil-works/pi-coding-agent";
import {
  getCookies,
  toCookieHeader,
  type BrowserName,
  type GetCookiesOptions,
} from "@steipete/sweet-cookie";
import { readFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import { formatRemaining } from "../../utils.js";

const ORIGIN = "https://me.developers.google.com";
const BENEFITS_URL = `${ORIGIN}/benefits`;
const RPC_ID = "Ro0AYc";
const MAX_ACCOUNTS = 8;
const COOKIE_TIMEOUT_MS = 10_000;
const GLIDE_DIR = join(homedir(), "Library", "Application Support", "glide");
const DEFAULT_BROWSERS: readonly ("glide" | BrowserName)[] = ["glide", "chrome", "firefox"];
const USER_AGENT =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36";

type GoogleMoney = readonly [currency?: string, units?: number | null, nanos?: number | null];
type GoogleTimestamp = readonly [seconds?: number | null, nanos?: number | null];
type GoogleBenefitOffer = readonly [
  _0?: unknown,
  expiresAt?: GoogleTimestamp | null,
  _2?: unknown,
  _3?: unknown,
  _4?: unknown,
  _5?: unknown,
  billing?:
    | readonly [
        granted?: GoogleMoney | null,
        remaining?: GoogleMoney | null,
        billingAccount?: string | null,
      ]
    | null,
  ...rest: unknown[],
];
type GoogleBenefit = readonly [
  type?: number,
  _1?: unknown,
  _2?: unknown,
  _3?: unknown,
  _4?: unknown,
  _5?: unknown,
  _6?: unknown,
  _7?: unknown,
  _8?: unknown,
  offer?: GoogleBenefitOffer | null,
  ...rest: unknown[],
];

export type GoogleDeveloperQuota = readonly [
  benefits?: ReadonlyArray<GoogleBenefit | null> | null,
  ...rest: unknown[],
];

export type GoogleDeveloperQuotaAuth = { cookie: string } | { browser: true };

interface GoogleDeveloperCredits {
  currency: string;
  granted: number;
  remaining: number;
  expiresAt?: number;
}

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

function parseSafeInt(value: unknown): number | null {
  if (value == null) return 0;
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
  try {
    const value = JSON.parse(literal);
    return typeof value === "string" ? value : undefined;
  } catch {
    return undefined;
  }
}

function parseBatchExecutePayload(text: string): unknown {
  for (const line of text.split("\n")) {
    if (!line.startsWith("[")) continue;
    const chunk = JSON.parse(line);
    if (!Array.isArray(chunk)) throw new Error("Invalid batchexecute chunk");
    for (const entry of chunk) {
      if (!Array.isArray(entry) || entry[0] !== "wrb.fr" || entry[1] !== RPC_ID) continue;
      if (typeof entry[2] !== "string") return undefined;
      return JSON.parse(entry[2]);
    }
  }
  throw new Error(`Missing ${RPC_ID} response`);
}

export function parseCredits(payload: unknown, now = Date.now()): GoogleDeveloperCredits | null {
  if (!Array.isArray(payload)) throw new Error("Invalid benefits payload");
  const benefits = payload[0] ?? [];
  if (!Array.isArray(benefits)) throw new Error("Invalid benefits list");

  let currency: string | undefined;
  let granted = 0;
  let remaining = 0;
  let expiresAt: number | undefined;

  for (const benefit of benefits) {
    if (!Array.isArray(benefit)) throw new Error("Invalid benefit entry");
    // Benefit type 19 is the monthly Gen AI & Cloud credit for Google AI Pro/Ultra.
    if (benefit[0] !== 19) continue;

    const offer = benefit[9] ?? [];
    if (!Array.isArray(offer)) throw new Error("Invalid benefit offer");
    const billing = offer[6] ?? [];
    if (!Array.isArray(billing)) throw new Error("Invalid benefit billing");
    if (billing[1] == null) continue;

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
      throw new Error("Invalid benefit money");
    }
    if (currency && currency !== grantedMoney.currency) {
      throw new Error("Mixed benefit currencies");
    }

    currency = grantedMoney.currency;
    granted += grantedMoney.amount;
    const balance = Math.max(0, remainingMoney.amount);
    remaining += balance;
    if (balance > 0 && expiry !== undefined && (expiresAt === undefined || expiry < expiresAt)) {
      expiresAt = expiry;
    }
  }

  if (!currency) return null;
  return {
    currency,
    granted,
    remaining,
    ...(expiresAt !== undefined ? { expiresAt } : {}),
  };
}

async function requestText(
  url: string,
  cookie: string,
  signal: AbortSignal,
  init: { method?: string; headers?: Record<string, string>; body?: string } = {},
): Promise<string | null> {
  const resp = await fetch(url, {
    method: init.method,
    body: init.body,
    redirect: "manual",
    signal,
    headers: {
      "User-Agent": USER_AGENT,
      "Accept-Language": "en-US,en;q=0.9",
      ...init.headers,
      Cookie: cookie,
    },
  });
  if (resp.status === 200) return await resp.text();
  if ((resp.status >= 300 && resp.status < 400) || resp.status === 401 || resp.status === 403) {
    return null;
  }
  throw new Error(`HTTP ${resp.status}`);
}

// Ref: https://github.com/steipete/CodexBar/blob/27646758e744a8002b567ec13bbfb94835a7cdc4/Sources/CodexBarCore/Resources/Plugins/googledeveloper.ts
async function fetchSessionQuota(
  cookie: string,
  signal: AbortSignal,
): Promise<GoogleDeveloperQuota | "rejected" | null> {
  const seenEmails = new Set<string>();
  let signedIn = false;

  for (let account = 0; account < MAX_ACCOUNTS; account += 1) {
    const page = await requestText(`${BENEFITS_URL}?authuser=${account}`, cookie, signal, {
      headers: { Accept: "text/html" },
    });
    if (page === null) return signedIn ? null : "rejected";

    const token = readPageValue(page, "SNlM0e");
    const email = readPageValue(page, "oPEP7c");
    if (!token || !email || seenEmails.has(email)) {
      return signedIn ? null : "rejected";
    }

    const rpc = await requestText(
      `${ORIGIN}/_/GoogleDeveloperProfile/data/batchexecute?rpcids=${RPC_ID}&source-path=%2Fbenefits&hl=en&authuser=${account}&rt=c`,
      cookie,
      signal,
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
    if (rpc === null) return signedIn ? null : "rejected";

    signedIn = true;
    seenEmails.add(email);

    const payload = parseBatchExecutePayload(rpc);
    if (payload === undefined) continue;
    if (parseCredits(payload) && Array.isArray(payload)) {
      return payload;
    }
  }

  return signedIn ? null : "rejected";
}

async function resolveGlideProfile(): Promise<string | null> {
  if (process.platform !== "darwin") return null;
  let ini: string;
  try {
    ini = await readFile(join(GLIDE_DIR, "profiles.ini"), "utf8");
  } catch {
    return null;
  }

  let section = "";
  let pathValue: string | undefined;
  let isRelative = true;
  let isDefault = false;
  let fallback: string | undefined;

  const commit = () => {
    if (!section.startsWith("Profile") || !isDefault || !pathValue || fallback) return;
    fallback = isRelative ? join(GLIDE_DIR, pathValue) : pathValue;
  };

  for (const rawLine of ini.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (line.startsWith("[") && line.endsWith("]")) {
      commit();
      section = line.slice(1, -1);
      pathValue = undefined;
      isRelative = true;
      isDefault = false;
      continue;
    }
    const eq = line.indexOf("=");
    if (eq === -1) continue;
    const key = line.slice(0, eq).trim();
    const value = line.slice(eq + 1).trim();
    // Firefox-based browsers record the active profile under [Install*], which overrides [Profile*] Default=1.
    if (section.startsWith("Install") && key === "Default" && value) {
      return join(GLIDE_DIR, value);
    }
    if (section.startsWith("Profile")) {
      if (key === "Path") pathValue = value;
      else if (key === "IsRelative") isRelative = value !== "0";
      else if (key === "Default") isDefault = value === "1";
    }
  }
  commit();
  return fallback ?? null;
}

async function readBrowserCookie(
  browser?: BrowserName,
  firefoxProfile?: string,
  extraOptions?: Pick<GetCookiesOptions, "chromiumBrowser" | "safeStoragePassword">,
): Promise<string | null> {
  try {
    const options: GetCookiesOptions = {
      url: BENEFITS_URL,
      origins: ["https://google.com/"],
      mode: "first",
      timeoutMs: COOKIE_TIMEOUT_MS,
      ...(browser ? { browsers: [browser] } : {}),
      ...(firefoxProfile ? { firefoxProfile } : {}),
      ...extraOptions,
    };
    const descriptor = process.env.TERMUX_VERSION
      ? Object.getOwnPropertyDescriptor(process, "platform")
      : undefined;
    let pending: ReturnType<typeof getCookies>;
    // @steipete/sweet-cookie skips android in chrome.js and dispatches synchronously before the first await.
    if (descriptor?.configurable) {
      Object.defineProperty(process, "platform", { ...descriptor, value: "linux" });
      try {
        pending = getCookies(options);
      } finally {
        Object.defineProperty(process, "platform", descriptor);
      }
    } else {
      pending = getCookies(options);
    }
    const { cookies } = await pending;
    return toCookieHeader(cookies, { dedupeByName: true }) || null;
  } catch {
    return null;
  }
}

export function getGoogleDeveloperQuotaAuth(): GoogleDeveloperQuotaAuth {
  const manual = process.env.GOOGLE_DEVELOPER_COOKIE?.trim().replace(/^Cookie:\s*/i, "");
  return manual ? { cookie: manual } : { browser: true };
}

export async function fetchGoogleDeveloperQuota(
  auth: GoogleDeveloperQuotaAuth,
  signal: AbortSignal,
): Promise<GoogleDeveloperQuota | null> {
  try {
    if ("cookie" in auth) {
      const result = await fetchSessionQuota(auth.cookie, signal);
      return result === "rejected" ? null : result;
    }

    if (process.env.SWEET_COOKIE_BROWSERS?.trim() || process.env.SWEET_COOKIE_SOURCES?.trim()) {
      const cookie = await readBrowserCookie();
      if (!cookie) return null;
      const result = await fetchSessionQuota(cookie, signal);
      return result === "rejected" ? null : result;
    }

    if (process.env.TERMUX_VERSION) {
      const cookie = await readBrowserCookie("chrome", undefined, {
        chromiumBrowser: "chromium",
        safeStoragePassword: () => "",
      });
      if (!cookie) return null;
      const result = await fetchSessionQuota(cookie, signal);
      return result === "rejected" ? null : result;
    }

    for (const browser of DEFAULT_BROWSERS) {
      if (signal.aborted) return null;
      let cookie: string | null;
      if (browser === "glide") {
        const profile = await resolveGlideProfile();
        if (!profile) continue;
        cookie = await readBrowserCookie("firefox", profile);
      } else {
        cookie = await readBrowserCookie(browser);
      }
      if (!cookie) continue;
      const result = await fetchSessionQuota(cookie, signal);
      if (result !== "rejected") return result;
    }

    return null;
  } catch {
    return null;
  }
}

export function formatGoogleDeveloperQuota(
  quota: GoogleDeveloperQuota,
  theme: Pick<Theme, "fg">,
): string | null {
  try {
    const credits = parseCredits(quota);
    if (!credits) return null;
    const { remaining, granted, currency, expiresAt } = credits;
    const expiry =
      expiresAt !== undefined ? `/${formatRemaining(expiresAt, { coarse: true })}` : "";
    return `${theme.fg("accent", formatMoney(remaining, currency))}${theme.fg(
      "dim",
      `/${formatMoney(granted, currency)}${expiry}`,
    )}`;
  } catch {
    return null;
  }
}
