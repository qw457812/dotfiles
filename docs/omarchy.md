# Omarchy

Omarchy manages Foot, Alacritty, Ghostty and Kitty. Chezmoi skips WezTerm.
Keep Omarchy's `.bashrc` and `tmux.conf`; the latter doesn't load the
[Oh My Tmux overrides](../dot_config/tmux/tmux.conf.local).

## Packages

Leave drivers and the base system to Omarchy. Review the [repository and AUR lists](../system-packages/manifests/omarchy/).
If stable Neovim is installed, [`just packages`](../scripts/packages.sh) uses
`yay` interactively to replace it with `neovim-nightly-bin`.

```sh
omarchy pkg add chezmoi just
chezmoi init https://github.com/qw457812/dotfiles.git
cd "$(chezmoi source-path)"
just packages
```

Install Clang and rustup with `omarchy install dev-env rust` and Tailscale
with `omarchy install service tailscale`. See [Mihomo setup](services.md#mihomo-on-omarchy).

## Fish, mise and Neovim

[Preview the changes](../README.md#preview-and-apply). If you sync Atuin,
[restore its key](secrets.md) before starting Fish. This subset works without the Mihomo key:

```sh
chezmoi apply ~/.config/fish ~/.config/mise ~/.config/nvim ~/.config/yazi \
  ~/.chezmoiscripts/install-fisher-plugins.sh
```

Run `chsh -s /usr/bin/fish`, log back in, then run `mise install` for Node.js
and npm. Omarchy uses the [shared mise config](../symlinks/mise/config.toml)
but a [separate lockfile](../symlinks/mise/omarchy/mise.lock) so `omarchy update`
can record regional mirrors independently. The Node pin uses the China
region's `MISE_NODE_MIRROR_URL`; other regions may resolve a different LTS.

Open `nvim` with the [Omarchy profile](../symlinks/nvim/omarchy/) before Yazi:
[Neovim's build hooks](../dot_config/nvim/lua/plugins/explorer/yazi.lua) install Yazi's plugins.

## ThinkPad keyboard

Apply the [Kanata config](../dot_config/kanata/config.kbd.tmpl),
[user service](../dot_config/systemd/user/kanata.service.tmpl) and
[Hyprland shortcuts](../dot_config/hypr/bindings.lua) for Bitwarden, [Glide](../dot_config/glide/glide.ts),
Herdr Desktop and Foot. Run the [setup recipe](../scripts/kanata-setup.sh) from the checkout:

```sh
chezmoi apply ~/.config/kanata ~/.config/systemd/user/kanata.service ~/.config/hypr/bindings.lua
just kanata-setup
```

Reboot if systemd user lingering is enabled; otherwise log out fully and
back in. Check `systemctl --user status kanata.service`. To stop remapping,
run `systemctl --user disable --now kanata.service`.

## TigerCode

After installing `fcitx5-rime`, run these commands in the desktop session.
The last command replaces the Default group's input methods. Use it only
for a stock `keyboard-us` profile; otherwise add Rime to the existing group.

```sh
chezmoi apply ~/.local/share/fcitx5/rime ~/.config/fcitx5 ~/.chezmoiscripts/configure-omarchy-fcitx5.sh
systemctl --user restart omarchy-fcitx5.service
busctl --user call org.fcitx.Fcitx5 /controller org.fcitx.Fcitx.Controller1 SetInputMethodGroupInfo 'ssa(ss)' Default us 2 keyboard-us '' rime ''
```

Rime starts in English. Tap right Alt to toggle Chinese and English.
In Foot and Herdr, Escape returns to English. After Ctrl+Space switches
to direct input, use Super+I to select Rime again.

## Herdr Desktop

Install via Super+Space → Install → AI → Desktop → Herdr Desktop, then run
`chezmoi apply ~/wallpapers ~/.config/herdr-app`. Ctrl+Shift+L switches between
`main` and [`main-custom`](../dot_config/herdr-app/layouts/main-custom.json).
Reapply when Omarchy updates the [base shortcuts](../dot_config/herdr-app/keys.json.tmpl).

## Pi

Keep Omarchy's packaged Pi. Make sure `~/.pi/agent/AGENTS.md` points to
`~/.agents/AGENTS.md`. Chezmoi manages the latter, not the link. After
installing Node.js and npm, run from the checkout:

```sh
chezmoi apply ~/.agents/AGENTS.md ~/.pi/agent
just pi-deps
```

The [shared settings](../symlinks/pi/agent/settings.json) disable Omarchy's
footer, backdrop and web extensions. Start Pi to install missing packages;
check with `pi list`.
