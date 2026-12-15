/**
 * The pinned pi-commandcode-provider sends a stale `x-command-code-version`
 * (frozen in `src/commandcode-catalog.ts`), and Command Code now rejects Go
 * plan `/alpha/generate` requests below 1.96.0 with `403 upgrade_required`.
 * `src/core.ts` spreads caller headers last, so this override wins there.
 * Set `COMMANDCODE_CLI_VERSION` to track the CLI without touching the pin.
 */

import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";

const HEADER = "x-command-code-version";
const DEFAULT_VERSION = "1.96.2";

function resolveVersion(): string {
  const version = process.env.COMMANDCODE_CLI_VERSION?.trim();
  return version && /^\d+\.\d+\.\d+$/.test(version) ? version : DEFAULT_VERSION;
}

export default function (pi: ExtensionAPI) {
  pi.on("before_provider_headers", (event, ctx) => {
    if (ctx.model?.provider !== "commandcode") return;
    event.headers[HEADER] = resolveVersion();
  });
}
