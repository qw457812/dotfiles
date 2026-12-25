import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { formatDecimal, formatRemaining } from "../utils.js";
import { createSource, joinParts, type Source } from "./index.js";

const execFileAsync = promisify(execFile);
const MINUTE_MS = 60_000;
const FETCH_TIMEOUT_MS = 15_000;

interface AntigravityQuota {
  status?: string;
  command?: {
    data?: {
      groups?: Array<{
        name?: string;
        buckets?: Array<{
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
      cacheTtlMs: MINUTE_MS,
      async getAuth() {
        // Mirrors pi-antigravity's ACP_BIN env lookup:
        // https://github.com/Rahularya01/pi-antigravity/blob/c888ef63f7027cffa2480c7380b2e81601ad4e7b/src/acp/transport.ts#L56
        // https://github.com/Rahularya01/pi-antigravity/blob/c888ef63f7027cffa2480c7380b2e81601ad4e7b/src/utils/util.ts#L4-L6
        return (
          process.env.ANTIGRAVITY_ACP_BIN?.trim() || process.env.NOAGY_ACP_BIN?.trim() || "agy"
        );
      },
      async fetch(binary) {
        const { stdout } = await execFileAsync(binary, ["usage", "--json"], {
          encoding: "utf8",
          timeout: FETCH_TIMEOUT_MS,
        });
        const usage = JSON.parse(stdout) as AntigravityQuota | null;
        return usage?.status === "SUCCESS" ? usage : null;
      },
      format(quota, theme) {
        const groups = quota.command?.data?.groups;
        if (!Array.isArray(groups)) return null;

        return joinParts(
          groups.map((group) => {
            if (!group || typeof group.name !== "string" || !Array.isArray(group.buckets)) {
              return null;
            }
            const buckets = group.buckets.flatMap((bucket) => {
              const remaining = bucket?.remaining_fraction;
              if (
                typeof remaining !== "number" ||
                !Number.isFinite(remaining) ||
                remaining < 0 ||
                remaining > 1
              ) {
                return [];
              }
              const used = formatDecimal((1 - remaining) * 100, 1);
              const resetAt =
                typeof bucket?.reset_time === "string" ? Date.parse(bucket.reset_time) : NaN;
              return [
                theme.fg("accent", `${used}%`) +
                  (Number.isFinite(resetAt) ? theme.fg("dim", `/${formatRemaining(resetAt)}`) : ""),
              ];
            });
            if (buckets.length === 0) return null;

            return joinParts([
              groups.length > 1 &&
                theme.fg("dim", group.name.replace(/\s+models?$/i, "").replace(/\s+and\s+/gi, "/")),
              ...buckets,
            ]);
          }),
        );
      },
    }),
  };
}
