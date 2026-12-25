import type { ModelRegistry, Theme as PiTheme } from "@earendil-works/pi-coding-agent";
import type { TUI } from "@earendil-works/pi-tui";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import { createApiKeySources } from "./api-key.js";
import { createCliSources } from "./cli.js";
import { createCookieSources } from "./cookie/index.js";
import { createOAuthSources } from "./oauth.js";
import { createSessionSources } from "./sessions.js";

const CACHE_DIR = join(homedir(), ".cache", "pi-agent-footer");

const SECOND_MS = 1000;
const MINUTE_MS = 60 * SECOND_MS;
const FETCH_TIMEOUT_MS = 15 * SECOND_MS;
const BASE_RETRY_DELAY_MS = 30 * SECOND_MS;
const MAX_RETRY_DELAY_MS = 4 * MINUTE_MS;

const PROVIDER_ALIASES: Record<string, string> = {
  openai: "openai-codex",
  google: "googledeveloper",
};

export type Theme = Pick<PiTheme, "fg">;

interface CachedValue<T> {
  value: T;
  updatedAt: number;
}

export interface SourceConfig<T, A = string> {
  cacheTtlMs?: number;
  fetchTimeoutMs?: number;
  getAuth: (modelRegistry: ModelRegistry) => Promise<A | null>;
  fetch: (auth: A, signal: AbortSignal) => Promise<T | null>;
  format: (quota: T, theme: Theme) => string | null;
}

export interface Source {
  get(theme: Theme): string | null;
  refresh(tui: TUI, modelRegistry: ModelRegistry): Promise<void>;
}

function fresh<T>(cache: CachedValue<T> | null, ttlMs: number): CachedValue<T> | null {
  if (!cache || !Number.isFinite(cache.updatedAt) || Date.now() - cache.updatedAt >= ttlMs) {
    return null;
  }

  return cache;
}

export async function readJson<T>(path: string): Promise<T | null> {
  try {
    const content = await readFile(path, "utf-8");
    return JSON.parse(content) as T;
  } catch {
    return null;
  }
}

export async function fetchJson<T>(
  url: string,
  token: string,
  signal: AbortSignal,
): Promise<T | null> {
  try {
    const resp = await fetch(url, {
      signal,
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

export function joinParts(
  parts: Array<string | null | undefined | false>,
  separator = " ",
): string | null {
  const filtered = parts.filter((part): part is string => Boolean(part));
  return filtered.length > 0 ? filtered.join(separator) : null;
}

export function readNum(v: unknown): number | null {
  if (typeof v === "number") return Number.isFinite(v) ? v : null;
  if (typeof v === "string") {
    const trimmed = v.trim();
    if (!trimmed) return null;
    const n = Number(trimmed);
    return Number.isFinite(n) ? n : null;
  }
  return null;
}

export function createSource<T, A = string>(provider: string, config: SourceConfig<T, A>): Source {
  const cacheTtlMs = config.cacheTtlMs ?? MINUTE_MS;
  const fetchTimeoutMs = config.fetchTimeoutMs ?? FETCH_TIMEOUT_MS;
  let cache: CachedValue<T> | null = null;
  let fetching = false;
  let nextRetryAt = 0;
  let retryDelayMs = BASE_RETRY_DELAY_MS;

  async function load(modelRegistry: ModelRegistry): Promise<CachedValue<T> | null> {
    const cached = fresh(cache, cacheTtlMs) ?? (await readCache<T>(provider, cacheTtlMs));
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

    const quota = await config.fetch(auth, AbortSignal.timeout(fetchTimeoutMs));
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
      const cached = fresh(cache, cacheTtlMs);
      if (!cached) return null;
      try {
        return config.format(cached.value, theme);
      } catch {
        // A quota formatter must never interrupt terminal rendering.
        return null;
      }
    },
    async refresh(tui: TUI, modelRegistry: ModelRegistry): Promise<void> {
      if (fetching || fresh(cache, cacheTtlMs)) {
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
  ...createApiKeySources(),
  ...createOAuthSources(),
  ...createCookieSources(),
  ...createCliSources(),
  ...createSessionSources(),
};

export function getQuota(
  provider: string | undefined,
  tui: TUI,
  theme: Theme,
  modelRegistry: ModelRegistry,
): string | null {
  const source = provider ? sources[PROVIDER_ALIASES[provider] ?? provider] : null;
  if (!source) {
    return null;
  }

  const quota = source.get(theme);
  void source.refresh(tui, modelRegistry);
  return quota;
}
