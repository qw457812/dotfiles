/**
 * Expose trusted Pi project skills (`.pi/skills`) to Antigravity CLI.
 *
 * Antigravity reads workspace skills from `.agents/skills` or a
 * `.agents/skills.json` manifest. Pi's `session_start` runs before the first
 * model request, so the manifest is in place before pi-antigravity starts
 * `agy acp` (unlike agy's SessionStart hook, which fires after session/new).
 */

import {
  CONFIG_DIR_NAME,
  loadSkillsFromDir,
  type ExtensionAPI,
} from "@earendil-works/pi-coding-agent";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { basename, isAbsolute, join, relative, sep } from "node:path";

function skillEntryPath(cwd: string, baseDir: string): string | undefined {
  const rel = relative(cwd, baseDir);
  if (!rel || rel === ".." || rel.startsWith(`..${sep}`) || isAbsolute(rel)) return undefined;
  return rel.split(sep).join("/");
}

function ensureManifest(cwd: string): void {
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

  if (entries.length === 0) return;

  const agentsDir = join(cwd, ".agents");
  const manifestPath = join(agentsDir, "skills.json");
  if (existsSync(manifestPath)) return;

  mkdirSync(agentsDir, { recursive: true });
  const content = `${JSON.stringify({ entries }, null, 2)}\n`;
  try {
    writeFileSync(manifestPath, content, { flag: "wx" });
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
  }
}

export default function (pi: ExtensionAPI) {
  pi.on("session_start", (_event, ctx) => {
    if (!ctx.isProjectTrusted()) return;
    try {
      ensureManifest(ctx.cwd);
    } catch {
      // Best-effort: never fail a Pi session over the Antigravity manifest.
    }
  });
}
