import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { getCookies, toCookieHeader } = vi.hoisted(() => ({
  getCookies: vi.fn(),
  toCookieHeader: vi.fn(),
}));

vi.mock("@steipete/sweet-cookie", () => ({ getCookies, toCookieHeader }));

import {
  fetchGoogleDeveloperQuota,
  formatMoney,
  getGoogleDeveloperAuth,
} from "../googledeveloper.js";

function creditBenefit(granted: unknown, remaining: unknown, expiresAt?: number | null): unknown[] {
  const offer: unknown[] = [];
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
    vi.stubGlobal("fetch", fetchMock);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  it("strips the Cookie prefix for manual cookie auth", () => {
    vi.stubEnv("GOOGLE_DEVELOPER_COOKIE", "  Cookie: SID=abc; SAPISID=secret  ");
    expect(getGoogleDeveloperAuth()).toEqual({ cookie: "SID=abc; SAPISID=secret" });

    vi.stubEnv("GOOGLE_DEVELOPER_COOKIE", "Cookie:   ");
    expect(getGoogleDeveloperAuth()).toEqual({ browser: true });
  });

  it("sends manual cookies with manual redirect and form-encoded RPC headers", async () => {
    const expiresAt = new Date("2027-11-07T12:00:00Z").getTime();
    fetchMock
      .mockResolvedValueOnce(httpResponse(200, benefitsPage("user@example.com", "page-token")))
      .mockResolvedValueOnce(
        httpResponse(
          200,
          benefitsEnvelope(creditBenefit(["USD", 100], ["USD", 87, 500_000_000], expiresAt)),
        ),
      );

    const quota = await fetchGoogleDeveloperQuota({ cookie: "SID=abc" }, 15_000);

    expect(quota).toEqual({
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
    fetchMock
      .mockResolvedValueOnce(httpResponse(200, benefitsPage("user@example.com", "token")))
      .mockResolvedValueOnce(
        httpResponse(
          200,
          benefitsEnvelope(
            creditBenefit(["EUR", 89, 810_000_000], ["EUR"], earlier),
            creditBenefit(["EUR", 91], ["EUR", 57], later),
          ),
        ),
      );

    expect(await fetchGoogleDeveloperQuota({ cookie: "SID=abc" }, 15_000)).toEqual({
      currency: "EUR",
      granted: 180.81,
      remaining: 57,
      expiresAt: later,
    });
  });

  it("keeps exhausted grants with no readable expiry", async () => {
    fetchMock
      .mockResolvedValueOnce(httpResponse(200, benefitsPage("user@example.com", "token")))
      .mockResolvedValueOnce(
        httpResponse(
          200,
          benefitsEnvelope(creditBenefit(["TRY", 4983, 710_000_000], ["TRY"], null)),
        ),
      );

    expect(await fetchGoogleDeveloperQuota({ cookie: "SID=abc" }, 15_000)).toEqual({
      currency: "TRY",
      granted: 4983.71,
      remaining: 0,
    });
  });

  it("skips unapplied and expired grants", async () => {
    const expired = Date.now() - 86_400_000;
    const active = Date.now() + 20 * 86_400_000;
    const noBilling: unknown[] = [19, 2, null, null, null, null, null, null, [1], [null, null]];
    fetchMock
      .mockResolvedValueOnce(httpResponse(200, benefitsPage("user@example.com", "token")))
      .mockResolvedValueOnce(
        httpResponse(
          200,
          benefitsEnvelope(
            noBilling,
            creditBenefit(["USD", 100], null, active),
            creditBenefit(["USD", 100], ["USD", 90], expired),
            creditBenefit(["USD", 10], ["USD", 9, 500_000_000], active),
          ),
        ),
      );

    expect(await fetchGoogleDeveloperQuota({ cookie: "SID=abc" }, 15_000)).toEqual({
      currency: "USD",
      granted: 10,
      remaining: 9.5,
      expiresAt: active - (active % 1000),
    });
  });

  it("traverses authuser past RPC errors and stops on repeated emails or 8 accounts", async () => {
    const rpcError = `)]}'\n\n${JSON.stringify([["wrb.fr", "Ro0AYc", null, null, null, [3], "generic"]])}\n`;
    const active = Date.now() + 10 * 86_400_000;
    fetchMock
      .mockResolvedValueOnce(httpResponse(200, benefitsPage("a@example.com", "t0")))
      .mockResolvedValueOnce(httpResponse(200, rpcError))
      .mockResolvedValueOnce(httpResponse(200, benefitsPage("b@example.com", "t1")))
      .mockResolvedValueOnce(
        httpResponse(200, benefitsEnvelope(creditBenefit(["USD", 10], null, active))),
      )
      .mockResolvedValueOnce(httpResponse(200, benefitsPage("c@example.com", "t2")))
      .mockResolvedValueOnce(
        httpResponse(200, benefitsEnvelope(creditBenefit(["USD", 10], ["USD", 5], active))),
      );

    expect(await fetchGoogleDeveloperQuota({ cookie: "SID=abc" }, 15_000)).toEqual({
      currency: "USD",
      granted: 10,
      remaining: 5,
      expiresAt: active - (active % 1000),
    });
    expect(fetchMock).toHaveBeenCalledTimes(6);

    fetchMock.mockReset();
    for (let i = 0; i < 9; i += 1) {
      fetchMock
        .mockResolvedValueOnce(httpResponse(200, benefitsPage(`user${i}@example.com`, `t${i}`)))
        .mockResolvedValueOnce(httpResponse(200, benefitsEnvelope()));
    }
    expect(await fetchGoogleDeveloperQuota({ cookie: "SID=abc" }, 15_000)).toBeNull();
    expect(fetchMock).toHaveBeenCalledTimes(16);

    fetchMock.mockReset();
    fetchMock
      .mockResolvedValueOnce(httpResponse(200, benefitsPage("dup@example.com", "t0")))
      .mockResolvedValueOnce(httpResponse(200, benefitsEnvelope()))
      .mockResolvedValueOnce(httpResponse(200, benefitsPage("dup@example.com", "t1")));
    expect(await fetchGoogleDeveloperQuota({ cookie: "SID=abc" }, 15_000)).toBeNull();
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it("tries browsers one by one and falls through only when authuser=0 is rejected", async () => {
    const active = Date.now() + 10 * 86_400_000;
    getCookies
      .mockResolvedValueOnce({ cookies: [{ name: "SID", value: "stale" }], warnings: [] })
      .mockResolvedValueOnce({ cookies: [{ name: "SID", value: "fresh" }], warnings: [] });
    toCookieHeader.mockReturnValueOnce("SID=stale").mockReturnValueOnce("SID=fresh");
    fetchMock
      .mockResolvedValueOnce(httpResponse(302, ""))
      .mockResolvedValueOnce(httpResponse(200, benefitsPage("user@example.com", "token")))
      .mockResolvedValueOnce(
        httpResponse(200, benefitsEnvelope(creditBenefit(["USD", 10], ["USD", 10], active))),
      );

    expect(await fetchGoogleDeveloperQuota({ browser: true }, 15_000)).toEqual({
      currency: "USD",
      granted: 10,
      remaining: 10,
      expiresAt: active - (active % 1000),
    });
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

    expect(await fetchGoogleDeveloperQuota({ browser: true }, 15_000)).toBeNull();
    expect(getCookies).toHaveBeenCalledTimes(1);
  });

  it.each([429, 500, 400])("aborts without trying another browser on HTTP %d", async (status) => {
    getCookies.mockResolvedValue({ cookies: [{ name: "SID", value: "chrome" }], warnings: [] });
    toCookieHeader.mockReturnValue("SID=chrome");
    fetchMock.mockResolvedValueOnce(httpResponse(status, ""));

    expect(await fetchGoogleDeveloperQuota({ browser: true }, 15_000)).toBeNull();
    expect(getCookies).toHaveBeenCalledTimes(1);
  });

  it("respects SWEET_COOKIE_BROWSERS without overriding browsers", async () => {
    vi.stubEnv("SWEET_COOKIE_BROWSERS", "firefox");
    getCookies.mockResolvedValue({ cookies: [{ name: "SID", value: "ff" }], warnings: [] });
    toCookieHeader.mockReturnValue("SID=ff");
    fetchMock
      .mockResolvedValueOnce(httpResponse(200, benefitsPage("user@example.com", "token")))
      .mockResolvedValueOnce(
        httpResponse(200, benefitsEnvelope(creditBenefit(["JPY", 1590], ["JPY", 1590]))),
      );

    expect(await fetchGoogleDeveloperQuota({ browser: true }, 15_000)).toEqual({
      currency: "JPY",
      granted: 1590,
      remaining: 1590,
    });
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

    expect(await fetchGoogleDeveloperQuota({ cookie: "SID=abc" }, 15_000)).toBeNull();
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
