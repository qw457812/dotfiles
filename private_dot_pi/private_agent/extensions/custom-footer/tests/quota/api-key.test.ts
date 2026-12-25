import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("node:fs/promises", () => ({
  readFile: vi.fn(),
  mkdir: vi.fn(),
  writeFile: vi.fn(),
}));

import { readFile } from "node:fs/promises";
import { createQuotaFixture } from "./fixture.js";

const validSynthetic = {
  rollingFiveHourLimit: { max: 100, remaining: 80, nextTickAt: "2030-01-01" },
  weeklyTokenLimit: { percentRemaining: 70, nextRegenAt: "2030-01-01" },
};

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
    const f = await createQuotaFixture();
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
    const f = await createQuotaFixture();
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
    const f = await createQuotaFixture();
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
      const f = await createQuotaFixture();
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
