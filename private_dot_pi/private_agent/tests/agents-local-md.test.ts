import {
  type BeforeAgentStartEvent,
  type ExtensionAPI,
  type ExtensionContext,
  type Skill,
} from "@earendil-works/pi-coding-agent";
import { mkdtempSync, mkdirSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, expect, it, vi } from "vitest";
import {
  buildSystemPrompt,
  normalizeBuildSystemPromptOptions,
} from "../node_modules/@earendil-works/pi-coding-agent/dist/core/system-prompt.js";
import agentsLocalMd from "../extensions/agents-local-md.js";
import skillVisibility from "../extensions/skill-visibility.js";

const { agentDir } = vi.hoisted(() => ({ agentDir: { path: "" } }));
vi.mock("@earendil-works/pi-coding-agent", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@earendil-works/pi-coding-agent")>()),
  getAgentDir: () => agentDir.path,
}));

const directories: string[] = [];
afterEach(() => {
  for (const directory of directories.splice(0))
    rmSync(directory, { recursive: true, force: true });
});

function fixture(localFiles = true) {
  const directory = mkdtempSync(join(tmpdir(), "pi-agents-local-test-"));
  directories.push(directory);
  agentDir.path = join(directory, "agent");
  const cwd = join(directory, "project");
  mkdirSync(agentDir.path);
  mkdirSync(cwd);
  const localPath = join(cwd, "AGENTS.local.md");
  if (localFiles) {
    writeFileSync(join(agentDir.path, "AGENTS.local.md"), "Global local instructions");
    writeFileSync(localPath, "Project local instructions");
  }
  const options = normalizeBuildSystemPromptOptions({
    cwd,
    selectedTools: ["read"],
    contextFiles: [{ path: join(cwd, "AGENTS.md"), content: "Native instructions" }],
    skills: [
      {
        name: "ponytail-review",
        description: "test",
        filePath: "/test/ponytail-review/SKILL.md",
        baseDir: "/test/ponytail-review",
        disableModelInvocation: false,
        sourceInfo: { path: "/test", source: "test", scope: "user", origin: "top-level" },
      } satisfies Skill,
    ],
  });
  const handlers = new Map<string, Array<(event: unknown, ctx: ExtensionContext) => unknown>>();
  const api = {
    on: (name: string, handler: (event: unknown, ctx: ExtensionContext) => unknown) => {
      handlers.set(name, [...(handlers.get(name) ?? []), handler]);
    },
    registerCommand: vi.fn(),
  } as unknown as ExtensionAPI;
  const ctx = {
    cwd,
    mode: "print",
    getSystemPrompt: () => buildSystemPrompt(options),
    ui: { notify: vi.fn() },
  } as unknown as ExtensionContext;
  const event = {
    type: "before_agent_start",
    messageType: "user",
    prompt: "test",
    get systemPrompt() {
      return buildSystemPrompt(options);
    },
    systemPromptOptions: options,
  } satisfies BeforeAgentStartEvent;
  const emit = async (name: string) => {
    for (const handler of handlers.get(name) ?? []) {
      const result = (await handler(event, ctx)) as { systemPrompt?: string } | undefined;
      if (result?.systemPrompt !== undefined) options.forceSystemPrompt = result.systemPrompt;
    }
  };
  return { api, ctx, options, emit, localPath };
}

