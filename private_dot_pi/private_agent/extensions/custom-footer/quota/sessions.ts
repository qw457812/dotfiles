import { getAgentDir } from "@earendil-works/pi-coding-agent";
import { createReadStream, type Dirent } from "node:fs";
import { readdir, stat } from "node:fs/promises";
import { join } from "node:path";
import readline from "node:readline";
import { formatDecimal, formatTokens } from "../utils.js";
import { createSource, joinParts, readNum, type Source, type Theme } from "./index.js";

const PI_AGENT_SESSIONS_DIR = join(getAgentDir(), "sessions");
const IS_TERMUX = Boolean(process.env.TERMUX_VERSION);
const MINUTE_MS = 60_000;

// Fire Pass V2 is unlimited
interface FirepassUsage {
  tokens: number;
  cost: number;
}

function toLocalDayKey(d: Date): string {
  const yyyy = d.getFullYear();
  const mm = String(d.getMonth() + 1).padStart(2, "0");
  const dd = String(d.getDate()).padStart(2, "0");
  return `${yyyy}-${mm}-${dd}`;
}

// alternative: `firectl --api-key $FIREWORKS_API_KEY billing export-metrics --start-time "2026-05-16" --end-time "2026-05-17"`
async function getDailyFirepassUsage(): Promise<FirepassUsage> {
  const today = toLocalDayKey(new Date());
  const seenEntries = new Set<string>();
  let tokens = 0;
  let cost = 0;

  async function walk(dir: string) {
    let entries: Dirent[] = [];
    try {
      entries = await readdir(dir, { withFileTypes: true });
    } catch {
      return;
    }

    for (const ent of entries) {
      const p = join(dir, ent.name);
      if (ent.isDirectory()) {
        await walk(p);
        continue;
      }
      if (!ent.isFile() || !ent.name.endsWith(".jsonl")) continue;

      try {
        const st = await stat(p);
        const mtimeDate = toLocalDayKey(new Date(st.mtime));
        if (mtimeDate !== today) continue;
      } catch {
        continue;
      }

      try {
        const stream = createReadStream(p, { encoding: "utf8" });
        const rl = readline.createInterface({ input: stream, crlfDelay: Infinity });
        try {
          for await (const line of rl) {
            if (!line.trim()) continue;
            let entry: any;
            try {
              entry = JSON.parse(line);
            } catch {
              continue;
            }

            if (entry.type !== "message") continue;
            const msg = entry.message;
            if (!msg || msg.role !== "assistant") continue;
            if (msg.provider !== "firepass") continue;
            const usage = msg.usage;
            if (!usage) continue;

            // Tokens: prefer direct total, fall back to sum of parts
            const total = readNum(usage.totalTokens);
            let t = 0;
            if (total !== null) {
              t = total;
            } else {
              const input = readNum(usage.input) ?? 0;
              const output = readNum(usage.output) ?? 0;
              const cacheRead = readNum(usage.cacheRead) ?? 0;
              const cacheWrite = readNum(usage.cacheWrite) ?? 0;
              t = input + output + cacheRead + cacheWrite;
            }
            t = Number.isFinite(t) ? t : 0;

            // Cost
            const c = readNum(usage.cost?.total) ?? 0;

            const entryTs = entry.timestamp || msg.timestamp;
            if (!entryTs) continue;
            const entryDate = toLocalDayKey(new Date(entryTs));
            if (entryDate === today) {
              // Forked history must not inflate daily usage; timestamps distinguish short-ID collisions across sessions.
              if (typeof entry.id === "string" && entry.id) {
                const key = JSON.stringify([entry.id, entryTs]);
                if (seenEntries.has(key)) continue;
                seenEntries.add(key);
              }
              tokens += t;
              cost += c;
            }
          }
        } finally {
          rl.close();
          stream.destroy();
        }
      } catch {
        // Skip unreadable files
        continue;
      }
    }
  }

  await walk(PI_AGENT_SESSIONS_DIR);
  return { tokens, cost };
}

export function createSessionSources(): Record<string, Source> {
  return {
    firepass: createSource("firepass", {
      cacheTtlMs: IS_TERMUX ? 5 * MINUTE_MS : MINUTE_MS,
      async getAuth(): Promise<string | null> {
        return "-";
      },
      async fetch(_auth: string): Promise<FirepassUsage | null> {
        return await getDailyFirepassUsage();
      },
      format(data: FirepassUsage, theme: Theme): string | null {
        return joinParts(
          [
            theme.fg("accent", formatTokens(data.tokens)),
            data.cost > 0
              ? theme.fg(
                  "dim",
                  `$${formatDecimal(data.cost, data.cost < 0.01 ? 4 : data.cost < 1 ? 3 : 2)}`,
                )
              : null,
          ],
          theme.fg("dim", "/"),
        );
      },
    }),
  };
}
