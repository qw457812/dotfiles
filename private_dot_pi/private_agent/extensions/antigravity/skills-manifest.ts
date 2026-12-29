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
  parseArgs,
  parseFrontmatter,
  type ExtensionAPI,
  type NormalizedBuildSystemPromptOptions,
} from "@earendil-works/pi-coding-agent";
import ignore from "ignore";
import fs from "node:fs";
import { homedir } from "node:os";
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { writeFileAtomically } from "./atomic-write.ts";

const ANTIGRAVITY_PROVIDER = "antigravity";
const EXCLUDED_GLOBAL_SKILLS = new Set(["subagent"]);
const IGNORE_FILE_NAMES = [".gitignore", ".ignore", ".fdignore"] as const;
export const PROJECT_MANIFEST_COMMENT =
  "Managed by Pi antigravity extension. Remove this field to manage manually.";

type IgnoreMatcher = ReturnType<typeof ignore>;

export type SkillsManifestOptions = {
  globalManifestPath?: string;
  staticSkillsDir?: string;
  argv?: readonly string[];
};

function readFileIfExists(filePath: string): string | undefined {
  try {
    return fs.readFileSync(filePath, "utf8");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return undefined;
    throw error;
  }
}

function resolveExistingPath(path: string): string {
  try {
    return fs.realpathSync(path);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return resolve(path);
    throw error;
  }
}

function isDirectOrOneLevelChild(parentDir: string, targetDir: string): boolean {
  return targetDir === parentDir || dirname(targetDir) === parentDir;
}

function skillEntryPath(cwd: string, baseDir: string): string | undefined {
  const rel = relative(cwd, baseDir);
  if (!rel || rel === ".." || rel.startsWith(`..${sep}`) || isAbsolute(rel)) return undefined;
  return rel.split(sep).join("/");
}

function isManagedProjectManifest(raw: string): boolean {
  const parsed: unknown = JSON.parse(raw);
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return false;
  const manifest = parsed as { $comment?: unknown; entries?: unknown };
  if (manifest.$comment !== PROJECT_MANIFEST_COMMENT) return false;
  if (!Array.isArray(manifest.entries)) {
    throw new Error("Invalid managed project skills manifest: entries must be an array");
  }
  for (let i = 0; i < manifest.entries.length; i++) {
    const entry = manifest.entries[i];
    if (!entry || typeof entry !== "object" || Array.isArray(entry)) {
      throw new Error(`Invalid managed project skills manifest: entry ${i} must be an object`);
    }
    const path = (entry as { path?: unknown }).path;
    if (typeof path !== "string" || path.length === 0) {
      throw new Error(
        `Invalid managed project skills manifest: entry ${i} must have a non-empty string path`,
      );
    }
  }
  return true;
}

function createExclusiveFile(filePath: string, content: string): void {
  fs.mkdirSync(dirname(filePath), { recursive: true });
  let fd: number;
  try {
    fd = fs.openSync(filePath, "wx");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "EEXIST") return;
    throw error;
  }
  let closed = false;
  try {
    fs.writeFileSync(fd, content, "utf8");
    closed = true;
    fs.closeSync(fd);
  } catch (error) {
    if (!closed) {
      try {
        fs.closeSync(fd);
      } catch {
        // Preserve the original write failure.
      }
    }
    try {
      fs.rmSync(filePath, { force: true });
    } catch {
      // Preserve the original write or close failure.
    }
    throw error;
  }
}

function writeIfChanged(filePath: string, content: string): void {
  if (readFileIfExists(filePath) === content) return;
  writeFileAtomically(filePath, content);
}

function formatProjectManifest(entries: Array<{ path: string }>): string {
  return `${JSON.stringify({ $comment: PROJECT_MANIFEST_COMMENT, entries }, null, 2)}\n`;
}

function toPosixPath(path: string): string {
  return path.split(sep).join("/");
}

function prefixIgnorePattern(line: string, prefix: string): string | null {
  const trimmed = line.trim();
  if (!trimmed) return null;
  if (trimmed.startsWith("#") && !trimmed.startsWith("\\#")) return null;

  let pattern = line;
  let negated = false;

  if (pattern.startsWith("!")) {
    negated = true;
    pattern = pattern.slice(1);
  } else if (pattern.startsWith("\\!")) {
    pattern = pattern.slice(1);
  }

  if (pattern.startsWith("/")) {
    pattern = pattern.slice(1);
  }

  const prefixed = prefix ? `${prefix}${pattern}` : pattern;
  return negated ? `!${prefixed}` : prefixed;
}

function addIgnoreRules(
  ig: IgnoreMatcher,
  dir: string,
  rootDir: string,
  entries: readonly fs.Dirent[],
): void {
  const relativeDir = relative(rootDir, dir);
  const prefix = relativeDir ? `${toPosixPath(relativeDir)}/` : "";

  for (const filename of IGNORE_FILE_NAMES) {
    if (!entries.some((entry) => entry.name === filename)) continue;
    const content = fs.readFileSync(join(dir, filename), "utf8");
    const patterns = content
      .split(/\r?\n/)
      .map((line) => prefixIgnorePattern(line, prefix))
      .filter((line): line is string => Boolean(line));
    if (patterns.length > 0) {
      ig.add(patterns);
    }
  }
}

