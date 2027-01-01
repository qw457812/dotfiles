# Dotfiles

I use [chezmoi](https://www.chezmoi.io/) to manage my dotfiles across seven
hosts. They share [one Neovim configuration](dot_config/nvim/). On WSL,
Windows handles keyboard mappings and [TigerCode input](private_Library/Rime/).

For a fresh install, follow the host link below. To try just one config,
[start with a preview](#preview-and-apply).

| Host setup | Keyboard | Rime frontend | Package declarations |
| --- | --- | --- | --- |
| [macOS](#macos) | [Goku / Karabiner-Elements](dot_config/karabiner.edn) | [Squirrel](private_Library/Rime/squirrel.custom.yaml) | [Brewfile](system-packages/manifests/macos/Brewfile) |
| [Fedora Asahi Remix](#fedora-asahi-remix) | [Kanata](dot_config/kanata/config.kbd.tmpl) on the built-in MacBook keyboard | [Fcitx5 Rime](dot_local/share/fcitx5/rime/) | [mise / DNF](system-packages/manifests/fedora/mise.toml) |
| [Omarchy](docs/omarchy.md) | [Kanata](dot_config/kanata/config.kbd.tmpl) + Hyprland | [Fcitx5 Rime](dot_local/share/fcitx5/rime/) | [Repository packages](system-packages/manifests/omarchy/packages.txt) and [AUR](system-packages/manifests/omarchy/aur.txt) |
| [Android (Termux)](docs/termux.md) | [On-screen layouts](dot_config/trime/custom.trime.yaml) | [Trime](dot_config/trime/) | [APT package list](system-packages/manifests/termux/packages.txt) |
| [Native Windows](docs/windows.md) | [Kanata + AutoHotkey](AppData/Roaming/kanata/) | [Weasel](AppData/Roaming/Rime/) | [WinGet](system-packages/manifests/windows/winget.json) and [Scoop](system-packages/manifests/windows/scoop.json) |
| [Debian 13 (headless)](docs/debian.md) | — | — | [APT package list](system-packages/manifests/debian/packages.txt) |
| [Arch Linux (WSL)](docs/wsl.md) | Windows host | Windows host | [pacman package list](system-packages/manifests/arch/packages.txt) |

## Preview and apply

Install Git and chezmoi. On Windows, install chezmoi with
`winget install --id twpayne.chezmoi -e` and reopen PowerShell.

These commands fetch the source, list the targets for this host and show
what would change in Neovim without applying anything:

```sh
chezmoi init https://github.com/qw457812/dotfiles.git
chezmoi managed
chezmoi diff --use-builtin-diff --no-pager "$HOME/.config/nvim"
```

With `delta` (the configured diff viewer) installed, omit the two diff flags.
If the diff looks right, run `chezmoi apply "$HOME/.config/nvim"` to apply
just Neovim. On Windows, [enable file symlinks first](docs/windows.md#apply-the-dotfiles).

Before a full `chezmoi apply`:

- Check [.chezmoiignore](.chezmoiignore) and review personal settings such as
  the identity in the [Git config](dot_gitconfig).
- Inspect the [`run_*` scripts](.chezmoiscripts/). A full apply can install
  Fish plugins, compile the Fcitx5 TigerCode table on Fedora or
  [sync Trime to Android storage](docs/termux.md#trime).
- Debian headless and WSL skip Mihomo. On every other host, including Windows,
  its encrypted config needs the age identity at `~/.config/chezmoi/key.txt`.
  Without the key, select unencrypted targets or add `--exclude=encrypted`
  to **both** `chezmoi diff` and `chezmoi apply`.

On Unix, [restore keys from Bitwarden](docs/secrets.md) before starting Atuin
so it doesn't generate a new key. [Optional services](docs/services.md) such
as Mihomo and SSH over Tailscale have separate setup steps.

## Design

The [host selector](.chezmoitemplates/host) lets templates choose a profile
while [.chezmoiignore](.chezmoiignore) keeps unrelated files off each host.

- **Neovim:** The Lua config is shared, but each [host profile](symlinks/nvim/)
  has its own LazyVim extras, plugin lockfile and Mason lockfile. Updating
  plugins on one machine doesn't change the versions pinned on another.
- **Rime:** The Fcitx5, Trime and Weasel templates include the same
  [schemas and dictionaries](private_Library/Rime/) that Squirrel uses on
  macOS. Change the input method once and keep frontend settings separate.
- **Pi:** Unix hosts link to [shared settings](symlinks/pi/agent/settings.json).
  Windows keeps its settings local and deploys a subset of the
  [extensions](private_dot_pi/private_agent/extensions/).

On Unix, Pi's [permission gate](private_dot_pi/private_agent/extensions/permission-gate/README.md)
can send matched commands and SQL to Jev **without redaction**. Git checks
also include the latest user message. Use `/gate jev off` for local prompts
until `/reload` or restart.

## Where to make changes

Run `chezmoi source-path ~/.config/nvim/init.lua` to find the source of a
managed file. For a regular file or template, edit that source directly.

For files that tools rewrite, such as lockfiles, symlinks let changes land
directly in the checkout. Edit the [backing file](symlinks/pi/agent/settings.json)
to change shared Pi settings, or the [link template](private_dot_pi/private_agent/symlink_settings.json.tmpl)
to change where the link points. Keep the checkout in place: chezmoi doesn't
copy [symlinks/](symlinks/) to `~/symlinks/`.

- **Editor and agents:** I use [Sidekick](dot_config/nvim/lua/plugins/ai.lua)
  to start [Pi](private_dot_pi/private_agent/) from Neovim in a detachable
  [tmux](dot_config/tmux/tmux.conf.local) session.
- **Shell and desktop:** I use [Fish](dot_config/private_fish/) on Unix,
  [PowerShell 7](dot_config/powershell/user_profile.ps1) on Windows and
  [Yazi](dot_config/yazi/) for files. Desktop configs include
  [Herdr](dot_config/herdr-app/), [Rex](dot_config/rex/),
  [kitty](dot_config/kitty/) and [Glide](dot_config/glide/glide.ts).
- **Input:** Use the keyboard and Rime links in the host table for
  frontend-specific changes. On the MacBook, Goku and Kanata both map J+K
  to Escape so the same chord works on macOS and Fedora.

## System packages

`chezmoi apply` doesn't install system packages. Review the
[manifest for this host](system-packages/manifests/), then run the
[just recipes](justfile) from the checkout (`chezmoi cd`) **as your normal user**:

| Command | Effect |
| --- | --- |
| `just --list` | Show the tasks available on this host. |
| `just packages` | Install declared packages, then record the machine's inventory. |
| `just packages-snapshot` | Record the inventory without installing anything. |

Edit **manifests** to change what gets installed. [Snapshots](system-packages/snapshots/)
show what's actually on the machine, including packages installed outside
these recipes. They aren't install inputs or version locks.

Snapshots record a Brewfile on macOS, user-installed packages and enabled
repos on Fedora, explicit packages on Arch and Omarchy (`pacman -Qqe`), manual
packages on Debian and Termux, or WinGet and Scoop JSON exports on Windows.

Homebrew and WinGet use `--no-upgrade`. Debian and Termux install only missing
packages and mark declared ones as manual so `apt autoremove` keeps them.
Removing a package or COPR from a manifest doesn't uninstall the package or
disable the repo.

### macOS

Install Homebrew and run `brew install git chezmoi just`.
[Initialize the checkout](#preview-and-apply), then run `just packages`
there to install the packages in the Brewfile. I use
[yabai](executable_dot_yabairc) for window management and
[SketchyBar](dot_config/sketchybar/) for the status bar.

### Fedora Asahi Remix

Install Git and chezmoi, then [initialize the checkout](#preview-and-apply).
Fedora needs a version of mise with DNF COPR support. Install `dnf5-plugins`
if `dnf5 copr` is unavailable. Review the [manifest](system-packages/manifests/fedora/mise.toml)
and preview the package changes from the checkout:

```sh
sudo dnf5 copr enable jdxcode/mise
sudo dnf5 install just mise
mise trust system-packages/manifests/fedora/mise.toml
mise -C system-packages/manifests/fedora bootstrap packages apply --manager dnf --dry-run
```

If the preview looks right, run `just packages`. Check that `libime_tabledict`
is available before applying the TigerCode table. Kanata runs as a
[systemd user service](dot_config/systemd/user/kanata.service.tmpl).
