/**
 * Expose Pi skills to Antigravity CLI via `skills.json` manifests:
 *
 * 1. Trusted Pi project skills (`.pi/skills`) -> `<cwd>/.agents/skills.json` on
 *    `session_start` (runs before `pi-antigravity` spawns `agy acp`). Refreshes
 *    only when the manifest is absent or carries `PROJECT_MANIFEST_COMMENT`.
 * 2. Visible user-scoped skills from Pi's structured `systemPromptOptions.skills`
 *    cross-checked against rendered `sections.skills` ->
 *    `~/.gemini/config/pi-skills.json` (inherited by `~/.gemini/config/skills.json`)
 *    on `context_with_system` for Antigravity turns, excluding skills that
 *    overlap with Antigravity built-ins or are already statically configured via
 *    `~/.pi/agent/skills`.
 */

import { getCurrentSystemMessage } from "@earendil-works/pi-ai";
import {
  CONFIG_DIR_NAME,
  loadSkillsFromDir,
  type ExtensionAPI,
  type NormalizedBuildSystemPromptOptions,
  type Skill,
} from "@earendil-works/pi-coding-agent";
import { mkdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from "node:path";

const ANTIGRAVITY_PROVIDER = "antigravity";
const EXCLUDED_GLOBAL_SKILLS = new Set(["subagent"]);
export const PROJECT_MANIFEST_COMMENT =
  "Managed by Pi antigravity extension. Remove this field to manage manually.";

export type SkillsManifestOptions = {
  globalManifestPath?: string;
  staticSkillsDir?: string;
};

function readFileIfExists(filePath: string): string | undefined {
  try {
    return readFileSync(filePath, "utf8");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return undefined;
    throw error;
  }
}

function resolveExistingPath(path: string): string {
  try {
    return realpathSync(path);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return resolve(path);
    throw error;
  }
}

function isWithinDir(parentDir: string, targetPath: string): boolean {
  const rel = relative(parentDir, targetPath);
  return rel === "" || (!rel.startsWith(`..${sep}`) && rel !== ".." && !isAbsolute(rel));
}

function skillEntryPath(cwd: string, baseDir: string): string | undefined {
  const rel = relative(cwd, baseDir);
  if (!rel || rel === ".." || rel.startsWith(`..${sep}`) || isAbsolute(rel)) return undefined;
  return rel.split(sep).join("/");
}

function isManagedProjectManifest(raw: string): boolean {
  const parsed: unknown = JSON.parse(raw);
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return false;
  return (parsed as { $comment?: unknown }).$comment === PROJECT_MANIFEST_COMMENT;
}

function writeIfChanged(filePath: string, content: string): void {
  if (readFileIfExists(filePath) === content) return;
  mkdirSync(dirname(filePath), { recursive: true });
  writeFileSync(filePath, content, "utf8");
}

function formatProjectManifest(entries: Array<{ path: string }>): string {
  return `${JSON.stringify({ $comment: PROJECT_MANIFEST_COMMENT, entries }, null, 2)}\n`;
}

function syncProjectManifest(cwd: string): void {
  const { skills } = loadSkillsFromDir({
    dir: join(cwd, CONFIG_DIR_NAME, "skills"),
    source: "project",
  });
  const entries = [
    ...new Set(
      skills
        .filter((skill) => basename(skill.filePath) === "SKILL.md")
        .map((skill) => skillEntryPath(cwd, skill.baseDir))
        .filter((path): path is string => path !== undefined),
    ),
  ]
    .sort()
    .map((path) => ({ path }));

  const manifestPath = join(cwd, ".agents", "skills.json");
  const existing = readFileIfExists(manifestPath);
  if (existing !== undefined) {
    if (!isManagedProjectManifest(existing)) return;
    if (entries.length === 0) {
      rmSync(manifestPath, { force: true });
      return;
    }
    const next = formatProjectManifest(entries);
    if (next === existing) return;
    writeFileSync(manifestPath, next, "utf8");
    return;
  }

  if (entries.length === 0) return;

  mkdirSync(dirname(manifestPath), { recursive: true });
  const content = formatProjectManifest(entries);
  try {
    writeFileSync(manifestPath, content, { flag: "wx" });
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
  }
}

function escapeXml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&apos;");
}

function syncGlobalSkillsManifest(
  pi: ExtensionAPI,
  messages: readonly { role: string }[],
  skills: readonly Skill[] | undefined,
  options: SkillsManifestOptions,
): void {
  const sections = getCurrentSystemMessage(messages)?.sections;
  // Leave the existing manifest untouched when structured sections or loaded
  // skills are unavailable (e.g. forced prompt, `--no-skills`, or `-ns`).
  if (!sections || !skills || skills.length === 0) return;

  const skillsSection = sections.skills;
  if (!skillsSection) {
    // Pi omits the skills section when neither `read` nor `bash` is active or
    // when another handler removed it; keep the existing manifest on such
    // restricted turns and only clear when loaded skills are all model-hidden.
    if (skills.some((skill) => !skill.disableModelInvocation)) return;
    const activeTools = pi.getActiveTools();
    if (!activeTools.includes("read") && !activeTools.includes("bash")) return;
  }

  const staticSkillsDir =
    options.staticSkillsDir ?? join(homedir(), CONFIG_DIR_NAME, "agent", "skills");
  const lexicalStaticSkillsDir = resolve(staticSkillsDir);
  const resolvedStaticSkillsDir = resolveExistingPath(staticSkillsDir);

  const paths = new Set<string>();
  if (skillsSection) {
    for (const skill of skills) {
      if (skill.sourceInfo.scope !== "user") continue;
      if (skill.disableModelInvocation) continue;
      if (EXCLUDED_GLOBAL_SKILLS.has(skill.name)) continue;
      if (basename(skill.filePath) !== "SKILL.md") continue;
      if (!skillsSection.includes(`<location>${escapeXml(skill.filePath)}</location>`)) continue;
      if (
        isWithinDir(lexicalStaticSkillsDir, resolve(skill.baseDir)) ||
        isWithinDir(resolvedStaticSkillsDir, resolveExistingPath(skill.baseDir))
      ) {
        continue;
      }
      paths.add(skill.baseDir);
    }
  }

  const entries = [...paths].sort().map((path) => ({ path }));
  const manifestPath =
    options.globalManifestPath ?? join(homedir(), ".gemini", "config", "pi-skills.json");
  writeIfChanged(manifestPath, `${JSON.stringify({ entries }, null, 2)}\n`);
}

export default function (pi: ExtensionAPI, options: SkillsManifestOptions = {}) {
  let runSystemPromptOptions: NormalizedBuildSystemPromptOptions | undefined;

  pi.on("session_start", (_event, ctx) => {
    runSystemPromptOptions = undefined;
    if (!ctx.isProjectTrusted()) return;
    syncProjectManifest(ctx.cwd);
  });

  pi.on("before_agent_start", (event) => {
    runSystemPromptOptions = event.systemPromptOptions;
  });

  pi.on("context_with_system", (event, ctx) => {
    if (ctx.model?.provider !== ANTIGRAVITY_PROVIDER) return;
    syncGlobalSkillsManifest(pi, event.messages, runSystemPromptOptions?.skills, options);
  });

  pi.on("agent_settled", () => {
    runSystemPromptOptions = undefined;
  });

  pi.on("session_shutdown", () => {
    runSystemPromptOptions = undefined;
  });
}
