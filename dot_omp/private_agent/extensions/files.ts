/**
 * /files: files read, written or edited in the active session branch, newest first —
 * including tool commands and file changes nested in `bash` and `eval` results.
 * Enter opens in Neovide (images in the default viewer); y copies the absolute path.
 */
import type { ExtensionAPI, SessionEntry } from "@oh-my-pi/pi-coding-agent";
import { extractUriScheme } from "@oh-my-pi/pi-coding-agent/internal-urls/parse";
import { copyToClipboard } from "@oh-my-pi/pi-coding-agent/utils/clipboard";
import { jsx, type KeyEvent, signal } from "@oh-my-pi/pi-tui";
import { isRecord } from "@oh-my-pi/pi-utils";
import { homedir } from "node:os";
import { isAbsolute, relative, resolve, sep } from "node:path";

type Operation = "read" | "write" | "edit";

interface FileEntry {
	path: string;
	operations: Set<Operation>;
	timestamp: number;
}

const TOOL_OPERATIONS: Partial<Record<string, Operation>> = {
	read: "read",
	write: "write",
	edit: "edit",
	ast_edit: "edit",
};
const OPERATION_MARKERS: ReadonlyArray<{ operation: Operation; letter: string; style: string }> = [
	{ operation: "read", letter: "R", style: "muted" },
	{ operation: "write", letter: "W", style: "success" },
	{ operation: "edit", letter: "E", style: "warning" },
];
const IMAGE_RE = /\.(?:apng|avif|bmp|gif|heic|heif|ico|jpe?g|jxl|png|svg|tiff?|webp)$/i;
const WINDOWS_UNSAFE_RE = /[&|<>^%\r\n]/;
const READ_SELECTOR_RE = /:(?:raw|img|conflicts|-?\d[\d,+.-]*)$/i;

const isString = (value: unknown): value is string => typeof value === "string" && value.length > 0;

function pathsOf(tool: string, details: unknown): string[] {
	if (!isRecord(details)) return [];
	if (tool === "read") {
		if (details.kind === "url" || details.isDirectory === true) return [];
		const targets = details.displayReadTargetLinks ?? details.displayReadTargets;
		if (Array.isArray(targets)) {
			return targets.filter(isString).map(path => path.replace(READ_SELECTOR_RE, ""));
		}
		if (isString(details.resolvedPath)) return [details.resolvedPath];
		const source = isRecord(details.meta) && isRecord(details.meta.source) ? details.meta.source : undefined;
		return source?.type === "path" && isString(source.value) ? [source.value] : [];
	}
	if (tool === "write") {
		if (details.touchesNoFiles === true) return [];
		return isString(details.resolvedPath) ? [details.resolvedPath] : [];
	}
	if (tool === "edit") {
		const files = Array.isArray(details.perFileResults) ? details.perFileResults : [details];
		return files.flatMap(file =>
			isRecord(file) && file.isError !== true ? [file.sourcePath, file.path].filter(isString) : [],
		);
	}
	if (tool === "ast_edit") {
		if (details.applied !== true || !Array.isArray(details.files)) return [];
		const cwd = isString(details.cwd) ? details.cwd : "";
		return details.files
			.filter(isString)
			.filter(path => !path.includes("://") && extractUriScheme(path) === undefined)
			.map(path => (isAbsolute(path) ? path : resolve(cwd, path)));
	}
	return [];
}

function collectFiles(branch: readonly SessionEntry[], cwd: string): FileEntry[] {
	const files = new Map<string, FileEntry>();
	const add = (operation: Operation, path: string, timestamp: number) => {
		if (!path || path.includes("://") || extractUriScheme(path)) return;
		const absolute = resolve(cwd, path);
		const existing = files.get(absolute);
		if (existing) {
			existing.operations.add(operation);
			existing.timestamp = Math.max(existing.timestamp, timestamp);
		} else {
			files.set(absolute, { path: absolute, operations: new Set([operation]), timestamp });
		}
	};

	for (const entry of branch) {
		if (entry.type !== "message" || entry.message.role !== "toolResult") continue;
		const { toolName, details, timestamp } = entry.message;

		const operation = TOOL_OPERATIONS[toolName];
		if (operation) for (const path of pathsOf(toolName, details)) add(operation, path, timestamp);

		if (!isRecord(details)) continue;
		for (const key of ["toolCommands", "changes"]) {
			const dispatches = details[key];
			if (!Array.isArray(dispatches)) continue;
			for (const dispatch of dispatches) {
				if (!isRecord(dispatch) || dispatch.mode === "help") continue;
				const tool = String(dispatch.tool);
				const nested = TOOL_OPERATIONS[tool];
				if (!nested) continue;
				for (const path of pathsOf(tool, dispatch.inner)) add(nested, path, timestamp);
			}
		}
	}
	return [...files.values()].sort((a, b) => b.timestamp - a.timestamp);
}

