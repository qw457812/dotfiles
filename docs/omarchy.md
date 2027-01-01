# Omarchy

Start from a stock Omarchy installation. Keep Omarchy's `.bashrc` and
`tmux.conf`; the latter doesn't load the [Oh My Tmux overrides](../dot_config/tmux/tmux.conf.local).
Omarchy manages terminal themes and fonts for Foot, Alacritty, Ghostty and
Kitty. Chezmoi leaves those configs alone and skips WezTerm on this host.

## Packages

Leave the base system and drivers to Omarchy. Review the [repository and AUR
lists](../system-packages/manifests/omarchy/) first: `just packages` calls
`omarchy pkg add` and `omarchy pkg aur add` for missing packages **without
asking for confirmation**. If stable Neovim is installed, the
[package script](../scripts/packages.sh) uses `yay` interactively to resolve
the conflict with `neovim-nightly-bin`.

```sh
omarchy pkg add chezmoi just
chezmoi init https://github.com/qw457812/dotfiles.git
cd "$(chezmoi source-path)"
just packages
```

The [explicit package list](../system-packages/snapshots/omarchy/explicit-packages.txt)
that `just packages` records includes Omarchy defaults and hardware-specific
packages. The [foreign subset](../system-packages/snapshots/omarchy/foreign-packages.txt)
contains explicit packages absent from configured repositories, including
local builds as well as AUR packages.

Install Clang and rustup with `omarchy install dev-env rust`. For Tailscale,
use `omarchy install service tailscale` separately: it starts the service,
prompts for sign-in and accepts advertised routes. See also
[Mihomo on Omarchy](services.md#mihomo-on-omarchy).

## Fish, mise and Neovim

[Review the changes](../README.md#preview-and-apply) before applying the
dotfiles. If you use Bitwarden, [restore the keys](secrets.md) before opening
Fish. To start with just Fish, mise, Neovim and Yazi, you don't need the
Mihomo age key:

```sh
chezmoi apply ~/.config/fish ~/.config/mise ~/.config/nvim ~/.config/yazi \
  ~/.chezmoiscripts/install-fisher-plugins.sh
```

This host has its own [Neovim profile](../symlinks/nvim/omarchy/).
After applying Fish and mise, run `chsh -s /usr/bin/fish`, log out and back in,
then run `mise install` for Node.js (including npm) and the other development
tools. All hosts except Debian use the same [mise config](../symlinks/mise/config.toml).
On Omarchy, chezmoi links `~/.config/mise/mise.lock` to the
[Omarchy lockfile](../symlinks/mise/omarchy/mise.lock) so `omarchy update` can
upgrade tools and record regional mirrors without changing the
[shared lockfile](../symlinks/mise/mise.lock) used by other hosts. The current Node
pin requires the China region’s `MISE_NODE_MIRROR_URL`; other regions may resolve
a different LTS release.

Start `nvim` and let lazy.nvim finish installing plugins before opening Yazi.
[Neovim’s build hooks](../dot_config/nvim/lua/plugins/explorer/yazi.lua) install Yazi’s plugins.

## ThinkPad keyboard

The [setup script](../scripts/kanata-setup.sh) follows [Kanata's Linux guide](https://github.com/jtroo/kanata/blob/e3ec150748572e859c709ce99978e4f6de80aa4e/docs/setup-linux.md):
it adds your account to `input` and `uinput`, installs the udev rule and enables
the user service. **These groups allow reading other input devices and
injecting events**, even though Kanata only remaps the built-in keyboard.

Apply the [Kanata config](../dot_config/kanata/config.kbd.tmpl), [user service](../dot_config/systemd/user/kanata.service.tmpl)
and [Hyprland shortcuts](../dot_config/hypr/bindings.lua), then run the recipe
from the checkout:

```sh
chezmoi apply ~/.config/kanata ~/.config/systemd/user/kanata.service ~/.config/hypr/bindings.lua
just kanata-setup
```

If systemd user lingering is enabled, reboot: the user manager keeps its old
groups across logouts. Otherwise, log out fully and back in. Check
`systemctl --user status kanata.service`. Stop remapping with
`systemctl --user disable --now kanata.service`.

| Keys | Action |
| --- | --- |
| Tap left Super / left Alt | Ctrl+Space / Alt+Tab |
| Hold right Alt and press Space / J / K / L | Bitwarden / Glide / Herdr Desktop / Foot |
| J+K / F+J / F+S | Escape / Backspace / screenshot |

`just packages` installs `glide-browser-bin` from the AUR. Right Alt+J launches
or focuses Glide. Chezmoi deploys [its config](../dot_config/glide/glide.ts).

## TigerCode

`just packages` installs `fcitx5-rime`. On a stock US profile
with only `keyboard-us`, run the following in your desktop session. The last
command replaces the Default group’s input methods; if you have customized
that group, add Rime alongside your existing methods instead.

```sh
chezmoi apply ~/.local/share/fcitx5/rime ~/.config/fcitx5 ~/.chezmoiscripts/configure-omarchy-fcitx5.sh
systemctl --user restart omarchy-fcitx5.service
busctl --user call org.fcitx.Fcitx5 /controller org.fcitx.Fcitx.Controller1 SetInputMethodGroupInfo 'ssa(ss)' Default us 2 keyboard-us '' rime ''
```

Fcitx5 starts active with vertical candidates and Omarchy’s theme and hotkeys.
Rime starts in English, previews the commit and remembers the input mode per
application. Tap right Alt (Kanata’s right Ctrl) to toggle Chinese and English.
In Foot and Herdr, Escape returns to English. Omarchy’s terminal Ctrl+Space
binding switches to direct input; use Super+I to select Rime again.

## Herdr Desktop

Install via Super+Space → Install → AI → Desktop → Herdr Desktop.
After installation, run `chezmoi apply ~/wallpapers ~/.config/herdr-app`.
Use Ctrl+Shift+L to switch between `main` and [`main-custom`](../dot_config/herdr-app/layouts/main-custom.json).
Only `main-custom` adds Ctrl+H/J/K/L for pane navigation, Ctrl+Shift+Enter for
smart splits and Ctrl+Shift+Space for copy mode. Reapply after Omarchy updates
its [base shortcuts](../dot_config/herdr-app/keys.json.tmpl) to pick up changes.

## Pi

Keep Omarchy's packaged Pi. Make sure `~/.pi/agent/AGENTS.md` points to
`~/.agents/AGENTS.md`. Chezmoi manages the latter, not the link. After
installing Node.js and npm, run from the checkout:

```sh
chezmoi apply ~/.agents/AGENTS.md ~/.pi/agent
just pi-deps
```

Chezmoi skips `bin/himalaya` and links `~/.pi/agent/settings.json` to the
[shared settings](../symlinks/pi/agent/settings.json). These select the
terminal `system` theme and disable Omarchy's `footer.ts`, `backdrop.ts`,
`web-fetch.ts` and `web-search.ts` in favor of the personal extensions.

Starting Pi installs missing packages from the shared settings (or run
`pi list` to verify). Use `/footer` to toggle between the personal footer and
Pi's built-in footer.

Restart Pi and check `/gate`: Git checks and Jev auto-approval should both be
on. The [permission gate](../private_dot_pi/private_agent/extensions/permission-gate/README.md)
sends matched commands and SQL to Jev **without redaction**. Use `/gate jev off`
for local confirmation until `/reload` or restart. Sandbox is deployed with
`enabled: false`.
