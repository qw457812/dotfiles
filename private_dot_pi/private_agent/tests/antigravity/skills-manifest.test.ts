import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";
import { existsSync, mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, expect, it } from "vitest";
import antigravitySkillsManifest from "../../extensions/antigravity/skills-manifest.ts";

const directories: string[] = [];
afterEach(() => {
  for (const directory of directories.splice(0))
    rmSync(directory, { recursive: true, force: true });
});

function runSessionStart(cwd: string, trusted = true): void {
  let handler: ((event: unknown, ctx: ExtensionContext) => unknown) | undefined;
  const api = {
    on: (event: string, callback: typeof handler) => {
      if (event === "session_start") handler = callback;
    },
  } as unknown as ExtensionAPI;
  antigravitySkillsManifest(api);
  if (!handler) throw new Error("session_start handler not registered");
  handler({ type: "session_start", reason: "startup" }, {
    cwd,
    isProjectTrusted: () => trusted,
  } as ExtensionContext);
}

function fixture(): string {
  const directory = mkdtempSync(join(tmpdir(), "pi-antigravity-skills-test-"));
  directories.push(directory);
  return directory;
}

function writeSkill(dir: string, name: string, description = `${name} skill`): void {
  mkdirSync(dir, { recursive: true });
  writeFileSync(
    join(dir, "SKILL.md"),
    `---\nname: ${name}\ndescription: ${description}\n---\nBody\n`,
  );
}

it("creates a manifest for Pi project skills with one entry per skill", () => {
  const root = fixture();
  writeSkill(join(root, ".pi", "skills", "demo"), "demo");

  runSessionStart(root);

  expect(JSON.parse(readFileSync(join(root, ".agents", "skills.json"), "utf8"))).toEqual({
    entries: [{ path: ".pi/skills/demo" }],
  });
});

it("includes recursively discovered Pi skills", () => {
  const root = fixture();
  writeSkill(join(root, ".pi", "skills", "top"), "top");
  writeSkill(join(root, ".pi", "skills", "group", "nested"), "nested");
  writeSkill(join(root, ".pi", "skills", "group", "other"), "other");

  runSessionStart(root);

  expect(JSON.parse(readFileSync(join(root, ".agents", "skills.json"), "utf8"))).toEqual({
    entries: [
      { path: ".pi/skills/group/nested" },
      { path: ".pi/skills/group/other" },
      { path: ".pi/skills/top" },
    ],
  });
});

it("skips untrusted projects like Pi does", () => {
  const root = fixture();
  writeSkill(join(root, ".pi", "skills", "demo"), "demo");

  runSessionStart(root, false);

  expect(existsSync(join(root, ".agents"))).toBe(false);
});

it("only uses the current working directory like Pi project skills", () => {
  const root = fixture();
  writeSkill(join(root, ".pi", "skills", "demo"), "demo");
  const cwd = join(root, "packages", "app");
  mkdirSync(cwd, { recursive: true });

  runSessionStart(cwd);

  expect(existsSync(join(root, ".agents"))).toBe(false);
  expect(existsSync(join(cwd, ".agents"))).toBe(false);
});

it("ignores invalid skills that Pi would not load", () => {
  const root = fixture();
  const broken = join(root, ".pi", "skills", "broken");
  mkdirSync(broken, { recursive: true });
  writeFileSync(join(broken, "SKILL.md"), "---\nname: broken\n---\nBody\n");

  runSessionStart(root);

  expect(existsSync(join(root, ".agents"))).toBe(false);
});

it("does not overwrite an existing skills manifest", () => {
  const root = fixture();
  writeSkill(join(root, ".pi", "skills", "demo"), "demo");
  mkdirSync(join(root, ".agents"));
  const manifest = join(root, ".agents", "skills.json");
  const original = '{"entries":[{"path":"team/skills"}]}\n';
  writeFileSync(manifest, original);

  runSessionStart(root);

  expect(readFileSync(manifest, "utf8")).toBe(original);
});
