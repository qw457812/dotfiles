/**
 * Prompt-editor Vim tweaks without patching omp:
 * - Normal/Visual `H`/`L` act like `^`/`$`.
 * - `p`/`P` paste from the system clipboard (`"+p`/`"+P`).
 */
import type { ExtensionAPI, ExtensionComposerVimState, ExtensionContext } from "@oh-my-pi/pi-coding-agent";
import type { KeyEvent } from "@oh-my-pi/pi-tui";

/** Pending commands that read the next key as a literal character rather than a motion. */
const AWAITING_CHAR = /(?:[fFtTr]|")$/;

/** Vim keys to run instead of `key.text`, or undefined to keep the key as typed. */
export function vimRemap(key: KeyEvent, vim: ExtensionComposerVimState): string | undefined {
	if (key.kind === "release" || !key.text) return undefined;
	if (vim.mode !== "normal" && vim.mode !== "visual" && vim.mode !== "visual-line") return undefined;
	const pending = vim.pending;
	switch (key.text) {
		case "H":
			return AWAITING_CHAR.test(pending) ? undefined : "^";
		case "L":
			return AWAITING_CHAR.test(pending) ? undefined : "$";
		case "p":
			return /^\d*$/.test(pending) ? '"+p' : undefined;
		case "P":
			return /^\d*$/.test(pending) ? '"+P' : undefined;
		default:
			return undefined;
	}
}

export default function (omp: ExtensionAPI) {
	let installed: { composer: NonNullable<ExtensionContext["ui"]["composer"]>; remove: () => void } | undefined;

	const install = (ctx: ExtensionContext) => {
		const composer = ctx.ui.composer;
		if (!composer || installed?.composer === composer) return;
		installed?.remove();
		installed = {
			composer,
			remove: composer.addKeyHandler(key => {
				const text = vimRemap(key, composer.vimState());
				if (text !== undefined) Object.assign(key, { text });
				return false;
			}),
		};
	};

	omp.on("session_start", (_event, ctx) => install(ctx));
	omp.on("session_switch", (_event, ctx) => install(ctx));
	omp.on("session_shutdown", () => {
		installed?.remove();
		installed = undefined;
	});
}
