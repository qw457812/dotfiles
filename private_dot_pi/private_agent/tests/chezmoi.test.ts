import type { ExtensionAPI, ToolResultEvent } from "@earendil-works/pi-coding-agent";
import { describe, expect, it, vi } from "vitest";
import chezmoi from "../extensions/chezmoi.ts";

const source = "/home/user/dotfiles";
const target = "/home/user/.config/demo";

async function harness() {
  const exec = vi.fn(async (_command: string, [action, path]: string[]) => {
    if (action === "source-path" && path === undefined) return { code: 0, stdout: source };
    if (action === "target-path" && path === `${source}/dot_config/demo`) {
      return { code: 0, stdout: target };
    }
    if (action === "managed" && path === target) return { code: 0, stdout: target };
    if (action === "source-path" && path === target) {
      return { code: 0, stdout: `${source}/dot_config/demo` };
    }
    return { code: 0, stdout: "" };
  });
  const on = vi.fn();
  chezmoi({ on, exec } as unknown as ExtensionAPI);
  const ctx = { cwd: "/home/user", hasUI: false };
  await on.mock.calls.find(([name]) => name === "session_start")![1]({}, ctx);
  exec.mockClear();
  const handler = on.mock.calls.find(([name]) => name === "tool_result")![1];
  return {
    run: (event: Partial<ToolResultEvent>) =>
      handler({ toolName: "edit", input: {}, isError: false, ...event }, ctx),
    commands: () => exec.mock.calls.map(([, args]) => args),
  };
}

describe("chezmoi edit sync", () => {
  it.each(["edit", "write"])("syncs Pi-style %s input paths", async (toolName) => {
    const { run, commands } = await harness();
    await run({ toolName, input: { path: ".config/demo" } });
    expect(commands()).toEqual([
      ["source-path", target],
      ["re-add", "--no-tty", target],
    ]);
  });

  it("uses the actual OMP result path over the input path", async () => {
    const { run, commands } = await harness();
    await run({ input: { path: target }, details: { path: `${source}/dot_config/demo` } });
    expect(commands()).toEqual([
      ["target-path", `${source}/dot_config/demo`],
      ["managed", target],
      ["apply", "--no-tty", target],
    ]);
  });

  it("deduplicates successful OMP batch paths and skips failed, deleted, or moved files", async () => {
    const { run, commands } = await harness();
    await run({
      input: { input: "hashline payload" },
      details: {
        perFileResults: [
          { path: `${source}/dot_config/demo`, op: "update" },
          { path: target, op: "update" },
          { path: ".config/demo" },
          { path: "/home/user/failed", isError: true },
          { path: "/home/user/deleted", op: "delete" },
          { path: "/home/user/renamed", move: "/home/user/renamed" },
        ],
      },
    });
    expect(commands()).toEqual([
      ["target-path", `${source}/dot_config/demo`],
      ["managed", target],
      ["apply", "--no-tty", target],
      ["source-path", target],
      ["re-add", "--no-tty", target],
    ]);
  });

  it("does not sync failed, non-edit, or unmanaged results", async () => {
    const { run, commands } = await harness();
    await run({ isError: true, input: { path: target } });
    await run({ toolName: "read", input: { path: target } });
    await run({ details: { path: target, op: "delete" }, input: { path: target } });
    await run({ details: { path: "/home/user/unmanaged" } });
    expect(commands()).toEqual([["source-path", "/home/user/unmanaged"]]);
  });
});
