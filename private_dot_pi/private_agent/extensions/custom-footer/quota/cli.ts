import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { formatDecimal, formatRemaining } from "../utils.js";
import { createSource, joinParts, type Source } from "./index.js";

const execFileAsync = promisify(execFile);

const WINDOW_ORDER = new Map([
  ["5h", 0],
  ["weekly", 1],
]);

interface AntigravityQuota {
  status?: string;
  command?: {
    data?: {
      groups?: Array<{
        buckets?: Array<{
          window?: string;
          remaining_fraction?: number;
          reset_time?: string | null;
        }>;
      }>;
    };
  };
}

export function createCliSources(): Record<string, Source> {
  return {
    antigravity: createSource<AntigravityQuota>("antigravity", {
      cacheTtlMs: 2 * 60_000,
      async getAuth() {
        // Mirrors pi-antigravity's ACP_BIN env lookup:
        // https://github.com/Rahularya01/pi-antigravity/blob/c888ef63f7027cffa2480c7380b2e81601ad4e7b/src/acp/transport.ts#L56
        // https://github.com/Rahularya01/pi-antigravity/blob/c888ef63f7027cffa2480c7380b2e81601ad4e7b/src/utils/util.ts#L4-L6
        return (
          process.env.ANTIGRAVITY_ACP_BIN?.trim() || process.env.NOAGY_ACP_BIN?.trim() || "agy"
        );
      },
      async fetch(binary, signal) {
        const { stdout } = await execFileAsync(binary, ["usage", "--json"], {
          encoding: "utf8",
          signal,
          // Keep passive quota polling from spawning agy's self-updater:
          // https://github.com/steipete/CodexBar/blob/4fe80b9893462a85ea3a472f76afdcba2d913a27/Sources/CodexBarCore/Providers/Antigravity/AntigravityProviderDescriptor.swift#L379
          env: { ...process.env, AGY_CLI_DISABLE_AUTO_UPDATE: "true" },
        });
        const usage = JSON.parse(stdout) as AntigravityQuota | null;
        return usage?.status === "SUCCESS" ? usage : null;
      },
      format(quota, theme) {
        const groups = quota.command?.data?.groups;
        if (!Array.isArray(groups)) return null;

        return joinParts(
          groups
            .flatMap((group) =>
              (Array.isArray(group?.buckets) ? [...group.buckets] : []).sort(
                (a, b) =>
                  (WINDOW_ORDER.get(a?.window ?? "") ?? 2) -
                  (WINDOW_ORDER.get(b?.window ?? "") ?? 2),
              ),
            )
            .map((bucket) => {
              const remaining = bucket?.remaining_fraction;
              if (typeof remaining !== "number" || !(remaining >= 0 && remaining <= 1)) {
                return null;
              }
              const used = formatDecimal((1 - remaining) * 100, 1);
              const resetAt =
                typeof bucket?.reset_time === "string" ? Date.parse(bucket.reset_time) : NaN;
              return (
                theme.fg("accent", `${used}%`) +
                (Number.isFinite(resetAt) ? theme.fg("dim", `/${formatRemaining(resetAt)}`) : "")
              );
            }),
        );
      },
    }),
  };
}
