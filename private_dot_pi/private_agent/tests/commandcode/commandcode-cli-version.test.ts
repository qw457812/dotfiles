import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";
import { afterEach, describe, expect, it, vi } from "vitest";
import commandCodeCliVersion from "../../extensions/commandcode/cli-version.ts";

function harness(model?: { provider: string; id: string }) {
  const handlers = new Map<string, (event: unknown, ctx: ExtensionContext) => void>();
  commandCodeCliVersion({
    on: (event: string, handler: (event: unknown, ctx: ExtensionContext) => void) => {
      handlers.set(event, handler);
    },
  } as unknown as ExtensionAPI);
  return (headers: Record<string, string | null>, ctxModel = model) => {
    const handler = handlers.get("before_provider_headers");
    expect(handler).toBeDefined();
    handler!({ headers }, { model: ctxModel } as ExtensionContext);
    return headers;
  };
}

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("Command Code CLI version header", () => {
  it("overrides the stale version the pinned provider sends", () => {
    const emit = harness({ provider: "commandcode", id: "recursive/flint-v1.1:free" });
    expect(emit({ "x-command-code-version": "1.88.3" })["x-command-code-version"]).toBe("1.96.2");
  });

  it("leaves other providers untouched", () => {
    const emit = harness({ provider: "openai", id: "gpt-6.3-astra" });
    expect(emit({ "x-command-code-version": "1.88.3" })["x-command-code-version"]).toBe("1.88.3");
  });

  it("does nothing without a selected model", () => {
    const emit = harness();
    expect(emit({})["x-command-code-version"]).toBeUndefined();
  });

  it("follows COMMANDCODE_CLI_VERSION when it is a release version", () => {
    vi.stubEnv("COMMANDCODE_CLI_VERSION", "1.97.0");
    const emit = harness({ provider: "commandcode", id: "recursive/flint-v1.1:free" });
    expect(emit({})["x-command-code-version"]).toBe("1.97.0");
  });

  it.each(["", "latest", "1.96", "1.96.2-beta"])("falls back to the default for %j", (value) => {
    vi.stubEnv("COMMANDCODE_CLI_VERSION", value);
    const emit = harness({ provider: "commandcode", id: "recursive/flint-v1.1:free" });
    expect(emit({})["x-command-code-version"]).toBe("1.96.2");
  });
});
