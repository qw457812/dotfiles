import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, expect, it, vi } from "vitest";
import rea, { JAVA_HOME, reaCommand, reaSkillPath, wasEnabled } from "../extensions/rea.js";

const directories: string[] = [];
afterEach(() => {
  for (const directory of directories.splice(0))
    rmSync(directory, { recursive: true, force: true });
  vi.restoreAllMocks();
});

function fixture(binDir: string) {
  let command: Parameters<ExtensionAPI["registerCommand"]>[1] | undefined;
  const handlers = new Map<string, (event: unknown, ctx: unknown) => unknown>();
  const registerMcpServer = vi.fn();
  const unregisterMcpServer = vi.fn();
  const sendUserMessage = vi.fn(async () => {});
  const appendEntry = vi.fn();
  const notify = vi.fn();

  rea({
    on: (event: string, handler: (event: unknown, ctx: unknown) => unknown) => {
      handlers.set(event, handler);
    },
    registerCommand: (_name: string, options: typeof command) => {
      command = options;
    },
    registerMcpServer,
    unregisterMcpServer,
    sendUserMessage,
    appendEntry,
  } as unknown as ExtensionAPI);
  vi.spyOn(process, "execPath", "get").mockReturnValue(join(binDir, "node"));

  let branchEntries: unknown[] = [];
  let idle = true;
  const ctx = {
    hasUI: true,
    isIdle: () => idle,
    ui: { notify },
    sessionManager: { getBranch: () => branchEntries },
  } as unknown as Parameters<NonNullable<typeof command>["handler"]>[1];

  return {
    registerMcpServer,
    unregisterMcpServer,
    sendUserMessage,
    appendEntry,
    notify,
    run: (args: string) => command!.handler(args, ctx),
    discover: () => handlers.get("resources_discover")!({}, ctx),
    start: () => handlers.get("session_start")!({}, ctx),
    tree: () => handlers.get("session_tree")!({}, ctx),
    setBranch: (next: unknown[]) => {
      branchEntries = next;
    },
    setIdle: (next: boolean) => {
      idle = next;
    },
  };
}

function binWithRea(withSkill = false): string {
  const prefix = mkdtempSync(join(tmpdir(), "pi-rea-test-"));
  directories.push(prefix);
  const binDir = join(prefix, "bin");
  mkdirSync(binDir, { recursive: true });
  writeFileSync(join(binDir, "rea"), "#!/usr/bin/env node\n");
  if (withSkill) {
    const skillDir = join(
      prefix,
      "lib",
      "node_modules",
      "rea-agents",
      "skills",
      "reverse-engineer-anything",
    );
    mkdirSync(skillDir, { recursive: true });
    writeFileSync(join(skillDir, "SKILL.md"), "# fake skill\n");
  }
  return binDir;
}

it("derives the global npm bin shim from the node executable path", () => {
  expect(reaCommand("/Users/x/.local/share/mise/installs/node/26.13.0/bin/node")).toBe(
    "/Users/x/.local/share/mise/installs/node/26.13.0/bin/rea",
  );
});

it("derives the bundled skill path from the node executable path", () => {
  expect(reaSkillPath("/Users/x/.local/share/mise/installs/node/26.13.0/bin/node")).toBe(
    "/Users/x/.local/share/mise/installs/node/26.13.0/lib/node_modules/rea-agents/skills/reverse-engineer-anything/SKILL.md",
  );
});

it("contributes the bundled skill only when present", () => {
  const without = fixture(binWithRea());
  expect(without.discover()).toEqual({});

  const binDir = binWithRea(true);
  const withSkill = fixture(binDir);
  expect(withSkill.discover()).toEqual({ skillPaths: [reaSkillPath(join(binDir, "node"))] });
});

it("pins REA to the mise-installed JDK 25", () => {
  expect(JAVA_HOME).toBe(join(homedir(), ".local", "share", "mise", "installs", "java", "zulu-25"));
});

it("detects a rea entry on the branch", () => {
  expect(wasEnabled([])).toBe(false);
  expect(wasEnabled([{ type: "custom", customType: "other" }])).toBe(false);
  expect(wasEnabled([{ type: "custom", customType: "rea.enabled" }])).toBe(true);
});

it("registers the MCP server once, persists it, and loads the skill", async () => {
  const binDir = binWithRea();
  const f = fixture(binDir);

  await f.run("analyze /bin/ls");
  await f.run("again");

  expect(f.registerMcpServer).toHaveBeenCalledTimes(1);
  expect(f.appendEntry).toHaveBeenCalledTimes(1);
  expect(f.appendEntry).toHaveBeenCalledWith("rea.enabled");
  expect(f.registerMcpServer).toHaveBeenCalledWith("rea", {
    type: "stdio",
    command: join(binDir, "node"),
    args: [join(binDir, "rea"), "mcp"],
    env: { JAVA_HOME },
  });
  expect(f.sendUserMessage).toHaveBeenNthCalledWith(
    1,
    "/skill:reverse-engineer-anything analyze /bin/ls",
    { expandPromptTemplates: true },
  );
  expect(f.sendUserMessage).toHaveBeenNthCalledWith(2, "/skill:reverse-engineer-anything again", {
    expandPromptTemplates: true,
  });
});

it("loads the bare skill command when no task is given", async () => {
  const f = fixture(binWithRea());

  await f.run("  ");

  expect(f.sendUserMessage).toHaveBeenCalledWith("/skill:reverse-engineer-anything", {
    expandPromptTemplates: true,
  });
});

it("restores registration on session_start when the entry says enabled", async () => {
  const binDir = binWithRea();
  const f = fixture(binDir);
  f.setBranch([{ type: "custom", customType: "rea.enabled" }]);

  await f.start();

  expect(f.registerMcpServer).toHaveBeenCalledTimes(1);
  expect(f.appendEntry).not.toHaveBeenCalled();
  expect(f.notify).toHaveBeenCalledWith("rea: MCP server restored for this session", "info");
});

it("does not restore when the session has no rea entry", async () => {
  const f = fixture(binWithRea());
  f.setBranch([]);

  await f.start();

  expect(f.registerMcpServer).not.toHaveBeenCalled();
});

it("unregisters on branches without a rea entry and restores when returning", async () => {
  const enabledEntry = { type: "custom", customType: "rea.enabled" };
  const f = fixture(binWithRea());
  f.setBranch([enabledEntry]);

  await f.start();
  expect(f.registerMcpServer).toHaveBeenCalledTimes(1);

  f.setBranch([]);
  await f.tree();
  expect(f.unregisterMcpServer).toHaveBeenCalledWith("rea");

  f.setBranch([enabledEntry]);
  await f.tree();
  expect(f.registerMcpServer).toHaveBeenCalledTimes(2);
});

it("queues the skill command when the agent is busy", async () => {
  const f = fixture(binWithRea());
  f.setIdle(false);

  await f.run("analyze /bin/ls");

  expect(f.sendUserMessage).toHaveBeenCalledWith(
    "/skill:reverse-engineer-anything analyze /bin/ls",
    { expandPromptTemplates: true, deliverAs: "followUp" },
  );
});

it("reports an error and registers nothing when the command is missing", async () => {
  const binDir = "/nonexistent/prefix/bin";
  const f = fixture(binDir);

  await f.run("analyze /bin/ls");

  expect(f.registerMcpServer).not.toHaveBeenCalled();
  expect(f.sendUserMessage).not.toHaveBeenCalled();
  expect(f.notify).toHaveBeenCalledWith(expect.stringContaining("command not found"), "error");
  expect(existsSync("/nonexistent/prefix/bin/rea")).toBe(false);
});
