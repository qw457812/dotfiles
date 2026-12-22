/**
 * Prompt-editor Vim tweaks without patching omp:
 * - Normal/Visual `H`/`L` act like `^`/`$`.
 * - `p`/`P` paste from the system clipboard (`"+p`/`"+P`).
 * - Normal/Visual deletes, changes and yanks target `"+` like `clipboard=unnamedplus`.
 * - Normal `U` redoes (`Ctrl+R`), `Y` yanks to end of line (`y$`), and `gj` joins lines (`J`).
 */
import type { ExtensionAPI, ExtensionComposerVimState, ExtensionContext } from "@oh-my-pi/pi-coding-agent";
import type { KeyEvent } from "@oh-my-pi/pi-tui";

/** Pending commands that read the next key as a literal character rather than a motion. */
const AWAITING_CHAR = /(?:[fFtTr]|")$/;
const COUNT_ONLY = /^\d*$/;
const MODIFIED = /^(?:ctrl|alt|super)\+/;
const NORMAL_REGISTER_KEY = /^[dcyxsCDXYS]$/;
const VISUAL_REGISTER_KEY = /^[dcyxsCDXYSR]$/;
/** Named keys Vim maps onto motions; after a buffered `g` they must stay Vim's, not the app's. */
const NAMED_MOTION: Readonly<Record<string, string>> = {
	up: "k",
	down: "j",
	left: "h",
	right: "l",
	home: "0",
	end: "$",
	backspace: "h",
	delete: "x",
	space: "l",
};

export interface VimKeyRewrite {
	/** Swallow the key instead of passing it to the composer. */
	consume?: boolean;
	text?: string;
	id?: string;
}

export class VimKeyRemapper {
	/** A `g` was swallowed to see whether the next key is `j`. */
	#pendingG = false;
	/** The next key is the literal target of a composer jump (jumpForward/jumpBackward). */
	#jumpTarget = false;

	reset(): void {
		this.#pendingG = false;
		this.#jumpTarget = false;
	}

	remap(key: KeyEvent, vim: ExtensionComposerVimState, jumpKey = false): VimKeyRewrite | undefined {
		if (key.kind === "release") return undefined;
		if (this.#jumpTarget) {
			this.#jumpTarget = false;
			return undefined;
		}
		if (this.#pendingG) {
			this.#pendingG = false;
			if (jumpKey) {
				this.#jumpTarget = true;
				return undefined;
			}
			if (vim.mode !== "normal") return undefined;
			// Vim holds the count (if any) while our g was swallowed; let Vim clear it instead
			// of leaving it to multiply the next edit command.
			const cancel = (): VimKeyRewrite => (vim.pending !== "" ? { id: "escape" } : { consume: true });
			if (key.id === "escape" || key.id === "ctrl+[" || key.id === "ctrl+r") return cancel();
			if (MODIFIED.test(key.id)) return undefined;
			const motion = NAMED_MOTION[key.id];
			if (motion !== undefined) {
				if (key.id === "up" || key.id === "down") return { id: "g", text: `g${motion}` };
				return cancel();
			}
			if (!key.text) return undefined;
			return { text: key.text === "j" ? "J" : `g${key.text}` };
		}
		if (jumpKey) {
			this.#jumpTarget = true;
			return undefined;
		}
		if (vim.mode !== "normal" && vim.mode !== "visual" && vim.mode !== "visual-line") return undefined;
		if (MODIFIED.test(key.id)) return undefined;

		const pending = vim.pending;
		const countOnly = COUNT_ONLY.test(pending);
		if (key.id === "delete") {
			if (!countOnly) return undefined;
			return { id: "x", text: '"+x' };
		}
		if (!key.text) return undefined;
		if (vim.mode === "normal" && countOnly && key.text === "g") {
			this.#pendingG = true;
			return { consume: true };
		}
		if (vim.mode === "normal" && countOnly && key.text === "U") return { id: "ctrl+r" };
		if (vim.mode === "normal" && countOnly && key.text === "Y") return { text: '"+y$' };
		if (countOnly) {
			const writesRegister =
				vim.mode === "normal" ? NORMAL_REGISTER_KEY.test(key.text) : VISUAL_REGISTER_KEY.test(key.text);
			if (writesRegister) return { text: `"+${key.text}` };
		}
		if (key.text === "H" && !AWAITING_CHAR.test(pending)) return { text: "^" };
		if (key.text === "L" && !AWAITING_CHAR.test(pending)) return { text: "$" };
		if (countOnly && key.text === "p") return { text: '"+p' };
		if (countOnly && key.text === "P") return { text: '"+P' };
		return undefined;
	}
}

export default function (omp: ExtensionAPI) {
	let installed: { composer: NonNullable<ExtensionContext["ui"]["composer"]>; remove: () => void } | undefined;
	const remapper = new VimKeyRemapper();

	const install = (ctx: ExtensionContext) => {
		remapper.reset();
		const composer = ctx.ui.composer;
		if (!composer || installed?.composer === composer) return;
		installed?.remove();
		const bindings = omp.pi.getKeybindings();
		installed = {
			composer,
			remove: composer.addKeyHandler(key => {
				const jumpKey =
					bindings.matches(key, "tui.editor.jumpForward") || bindings.matches(key, "tui.editor.jumpBackward");
				const rewrite = remapper.remap(key, composer.vimState(), jumpKey);
				if (!rewrite) return false;
				const { consume, ...assign } = rewrite;
				if (assign.text !== undefined || assign.id !== undefined) Object.assign(key, assign);
				return consume === true;
			}),
		};
	};

	omp.on("session_start", (_event, ctx) => install(ctx));
	omp.on("session_switch", (_event, ctx) => install(ctx));
	omp.on("session_shutdown", () => {
		installed?.remove();
		installed = undefined;
		remapper.reset();
	});
}