function isBrokenSymlinkError(error: unknown): boolean {
  const code = (error as NodeJS.ErrnoException).code;
  return code === "ENOENT" || code === "ENOTDIR" || code === "ELOOP";
}

function hasValidSkillDescription(filePath: string): boolean {
  const rawContent = fs.readFileSync(filePath, "utf8");
  let frontmatter: Record<string, unknown>;
  try {
    ({ frontmatter } = parseFrontmatter<Record<string, unknown>>(rawContent));
  } catch {
    return false;
  }
  return typeof frontmatter.description === "string" && frontmatter.description.trim() !== "";
}

// Single-pass mirror of Pi's `.pi/skills` discovery rules (declared `SKILL.md`
// roots + `.gitignore`/`.ignore`/`.fdignore`), failing fast on directory,
// ignore-file, symlink-stat, and `SKILL.md` I/O errors instead of swallowing
// them as `loadSkillsFromDir()` does.
function scanSkillDirs(
  dir: string,
  rootDir: string,
  cwd: string,
  ig: IgnoreMatcher,
  ancestors: Set<string>,
  paths: Set<string>,
): void {
  let entries: fs.Dirent[];
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true });
  } catch (error) {
    if (dir === rootDir && (error as NodeJS.ErrnoException).code === "ENOENT") return;
    throw error;
  }

  const realDir = fs.realpathSync.native(dir);
  if (ancestors.has(realDir)) return;
  ancestors.add(realDir);

  try {
    addIgnoreRules(ig, dir, rootDir, entries);

    for (const entry of entries) {
      if (entry.name !== "SKILL.md") continue;

      const fullPath = join(dir, entry.name);
      const relPath = toPosixPath(relative(rootDir, fullPath));
      if (ig.ignores(relPath)) continue;

      let isFile = entry.isFile();
      if (entry.isSymbolicLink()) {
        try {
          isFile = fs.statSync(fullPath).isFile();
        } catch (error) {
          if (isBrokenSymlinkError(error)) continue;
          throw error;
        }
      }
      if (!isFile) continue;

      if (hasValidSkillDescription(fullPath)) {
        const entryPath = skillEntryPath(cwd, dir);
        if (entryPath !== undefined) paths.add(entryPath);
      }
      return;
    }

    for (const entry of entries) {
      if (entry.name.startsWith(".") || entry.name === "node_modules") continue;

      const fullPath = join(dir, entry.name);
      const relPath = toPosixPath(relative(rootDir, fullPath));
      if (ig.ignores(`${relPath}/`)) continue;

      let isDirectory = entry.isDirectory();
      if (entry.isSymbolicLink()) {
        try {
          isDirectory = fs.statSync(fullPath).isDirectory();
        } catch (error) {
          if (isBrokenSymlinkError(error)) continue;
          throw error;
        }
      }

      if (!isDirectory) continue;

      scanSkillDirs(fullPath, rootDir, cwd, ig, ancestors, paths);
    }
  } finally {
    ancestors.delete(realDir);
  }
}

function loadProjectSkillEntries(cwd: string): Array<{ path: string }> {
  const skillsDir = join(cwd, CONFIG_DIR_NAME, "skills");
  const paths = new Set<string>();
  scanSkillDirs(skillsDir, skillsDir, cwd, ignore(), new Set(), paths);
  return [...paths].sort().map((path) => ({ path }));
}

function syncProjectManifest(cwd: string): void {
  const manifestPath = join(cwd, ".agents", "skills.json");
  const existing = readFileIfExists(manifestPath);
  if (existing !== undefined && !isManagedProjectManifest(existing)) return;

  const entries = loadProjectSkillEntries(cwd);
  if (existing !== undefined) {
    if (entries.length === 0) {
      fs.rmSync(manifestPath, { force: true });
      return;
    }
    const next = formatProjectManifest(entries);
    if (next === existing) return;
    writeFileAtomically(manifestPath, next);
    return;
  }

  if (entries.length === 0) return;

  createExclusiveFile(manifestPath, formatProjectManifest(entries));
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
  runSystemPromptOptions: NormalizedBuildSystemPromptOptions | undefined,
  options: SkillsManifestOptions,
): void {
  if (parseArgs([...(options.argv ?? process.argv.slice(2))]).noSkills) return;
  if (!runSystemPromptOptions || runSystemPromptOptions.forceSystemPrompt !== undefined) return;

  const sections = getCurrentSystemMessage(messages)?.sections;
  if (!sections) return;

  const skills = runSystemPromptOptions.skills;
  const skillsSection = sections.skills;
  if (!skillsSection) {
    // Pi omits the skills section when neither `read` nor `bash` is active or
    // when another handler removed it; keep the existing manifest on such
    // restricted turns and only clear when no model-visible skills exist.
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
        isDirectOrOneLevelChild(lexicalStaticSkillsDir, resolve(skill.baseDir)) ||
        isDirectOrOneLevelChild(resolvedStaticSkillsDir, resolveExistingPath(skill.baseDir))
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
    syncGlobalSkillsManifest(pi, event.messages, runSystemPromptOptions, options);
  });

  pi.on("agent_settled", () => {
    runSystemPromptOptions = undefined;
  });

  pi.on("session_shutdown", () => {
    runSystemPromptOptions = undefined;
  });
}
