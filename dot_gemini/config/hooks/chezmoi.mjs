import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { isAbsolute, relative, resolve, sep } from "node:path";

const COMMAND_TIMEOUT_MS = 5_000;
const SYNC_TOOLS = new Set(["write_file", "edit_file"]);

function emit(payload) {
  process.stdout.write(JSON.stringify(payload));
}

function notify(summary, body) {
  let command;
  let args;
  if (process.platform === "darwin") {
    const script =
      "on run argv\ndisplay notification (item 2 of argv) with title (item 1 of argv)\nend run";
    command = "osascript";
    args = ["-e", script, "--", summary, body];
  } else if (process.env.TERMUX_VERSION) {
    command = "termux-notification";
    args = ["--title", summary, "--content", body];
  } else {
    command = "notify-send";
    args = ["-u", "normal", "--", summary, body];
  }

  try {
    execFileSync(command, args, { timeout: 2_000, stdio: "ignore" });
  } catch {
    // Best-effort notification; stay silent if unavailable.
  }
}

function run(args, cwd) {
  try {
    const stdout = execFileSync("chezmoi", args, {
      cwd,
      timeout: COMMAND_TIMEOUT_MS,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
    });
    return { ok: true, stdout, stderr: "", killed: false };
  } catch (error) {
    return {
      ok: false,
      stdout: typeof error?.stdout === "string" ? error.stdout : "",
      stderr: typeof error?.stderr === "string" ? error.stderr : "",
      code: typeof error?.status === "number" ? error.status : undefined,
      killed: Boolean(error?.killed || error?.signal || error?.code === "ETIMEDOUT"),
    };
  }
}

function lookup(command, cwd, filePath) {
  const args = [command, "--no-tty"];
  if (filePath) args.push(filePath);
  const result = run(args, cwd);
  if (!result.ok) return;
  const output = result.stdout.replace(/\r?\n$/, "");
  if (isAbsolute(output)) return output;
}

try {
  const rawInput = readFileSync(0, "utf8").trim();
  const payload = rawInput ? JSON.parse(rawInput) : {};
  const toolName = payload?.toolCall?.name;
  const rawPath = payload?.toolCall?.args?.Path;

  if (payload?.error || !SYNC_TOOLS.has(toolName) || typeof rawPath !== "string" || !rawPath) {
    emit({});
    process.exit(0);
  }

  const cwd = typeof payload.cwd === "string" && payload.cwd ? payload.cwd : process.cwd();
  const sourceDir = lookup("source-path", cwd);
  if (!sourceDir) {
    emit({});
    process.exit(0);
  }

  const filePath = resolve(cwd, rawPath);
  const rel = relative(sourceDir, filePath);
  const inSource = rel !== "" && rel !== ".." && !rel.startsWith(`..${sep}`) && !isAbsolute(rel);
  const target = inSource ? lookup("target-path", cwd, filePath) : filePath;
  if (!target) {
    emit({});
    process.exit(0);
  }

  // target-path can also map ignored or shadowed source files.
  const source = lookup("source-path", cwd, target);
  if (!source || (inSource && source !== filePath)) {
    emit({});
    process.exit(0);
  }

  const command = inSource ? "apply" : "re-add";
  const result = run([command, "--no-tty", "--recursive=false", target], cwd);
  if (result.ok) {
    emit({});
    process.exit(0);
  }

  const reason = result.killed
    ? "timed out"
    : result.stderr.trim() || `exit code ${result.code ?? "unknown"}`;
  const summary = `agy: chezmoi ${command} failed`;
  const body = `${target}: ${reason}`;
  process.stderr.write(`${summary} for ${body}\n`);
  notify(summary, body);
  emit({});
} catch {
  emit({});
}
