import { describe, expect, test } from "bun:test";
import type { ExtensionComposerVimState } from "@oh-my-pi/pi-coding-agent";
import type { KeyEvent } from "@oh-my-pi/pi-tui";
import { VimKeyRemapper } from "../extensions/vim-tweaks.js";

const key = (text: string, id = text): KeyEvent => ({ id, kind: "press", raw: text, text });
const vim = (mode: ExtensionComposerVimState["mode"], pending = ""): ExtensionComposerVimState => ({
	mode,
	pending,
	selectedLines: 0,
});

describe("VimKeyRemapper", () => {
	test("maps H and L to ^ and $ outside Insert/Replace/disabled Vim", () => {
		const r = new VimKeyRemapper();
		expect(r.remap(key("H", "shift+h"), vim("normal"))).toEqual({ text: "^" });
		expect(r.remap(key("L", "shift+l"), vim("normal"))).toEqual({ text: "$" });
		expect(r.remap(key("H", "shift+h"), vim("visual"))).toEqual({ text: "^" });
		expect(r.remap(key("L", "shift+l"), vim("visual-line"))).toEqual({ text: "$" });
		expect(r.remap(key("H", "shift+h"), vim("insert"))).toBeUndefined();
		expect(r.remap(key("L", "shift+l"), vim("replace"))).toBeUndefined();
		expect(r.remap(key("H", "shift+h"), vim(null))).toBeUndefined();
	});

	test("keeps H and L as literal targets after f/t/r or a register prefix", () => {
		const r = new VimKeyRemapper();
		expect(r.remap(key("H", "shift+h"), vim("normal", "f"))).toBeUndefined();
		expect(r.remap(key("H", "shift+h"), vim("normal", "dt"))).toBeUndefined();
		expect(r.remap(key("L", "shift+l"), vim("normal", "r"))).toBeUndefined();
		expect(r.remap(key("L", "shift+l"), vim("normal", '"'))).toBeUndefined();
	});

	test("still maps H and L with counts and operators pending", () => {
		const r = new VimKeyRemapper();
		expect(r.remap(key("H", "shift+h"), vim("normal", "2"))).toEqual({ text: "^" });
		expect(r.remap(key("L", "shift+l"), vim("normal", "d"))).toEqual({ text: "$" });
	});

	test("maps p/P to clipboard registers only when no other command is pending", () => {
		const r = new VimKeyRemapper();
		expect(r.remap(key("p"), vim("normal"))).toEqual({ text: '"+p' });
		expect(r.remap(key("P", "shift+p"), vim("normal"))).toEqual({ text: '"+P' });
		expect(r.remap(key("p"), vim("normal", "2"))).toEqual({ text: '"+p' });
		expect(r.remap(key("P", "shift+p"), vim("visual-line"))).toEqual({ text: '"+P' });
		expect(r.remap(key("p"), vim("normal", '"a'))).toBeUndefined();
		expect(r.remap(key("p"), vim("normal", "d"))).toBeUndefined();
		expect(r.remap(key("p"), vim("insert"))).toBeUndefined();
	});

	test('prefixes Normal/Visual register writes with "+ to mirror clipboard=unnamedplus', () => {
		const r = new VimKeyRemapper();
		for (const text of ["d", "c", "y", "x", "s", "X", "D", "C", "Y", "S"]) {
			expect(r.remap(key(text), vim("normal"))).toEqual({ text: `"+${text}` });
		}
		expect(r.remap(key("x"), vim("normal", "2"))).toEqual({ text: '"+x' });

		for (const text of ["d", "c", "y", "x", "s", "X", "D", "C", "Y", "S", "R"]) {
			expect(r.remap(key(text), vim("visual"))).toEqual({ text: `"+${text}` });
		}
		expect(r.remap(key("d"), vim("visual-line"))).toEqual({ text: '"+d' });
		for (const text of ["U", "J", "~", ">", "<"]) {
			expect(r.remap(key(text), vim("visual"))).toBeUndefined();
		}

		expect(r.remap(key("d"), vim("normal", '"a'))).toBeUndefined();
		expect(r.remap(key("x"), vim("normal", '"_'))).toBeUndefined();
		expect(r.remap(key("x"), vim("normal", "d"))).toBeUndefined();
		expect(r.remap(key("x"), vim("insert"))).toBeUndefined();
	});

	test("maps Normal U to ctrl+r, leaving Visual U and pending commands alone", () => {
		const r = new VimKeyRemapper();
		expect(r.remap(key("U", "shift+u"), vim("normal"))).toEqual({ id: "ctrl+r" });
		expect(r.remap(key("U", "shift+u"), vim("normal", "3"))).toEqual({ id: "ctrl+r" });
		expect(r.remap(key("U", "shift+u"), vim("visual"))).toBeUndefined();
		expect(r.remap(key("U", "shift+u"), vim("normal", "d"))).toBeUndefined();
		expect(r.remap(key("U", "shift+u"), vim("normal", '"'))).toBeUndefined();
		expect(r.remap(key("U", "shift+u"), vim("insert"))).toBeUndefined();
	});

	test("maps Normal gj to J and replays other g commands", () => {
		const r = new VimKeyRemapper();
		expect(r.remap(key("g"), vim("normal"))).toEqual({ consume: true });
		expect(r.remap(key("j"), vim("normal"))).toEqual({ text: "J" });

		expect(r.remap(key("g"), vim("normal", "2"))).toEqual({ consume: true });
		expect(r.remap(key("j"), vim("normal", "2"))).toEqual({ text: "J" });

		expect(r.remap(key("g"), vim("normal"))).toEqual({ consume: true });
		expect(r.remap(key("g"), vim("normal"))).toEqual({ text: "gg" });
		expect(r.remap(key("g"), vim("normal"))).toEqual({ consume: true });
		expect(r.remap(key("U", "shift+u"), vim("normal"))).toEqual({ text: "gU" });
		expect(r.remap(key("g"), vim("normal"))).toEqual({ consume: true });
		expect(r.remap(key("J", "shift+j"), vim("normal"))).toEqual({ text: "gJ" });
	});

	test("cancels or passes through g when followed by non-j keys and modifiers", () => {
		const r = new VimKeyRemapper();
		expect(r.remap(key("g"), vim("normal"))).toEqual({ consume: true });
		expect(r.remap(key("", "escape"), vim("normal"))).toEqual({ consume: true });

		expect(r.remap(key("g"), vim("normal"))).toEqual({ consume: true });
		expect(r.remap(key("", "ctrl+r"), vim("normal"))).toEqual({ consume: true });

		expect(r.remap(key("g"), vim("normal"))).toEqual({ consume: true });
		expect(r.remap(key("", "up"), vim("normal"))).toEqual({ id: "g", text: "gk" });
		expect(r.remap(key("g"), vim("normal"))).toEqual({ consume: true });
		expect(r.remap(key("", "down"), vim("normal"))).toEqual({ id: "g", text: "gj" });

		for (const id of ["left", "right", "home", "end", "backspace", "delete", "space"]) {
			expect(r.remap(key("g"), vim("normal"))).toEqual({ consume: true });
			expect(r.remap(key("", id), vim("normal"))).toEqual({ consume: true });
		}

		expect(r.remap(key("g"), vim("normal"))).toEqual({ consume: true });
		expect(r.remap(key("g", "alt+g"), vim("normal"))).toBeUndefined();

		expect(r.remap(key("g"), vim("normal"))).toEqual({ consume: true });
		expect(r.remap(key("", "enter"), vim("normal"))).toBeUndefined();

		// An operator-pending g is left to Vim so dgj keeps its gj motion.
		expect(r.remap(key("g"), vim("normal", "d"))).toBeUndefined();
		expect(r.remap(key("g"), vim("visual"))).toBeUndefined();
	});
});
