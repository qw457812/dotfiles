import type { ModelRegistry } from "@earendil-works/pi-coding-agent";
import type { TUI } from "@earendil-works/pi-tui";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("node:fs/promises", () => ({
  readFile: vi.fn(),
  mkdir: vi.fn(),
  writeFile: vi.fn(),
}));

import { readFile, writeFile } from "node:fs/promises";
import { createQuotaFixture } from "./fixture.js";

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
    const f = await createQuotaFixture();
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
    ["googledeveloper", { currency: "USD", remaining: 1, granted: 2 }],
    ["googledeveloper", [[null]]],
    ["lyber", {}],
  ])("hides malformed %s cached quota without interrupting rendering", async (provider, value) => {
    const f = await createQuotaFixture();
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
    const f = await createQuotaFixture();
    vi.mocked(readFile).mockResolvedValue(JSON.stringify(cached));
    f.fetchMock.mockResolvedValue({ ok: true, json: async () => validSynthetic });
    f.get("synthetic");
    await vi.waitFor(() => expect(f.requestRender).toHaveBeenCalled());
    expect(f.fetchMock).toHaveBeenCalledTimes(1);
    expect(writeFile).toHaveBeenCalledTimes(1);
    expect(f.get("synthetic")).toMatch(/^20\/100\//);
  });

  it("accepts valid cache with extra fields without requesting auth or fetching", async () => {
    const f = await createQuotaFixture();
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
    const f = await createQuotaFixture();
    vi.mocked(readFile).mockResolvedValue(
      JSON.stringify({ value: validSynthetic, updatedAt: Date.now() }),
    );
    f.get("synthetic");
    await vi.waitFor(() => expect(f.requestRender).toHaveBeenCalled());
    const { getQuota } = await import("../../quota/index.js");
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

describe("Google Developer Program footer routing", () => {
  beforeEach(() => {
    vi.resetModules();
    vi.mocked(readFile).mockReset().mockRejectedValue(new Error("No cache"));
  });
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it.each(["google", "googledeveloper"])(
    "routes %s to the googledeveloper quota cache",
    async (provider) => {
      const f = await createQuotaFixture();
      const expiresAt = Date.now() + 10 * 86_400_000 + 3_600_000;
      const offer: unknown[] = [];
      offer[1] = [Math.floor(expiresAt / 1000), 0];
      offer[6] = [["USD", 10], ["USD", 9, 500_000_000], "billingAccounts/123"];
      vi.mocked(readFile).mockResolvedValue(
        JSON.stringify({
          value: [[[19, 2, null, null, null, null, null, null, [1], offer]]],
          updatedAt: Date.now(),
        }),
      );
      f.get(provider);
      await vi.waitFor(() => expect(f.requestRender).toHaveBeenCalled());
      expect(f.get(provider)).toBe("$9.5/$10/10d");
    },
  );
});