function formatPath(path: string, cwd: string): string {
	const rel = relative(cwd, path);
	if (rel && rel !== ".." && !rel.startsWith(`..${sep}`) && !isAbsolute(rel)) return rel;
	const home = homedir();
	return home && path.startsWith(home + sep) ? `~${path.slice(home.length)}` : path;
}

async function openFile(omp: ExtensionAPI, cwd: string, path: string): Promise<string | undefined> {
	const image = IMAGE_RE.test(path);
	try {
		let cmd = image ? "xdg-open" : "neovide";
		let args = [path];
		if (process.platform === "darwin") {
			cmd = "open";
			args = image ? [path] : ["-b", "com.neovide.neovide", path];
		} else if (process.platform === "win32") {
			if (WINDOWS_UNSAFE_RE.test(path)) return "path contains Windows shell metacharacters";
			const quoted = `"${path.replace(/"/g, '""')}"`;
			cmd = "cmd";
			args = ["/d", "/s", "/c", image ? `start "" ${quoted}` : `neovide ${quoted}`];
		}
		const result = await omp.exec(cmd, args, { cwd });
		return result.code === 0 ? undefined : result.stderr.trim() || `exit ${result.code}`;
	} catch (error) {
		return error instanceof Error ? error.message : String(error);
	}
}

export default function (omp: ExtensionAPI) {
	omp.registerCommand("files", {
		description: "Show files read/written/edited in this session",
		handler: async (_args, ctx) => {
			if (ctx.mode !== "tui") {
				ctx.ui.notify("No UI available", "error");
				return;
			}
			const files = collectFiles(ctx.sessionManager.getBranch(), ctx.cwd);
			if (files.length === 0) {
				ctx.ui.notify("No files read/written/edited in this session", "info");
				return;
			}

			const open = async (path: string) => {
				const error = await openFile(omp, ctx.cwd, path);
				if (error) ctx.ui.notify(`Failed to open ${path}: ${error}`, "error");
			};
			const copy = async (path: string) => {
				try {
					await copyToClipboard(path);
					ctx.ui.notify(`Copied ${path} to clipboard`, "info");
				} catch (error) {
					ctx.ui.notify(
						`Failed to copy ${path}: ${error instanceof Error ? error.message : String(error)}`,
						"error",
					);
				}
			};

			const ids = files.map(file => file.path);
			const selected = signal<string | null>(ids[0] ?? null);
			const rows: Record<string, { t: string; s?: string }[]> = {};
			const items = files.map(file => {
				const operations = OPERATION_MARKERS.filter(marker => file.operations.has(marker.operation))
					.map(marker => marker.letter)
					.join("");
				const path = formatPath(file.path, ctx.cwd);
				const spans: { t: string; s?: string }[] = OPERATION_MARKERS.map(marker =>
					file.operations.has(marker.operation) ? { t: marker.letter, s: marker.style } : { t: " " },
				);
				spans.push({ t: ` ${path}` });
				rows[file.path] = spans;
				return { id: file.path, label: `${operations.padEnd(3)} ${path}`, mono: true };
			});

			await ctx.ui.custom<void>((_ui, _theme, _keys, done) =>
				jsx("picker", {
					title: "Files",
					noun: "files",
					size: "md",
					layout: "rows",
					preview: "none",
					query: null,
					items,
					total: items.length,
					selected,
					term: { rows, wrap: false },
					actions: [
						{ id: "open", label: "Open", keys: ["enter"], primary: true },
						{ id: "copy", label: "Copy path", keys: ["y"] },
						{ id: "close", label: "Close", keys: ["esc"], end: true },
					],
					onSelect: (id: string) => selected.set(id),
					onActivate: (id: string) => {
						selected.set(id);
						void open(id);
					},
					onAction: (action: string) => {
						if (action === "close") return done(undefined);
						const path = selected();
						if (!path) return;
						if (action === "copy") void copy(path);
						else if (action === "open") void open(path);
					},
					onKey: (key: KeyEvent) => {
						if (key.kind === "release" || (key.id !== "j" && key.id !== "k")) return false;
						const at = Math.max(0, ids.indexOf(selected() ?? ""));
						const next = Math.max(0, Math.min(ids.length - 1, at + (key.id === "j" ? 1 : -1)));
						selected.set(ids[next] ?? null);
						return true;
					},
				}),
			);
		},
	});
}
