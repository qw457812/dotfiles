import { readFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { getCookies, toCookieHeader } = vi.hoisted(() => ({
  getCookies: vi.fn(),
  toCookieHeader: vi.fn(),
}));

vi.mock("@steipete/sweet-cookie", () => ({ getCookies, toCookieHeader }));
vi.mock("node:fs/promises", () => ({ readFile: vi.fn() }));

import {
  fetchGoogleDeveloperQuota,
  formatGoogleDeveloperQuota,
  formatMoney,
  getGoogleDeveloperQuotaAuth,
  parseCredits,
  type GoogleDeveloperQuota,
} from "../../../quota/cookie/googledeveloper.js";

function creditBenefit(granted: unknown, remaining: unknown, expiresAt?: number | null): unknown[] {
  const offer: unknown[] = [null, null, null, null, null, null, null];
  if (expiresAt !== undefined) {
    offer[1] = expiresAt === null ? null : [Math.floor(expiresAt / 1000), 0];
  }
  offer[6] = [granted, remaining, "billingAccounts/000000-AAAAAA-BBBBBB"];
  return [19, 2, null, null, null, null, null, null, [1], offer];
}

function benefitsPage(email?: string, token?: string): string {
  const entries: string[] = [];
  if (token) entries.push(`"SNlM0e":${JSON.stringify(token)}`);
  if (email) entries.push(`"oPEP7c":${JSON.stringify(email)}`);
  return `<html><script>window.WIZ_global_data = {${entries.join(",")}};</script></html>`;
}

function benefitsEnvelope(...benefits: unknown[]): string {
  const chunk = JSON.stringify([["wrb.fr", "Ro0AYc", JSON.stringify([benefits])]]);
  return `)]}'\n\n${chunk.length}\n${chunk}\n`;
}

function httpResponse(status: number, body: string) {
  return { status, text: async () => body };
}

describe("googledeveloper", () => {
  const fetchMock = vi.fn();

  beforeEach(() => {
    fetchMock.mockReset();
    getCookies.mockReset();
    toCookieHeader.mockReset();
    vi.mocked(readFile).mockReset().mockRejectedValue(new Error("ENOENT"));
    vi.stubEnv("TERMUX_VERSION", "");
    vi.stubGlobal("fetch", fetchMock);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  it("strips the Cookie prefix for manual cookie auth", () => {
    vi.stubEnv("GOOGLE_DEVELOPER_COOKIE", "  Cookie: SID=abc; SAPISID=secret  ");
    expect(getGoogleDeveloperQuotaAuth()).toEqual({ cookie: "SID=abc; SAPISID=secret" });

    vi.stubEnv("GOOGLE_DEVELOPER_COOKIE", "Cookie:   ");
    expect(getGoogleDeveloperQuotaAuth()).toEqual({ browser: true });
  });

  it("sends manual cookies with manual redirect and form-encoded RPC headers", async () => {
    const expiresAt = new Date("2027-11-07T12:00:00Z").getTime();
    const expected = [[creditBenefit(["USD", 100], ["USD", 87, 500_000_000], expiresAt)]];
    fetchMock
      .mockResolvedValueOnce(httpResponse(200, benefitsPage("user@example.com", "page-token")))
      .mockResolvedValueOnce(httpResponse(200, benefitsEnvelope(...expected[0])));

    const response = await fetchGoogleDeveloperQuota(
      { cookie: "SID=abc" },
      AbortSignal.timeout(15_000),
    );

    expect(response).toEqual(expected);
    expect(parseCredits(response)).toEqual({
      currency: "USD",
      granted: 100,
      remaining: 87.5,
      expiresAt,
    });
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(fetchMock.mock.calls[0]).toMatchObject([
      "https://me.developers.google.com/benefits?authuser=0",
      { redirect: "manual", headers: { Cookie: "SID=abc", Accept: "text/html" } },
    ]);
    expect(fetchMock.mock.calls[1][0]).toBe(
      "https://me.developers.google.com/_/GoogleDeveloperProfile/data/batchexecute?rpcids=Ro0AYc&source-path=%2Fbenefits&hl=en&authuser=0&rt=c",
    );
    expect(fetchMock.mock.calls[1][1]).toMatchObject({
      method: "POST",
      redirect: "manual",
      headers: {
        "Content-Type": "application/x-www-form-urlencoded",
        Origin: "https://me.developers.google.com",
        Referer: "https://me.developers.google.com/benefits",
        Cookie: "SID=abc",
      },
    });
    expect(fetchMock.mock.calls[1][1].body).toContain("at=page-token");
  });

  it("sums exhausted length-1 money arrays and ignores their expiry", async () => {
    const earlier = Date.now() + 10 * 86_400_000;
    const later = Math.floor((Date.now() + 40 * 86_400_000) / 1000) * 1000;
    const expected = [
      [
        creditBenefit(["EUR", 89, 810_000_000], ["EUR"], earlier),
        creditBenefit(["EUR", 91], ["EUR", 57], later),
      ],
    ];
    fetchMock
      .mockResolvedValueOnce(httpResponse(200, benefitsPage("user@example.com", "token")))
      .mockResolvedValueOnce(httpResponse(200, benefitsEnvelope(...expected[0])));

    const response = await fetchGoogleDeveloperQuota(
      { cookie: "SID=abc" },
      AbortSignal.timeout(15_000),
    );
    expect(response).toEqual(expected);
    expect(parseCredits(response)).toEqual({
      currency: "EUR",
      granted: 180.81,
      remaining: 57,
      expiresAt: later,
    });
  });

  it("keeps exhausted grants with no readable expiry", async () => {
    const expected = [[creditBenefit(["TRY", 4983, 710_000_000], ["TRY"], null)]];
    fetchMock
      .mockResolvedValueOnce(httpResponse(200, benefitsPage("user@example.com", "token")))
      .mockResolvedValueOnce(httpResponse(200, benefitsEnvelope(...expected[0])));

    const response = await fetchGoogleDeveloperQuota(
      { cookie: "SID=abc" },
      AbortSignal.timeout(15_000),
    );
    expect(response).toEqual(expected);
    expect(parseCredits(response)).toEqual({
      currency: "TRY",
      granted: 4983.71,
      remaining: 0,
    });
  });

  it("skips unapplied and expired grants", async () => {
    const expired = Date.now() - 86_400_000;
    const active = Date.now() + 20 * 86_400_000;
    const noBilling: unknown[] = [19, 2, null, null, null, null, null, null, [1], [null, null]];
    const expected = [
      [
        noBilling,
        creditBenefit(["USD", 100], null, active),
        creditBenefit(["USD", 100], ["USD", 90], expired),
        creditBenefit(["USD", 10], ["USD", 9, 500_000_000], active),
      ],
    ];
    fetchMock
      .mockResolvedValueOnce(httpResponse(200, benefitsPage("user@example.com", "token")))
      .mockResolvedValueOnce(httpResponse(200, benefitsEnvelope(...expected[0])));

    const response = await fetchGoogleDeveloperQuota(
      { cookie: "SID=abc" },
      AbortSignal.timeout(15_000),
    );
    expect(response).toEqual(expected);
    expect(parseCredits(response)).toEqual({
      currency: "USD",
      granted: 10,
      remaining: 9.5,
      expiresAt: active - (active % 1000),
    });
  });

  it("traverses authuser past RPC errors and stops on repeated emails or 8 accounts", async () => {
    const rpcError = `)]}'\n\n${JSON.stringify([["wrb.fr", "Ro0AYc", null, null, null, [3], "generic"]])}\n`;
    const active = Date.now() + 10 * 86_400_000;
    const expected = [[creditBenefit(["USD", 10], ["USD", 5], active)]];
    fetchMock
      .mockResolvedValueOnce(httpResponse(200, benefitsPage("a@example.com", "t0")))
      .mockResolvedValueOnce(httpResponse(200, rpcError))
      .mockResolvedValueOnce(httpResponse(200, benefitsPage("b@example.com", "t1")))
      .mockResolvedValueOnce(
        httpResponse(200, benefitsEnvelope(creditBenefit(["USD", 10], null, active))),
      )
      .mockResolvedValueOnce(httpResponse(200, benefitsPage("c@example.com", "t2")))
      .mockResolvedValueOnce(httpResponse(200, benefitsEnvelope(...expected[0])));

    expect(
      await fetchGoogleDeveloperQuota({ cookie: "SID=abc" }, AbortSignal.timeout(15_000)),
    ).toEqual(expected);
    expect(fetchMock).toHaveBeenCalledTimes(6);

    fetchMock.mockReset();
    for (let i = 0; i < 9; i += 1) {
      fetchMock
        .mockResolvedValueOnce(httpResponse(200, benefitsPage(`user${i}@example.com`, `t${i}`)))
        .mockResolvedValueOnce(httpResponse(200, benefitsEnvelope()));
    }
    expect(
      await fetchGoogleDeveloperQuota({ cookie: "SID=abc" }, AbortSignal.timeout(15_000)),
    ).toBeNull();
    expect(fetchMock).toHaveBeenCalledTimes(16);

    fetchMock.mockReset();
    fetchMock
      .mockResolvedValueOnce(httpResponse(200, benefitsPage("dup@example.com", "t0")))
      .mockResolvedValueOnce(httpResponse(200, benefitsEnvelope()))
      .mockResolvedValueOnce(httpResponse(200, benefitsPage("dup@example.com", "t1")));
    expect(
      await fetchGoogleDeveloperQuota({ cookie: "SID=abc" }, AbortSignal.timeout(15_000)),
    ).toBeNull();
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it("tries Glide's active [Install*] profile before Chrome and Firefox on macOS", async () => {
    if (process.platform !== "darwin") return;
    const glideDir = join(homedir(), "Library", "Application Support", "glide");
    vi.mocked(readFile).mockResolvedValueOnce(
      [
        "[InstallD47AFF610EDBE35B]",
        "Default=Profiles/cpu4g4ky.default-glide",
        "Locked=1",
        "",
        "[Profile1]",
        "Name=default",
        "IsRelative=1",
        "Path=Profiles/3k79zbvb.default",
        "Default=1",
      ].join("\n"),
    );
    const active = Date.now() + 10 * 86_400_000;
    const expected = [[creditBenefit(["USD", 10], ["USD", 10], active)]];
    getCookies
      .mockResolvedValueOnce({ cookies: [{ name: "SID", value: "glide-stale" }], warnings: [] })
      .mockResolvedValueOnce({ cookies: [{ name: "SID", value: "chrome" }], warnings: [] });
    toCookieHeader.mockReturnValueOnce("SID=glide-stale").mockReturnValueOnce("SID=chrome");
    fetchMock
      .mockResolvedValueOnce(httpResponse(302, ""))
      .mockResolvedValueOnce(httpResponse(200, benefitsPage("user@example.com", "token")))
      .mockResolvedValueOnce(httpResponse(200, benefitsEnvelope(...expected[0])));

    expect(await fetchGoogleDeveloperQuota({ browser: true }, AbortSignal.timeout(15_000))).toEqual(
      expected,
    );
    expect(getCookies).toHaveBeenNthCalledWith(1, {
      url: "https://me.developers.google.com/benefits",
      origins: ["https://google.com/"],
      mode: "first",
      timeoutMs: 10_000,
      browsers: ["firefox"],
      firefoxProfile: join(glideDir, "Profiles/cpu4g4ky.default-glide"),
    });
    expect(getCookies).toHaveBeenNthCalledWith(2, {
      url: "https://me.developers.google.com/benefits",
      origins: ["https://google.com/"],
      mode: "first",
      timeoutMs: 10_000,
      browsers: ["chrome"],
    });
  });

  it("falls back to Glide's [Profile*] Default=1 entry when [Install*] is absent", async () => {
    if (process.platform !== "darwin") return;
    vi.mocked(readFile).mockResolvedValueOnce(
      ["[Profile0]", "Name=custom", "IsRelative=0", "Path=/custom/glide-profile", "Default=1"].join(
        "\n",
      ),
    );
    const active = Date.now() + 10 * 86_400_000;
    const expected = [[creditBenefit(["USD", 10], ["USD", 10], active)]];
    getCookies.mockResolvedValueOnce({ cookies: [{ name: "SID", value: "glide" }], warnings: [] });
    toCookieHeader.mockReturnValueOnce("SID=glide");
    fetchMock
      .mockResolvedValueOnce(httpResponse(200, benefitsPage("user@example.com", "token")))
      .mockResolvedValueOnce(httpResponse(200, benefitsEnvelope(...expected[0])));

    expect(await fetchGoogleDeveloperQuota({ browser: true }, AbortSignal.timeout(15_000))).toEqual(
      expected,
    );
    expect(getCookies).toHaveBeenCalledTimes(1);
    expect(getCookies).toHaveBeenCalledWith({
      url: "https://me.developers.google.com/benefits",
      origins: ["https://google.com/"],
      mode: "first",
      timeoutMs: 10_000,
      browsers: ["firefox"],
      firefoxProfile: "/custom/glide-profile",
    });
  });

  it("tries browsers one by one and falls through only when authuser=0 is rejected", async () => {
    const active = Date.now() + 10 * 86_400_000;
    getCookies
      .mockResolvedValueOnce({ cookies: [{ name: "SID", value: "stale" }], warnings: [] })
      .mockResolvedValueOnce({ cookies: [{ name: "SID", value: "fresh" }], warnings: [] });
    toCookieHeader.mockReturnValueOnce("SID=stale").mockReturnValueOnce("SID=fresh");
    const expected = [[creditBenefit(["USD", 10], ["USD", 10], active)]];
    fetchMock
      .mockResolvedValueOnce(httpResponse(302, ""))
      .mockResolvedValueOnce(httpResponse(200, benefitsPage("user@example.com", "token")))
      .mockResolvedValueOnce(httpResponse(200, benefitsEnvelope(...expected[0])));

    expect(await fetchGoogleDeveloperQuota({ browser: true }, AbortSignal.timeout(15_000))).toEqual(
      expected,
    );
    expect(getCookies).toHaveBeenNthCalledWith(1, {
      url: "https://me.developers.google.com/benefits",
      origins: ["https://google.com/"],
      mode: "first",
      timeoutMs: 10_000,
      browsers: ["chrome"],
    });
    expect(getCookies).toHaveBeenNthCalledWith(2, {
      url: "https://me.developers.google.com/benefits",
      origins: ["https://google.com/"],
      mode: "first",
      timeoutMs: 10_000,
      browsers: ["firefox"],
    });
    expect(toCookieHeader).toHaveBeenCalledWith([{ name: "SID", value: "fresh" }], {
      dedupeByName: true,
    });
  });

  it("does not try another browser after a signed-in session has no credit", async () => {
    getCookies.mockResolvedValue({ cookies: [{ name: "SID", value: "chrome" }], warnings: [] });
    toCookieHeader.mockReturnValue("SID=chrome");
    fetchMock
      .mockResolvedValueOnce(httpResponse(200, benefitsPage("user@example.com", "token")))
      .mockResolvedValueOnce(httpResponse(200, benefitsEnvelope()))
      .mockResolvedValueOnce(httpResponse(302, ""));

    expect(
      await fetchGoogleDeveloperQuota({ browser: true }, AbortSignal.timeout(15_000)),
    ).toBeNull();
    expect(getCookies).toHaveBeenCalledTimes(1);
  });

  it.each([429, 500, 400])("aborts without trying another browser on HTTP %d", async (status) => {
    getCookies.mockResolvedValue({ cookies: [{ name: "SID", value: "chrome" }], warnings: [] });
    toCookieHeader.mockReturnValue("SID=chrome");
    fetchMock.mockResolvedValueOnce(httpResponse(status, ""));

    expect(
      await fetchGoogleDeveloperQuota({ browser: true }, AbortSignal.timeout(15_000)),
    ).toBeNull();
    expect(getCookies).toHaveBeenCalledTimes(1);
  });

  it("reads Chromium cookies via sweet-cookie's linux backend on Termux", async () => {
    vi.stubEnv("TERMUX_VERSION", "0.118.3");
    const originalPlatform = process.platform;
    let platformDuringCall: string | undefined;
    let platformAfterMicrotask: string | undefined;
    let safeStorageResult: unknown;
    getCookies.mockImplementationOnce(
      (opts: { safeStoragePassword?: (target: unknown, lookup: unknown) => unknown }) => {
        platformDuringCall = process.platform;
        return Promise.resolve().then(async () => {
          platformAfterMicrotask = process.platform;
          safeStorageResult = await opts.safeStoragePassword?.({}, () => "should-not-run");
          return { cookies: [{ name: "SID", value: "termux-sid" }], warnings: [] };
        });
      },
    );
    toCookieHeader.mockReturnValueOnce("SID=termux-sid");

    const expected = [[creditBenefit(["USD", 10], ["USD", 8])]];
    fetchMock
      .mockResolvedValueOnce(httpResponse(200, benefitsPage("user@example.com", "token")))
      .mockResolvedValueOnce(httpResponse(200, benefitsEnvelope(...expected[0])));

    expect(await fetchGoogleDeveloperQuota({ browser: true }, AbortSignal.timeout(15_000))).toEqual(
      expected,
    );
    expect(platformDuringCall).toBe("linux");
    expect(platformAfterMicrotask).toBe(originalPlatform);
    expect(process.platform).toBe(originalPlatform);
    expect(safeStorageResult).toBe("");
    expect(getCookies).toHaveBeenCalledWith({
      url: "https://me.developers.google.com/benefits",
      origins: ["https://google.com/"],
      mode: "first",
      timeoutMs: 10_000,
      browsers: ["chrome"],
      chromiumBrowser: "chromium",
      safeStoragePassword: expect.any(Function),
    });
    expect(fetchMock.mock.calls[0]?.[1]).toMatchObject({
      headers: { Cookie: "SID=termux-sid" },
    });
  });

  it("respects SWEET_COOKIE_BROWSERS without overriding browsers", async () => {
    vi.stubEnv("SWEET_COOKIE_BROWSERS", "firefox");
    getCookies.mockResolvedValue({ cookies: [{ name: "SID", value: "ff" }], warnings: [] });
    toCookieHeader.mockReturnValue("SID=ff");
    const expected = [[creditBenefit(["JPY", 1590], ["JPY", 1590])]];
    fetchMock
      .mockResolvedValueOnce(httpResponse(200, benefitsPage("user@example.com", "token")))
      .mockResolvedValueOnce(httpResponse(200, benefitsEnvelope(...expected[0])));

    expect(await fetchGoogleDeveloperQuota({ browser: true }, AbortSignal.timeout(15_000))).toEqual(
      expected,
    );
    expect(readFile).not.toHaveBeenCalled();
    expect(getCookies).toHaveBeenCalledTimes(1);
    expect(getCookies).toHaveBeenCalledWith({
      url: "https://me.developers.google.com/benefits",
      origins: ["https://google.com/"],
      mode: "first",
      timeoutMs: 10_000,
    });
  });

  it.each([
    ["missing Ro0AYc", ')]}\'\n\n11\n[["di",42]]\n'],
    ["invalid JSON chunk", ")]}'\n\n9\n[not-json\n"],
    ["string money", benefitsEnvelope(creditBenefit(["USD", "100"], ["USD", 87]))],
    ["lowercase currency", benefitsEnvelope(creditBenefit(["usd", 100], ["usd", 87]))],
    ["zero granted", benefitsEnvelope(creditBenefit(["USD", 0], ["USD", 0]))],
    [
      "mixed currencies",
      benefitsEnvelope(
        creditBenefit(["USD", 10], ["USD", 5]),
        creditBenefit(["EUR", 10], ["EUR", 5]),
      ),
    ],
  ])("fails closed on %s", async (_label, body) => {
    fetchMock
      .mockResolvedValueOnce(httpResponse(200, benefitsPage("user@example.com", "token")))
      .mockResolvedValueOnce(httpResponse(200, body));

    expect(
      await fetchGoogleDeveloperQuota({ cookie: "SID=abc" }, AbortSignal.timeout(15_000)),
    ).toBeNull();
  });

  it("formats quota payloads with optional expiry and hides invalid ones", () => {
    const theme = { fg: (_color: string, text: string) => text };
    const expiresAt = Date.now() + 10 * 86_400_000 + 3_600_000;
    expect(
      formatGoogleDeveloperQuota(
        [[creditBenefit(["USD", 10], ["USD", 9, 500_000_000], expiresAt)]] as GoogleDeveloperQuota,
        theme,
      ),
    ).toBe("$9.5/$10/10d");
    expect(
      formatGoogleDeveloperQuota(
        [[creditBenefit(["TRY", 100], ["TRY"], null)]] as GoogleDeveloperQuota,
        theme,
      ),
    ).toBe("₺0/₺100");
    expect(formatGoogleDeveloperQuota([[null]], theme)).toBeNull();
  });

  it("formats currencies with narrow symbols and no grouping", () => {
    expect(formatMoney(9.5, "USD")).toBe("$9.5");
    expect(formatMoney(10, "USD")).toBe("$10");
    expect(formatMoney(180.81, "EUR")).toBe("€180.81");
    expect(formatMoney(1590, "JPY")).toBe("¥1590");
    expect(formatMoney(12.5, "CNY")).toBe("¥12.5");
    expect(formatMoney(4983.71, "TRY")).toBe("₺4983.71");
  });
});
