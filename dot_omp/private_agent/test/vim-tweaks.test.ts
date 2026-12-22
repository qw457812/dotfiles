import { describe, expect, test } from "bun:test";
import type { ExtensionComposerVimState } from "@oh-my-pi/pi-coding-agent";
import type { KeyEvent } from "@oh-my-pi/pi-tui";
import { vimRemap } from "../extensions/vim-tweaks.js";

const key = (text: string, id = text): KeyEvent => ({ id, kind: "press", raw: text, text });
const vim = (mode: ExtensionComposerVimState["mode"], pending = ""): ExtensionComposerVimState => ({
	mode,
	pending,
	selectedLines: 0,
});

describe("vimRemap", () => {
	test("maps H and L to ^ and $ outside Insert/Replace/disabled Vim", () => {
		expect(vimRemap(key("H", "shift+h"), vim("normal"))).toBe("^");
		expect(vimRemap(key("L", "shift+l"), vim("normal"))).toBe("$");
		expect(vimRemap(key("H", "shift+h"), vim("visual"))).toBe("^");
		expect(vimRemap(key("L", "shift+l"), vim("visual-line"))).toBe("$");
		expect(vimRemap(key("H", "shift+h"), vim("insert"))).toBeUndefined();
		expect(vimRemap(key("L", "shift+l"), vim("replace"))).toBeUndefined();
		expect(vimRemap(key("H", "shift+h"), vim(null))).toBeUndefined();
	});

	test("keeps H and L as literal targets after f/t/r or a register prefix", () => {
		expect(vimRemap(key("H", "shift+h"), vim("normal", "f"))).toBeUndefined();
		expect(vimRemap(key("H", "shift+h"), vim("normal", "dt"))).toBeUndefined();
		expect(vimRemap(key("L", "shift+l"), vim("normal", "r"))).toBeUndefined();
		expect(vimRemap(key("L", "shift+l"), vim("normal", '"'))).toBeUndefined();
	});

	test("still maps H and L with counts and operators pending", () => {
		expect(vimRemap(key("H", "shift+h"), vim("normal", "2"))).toBe("^");
		expect(vimRemap(key("L", "shift+l"), vim("normal", "d"))).toBe("$");
	});

	test("maps p/P to clipboard registers only when no other command is pending", () => {
		expect(vimRemap(key("p"), vim("normal"))).toBe('"+p');
		expect(vimRemap(key("P", "shift+p"), vim("normal"))).toBe('"+P');
		expect(vimRemap(key("p"), vim("normal", "2"))).toBe('"+p');
		expect(vimRemap(key("P", "shift+p"), vim("visual-line"))).toBe('"+P');
		expect(vimRemap(key("p"), vim("normal", '"a'))).toBeUndefined();
		expect(vimRemap(key("p"), vim("normal", "d"))).toBeUndefined();
		expect(vimRemap(key("p"), vim("insert"))).toBeUndefined();
	});
});
