// Adapted from https://github.com/kriswill/dotfiles/blob/5ed9d12df57f4ce976b53a0cc99385018c94cff4/home/herdr-app/.config/herdr-app/mods/vim-nav/main.js

import { View, div } from "gpui-kit";
import { checking, exec, focused, nextCommand, notify, panes, run, settings, terminals, window } from "herdr";

const CHORD = { left: "ctrl-h", down: "ctrl-j", up: "ctrl-k", right: "ctrl-l" };
const PASSTHROUGH = new Set(["nvim", "tmux", "vi-sql"]);
const VERTICAL_PASSTHROUGH_FALLBACK = new Set(["fzf", "atuin"]);
// Programs Herdr identifies directly, e.g. `atuin search -i`.
const VERTICAL_PASSTHROUGH = new Set([...VERTICAL_PASSTHROUGH_FALLBACK, "yazi"]);
// Remote sessions hide their foreground process from Herdr, so fall back to the alternate screen.
const ALT_SCREEN_PASSTHROUGH = new Set(["ssh", "slogin", "autossh", "mosh", "mosh-client", "et", "tsh"]);

async function hasProgramInForegroundGroup(pid, programNames) {
  if (!pid) return false;
  try {
    const tty = await exec("ps", ["-o", "tty=", "-p", String(pid)]);
    const name = tty.stdout.trim();
    if (tty.code !== 0 || !name) return false;
    const procs = await exec("ps", ["-o", "pgid=,tpgid=,state=,comm=", "-t", name]);
    if (procs.code !== 0) return false;
    return procs.stdout.split("\n").some((line) => {
      const match = line.trim().match(/^(\d+)\s+([1-9]\d*)\s+(\S+)\s+(.+)$/);
      if (!match) return false;
      const [, pgid, tpgid, state, command] = match;
      return (
        pgid === tpgid &&
        !/^[TXZ]/.test(state) &&
        programNames.has(command.split("/").pop().toLowerCase())
      );
    });
  } catch {
    return false;
  }
}

export default class PaneNav extends View {
  init(_props, cx) {
    if (checking()) return;
    cx.spawn(async (cx) => {
      for (;;) {
        const direction = await nextCommand();
        try {
          await this.navigate(direction);
        } catch (error) {
          notify({ title: "Pane navigation", body: String(error), level: "error" });
        }
        cx.notify();
      }
    });
  }

  async navigate(direction) {
    if (!Object.hasOwn(CHORD, direction)) return;
    const focus = focused();
    if (!focus) return;
    // Copy mode can temporarily show a different terminal in this pane.
    const terminal = focus.shown ?? focus.terminal;
    const info = terminals().find((t) => t.address === terminal);
    const pane = panes().find((p) => p.pane === focus.pane);
    const program = info?.program ?? pane?.program;
    const foreground = (info?.report?.app || info?.status || pane?.app) && info?.foreground?.name;
    const names = (
      foreground ? [foreground] : [program?.key, program?.name, info?.foreground?.name]
    ).map((name) => String(name ?? "").split(/[\\/]/).pop().toLowerCase().replace(/\.exe$/, ""));
    const altScreen = Boolean(terminal) && pane?.terminal === terminal && pane.scroll === null;
    const vertical = direction === "up" || direction === "down";
    let passthrough = names.some(
      (name) =>
        PASSTHROUGH.has(name) ||
        (vertical && VERTICAL_PASSTHROUGH.has(name)) ||
        (altScreen && ALT_SCREEN_PASSTHROUGH.has(name)),
    );
    if (!passthrough && terminal && !terminal.includes("/") && program?.shell) {
      if (window()?.platform === "windows" && !settings().wsl) {
        // Native Windows can report the launching shell even while Neovim is running.
        // Use the focused pane's alternate screen rather than spawning a process per key.
        passthrough = altScreen;
      } else if (vertical) {
        // Shell integrations such as Atuin's Ctrl+r binding can leave Herdr
        // reporting the shell even while the TUI is in the foreground process group.
        passthrough = await hasProgramInForegroundGroup(info?.pid, VERTICAL_PASSTHROUGH_FALLBACK);
      }
    }
    if (terminal && passthrough) {
      // The app's own path, unlike `hc keys`, so the key goes in as typing: it waits
      // for neither HC_QUIET_MS nor an unsent agent draft.
      run("terminal.send_key", { keys: CHORD[direction], terminal });
    } else {
      run("pane.go", { direction });
    }
  }

  render() {
    return div();
  }
}
