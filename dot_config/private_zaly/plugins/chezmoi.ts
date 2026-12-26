/**
 * Auto-sync chezmoi source <-> target after zaly edits:
 *   Source edited -> `chezmoi apply`  -> push to target
 *   Target edited -> `chezmoi re-add` -> pull to source
 *
 * Serialised queue; unmanaged files skipped; failures notified via UI.
 */

import type { ToolResult } from "@zaly/ai";
import type { PluginApi } from "@zaly/plugin";

import { Spawn, TextStream, which } from "@zaly/shared/process";
import { isAbsolute, relative, sep } from "node:path";

const commandTimeoutMs = 10_000;
const syncTimeoutMs = 25_000;

type Options = { cwd: string; signal: AbortSignal };

/** Run chezmoi, collapsing aborts and spawn failures to "no result". */
async function chezmoi(args: string[], options: Options) {
  if (options.signal.aborted) return;
  try {
    return await new Spawn("chezmoi", args, {
      cwd: options.cwd,
      signal: options.signal,
      stderr: new TextStream(),
      stdout: new TextStream(),
      timeout: commandTimeoutMs,
    }).result;
  } catch {
    // Aborted before start or spawn failure.
  }
}

async function lookup(command: "source-path" | "target-path", options: Options, path?: string) {
  const args = [command, "--no-tty"];
  if (path) args.push(path);
  const result = await chezmoi(args, options);
  if (!result || result.killed || result.code !== 0) return;
  const output = result.stdout.replace(/\r?\n$/, "");
  if (isAbsolute(output)) return output;
}

/** Absolute path of the file the call wrote. */
function editedPath(result: ToolResult) {
  const meta = result.meta as { path?: unknown } | undefined;
  const structured = result.result as { path?: unknown } | undefined;
  for (const candidate of [meta?.path, structured?.path]) {
    if (typeof candidate === "string" && candidate !== "") return candidate;
  }
}

export default function ChezmoiPlugin(api: PluginApi) {
  let sourceDir: string | undefined;
  let queue: Promise<void> = Promise.resolve();

  api.events.on("session:ready", async () => {
    const cwd = api.agent.cwd;
    sourceDir = which("chezmoi")
      ? await lookup("source-path", { cwd, signal: api.signal })
      : undefined;
  });

  async function sync(path: string, options: Options) {
    const rel = relative(sourceDir!, path);
    const inSource = rel !== "" && rel !== ".." && !rel.startsWith(`..${sep}`) && !isAbsolute(rel);
    const target = inSource ? await lookup("target-path", options, path) : path;
    if (!target) return;

    // target-path can also map ignored or shadowed source files.
    const source = await lookup("source-path", options, target);
    if (!source || (inSource && source !== path)) return;

    const command = inSource ? "apply" : "re-add";
    const result = await chezmoi([command, "--no-tty", "--recursive=false", target], options);
    if (!result || result.code === 0 || options.signal.aborted) return;

    const reason = result.killed ? "timed out" : result.stderr.trim() || `exit code ${result.code}`;
    api.ui.notify(`chezmoi ${command} failed for ${target}: ${reason}`, { level: "warn" });
  }

  api.events.on("agent:tool-result", async (event) => {
    // Poll forwarding someone else's result: the owning task syncs on its own completion.
    if (event.requester || !sourceDir || api.exiting) return;
    const { call, result } = event;
    if (call.name !== "write" && call.name !== "edit") return;
    // Partial snapshots arrive before the file is final; errors never wrote anything.
    if (result.partial || result.isError || result.error) return;

    const cwd = api.agent.cwd;
    const path = editedPath(result);
    if (!path) return;

    const next = queue.then(async () => {
      const timeout = AbortSignal.timeout(syncTimeoutMs);
      await sync(path, { cwd, signal: AbortSignal.any([api.signal, timeout]) });
      if (timeout.aborted && !api.exiting) {
        api.ui.notify(`chezmoi sync timed out for ${path}; it may be out of sync`, {
          level: "warn",
        });
      }
    });
    queue = next.catch(() => {});
    await next;
  });
}
