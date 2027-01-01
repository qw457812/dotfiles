# Dotfiles

I use [chezmoi](https://www.chezmoi.io/) across seven hosts. Follow a host
link for setup, or [preview a single config](#preview-and-apply). On WSL,
Windows handles keyboard mappings and [TigerCode input](private_Library/Rime/).

| Host setup | Keyboard | Rime frontend | Package declarations |
| --- | --- | --- | --- |
| [macOS](docs/macos.md) | [Goku / Karabiner-Elements](dot_config/karabiner.edn) | [Squirrel](private_Library/Rime/squirrel.custom.yaml) | [Brewfile](system-packages/manifests/macos/Brewfile) |
| [Fedora Asahi Remix](docs/fedora.md) | [Kanata](dot_config/kanata/config.kbd.tmpl) | [Fcitx5 Rime](dot_local/share/fcitx5/rime/) | [mise / DNF](system-packages/manifests/fedora/mise.toml) |
| [Omarchy](docs/omarchy.md) | [Kanata](dot_config/kanata/config.kbd.tmpl) + Hyprland | [Fcitx5 Rime](dot_local/share/fcitx5/rime/) | [Repository packages](system-packages/manifests/omarchy/packages.txt) and [AUR](system-packages/manifests/omarchy/aur.txt) |
| [Android (Termux)](docs/termux.md) | [On-screen layouts](dot_config/trime/custom.trime.yaml) | [Trime](dot_config/trime/) | [APT package list](system-packages/manifests/termux/packages.txt) |
| [Native Windows](docs/windows.md) | [Kanata + AutoHotkey](AppData/Roaming/kanata/) | [Weasel](AppData/Roaming/Rime/) | [WinGet](system-packages/manifests/windows/winget.json) and [Scoop](system-packages/manifests/windows/scoop.json) |
| [Debian 13 (headless)](docs/debian.md) | — | — | [APT package list](system-packages/manifests/debian/packages.txt) |
| [Arch Linux (WSL)](docs/wsl.md) | Windows host | Windows host | [pacman package list](system-packages/manifests/arch/packages.txt) |

## Preview and apply

With Git and chezmoi installed, preview the Neovim config without applying it:

```sh
chezmoi init https://github.com/qw457812/dotfiles.git
chezmoi managed
chezmoi diff --use-builtin-diff --no-pager "$HOME/.config/nvim"
```

With `delta` installed, omit the two diff flags. To apply just Neovim, run
`chezmoi apply "$HOME/.config/nvim"`. On Windows, [enable file symlinks first](docs/windows.md#apply-the-dotfiles).

Before a full apply, check the [Git identity](dot_gitconfig) and [setup scripts](.chezmoiscripts/).
Debian headless and WSL skip Mihomo. Elsewhere, including Windows, its config
needs the age key at `~/.config/chezmoi/key.txt`. Without it, use
`--exclude=encrypted` for both `chezmoi diff` and `chezmoi apply`.

On Unix, [restore keys from Bitwarden](docs/secrets.md) before starting Atuin.
[Mihomo and SSH over Tailscale](docs/services.md) have separate setup steps.

## Design

The [host selector](.chezmoitemplates/host) picks a profile.
[.chezmoiignore](.chezmoiignore) controls which files each host receives.

- [Neovim](dot_config/nvim/) shares Lua code, but [LazyVim extras and lockfiles](symlinks/nvim/)
  are host-specific so plugin and Mason updates stay independent.
- Fcitx5, Trime and Weasel include Squirrel's [Rime schemas and dictionaries](private_Library/Rime/).
  Edit those once and keep frontend overrides in the directories above.
- Unix hosts share [Pi settings](symlinks/pi/agent/settings.json). Windows keeps
  settings local and uses a subset of the [extensions](private_dot_pi/private_agent/extensions/).

## Where to make changes

Find a file's source with `chezmoi source-path ~/.config/nvim/init.lua`.
For a symlink, edit the [backing file](symlinks/pi/agent/settings.json) for
content and the [link template](private_dot_pi/private_agent/symlink_settings.json.tmpl)
for its destination. Keep the checkout in place: tools write through these
links directly into [symlinks/](symlinks/).

- **Editor:** [Sidekick](dot_config/nvim/lua/plugins/ai.lua) launches
  [Pi](private_dot_pi/private_agent/) in a detachable [tmux](dot_config/tmux/tmux.conf.local) session.
  Run `just pi-deps` after applying dependency changes: it reads the deployed lockfiles.
- **Shell and files:** [Fish](dot_config/private_fish/) on Unix,
  [PowerShell 7](dot_config/powershell/user_profile.ps1) on Windows and [Yazi](dot_config/yazi/).
- **Desktop:** [Herdr](dot_config/herdr-app/), [Rex](dot_config/rex/),
  [kitty](dot_config/kitty/) and [Glide](dot_config/glide/glide.ts).

## System packages

`chezmoi apply` doesn't install system packages. From the checkout
(`chezmoi cd`), run [`just packages`](justfile) as your normal user to install
the [declared packages](system-packages/manifests/) and refresh the [inventory](system-packages/snapshots/).
`just packages-snapshot` only refreshes the inventory. Edit manifests, not snapshots.

Removing a package from a manifest doesn't uninstall it. WinGet uses
`--no-upgrade`. Debian and Termux mark declared packages as manual so
`apt autoremove` keeps them.
