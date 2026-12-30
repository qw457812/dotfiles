import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { runCommand } = vi.hoisted(() => ({ runCommand: vi.fn() }));

vi.mock("node:child_process", async () => {
  const { promisify } = await import("node:util");
  return { execFile: Object.assign(vi.fn(), { [promisify.custom]: runCommand }) };
});
vi.mock("node:fs/promises", () => ({
  readFile: vi.fn(),
  mkdir: vi.fn(),
  writeFile: vi.fn(),
}));

import { readFile, writeFile } from "node:fs/promises";
import { createQuotaFixture } from "./fixture.js";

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
    vi.stubEnv("AGY_CLI_DISABLE_AUTO_UPDATE", "false");
    const f = await createQuotaFixture();
    const resetAt = new Date(Date.now() + 77 * 3600_000 + 60_000).toISOString();
    const stdout = usageJson([
      { name: "Gemini Models", buckets: [{ remaining_fraction: 0.767618, reset_time: resetAt }] },
    ]);
    runCommand.mockResolvedValueOnce({ stdout });
    f.get("antigravity");
    await vi.waitFor(() => expect(f.requestRender).toHaveBeenCalled());
    expect(runCommand).toHaveBeenCalledWith(
      "agy",
      ["usage", "--json"],
      expect.objectContaining({
        env: expect.objectContaining({ AGY_CLI_DISABLE_AUTO_UPDATE: "true" }),
      }),
    );
    expect(f.get("antigravity")).toBe("23.2%/3d5h");
    const cached = JSON.parse(String(vi.mocked(writeFile).mock.calls[0][1])).value;
    expect(cached).toEqual(JSON.parse(stdout));
  });

  it("reuses cached quota for 2 minutes", async () => {
    const f = await createQuotaFixture();
    const value = JSON.parse(
      usageJson([{ name: "Gemini Models", buckets: [{ remaining_fraction: 0.5 }] }]),
    );
    vi.mocked(readFile).mockResolvedValueOnce(
      JSON.stringify({ value, updatedAt: Date.now() - 90_000 }),
    );
    f.get("antigravity");
    await vi.waitFor(() => expect(f.requestRender).toHaveBeenCalled());
    expect(runCommand).not.toHaveBeenCalled();
    expect(f.get("antigravity")).toBe("50%");
  });

  it("orders 5h before weekly within each group", async () => {
    const f = await createQuotaFixture();
    const stdout = usageJson([
      {
        name: "Gemini Models",
        buckets: [
          {
            window: "weekly",
            remaining_fraction: 0.708,
            reset_time: new Date(Date.now() + 23.5 * 3600_000 + 60_000).toISOString(),
          },
          {
            window: "5h",
            remaining_fraction: 0.888,
            reset_time: new Date(Date.now() + (2 * 60 + 10) * 60_000 + 30_000).toISOString(),
          },
        ],
      },
      {
        name: "Claude and GPT models",
        buckets: [
          {
            window: "weekly",
            remaining_fraction: 0.834,
            reset_time: new Date(Date.now() + 24 * 3600_000 + 60_000).toISOString(),
          },
          {
            window: "5h",
            remaining_fraction: 0.726,
            reset_time: new Date(Date.now() + (4 * 60 + 53) * 60_000 + 30_000).toISOString(),
          },
        ],
      },
    ]);
    runCommand.mockResolvedValueOnce({ stdout });
    f.get("antigravity");
    await vi.waitFor(() => expect(f.requestRender).toHaveBeenCalled());
    expect(f.get("antigravity")).toBe("11.2%/2h10m 29.2%/23h30m 27.4%/4h53m 16.6%/1d");
  });

  it("omits group names when several have quota", async () => {
    const f = await createQuotaFixture();
    const stdout = usageJson([
      { name: "Gemini Models", buckets: [{ remaining_fraction: 0 }, { remaining_fraction: 0.5 }] },
      { name: "Claude and GPT models", buckets: [{ remaining_fraction: 1 }] },
      { name: "Empty", buckets: [] },
    ]);
    runCommand.mockResolvedValueOnce({ stdout });
    f.get("antigravity");
    await vi.waitFor(() => expect(f.requestRender).toHaveBeenCalled());
    expect(f.get("antigravity")).toBe("100% 50% 0%");
  });

  it.each([
    ["invalid JSON", "Fetching usage..."],
    ["missing agy", new Error("spawn agy ENOENT")],
  ])("does not display or cache %s", async (_label, result) => {
    const f = await createQuotaFixture();
    if (result instanceof Error) runCommand.mockRejectedValueOnce(result);
    else runCommand.mockResolvedValueOnce({ stdout: result });
    f.get("antigravity");
    await vi.waitFor(() => expect(runCommand).toHaveBeenCalled());
    expect(f.requestRender).not.toHaveBeenCalled();
    expect(writeFile).not.toHaveBeenCalled();
    expect(f.get("antigravity")).toBeNull();
  });

  it("caches a SUCCESS response but hides invalid quota buckets", async () => {
    const f = await createQuotaFixture();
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
