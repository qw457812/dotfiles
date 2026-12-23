import { describe, expect, it, vi } from "vitest";

import { installPiVimLayoutCompat } from "../../extensions/prompt-editor/pi-vim-compat.ts";

describe("pi-vim Pi layout compatibility", () => {
  it("exposes getVisualLayout rows through buildVisualLineMap", () => {
    const rows = [{ logicalLine: 0, startCol: 0, length: 3 }];
    const getVisualLayout = vi.fn(function () {
      return { rows };
    });
    const prototype = Object.create({ getVisualLayout });
    installPiVimLayoutCompat(prototype);
    expect(prototype.buildVisualLineMap(10)).toBe(rows);
    expect(getVisualLayout).toHaveBeenCalledWith(10);
  });

  it("keeps an existing buildVisualLineMap", () => {
    const existing = () => [];
    const prototype = { buildVisualLineMap: existing, getVisualLayout: () => ({ rows: [] }) };
    installPiVimLayoutCompat(prototype);
    expect(prototype.buildVisualLineMap).toBe(existing);
  });

  it("fails when the Pi 1.11 layout API is unavailable", () => {
    expect(() => installPiVimLayoutCompat({})).toThrow(
      "prompt-editor: Pi Editor layout runtime is incompatible",
    );
    expect(() => installPiVimLayoutCompat({ buildVisualLineMap: () => [] })).toThrow(
      "prompt-editor: Pi Editor layout runtime is incompatible",
    );
  });
});
