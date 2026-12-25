import type { ModelRegistry } from "@earendil-works/pi-coding-agent";
import type { TUI } from "@earendil-works/pi-tui";
import { vi } from "vitest";

const theme = { fg: (_color: string, text: string) => text };

export async function createQuotaFixture() {
  const { getQuota } = await import("../../quota/index.js");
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
