import type { ModelRegistry } from "@earendil-works/pi-coding-agent";
import type { TUI } from "@earendil-works/pi-tui";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { runCommand } = vi.hoisted(() => ({ runCommand: vi.fn() }));
const { getCookies, toCookieHeader } = vi.hoisted(() => ({
  getCookies: vi.fn(),
  toCookieHeader: vi.fn(),
}));

vi.mock("@steipete/sweet-cookie", () => ({ getCookies, toCookieHeader }));
vi.mock("node:child_process", async () => {
  const { promisify } = await import("node:util");
  return { execFile: Object.assign(vi.fn(), { [promisify.custom]: runCommand }) };
});
vi.mock("node:fs/promises", () => ({
  readFile: vi.fn(),
  mkdir: vi.fn(),
  writeFile: vi.fn(),
  readdir: vi.fn(),
  stat: vi.fn(),
}));
vi.mock("node:fs", async (importOriginal) => ({
  ...(await importOriginal<typeof import("node:fs")>()),
  createReadStream: vi.fn(),
}));

import { createReadStream } from "node:fs";
import { readFile, readdir, stat, writeFile } from "node:fs/promises";
import { basename } from "node:path";
import { Readable } from "node:stream";

const theme = { fg: (_color: string, text: string) => text };

async function fixture() {
  const { getQuota } = await import("../../extensions/custom-footer/quota.js");
  const requestRender = vi.fn();
  const registry = {
    getApiKeyForProvider: vi.fn().mockResolvedValue("test-token"),
    getProviderAuth: vi.fn(),
  };
  const fetchMock = vi.fn().mockResolvedValue({ ok: true, json: async () => ({ code: 0 }) });
  vi.stubGlobal("fetch", fetchMock);
  return {
    registry,
    fetchMock,
    requestRender,
    get: (provider: string) =>
      getQuota(
        provider,
        { requestRender } as unknown as TUI,
        theme,
        registry as unknown as ModelRegistry,
      ),
  };
}

const validSynthetic = {
  rollingFiveHourLimit: { max: 100, remaining: 80, nextTickAt: "2030-01-01" },
  weeklyTokenLimit: { percentRemaining: 70, nextRegenAt: "2030-01-01" },
};