it.each([true, false])(
  "composes local context with skill visibility (local first: %s)",
  async (localFirst) => {
    const f = fixture();
    for (const extension of localFirst
      ? [agentsLocalMd, skillVisibility]
      : [skillVisibility, agentsLocalMd]) {
      extension(f.api);
    }
    await f.emit("session_start");
    f.ctx.ui.notify = vi.fn();
    await f.emit("before_agent_start");
    // Repeated dispatch must not duplicate context files.
    await f.emit("before_agent_start");
    f.options.sections.ponytail = "PONYTAIL MODE ACTIVE";
    const prompt = buildSystemPrompt(f.options);
    expect(f.options.forceSystemPrompt).toBeUndefined();
    expect(f.options.contextFiles).toHaveLength(3);
    expect(prompt).toContain("Native instructions");
    expect(prompt).toContain("Global local instructions");
    expect(prompt).toContain("Project local instructions");
    expect(prompt).toContain(f.localPath);
    expect(prompt.match(/<project_context>/g)).toHaveLength(1);
    expect(prompt).toContain("PONYTAIL MODE ACTIVE");
    expect(prompt).not.toContain("<name>ponytail-review</name>");
    expect(f.ctx.ui.notify).not.toHaveBeenCalled();
  },
);

it("keeps the first path when the agent directory aliases an ancestor", async () => {
  const f = fixture();
  const alias = join(agentDir.path, "project-link");
  symlinkSync(f.ctx.cwd, alias, "junction");
  agentDir.path = alias;

  agentsLocalMd(f.api);
  await f.emit("session_start");
  await f.emit("before_agent_start");

  expect(f.options.contextFiles.slice(1)).toEqual([
    { path: join(alias, "AGENTS.local.md"), content: "Project local instructions" },
  ]);
});

it.skipIf(process.platform === "win32")(
  "does not inject a file already loaded under another name",
  async () => {
    const f = fixture(false);
    const nativePath = f.options.contextFiles[0]!.path;
    writeFileSync(nativePath, "Native instructions");
    symlinkSync(nativePath, f.localPath);

    agentsLocalMd(f.api);
    await f.emit("session_start");
    await f.emit("before_agent_start");

    expect(f.options.contextFiles).toEqual([{ path: nativePath, content: "Native instructions" }]);
  },
);

it.skipIf(process.platform === "win32")(
  "keeps a nested worktree's symlink when it shadows the main file",
  async () => {
    const f = fixture();
    const repo = f.ctx.cwd;
    const gitDir = join(repo, ".git", "worktrees", "nested");
    const worktree = join(repo, "nested");
    const worktreePath = join(worktree, "AGENTS.local.md");
    mkdirSync(gitDir, { recursive: true });
    mkdirSync(worktree);
    writeFileSync(join(gitDir, "HEAD"), "ref: refs/heads/nested\n");
    writeFileSync(join(gitDir, "commondir"), "../..\n");
    writeFileSync(join(worktree, ".git"), `gitdir: ${gitDir}\n`);
    symlinkSync(f.localPath, worktreePath);
    f.ctx.cwd = worktree;

    agentsLocalMd(f.api);
    await f.emit("session_start");
    await f.emit("before_agent_start");

    expect(f.options.contextFiles.slice(1)).toEqual([
      { path: join(agentDir.path, "AGENTS.local.md"), content: "Global local instructions" },
      { path: worktreePath, content: "Project local instructions" },
    ]);
  },
);

it.each([
  { args: ["--no-context-files"], count: 1 },
  { args: ["-nc", "--", "prompt"], count: 1 },
  { args: ["--", "--no-context-files"], count: 3 },
  { args: ["--", "-nc"], count: 3 },
])("respects the option boundary for $args", async ({ args, count }) => {
  const f = fixture();
  const originalArgv = process.argv;
  process.argv = [...originalArgv.slice(0, 2), ...args];
  try {
    agentsLocalMd(f.api);
    await f.emit("session_start");
    await f.emit("before_agent_start");
    expect(f.options.contextFiles).toHaveLength(count);
  } finally {
    process.argv = originalArgv;
  }
});

it("leaves the prompt unchanged when there are no local context files", async () => {
  const f = fixture(false);
  agentsLocalMd(f.api);
  await f.emit("session_start");
  const before = buildSystemPrompt(f.options);
  await f.emit("before_agent_start");
  expect(buildSystemPrompt(f.options)).toBe(before);
  expect(f.options.forceSystemPrompt).toBeUndefined();
});
