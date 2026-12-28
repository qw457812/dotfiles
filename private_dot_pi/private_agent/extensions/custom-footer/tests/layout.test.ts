import { visibleWidth } from "@earendil-works/pi-tui";
import { stripVTControlCharacters } from "node:util";
import { describe, expect, it } from "vitest";
import { layoutStats } from "../layout.js";

const stats = {
  usage: "↑12k ↓3k R8k H85% $0.12 I3 59.4/1.8s",
  context: "73.5%/272k",
  quota: "23%/2h31m 67%/5d4h",
  version: "v1.12.0",
  elapsed: "1h23m",
  model: "gpt-6.3-astra high",
  provider: "openai-codex",
};

describe("custom footer layout", () => {
  it("keeps the wide layout and drops optional fields before adding a row", () => {
    const core = `${stats.usage} ${stats.context} ${stats.quota}`;
    const full = `${core} ${stats.version} ${stats.elapsed}  ${stats.provider} ${stats.model}`;
    expect(layoutStats(visibleWidth(full), stats)).toEqual([full]);
    const compact = `${core}  ${stats.model}`;
    expect(layoutStats(visibleWidth(compact), stats)).toEqual([compact]);
  });

  it("keeps context and quota beside the model when usage moves to its own row", () => {
    const lines = layoutStats(60, stats);
    expect(lines).toHaveLength(2);
    expect(lines[0]).toBe(`${stats.usage} ${stats.version} ${stats.elapsed}`);
    expect(lines[1]).toContain(`${stats.context} ${stats.quota}`);
    expect(lines[1].endsWith(stats.model)).toBe(true);
    expect(visibleWidth(lines[1])).toBe(60);
  });

  it("moves quota above the model on a phone without losing cost or image count", () => {
    expect(layoutStats(40, stats)).toEqual([
      stats.usage,
      `${stats.quota} ${stats.version} ${stats.elapsed}`,
      `${stats.context}            ${stats.model}`,
    ]);
  });

  it("does not add an empty usage row to a new session", () => {
    const lines = layoutStats(32, { ...stats, usage: "", quota: null });
    expect(lines).toEqual([`${stats.context}    ${stats.model}`]);
  });

  it("preserves colored context and a long virtual route across resizes", () => {
    const routed = {
      ...stats,
      context: "\x1b[31m85%\x1b[39m/272k",
      model: "\x1b[2m自动 high → gpt-6.3-astra xhigh\x1b[22m",
    };
    for (const width of [80, 40, 24, 32, 120]) {
      const lines = layoutStats(width, routed);
      for (const line of lines) expect(visibleWidth(line)).toBeLessThanOrEqual(width);
      const text = lines.join(" ");
      expect(text).toContain(routed.context);
      expect(stripVTControlCharacters(text)).toContain(stripVTControlCharacters(routed.model));
    }
  });
});