describe("custom footer quota validation", () => {
  beforeEach(() => {
    vi.resetModules();
    vi.mocked(readFile).mockReset().mockRejectedValue(new Error("No cache"));
    vi.mocked(writeFile).mockClear();
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  it("hides a response missing Synthetic weekly quota", async () => {
    const f = await fixture();
    f.fetchMock.mockResolvedValue({
      ok: true,
      json: async () => ({
        rollingFiveHourLimit: validSynthetic.rollingFiveHourLimit,
      }),
    });
    f.get("synthetic");
    await vi.waitFor(() => expect(f.requestRender).toHaveBeenCalled());
    expect(() => f.get("synthetic")).not.toThrow();
    expect(f.get("synthetic")).toBeNull();
  });

  it.each([
    ["synthetic", []],
    ["synthetic", 1],
    ["github-copilot", { quota_snapshots: {} }],
    ["zai", { data: { limits: {} } }],
    ["openai-codex", { quota: { rate_limit: {} }, reset: { credits: [null] } }],
    ["kiro", { usageBreakdownList: [null] }],
    ["antigravity", { command: { data: { groups: [null] } } }],
    ["lyber", {}],
  ])("hides malformed %s cached quota without interrupting rendering", async (provider, value) => {
    const f = await fixture();
    vi.mocked(readFile).mockResolvedValue(JSON.stringify({ value, updatedAt: Date.now() }));
    f.get(provider as string);
    await vi.waitFor(() => expect(f.requestRender).toHaveBeenCalled());
    expect(() => f.get(provider as string)).not.toThrow();
    expect(f.get(provider as string)).toBeNull();
  });

  it.each([
    null,
    [],
    {},
    { value: validSynthetic },
    { value: validSynthetic, updatedAt: "now" },
    { value: validSynthetic, updatedAt: Date.now() - 3600000 },
    { value: null, updatedAt: Date.now() },
  ])("ignores invalid cache and replaces it with a valid response: %j", async (cached) => {
    const f = await fixture();
    vi.mocked(readFile).mockResolvedValue(JSON.stringify(cached));
    f.fetchMock.mockResolvedValue({ ok: true, json: async () => validSynthetic });
    f.get("synthetic");
    await vi.waitFor(() => expect(f.requestRender).toHaveBeenCalled());
    expect(f.fetchMock).toHaveBeenCalledTimes(1);
    expect(writeFile).toHaveBeenCalledTimes(1);
    expect(f.get("synthetic")).toMatch(/^20\/100\//);
  });

  it("accepts valid cache with extra fields without requesting auth or fetching", async () => {
    const f = await fixture();
    vi.mocked(readFile).mockResolvedValue(
      JSON.stringify({
        value: { ...validSynthetic, unrelated: { anything: true } },
        updatedAt: Date.now(),
      }),
    );
    f.get("synthetic");
    await vi.waitFor(() => expect(f.requestRender).toHaveBeenCalled());
    expect(f.fetchMock).not.toHaveBeenCalled();
    expect(f.get("synthetic")).toMatch(/^20\/100\//);
  });

  it("isolates formatter errors from TUI rendering", async () => {
    const f = await fixture();
    vi.mocked(readFile).mockResolvedValue(
      JSON.stringify({ value: validSynthetic, updatedAt: Date.now() }),
    );
    f.get("synthetic");
    await vi.waitFor(() => expect(f.requestRender).toHaveBeenCalled());
    const { getQuota } = await import("../../extensions/custom-footer/quota.js");
    const render = () =>
      getQuota(
        "synthetic",
        { requestRender: f.requestRender } as unknown as TUI,
        {
          fg: () => {
            throw new Error("Formatter failed");
          },
        },
        f.registry as unknown as ModelRegistry,
      );
    expect(render).not.toThrow();
    expect(render()).toBeNull();
    expect(f.get("synthetic")).toMatch(/^20\/100\//);
  });
});

describe("custom footer quota authentication", () => {
  beforeEach(() => {
    vi.resetModules();
    vi.mocked(readFile).mockReset().mockRejectedValue(new Error("No cache"));
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  it("uses Pi's resolved Codex token instead of reading auth.json", async () => {
    const f = await fixture();
    f.registry.getApiKeyForProvider.mockResolvedValue("refreshed-codex-token");
    f.get("openai-codex");
    await vi.waitFor(() => expect(f.fetchMock).toHaveBeenCalled());
    expect(f.registry.getApiKeyForProvider).toHaveBeenCalledWith("openai-codex");
    expect(f.fetchMock.mock.calls[0][1].headers.Authorization).toBe("Bearer refreshed-codex-token");
    expect(
      vi.mocked(readFile).mock.calls.every(([path]) => !String(path).endsWith("auth.json")),
    ).toBe(true);
  });

  it("uses resolved CodeBuddy token and the /v2 usage endpoint", async () => {
    const f = await fixture();
    f.registry.getProviderAuth.mockResolvedValue({
      auth: { apiKey: "refreshed-codebuddy-token", headers: { "x-enterprise-id": "enterprise" } },
    });
    f.get("codebuddy");
    await vi.waitFor(() => expect(f.fetchMock).toHaveBeenCalled());
    expect(f.registry.getProviderAuth).toHaveBeenCalledWith("codebuddy");
    // The unprefixed route rejects opaque `ck_` keys at the gateway, so the /v2
    // prefix is required for CODEBUDDY_AUTH_TOKEN credentials.
    expect(f.fetchMock.mock.calls[0][0]).toBe(
      "https://www.codebuddy.cn/v2/billing/meter/get-enterprise-user-usage",
    );
    expect(f.fetchMock.mock.calls[0][1].headers).toMatchObject({
      Authorization: "Bearer refreshed-codebuddy-token",
      "X-Enterprise-Id": "enterprise",
    });
  });

  it("queries CodeBuddy usage without an enterprise header", async () => {
    const f = await fixture();
    // CODEBUDDY_AUTH_TOKEN resolves to an opaque key with no enterprise identity.
    f.registry.getProviderAuth.mockResolvedValue({
      auth: { apiKey: "opaque-token" },
      source: "CODEBUDDY_AUTH_TOKEN",
    });
    f.get("codebuddy");
    await vi.waitFor(() => expect(f.fetchMock).toHaveBeenCalled());
    expect(f.fetchMock.mock.calls[0][1].headers).toEqual({
      Authorization: "Bearer opaque-token",
    });
  });

  it("queries current Kiro usage and formats the actual response fields", async () => {
    const f = await fixture();
    f.registry.getApiKeyForProvider.mockImplementation(async () => {
      vi.mocked(readFile).mockResolvedValue(
        JSON.stringify({
          kiro: { region: "  US-EAST-1  ", access: "stale", profileArn: "test-profile" },
        }),
      );
      return "refreshed-kiro-token";
    });
    const bucket = {
      currentUsage: 0,
      currentUsageWithPrecision: 0.02,
      usageLimit: 50,
      usageLimitWithPrecision: 50,
      nextDateReset: Math.floor(Date.now() / 1000) + 3600,
    };
    f.fetchMock.mockResolvedValue({
      ok: true,
      json: async () => ({
        usageBreakdownList: [bucket],
      }),
    });
    f.get("kiro");
    await vi.waitFor(() => expect(f.requestRender).toHaveBeenCalled());
    expect(f.registry.getApiKeyForProvider).toHaveBeenCalledWith("kiro");
    const url = new URL(f.fetchMock.mock.calls[0][0]);
    expect(url.origin).toBe("https://management.us-east-1.kiro.dev");
    expect(url.pathname).toBe("/Get-Usage-Limits");
    expect(Object.fromEntries(url.searchParams)).toEqual({
      profileArn: "test-profile",
      origin: "KIRO_CLI",
      resourceType: "CREDIT",
      isEmailRequired: "false",
    });
    expect(f.fetchMock.mock.calls[0][1]).toMatchObject({
      method: "GET",
      headers: { Authorization: "Bearer refreshed-kiro-token" },
    });
    expect(f.get("kiro")).toMatch(/^0\.02\/50 \d+[mh]/);
  });

  it.each([
    { region: "us-east-1" },
    { profileArn: "test-profile" },
    { region: "   ", profileArn: "test-profile" },
  ])("skips Kiro usage when required metadata is missing: %j", async (metadata) => {
    const f = await fixture();
    f.registry.getApiKeyForProvider.mockResolvedValue("token");
    vi.mocked(readFile).mockImplementation(async (path) => {
      if (String(path).endsWith("auth.json")) return JSON.stringify({ kiro: metadata });
      throw new Error("No cache");
    });
    expect(f.get("kiro")).toBeNull();
    await vi.waitFor(() =>
      expect(
        vi.mocked(readFile).mock.calls.some(([path]) => String(path).endsWith("auth.json")),
      ).toBe(true),
    );
    expect(f.fetchMock).not.toHaveBeenCalled();
  });

  it("does not fetch CodeBuddy quota when auth resolution fails", async () => {
    const f = await fixture();
    f.registry.getProviderAuth.mockRejectedValue(new Error("Refresh failed"));
    f.get("codebuddy");
    await vi.waitFor(() => expect(f.registry.getProviderAuth).toHaveBeenCalled());
    expect(f.fetchMock).not.toHaveBeenCalled();
  });
});

describe("Antigravity quota", () => {
  beforeEach(() => {
    vi.resetModules();
    vi.mocked(readFile).mockReset().mockRejectedValue(new Error("No cache"));
    vi.mocked(writeFile).mockClear();
    runCommand.mockReset();
    vi.stubEnv("ANTIGRAVITY_ACP_BIN", undefined);
    vi.stubEnv("NOAGY_ACP_BIN", undefined);
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  function usageJson(groups: unknown) {
    return JSON.stringify({
      status: "SUCCESS",
      response: "Gemini Models\tWeekly Limit Remaining\t99%\n",
      command: { name: "usage", data: { groups } },
    });
  }

  it("uses structured remaining fractions and shows the reset time", async () => {
    const f = await fixture();
    const resetAt = new Date(Date.now() + 77 * 3600_000 + 60_000).toISOString();
    const stdout = usageJson([
      { name: "Gemini Models", buckets: [{ remaining_fraction: 0.767618, reset_time: resetAt }] },
    ]);
    runCommand.mockResolvedValueOnce({ stdout });
    f.get("antigravity");
    await vi.waitFor(() => expect(f.requestRender).toHaveBeenCalled());
    expect(runCommand).toHaveBeenCalledWith("agy", ["usage", "--json"], expect.any(Object));
    expect(f.get("antigravity")).toBe("23.2%/3d5h");
    const cached = JSON.parse(String(vi.mocked(writeFile).mock.calls[0][1])).value;
    expect(cached).toEqual(JSON.parse(stdout));
  });

  it("labels each group when several have quota", async () => {
    const f = await fixture();
    const stdout = usageJson([
      { name: "Gemini Models", buckets: [{ remaining_fraction: 0 }, { remaining_fraction: 0.5 }] },
      { name: "Claude and GPT models", buckets: [{ remaining_fraction: 1 }] },
      { name: "Empty", buckets: [] },
    ]);
    runCommand.mockResolvedValueOnce({ stdout });
    f.get("antigravity");
    await vi.waitFor(() => expect(f.requestRender).toHaveBeenCalled());
    expect(f.get("antigravity")).toBe("Gemini 100% 50% Claude/GPT 0%");
  });

  it.each([
    ["invalid JSON", "Fetching usage..."],
    ["missing agy", new Error("spawn agy ENOENT")],
  ])("does not display or cache %s", async (_label, result) => {
    const f = await fixture();
    if (result instanceof Error) runCommand.mockRejectedValueOnce(result);
    else runCommand.mockResolvedValueOnce({ stdout: result });
    f.get("antigravity");
    await vi.waitFor(() => expect(runCommand).toHaveBeenCalled());
    expect(f.requestRender).not.toHaveBeenCalled();
    expect(writeFile).not.toHaveBeenCalled();
    expect(f.get("antigravity")).toBeNull();
  });

  it("caches a SUCCESS response but hides invalid quota buckets", async () => {
    const f = await fixture();
    const stdout = usageJson([{ name: "Gemini Models", buckets: [null, {}] }]);
    runCommand.mockResolvedValueOnce({ stdout });
    f.get("antigravity");
    await vi.waitFor(() => expect(f.requestRender).toHaveBeenCalled());
    expect(writeFile).toHaveBeenCalledTimes(1);
    expect(JSON.parse(String(vi.mocked(writeFile).mock.calls[0][1])).value).toEqual(
      JSON.parse(stdout),
    );
    expect(f.get("antigravity")).toBeNull();
  });
});

describe("custom footer quota provider auth", () => {
  beforeEach(() => {
    vi.resetModules();
    vi.mocked(readFile).mockReset().mockRejectedValue(new Error("No cache"));
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  const cases: Array<[string, unknown, string]> = [
    ["synthetic", validSynthetic, "https://api.synthetic.new/v2/quotas"],
    [
      "zai",
      { data: { limits: [{ type: "TOKENS_LIMIT", percentage: 25 }] } },
      "https://api.z.ai/api/monitor/usage/quota/limit",
    ],
    [
      "deepseek",
      { balance_infos: [{ currency: "USD", total_balance: "12.34" }] },
      "https://api.deepseek.com/user/balance",
    ],
    ["crofai", { credits: 12.34 }, "https://crof.ai/usage_api/"],
    ["hyper", { balance: 12.34 }, "https://hyper.charm.land/v1/credits"],
    ["coralbricks", { balance: 12.34 }, "https://inference.coralbricks.ai/v1/quota"],
  ];

  it.each(cases)("uses Pi auth for %s quota", async (provider, payload, url) => {
    const f = await fixture();
    f.registry.getApiKeyForProvider.mockResolvedValue(`${provider}-token`);
    f.fetchMock.mockResolvedValue({ ok: true, json: async () => payload });
    f.get(provider);
    await vi.waitFor(() => expect(f.requestRender).toHaveBeenCalled());
    expect(f.registry.getApiKeyForProvider).toHaveBeenCalledWith(provider);
    expect(f.fetchMock.mock.calls[0][0]).toBe(url);
    expect(f.fetchMock.mock.calls[0][1].headers.Authorization).toBe(`Bearer ${provider}-token`);
  });
});

describe("Lyber credits", () => {
  beforeEach(() => {
    vi.resetModules();
    vi.mocked(readFile).mockReset().mockRejectedValue(new Error("No cache"));
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  it("shows the prepaid balance", async () => {
    const f = await fixture();
    f.registry.getApiKeyForProvider.mockResolvedValue("lyber-token");
    f.fetchMock.mockResolvedValue({
      ok: true,
      json: async () => ({ available_micro_usdc: 14_978_841 }),
    });
    f.get("lyber");
    await vi.waitFor(() => expect(f.requestRender).toHaveBeenCalled());
    expect(f.fetchMock.mock.calls[0][0]).toBe("https://api.lyber.ai/v1/credits");
    expect(f.fetchMock.mock.calls[0][1].headers.Authorization).toBe("Bearer lyber-token");
    expect(f.get("lyber")).toBe("$14.98");
  });
});

describe("Neuralwatt daily free energy", () => {
  beforeEach(() => {
    vi.resetModules();
    vi.mocked(readFile).mockReset().mockRejectedValue(new Error("No cache"));
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  const balance = {
    total_credits_usd: 55.64,
    credits_used_usd: 31.3375,
  };

  it("shows today's free energy before the credit balance", async () => {
    const f = await fixture();
    f.registry.getApiKeyForProvider.mockResolvedValue("test-token");
    f.fetchMock.mockResolvedValue({
      ok: true,
      json: async () => ({
        balance,
        daily_free_energy: {
          kwh_included: 0.1,
          kwh_used: 0.0421,
          reset_at: new Date(Date.now() + 5 * 3600_000).toISOString(),
        },
      }),
    });
    f.get("neuralwatt");
    await vi.waitFor(() => expect(f.requestRender).toHaveBeenCalled());
    expect(f.registry.getApiKeyForProvider).toHaveBeenCalledWith("neuralwatt");
    expect(f.fetchMock.mock.calls[0][0]).toBe("https://api.neuralwatt.com/v1/quota");
    expect(f.fetchMock.mock.calls[0][1].headers.Authorization).toBe("Bearer test-token");
    expect(f.get("neuralwatt")).toMatch(/^42\.1Wh\/100Wh\/\d+h\d+m \$31\.34\/\$55\.64$/);
  });

  it.each([undefined, null, {}])(
    "shows only the credit balance when daily free energy is missing: %j",
    async (dailyFreeEnergy) => {
      const f = await fixture();
      f.registry.getApiKeyForProvider.mockResolvedValue("test-token");
      f.fetchMock.mockResolvedValue({
        ok: true,
        json: async () => ({ balance, daily_free_energy: dailyFreeEnergy }),
      });
      f.get("neuralwatt");
      await vi.waitFor(() => expect(f.requestRender).toHaveBeenCalled());
      expect(f.get("neuralwatt")).toBe("$31.34/$55.64");
    },
  );
});

describe("Firepass daily usage", () => {
  beforeEach(() => {
    vi.resetModules();
    vi.mocked(readFile).mockReset().mockRejectedValue(new Error("No cache"));
    vi.mocked(writeFile).mockReset();
    vi.mocked(readdir).mockReset();
    vi.mocked(stat).mockReset();
    vi.mocked(createReadStream).mockReset();
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  function message(id: string | undefined, timestamp = new Date().toISOString()) {
    return {
      type: "message",
      id,
      timestamp,
      message: {
        role: "assistant",
        provider: "firepass",
        usage: { totalTokens: 100, cost: { total: 0.1 } },
      },
    };
  }

  async function usage(files: Record<string, unknown[]>) {
    vi.mocked(readdir).mockResolvedValue(
      Object.keys(files).map((name) => ({
        name,
        isDirectory: () => false,
        isFile: () => true,
      })) as unknown as Awaited<ReturnType<typeof readdir>>,
    );
    vi.mocked(stat).mockResolvedValue({ mtime: new Date() } as Awaited<ReturnType<typeof stat>>);
    vi.mocked(createReadStream).mockImplementation(
      (path) =>
        Readable.from(
          files[basename(String(path))].map((entry) => `${JSON.stringify(entry)}\n`),
        ) as ReturnType<typeof createReadStream>,
    );
    const f = await fixture();
    f.get("firepass");
    await vi.waitFor(() => expect(f.requestRender).toHaveBeenCalled());
    return JSON.parse(String(vi.mocked(writeFile).mock.calls[0][1])).value;
  }

  it("counts shared fork/branch history once and new requests on every branch", async () => {
    const shared = message("shared");
    const original = message("original");
    expect(
      await usage({
        "original.jsonl": [shared, original],
        "fork.jsonl": [shared, original, message("fork")],
        "branch.jsonl": [shared, message("branch")],
      }),
    ).toEqual({ tokens: 400, cost: 0.4 });
  });

  it("keeps independent requests with the same short ID but different timestamps", async () => {
    const now = Date.now();
    // Use two timestamps on the same local day, including when the test runs near midnight.
    const later = new Date(now + (new Date(now).getHours() < 12 ? 1000 : -1000)).toISOString();
    expect(
      await usage({
        "a.jsonl": [message("same-id", new Date(now).toISOString())],
        "b.jsonl": [message("same-id", later)],
      }),
    ).toEqual({ tokens: 200, cost: 0.2 });
  });

  it("does not deduplicate messages without usable entry IDs", async () => {
    const noId = message(undefined);
    const emptyId = message("");
    expect(await usage({ "a.jsonl": [noId, emptyId], "b.jsonl": [noId, emptyId] })).toEqual({
      tokens: 400,
      cost: 0.4,
    });
  });
});

describe("Google Developer Program credits", () => {
  beforeEach(() => {
    vi.resetModules();
    vi.mocked(readFile).mockReset().mockRejectedValue(new Error("No cache"));
    vi.mocked(writeFile).mockClear();
    getCookies.mockReset();
    toCookieHeader.mockReset();
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  function creditBenefit(
    granted: number,
    remaining: number,
    currency: string,
    expiresAt: number,
  ): unknown[] {
    const offer: unknown[] = [];
    offer[1] = [Math.floor(expiresAt / 1000)];
    offer[6] = [[currency, granted, 0], [currency, remaining, 0], "billingAccounts/123"];
    offer[16] = [Math.floor(Date.now() / 1000) - 100];
    const benefit: unknown[] = [];
    benefit[0] = 19;
    benefit[9] = offer;
    return benefit;
  }

  function benefitsPage(cookieEmail = "user@example.com") {
    return `<html><script>{"SNlM0e":"page-token","oPEP7c":"${cookieEmail}"}</script></html>`;
  }

  function benefitsResponse(...benefits: unknown[][]) {
    return `${JSON.stringify([["wrb.fr", "Ro0AYc", JSON.stringify([benefits])]])}\n`;
  }

  it("reads the monthly credits with a manual cookie", async () => {
    vi.stubEnv("GOOGLE_DEVELOPER_COOKIE", "Cookie: SID=abc; SAPISID=secret");
    const f = await fixture();
    const expiresAt = new Date("2027-12-24T00:00:00Z").getTime();
    f.fetchMock
      .mockResolvedValueOnce({ ok: true, text: async () => benefitsPage() })
      .mockResolvedValueOnce({
        ok: true,
        text: async () => benefitsResponse(creditBenefit(10, 9.5, "USD", expiresAt)),
      });

    f.get("google");
    await vi.waitFor(() => expect(f.requestRender).toHaveBeenCalled());

    expect(f.fetchMock).toHaveBeenCalledTimes(2);
    expect(f.fetchMock.mock.calls[0][0]).toBe(
      "https://me.developers.google.com/benefits?authuser=0",
    );
    expect(f.fetchMock.mock.calls[0][1].headers.Cookie).toBe("SID=abc; SAPISID=secret");
    expect(f.fetchMock.mock.calls[1][0]).toContain("rpcids=Ro0AYc");
    expect(f.fetchMock.mock.calls[1][1].method).toBe("POST");
    expect(f.fetchMock.mock.calls[1][1].body).toContain("at=page-token");
    expect(f.get("google")).toMatch(/^\$9\.5\/\$10\/\d+d$/);
  });

  it("imports browser cookies when no manual cookie is configured", async () => {
    getCookies.mockResolvedValue({
      cookies: [{ name: "SID", value: "browser-cookie" }],
      warnings: [],
    });
    toCookieHeader.mockReturnValue("SID=browser-cookie");
    const f = await fixture();
    const expiresAt = new Date("2027-12-24T00:00:00Z").getTime();
    f.fetchMock
      .mockResolvedValueOnce({ ok: true, text: async () => benefitsPage() })
      .mockResolvedValueOnce({
        ok: true,
        text: async () => benefitsResponse(creditBenefit(10, 10, "USD", expiresAt)),
      });

    f.get("googledeveloper");
    await vi.waitFor(() => expect(f.requestRender).toHaveBeenCalled());

    expect(getCookies).toHaveBeenCalledWith({
      url: "https://me.developers.google.com/benefits",
      origins: ["https://google.com/", "https://www.google.com/"],
      timeoutMs: 10_000,
    });
    expect(toCookieHeader).toHaveBeenCalledWith([{ name: "SID", value: "browser-cookie" }], {
      dedupeByName: true,
    });
    expect(f.get("googledeveloper")).toMatch(/^\$10\/\$10\/\d+d$/);
  });

  it("formats non-USD grants in their billing currency", async () => {
    vi.stubEnv("GOOGLE_DEVELOPER_COOKIE", "SID=abc");
    const f = await fixture();
    const expiresAt = new Date("2027-12-24T00:00:00Z").getTime();
    f.fetchMock
      .mockResolvedValueOnce({ ok: true, text: async () => benefitsPage() })
      .mockResolvedValueOnce({
        ok: true,
        text: async () => benefitsResponse(creditBenefit(1590, 1590, "JPY", expiresAt)),
      });

    f.get("google");
    await vi.waitFor(() => expect(f.requestRender).toHaveBeenCalled());
    expect(f.get("google")).toMatch(/^¥1590\/¥1590\/\d+d$/);
  });

  it("shows the nearest expiry among active grants", async () => {
    vi.stubEnv("GOOGLE_DEVELOPER_COOKIE", "SID=abc");
    const f = await fixture();
    const nearer = Date.now() + 10 * 86_400_000 + 3_600_000;
    const farther = Date.now() + 20 * 86_400_000 + 3_600_000;
    f.fetchMock
      .mockResolvedValueOnce({ ok: true, text: async () => benefitsPage() })
      .mockResolvedValueOnce({
        ok: true,
        text: async () =>
          benefitsResponse(creditBenefit(5, 4, "USD", farther), creditBenefit(5, 5, "USD", nearer)),
      });

    f.get("google");
    await vi.waitFor(() => expect(f.requestRender).toHaveBeenCalled());
    expect(f.get("google")).toBe("$9/$10/10d");
  });

  it("skips unapplied grants and expired grants", async () => {
    vi.stubEnv("GOOGLE_DEVELOPER_COOKIE", "SID=abc");
    const f = await fixture();
    const expired = new Date("2020-01-01T00:00:00Z").getTime();
    const unapplied: unknown[] = [19, null, null, null, null, null, null, null, null, []];
    const unappliedOffer = unapplied[9] as unknown[];
    unappliedOffer[6] = [["USD", 10, 0], null, null];
    f.fetchMock.mockImplementation(async (url: string) => {
      if (url.includes("/benefits")) {
        return { ok: true, text: async () => benefitsPage() };
      }
      return {
        ok: true,
        text: async () => benefitsResponse(unapplied, creditBenefit(10, 8, "USD", expired)),
      };
    });

    f.get("google");
    await vi.waitFor(() => expect(f.fetchMock).toHaveBeenCalledTimes(3));
    expect(f.requestRender).not.toHaveBeenCalled();
    expect(f.get("google")).toBeNull();
  });
});
