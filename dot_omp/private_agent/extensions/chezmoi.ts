import type { EditToolResultEvent, ExecOptions, ExtensionAPI } from "@oh-my-pi/pi-coding-agent";
import { isAbsolute, relative, sep } from "node:path";

const commandTimeoutMs = 10_000;
const batchTimeoutMs = 25_000;

export default function (omp: ExtensionAPI) {
	let sourceDir: string | undefined;
	let queue = Promise.resolve();

	async function run(args: string[], options: ExecOptions) {
		if (options.signal?.aborted) return;
		const result = await omp.exec("chezmoi", args, options);
		if (!options.signal?.aborted) return result;
	}

	async function lookup(command: "source-path" | "target-path", options: ExecOptions, path?: string) {
		const args = [command, "--no-tty"];
		if (path) args.push(path);
		const result = await run(args, options);
		if (!result || result.killed || result.code !== 0) return;
		const output = result.stdout.replace(/\r?\n$/, "");
		if (isAbsolute(output)) return output;
	}

	omp.on("session_start", async (_event, ctx) => {
		sourceDir = Bun.which("chezmoi")
			? await lookup("source-path", { cwd: ctx.cwd, timeout: commandTimeoutMs })
			: undefined;
	});

	omp.on("tool_result", async (event, ctx) => {
		if (!sourceDir || (event.toolName !== "write" && event.toolName !== "edit")) return;

		const paths = new Set<string>();
		if (event.toolName === "write") {
			if (event.isError) return;
			const details = event.details as { resolvedPath?: string } | undefined;
			if (details?.resolvedPath) paths.add(details.resolvedPath);
		} else {
			// Partial edits set top-level isError when an operation is rejected, but applied files still need syncing.
			const details = event.details as EditToolResultEvent["details"];
			for (const file of details?.perFileResults ?? (details ? [details] : [])) {
				if (file.path && !file.move && file.op !== "delete" && !("isError" in file && file.isError)) {
					paths.add(file.path);
				}
			}
		}
		if (paths.size === 0) return;

		const signal = AbortSignal.timeout(batchTimeoutMs);
		const options = { cwd: ctx.cwd, timeout: commandTimeoutMs, signal };
		const next = queue.then(async () => {
			for (const path of paths) {
				if (signal.aborted) return;
				if (!isAbsolute(path)) continue;
				const rel = relative(sourceDir!, path);
				const inSource = rel !== "" && rel !== ".." && !rel.startsWith(`..${sep}`) && !isAbsolute(rel);
				const target = inSource ? await lookup("target-path", options, path) : path;
				if (!target) continue;

				// target-path can also map ignored or shadowed source files.
				const source = await lookup("source-path", options, target);
				if (!source || (inSource && source !== path)) continue;

				const command = inSource ? "apply" : "re-add";
				const result = await run([command, "--no-tty", "--recursive=false", target], options);
				if (result && ctx.hasUI && (result.killed || result.code !== 0)) {
					const reason = result.killed ? "timed out" : result.stderr.trim() || `exit code ${result.code}`;
					ctx.ui.notify(`chezmoi ${command} failed for ${target}: ${reason}`, "warning");
				}
			}
		});
		queue = next.catch(() => {});
		await next;
		if (signal.aborted && ctx.hasUI) {
			ctx.ui.notify("chezmoi sync timed out; this batch may be incomplete", "warning");
		}
	});
}
