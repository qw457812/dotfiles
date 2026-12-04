import type { ExtensionAPI } from "@oh-my-pi/pi-coding-agent";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

export default function (omp: ExtensionAPI) {
	let lastPrompt: string[] | undefined;

	omp.on("before_provider_request", (_event, ctx) => {
		lastPrompt = ctx.getSystemPrompt().slice();
	});
	omp.on("session_switch", () => {
		lastPrompt = undefined;
	});

	omp.registerCommand("prompt-inspect", {
		description: "Open the effective system prompt in your editor",
		handler: async (args, ctx) => {
			if (args.trim()) {
				ctx.ui.notify("Usage: /prompt-inspect", "warning");
				return;
			}

			const editor = Bun.env.VISUAL?.trim() || Bun.env.EDITOR?.trim();
			if (ctx.mode !== "tui" || !editor) {
				ctx.ui.notify("No editor available ($VISUAL/$EDITOR unset or non-TUI)", "warning");
				return;
			}

			const prompt = (lastPrompt ?? ctx.getSystemPrompt()).join("\n\n");
			const directory = await mkdtemp(join(tmpdir(), "omp-extension-pager-prompt-inspect-"));
			try {
				const path = join(directory, "system-prompt.md");
				await writeFile(path, prompt, { mode: 0o600 });

				const windows = process.platform === "win32";
				const cmd = windows
					? ["cmd.exe", "/d", "/s", "/c", `"${editor} "${path}""`]
					: ["sh", "-c", `${editor} "$1"`, "sh", path];
				const error = await ctx.ui.custom<string | undefined>((ui, _theme, _keys, done) => {
					void ui
						.suspend(async () => {
							const child = Bun.spawn(cmd, {
								stdin: "inherit",
								stdout: "inherit",
								stderr: "inherit",
								windowsVerbatimArguments: windows,
							});
							const code = await child.exited;
							return code === 0 ? undefined : `Editor exited with code ${code}`;
						})
						.then(done, error => done(String(error)));
					return { render: () => [] };
				});
				if (error) ctx.ui.notify(error, "warning");
			} finally {
				await rm(directory, { recursive: true, force: true });
			}
		},
	});
}
