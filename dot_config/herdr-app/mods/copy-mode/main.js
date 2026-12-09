// https://github.com/SiegfredLorelle/.dotfiles/blob/aa19918189dd3a502035c61986acd6093046a2e7/herdr-app/.config/herdr-app/mods/copy-mode/main.js

import { View, div } from "gpui-kit";
import { checking, closeOverlay, focused, hc, home, notify, props, run, terminals, window } from "herdr";

const HISTORY_LINES = 50000;
const SHOW_ATTEMPTS = 30;
const SHOW_RETRY_MS = 100;

// https://github.com/herdrdev/herdr-core/pull/74
const SCROLLBACK_SCRIPT = `
tmpdir=$(mktemp -d) || exit 1
trap 'rm -rf "$tmpdir"' EXIT
hc read --json --lines ${HISTORY_LINES} "$1" > "$tmpdir/read.json" || exit 1
jq -ej '.text | strings' "$tmpdir/read.json" > "$tmpdir/scrollback" || exit 1
nvim --cmd 'lua vim.g.terminal_scrollback_pager = true' \\
  -c 'lua U.terminal.colorize()' \\
  -- "$tmpdir/scrollback"
`;

const WINDOWS_SCROLLBACK_SCRIPT = `
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [Text.Encoding]::UTF8
$dir = [IO.Directory]::CreateTempSubdirectory('herdr-copy-')
try {
  $json = & hc read --json --lines ${HISTORY_LINES} $args[0] | Out-String
  if ($LASTEXITCODE -ne 0) { throw "hc read failed: $LASTEXITCODE" }
  $file = Join-Path $dir.FullName 'scrollback'
  [IO.File]::WriteAllText($file, ($json | ConvertFrom-Json).text)
  & nvim --cmd 'lua vim.g.terminal_scrollback_pager = true' -c 'lua U.terminal.colorize()' -- $file
} finally {
  $dir.Delete($true)
}
`;

export default class CopyMode extends View {
  init(_props, cx) {
    if (checking()) return;
    const { terminal, pane } = focused() ?? {};
    if (!terminal || !pane) {
      notify({ title: "Copy mode", body: "Focus a terminal pane first.", level: "warning" });
      closeOverlay(props().overlay);
      return;
    }
    cx.spawn(async (cx) => {
      let address;
      try {
        // With WSL, the window is still on Windows but hc runs in the Linux guest.
        const nativeWindows = window().platform === "windows" && !home().startsWith("/");
        const pager = nativeWindows
          ? ["pwsh", "-NoProfile", "-CommandWithArgs", WINDOWS_SCROLLBACK_SCRIPT]
          : ["sh", "-c", SCROLLBACK_SCRIPT, "herdr-copy-mode"];
        const result = await hc(["run", "--bg", "--rm", "--no-parent", "--json", "--", ...pager, terminal]);
        if (result.code !== 0) throw new Error(result.stderr || `hc exited ${result.code}`);
        address = JSON.parse(result.stdout).address;
        for (let i = 0; i < SHOW_ATTEMPTS; i++) {
          if (focused()?.pane !== pane) throw new Error("Focus changed before copy mode opened.");
          if (terminals().some((t) => t.address === address)) {
            run("terminal.show", { pane, terminal: address });
            if (focused()?.shown === address) {
              closeOverlay(props().overlay);
              return;
            }
          }
          await cx.sleep(SHOW_RETRY_MS);
        }
        throw new Error("Could not show the Neovim terminal.");
      } catch (error) {
        if (address) await hc(["kill", address]);
        notify({ title: "Copy mode", body: String(error), level: "error" });
        closeOverlay(props().overlay);
      }
    });
  }

  render() {
    return div();
  }
}
