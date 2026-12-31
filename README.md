# Dotfiles

I use [chezmoi](https://www.chezmoi.io/) to manage my dotfiles on macOS,
Fedora Asahi Remix, Omarchy, Android (Termux), native Windows, Debian 13 (headless), and Arch Linux on WSL.
These hosts share [a Neovim configuration](dot_config/nvim/). On WSL, Windows
handles keyboard mappings and [TigerCode input](private_Library/Rime/).

| Host | Keyboard | Rime frontend | Package declarations |
| --- | --- | --- | --- |
| macOS | [Goku / Karabiner-Elements](dot_config/karabiner.edn) | [Squirrel](private_Library/Rime/squirrel.custom.yaml) | [Brewfile](system-packages/manifests/macos/Brewfile) |
| Fedora Asahi Remix | [Kanata](dot_config/kanata/config.kbd.tmpl) on the built-in MacBook keyboard | [Fcitx5 Rime](dot_local/share/fcitx5/rime/) | [mise / DNF](system-packages/manifests/fedora/mise.toml) |
| [Omarchy](#omarchy) | Kanata + Hyprland | [Fcitx5 Rime](dot_local/share/fcitx5/rime/) | [Repository packages](system-packages/manifests/omarchy/packages.txt) and [AUR](system-packages/manifests/omarchy/aur.txt) |
| [Termux](#termux) | [On-screen layouts](dot_config/trime/custom.trime.yaml) | [Trime](dot_config/trime/) | [APT package list](system-packages/manifests/termux/packages.txt) |
| [Native Windows](#native-windows) | [Kanata + AutoHotkey](AppData/Roaming/kanata/) | [Weasel](AppData/Roaming/Rime/) | [WinGet](system-packages/manifests/windows/winget.json) and [Scoop](system-packages/manifests/windows/scoop.json) |
| [Debian 13 (headless)](#debian-headless) | — | — | [APT package list](system-packages/manifests/debian/packages.txt) |
| [Arch Linux (WSL)](#arch-linux-wsl) | Windows host | Windows host | [pacman package list](system-packages/manifests/arch/packages.txt) |

## Preview and apply

Install Git and chezmoi. On Windows, `winget install --id twpayne.chezmoi -e`
installs chezmoi; reopen PowerShell and leave `sourceDir` unset to use the
default checkout at `$HOME\.local\share\chezmoi`.

Start with one directory. These commands fetch the source, list the targets
for this host, and show what would change in Neovim without applying it:

```sh
chezmoi init https://github.com/qw457812/dotfiles.git
chezmoi managed
chezmoi diff --use-builtin-diff --no-pager "$HOME/.config/nvim"
```

With `delta` (the configured diff viewer) installed, omit the two diff flags.
If the diff looks right, run `chezmoi apply "$HOME/.config/nvim"` to apply
just Neovim. On Windows, [enable file symlinks first](#native-windows).

Before a full `chezmoi apply`:

- Check [.chezmoiignore](.chezmoiignore) for what this host receives, and review
  personal settings such as the identity in the [Git config](dot_gitconfig).
- Inspect the [`run_*` scripts](.chezmoiscripts/). A full apply can install
  Fish plugins, compile the Fcitx5 TigerCode table on Fedora (requires
  `libime_tabledict`), or sync Trime to Android storage.
- To diff or apply Mihomo, keep the matching age identity at
  `~/.config/chezmoi/key.txt`, outside the checkout. The recipient is in
  [.chezmoi.toml.tmpl](.chezmoi.toml.tmpl). Debian and WSL always skip Mihomo.
  Without the key, select other targets on the remaining Unix hosts; Windows
  omits Mihomo when the key file is absent.

### Restore keys from Bitwarden (Unix)

After `chezmoi init`, install `bw` (Bitwarden CLI), `jq`, and Atuin. Run
`bw login` once if needed. From the checkout, run `just secrets` before
starting Atuin, which can generate its own key. The recipe uses an existing
`BW_SESSION` or prompts to unlock the vault.

| Bitwarden secure note | Notes field | Optional item ID override |
|---|---|---|
| `chezmoi-age` | Contents of `~/.config/chezmoi/key.txt` | `BW_AGE_ITEM` |
| `atuin-key` | Output of `atuin key --base64` on the original machine | `BW_ATUIN_ITEM` |

`just secrets` skips age on Debian headless and WSL. `just secrets vps`
uses local `bw` and sends only the Atuin key to `qw@vps` over SSH. An existing
age identity is left alone. Both commands install a missing Atuin key and
skip a matching one. If the keys differ and Atuin is logged out, the recipe
starts `atuin login` with the Bitwarden key. Enter your account credentials
at the prompt so Atuin can re-encrypt the local store. Do not reset the
server store. If already logged in or the status is unclear, the recipe
stops without replacing the key. `chezmoi apply` never calls `bw`.

## Where to make changes

`chezmoi source-path ~/.config/nvim/init.lua` shows the source of a managed
file. If the source is a `symlink_*.tmpl`, it defines **where the link points**.
For example, to change shared Pi settings on Unix,
edit the [backing JSON](symlinks/pi/agent/settings.json),
not the [link template](private_dot_pi/private_agent/symlink_settings.json.tmpl).
Keep the checkout in place: targets link into [symlinks/](symlinks/); chezmoi
does not copy that directory to `~/symlinks/`.

- **Editor and agents:** [LazyVim extras and lockfiles](symlinks/nvim/) are
  separate for each host. I use [Sidekick](dot_config/nvim/lua/plugins/ai.lua)
  to start [Pi](private_dot_pi/private_agent/) from Neovim in a detachable
  [tmux](dot_config/tmux/tmux.conf.local) session.
- **Shell and desktop:** I use [Fish](dot_config/private_fish/) on Unix,
  [PowerShell 7](dot_config/powershell/user_profile.ps1) on Windows, and
  [Yazi](dot_config/yazi/) for files. Desktop configs include [Herdr](dot_config/herdr-app/),
  [Rex](dot_config/rex/), [kitty](dot_config/kitty/), and the [Glide browser](dot_config/glide/glide.ts).
  On macOS, [yabai](executable_dot_yabairc) manages windows and
  [SketchyBar](dot_config/sketchybar/) draws the status bar.
- **Input:** Edit shared Rime schemas and dictionaries in [private_Library/Rime/](private_Library/Rime/).
  The Fcitx5, Trime, and Weasel templates include them; change frontend-specific
  settings in the directories linked above. On the MacBook, pressing `j` and `k`
  together sends `Esc`: Goku maps the chord on macOS; Fedora runs Kanata as a
  [systemd user service](dot_config/systemd/user/kanata.service.tmpl).

## System packages

`chezmoi apply` does not install the system package lists. Run the [just recipes](justfile)
from the checkout (`chezmoi cd`). On Windows,
[bootstrap PowerShell 7 and just](#native-windows) first.

On macOS, install Homebrew, then run `brew install just`. On Termux, run
`pkg install just`. Fedora needs a version of mise with DNF COPR support.
Install `dnf5-plugins` if `dnf5 copr` is unavailable, then bootstrap mise,
review the Fedora manifest, and preview its changes from the checkout:

```sh
sudo dnf5 copr enable jdxcode/mise
sudo dnf5 install just mise
mise trust system-packages/manifests/fedora/mise.toml
mise -C system-packages/manifests/fedora bootstrap packages apply --manager dnf --dry-run
```

Run `just --list` to see the available tasks. Use `just packages` **as your
normal user** to install the packages declared for this host, then record the
machine’s inventory under [system-packages/snapshots/](system-packages/snapshots/):
a Brewfile on macOS, user-installed packages and enabled repos on Fedora,
explicitly installed packages on Arch and Omarchy (`pacman -Qqe`), manual
packages on Debian and Termux, or WinGet and Scoop JSON exports on Windows.
Homebrew and WinGet use `--no-upgrade`. Debian and Termux install only missing
packages and mark declared ones as manual so `apt autoremove` keeps them.
Removing a package or COPR from a declaration does not uninstall the package
or disable the repo. Run
`just packages-snapshot` to record the inventory without installing anything.
Snapshots are inventories, not install inputs or version locks.

## Omarchy

Start from a stock Omarchy installation. Review the [two package lists](system-packages/manifests/omarchy/)
before running `just packages`: it calls `omarchy pkg add` for missing repository
packages, then `omarchy pkg aur add` for missing AUR packages. Both install
without a confirmation prompt. Leave the base system and drivers to Omarchy.

```sh
omarchy pkg add chezmoi just
chezmoi init https://github.com/qw457812/dotfiles.git
cd "$(chezmoi source-path)"
just packages
```

Install Clang and rustup with `omarchy install dev-env rust`. For Tailscale,
use `omarchy install service tailscale` separately: it starts the service,
prompts for sign-in and accepts advertised routes. For Mihomo, see
[Optional services](#optional-services).

[Review the changes](#preview-and-apply) before applying the dotfiles. This
host keeps Omarchy's `.bashrc` and uses its own [Neovim profile](symlinks/nvim/omarchy/).
Without the Mihomo age key, bootstrap Fish, mise, Neovim and Yazi separately:

```sh
chezmoi apply ~/.config/fish ~/.config/mise ~/.config/nvim ~/.config/yazi ~/.chezmoiscripts/install-fisher-plugins.sh
```

After applying Fish and mise, run `chsh -s /usr/bin/fish`, log out and back in,
then run `mise install` for Node.js (including npm) and the other development
tools. All hosts except Debian use the same [mise config](symlinks/mise/config.toml).
On Omarchy, chezmoi links `~/.config/mise/mise.lock` to the
[Omarchy lockfile](symlinks/mise/omarchy/mise.lock) so `omarchy update` can
upgrade tools and record regional mirrors without changing the
[shared lockfile](symlinks/mise/mise.lock) used by other hosts. The current Node
pin requires the China region’s `MISE_NODE_MIRROR_URL`; other regions may resolve
a different LTS release.

Start `nvim` and let lazy.nvim finish installing plugins before opening Yazi.
[Neovim’s build hooks](dot_config/nvim/lua/plugins/explorer/yazi.lua) install Yazi’s plugins.

Omarchy manages terminal themes and fonts for Foot, Alacritty, Ghostty and
Kitty. Chezmoi leaves those configs alone and skips WezTerm on this host.
Keep Omarchy's `tmux.conf`: it doesn't load the [Oh My Tmux overrides](dot_config/tmux/tmux.conf.local).

**ThinkPad keyboard:** After applying the dotfiles, run `just kanata-setup`.
The [setup script](scripts/kanata-setup.sh) follows [Kanata’s Linux guide](https://github.com/jtroo/kanata/blob/main/docs/setup-linux.md):
it adds your account to `input` and `uinput`, installs the udev rule and enables
the user service. These groups allow reading other input devices and injecting
events, even though Kanata only remaps the built-in keyboard. If systemd user
lingering is enabled, reboot: the user manager keeps its old groups across
logouts. Otherwise, log out fully and back in. Then check
`systemctl --user status kanata.service`.

Tap left Super for Ctrl+Space or left Alt for
Alt+Tab. Hold right Alt with Space/J/K/L for Bitwarden, Glide, Herdr Desktop
or Foot. Press J+K for Escape, F+J for Backspace or F+S for a screenshot.
Stop remapping with `systemctl --user disable --now kanata.service`.

**Glide browser:** `just packages` installs `glide-browser-bin` from the AUR.
Right Alt+J launches or focuses Glide. Chezmoi deploys [its config](dot_config/glide/glide.ts).

**TigerCode:** `just packages` installs `fcitx5-rime`. On a stock US profile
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
In Foot and Herdr, Escape returns
to English. Omarchy’s terminal Ctrl+Space binding switches to direct input;
use Super+I to select Rime again.

**Herdr Desktop:** Install via Super+Space → Install → AI → Desktop → Herdr Desktop.
After installation, run `chezmoi apply ~/wallpapers ~/.config/herdr-app`.
Use Ctrl+Shift+L to switch between `main` and [`main-custom`](dot_config/herdr-app/layouts/main-custom.json).
Only `main-custom` adds Ctrl+H/J/K/L for pane navigation, Ctrl+Shift+Enter for
smart splits and Ctrl+Shift+Space for copy mode. Reapply after Omarchy updates
its [base shortcuts](dot_config/herdr-app/keys.json.tmpl) to pick up changes.

After installing packages, `just packages` records [all explicit packages](system-packages/snapshots/omarchy/explicit-packages.txt),
including Omarchy defaults and hardware-specific packages. The [foreign subset](system-packages/snapshots/omarchy/foreign-packages.txt)
contains explicit packages absent from the configured repositories, which can
include local builds as well as AUR packages.

**Pi:** Keep Omarchy's packaged Pi and link `~/.pi/agent/AGENTS.md` to
`~/.agents/AGENTS.md`. Deploy the rest of `~/.pi/agent` (except `bin/himalaya`)
and link `~/.pi/agent/settings.json` to the
[shared settings](symlinks/pi/agent/settings.json), which uses the terminal
`system` theme and disables Omarchy's `footer.ts`, `backdrop.ts`,
`web-fetch.ts`, and `web-search.ts` extensions in favor of the personal ones.
After installing Node.js and npm, run from the checkout:

```sh
chezmoi apply ~/.pi/agent
just pi-deps
```

Starting Pi installs missing packages from the shared settings (or run
`pi list` to verify). Use `/footer` to toggle between the personal footer and
Pi's built-in footer.
Restart Pi and check `/gate`: Git checks and Jev auto-approval should both be
on. The
[permission gate](private_dot_pi/private_agent/extensions/permission-gate/README.md)
sends matched commands and SQL to Jev without redaction. Use `/gate jev off`
for local confirmation until `/reload` or restart. Sandbox is deployed with
`enabled: false`.

## Debian (headless)

On Debian 13 x86_64, create the account once as root. Set a password for
`sudo` and install the authorized keys for SSH:

```sh
useradd -m -G sudo -s /bin/bash qw
passwd qw
install -d -m 0700 -o qw -g qw /home/qw/.ssh
install -m 0600 -o qw -g qw /root/.ssh/authorized_keys /home/qw/.ssh/
```

Open a new SSH session as `qw`. Verify that `sudo -v` accepts the account
password. Check that `locale -a` includes `en_US.utf8` for Fish. Install
upstream just (1.56+): Debian 13's version cannot parse the platform
attributes in the [justfile](justfile). In Bash:

```sh
sudo apt-get update
sudo apt-get install -y git curl
export PATH="$HOME/.local/bin:$PATH"
curl -fsSL https://just.systems/install.sh | bash -s -- --to "$HOME/.local/bin"
sh -c "$(curl -fsLS https://get.chezmoi.io)" -- -b "$HOME/.local/bin"
chezmoi init https://github.com/qw457812/dotfiles.git
cd "$(chezmoi source-path)"
just packages
chezmoi apply
mise install
chsh -s /usr/bin/fish
```

`just packages` configures the [Fish 4 repository](system-packages/manifests/debian/fish.sources)
and enables the [mise repository](https://mise.jdx.dev/installing-mise.html#apt)
through `extrepo`. It installs missing [packages](system-packages/manifests/debian/packages.txt)
without requesting upgrades or allowing APT to remove packages.

If Debian's Fish 4.0 is already installed, run
`sudo apt-get update && sudo apt-get install fish` once between
`just packages` and `chezmoi apply`. The shared autopair plugin needs Fish 4.1
or newer. The upstream `fish` package replaces `fish-common` and keeps
`/usr/bin/fish`.

Chezmoi links `fd` and `bat` to Debian's `fdfind` and `batcat`. It skips desktop
files, SSH, GPG and Mihomo; no age key is needed. Debian's Atuin lacks
`atuin mcp` and its Starship rejects the shared config, so use `mise upgrade`
to update [both alongside Neovim, Node LTS and Yazi](symlinks/mise/debian/config.toml).

Log back in to activate mise in Fish. Install Pi separately from the checkout:

```fish
cd (chezmoi source-path)
just pi-deps
curl -fsSL https://pi.dev/install.sh | sh
```

`chezmoi apply` deploys `~/.pi/agent` (except `bin/himalaya`) and links
`~/.pi/agent/settings.json` to the [shared settings](symlinks/pi/agent/settings.json).
Debian headless skips the Lazy plugin repos that some shared entries reference;
Pi silently skips missing local paths in `packages`, `extensions`, `skills`,
and `prompts` on startup. Sandbox defaults to `enabled: false` and needs
`bubblewrap` and `socat` (or `backend: "justBash"`) before enabling. Install
[Antigravity CLI](https://antigravity.google/)
(`agy`) separately if needed. Start `nvim` before tmux or Yazi: the
[Debian profile](symlinks/nvim/debian/) installs Oh My Tmux and Yazi plugins.
Sidekick can launch Pi, but lazy.nvim skips the Pi plugin group on Debian.
Manage Pi and its extensions with the Pi CLI.

## Arch Linux (WSL)

Run `wsl --install archlinux` in PowerShell. The official image starts as root.
Replace `qw457` below with your Linux username. In the new Arch shell:

```sh
pacman -Syu --needed sudo
useradd -m -G wheel -s /bin/bash qw457
passwd qw457
echo '%wheel ALL=(ALL:ALL) ALL' > /etc/sudoers.d/wheel
chmod 440 /etc/sudoers.d/wheel
visudo -c
exit
```

After the sudoers check passes, set the default user in PowerShell:

```powershell
wsl --manage archlinux --set-default-user qw457
wsl --terminate archlinux
wsl -d archlinux --cd '~'
```

Keep the checkout in the Linux home directory, not under `/mnt/c`.
Run the following as your normal Linux user:

```sh
sudo pacman -S --needed git chezmoi just
chezmoi init https://github.com/qw457812/dotfiles.git
cd "$(chezmoi source-path)"
just packages
chezmoi apply --dry-run
```

`just packages` only requests missing packages from the configured pacman
repositories. It does not refresh databases, upgrade the system, or use the AUR.
Use `sudo pacman -Syu` for system updates.

WSL skips Linux desktop, input method, and Mihomo configuration. Each
distribution uses its own Neovim profile under `symlinks/nvim/wsl-<id>/`,
where `<id>` is the `ID` from `/etc/os-release`. Arch uses
[`wsl-arch`](symlinks/nvim/wsl-arch/). Before applying on another distribution,
create its profile (for example, `wsl-ubuntu`) with `lazyvim.json`,
`lazy-lock.json`, and `mason-lock.json`. There is no shared WSL fallback.

Review `chezmoi diff`, then run `chezmoi apply`. This also installs the Fish
plugins. Start `fish` and run the following from the checkout:

```fish
mise install
just pi-deps
curl -fsSL https://pi.dev/install.sh | sh
type -a pi
pi --version
```

`just pi-deps` runs `npm ci` against the deployed Pi runtime and extension lockfiles.
Rerun it after applying dependency changes. It replaces their `node_modules`
without installing dev dependencies or running lifecycle scripts.

Check that the Linux launcher comes before any `/mnt/c/` entry. Start `pi`
and use `/login` to authenticate inside WSL. Sidekick does not inject a
localhost proxy on WSL: in NAT mode the Windows proxy is not on Linux loopback.

Open `nvim` to bootstrap LazyVim and Mason. On Arch WSL, Mason uses Lua 5.1
for LuaRocks packages because luacheck does not run on Lua 5.5. This does not
change the default Lua version elsewhere. Optionally set Fish as your login
shell with `chsh -s /usr/bin/fish`.

## Termux

The package list installs Node.js LTS and npm. For Android clipboard access
with the F-Droid build, also install the [Termux:API app](https://f-droid.org/packages/com.termux.api/);
the `termux-api` package supplies only the shell commands.

**Pi:** After `just packages`, install the agent separately:

```sh
npm install -g --ignore-scripts @earendil-works/pi-coding-agent
```

**Oh My Pi (ARM64):** `just packages` installs `glibc-runner`. The [launcher](dot_local/bin/executable_omp)
uses its `grun` command to run the Linux ARM64 binary without PRoot:

```sh
chezmoi apply ~/.config/mise ~/.local/bin/omp
mise install "github:can1357/oh-my-pi"
omp --version
```

Update with `mise upgrade "github:can1357/oh-my-pi"`, not `omp update`.
To test the [Omp extensions](dot_omp/private_agent/) from the checkout with
Termux's Bun, install dependencies for both runtimes:

```sh
cd dot_omp/private_agent
bun install --frozen-lockfile --os=android --os=linux
bun run verify
```

**Ansible:** `just ansible-setup` creates `~/.venvs/ansible` and tests it
against localhost. Give local runs an absolute temp path so Ansible doesn't
try to write under `/data/.ansible`:

```sh
ansible -i localhost, -c local localhost -m ansible.builtin.ping \
  -e "ansible_remote_tmp=$HOME/.ansible/tmp"
```

In a mixed inventory, set `ansible_remote_tmp` for the Termux localhost only.

## Native Windows

Windows uses an allowlist that includes the shared Git config, Neovim, mise,
the PowerShell profile fragment, Weasel, and selected Pi and desktop files.
It does not run the Unix setup scripts. After [initializing the checkout](#preview-and-apply),
install PowerShell 7 with `winget install --id Microsoft.PowerShell -e` and
install [Scoop](https://scoop.sh/). Review [winget.json](system-packages/manifests/windows/winget.json)
and [scoop.json](system-packages/manifests/windows/scoop.json), then run in a new **non-elevated**
PowerShell 7 session:

```powershell
scoop install just
Set-Location (chezmoi source-path)
just packages
```

`just packages` checks both live inventories, installs missing WinGet packages,
then adds missing Scoop buckets and installs missing apps. It matches Scoop
buckets and apps by name and leaves existing sources unchanged. Afterward it
writes both inventories to `system-packages/snapshots/windows/`. Run
`just packages-snapshot` to update the snapshots without installing anything.

Enable **Developer Mode** in Windows Settings or use an elevated shell when
applying: chezmoi creates file symlinks for Neovim, mise, and Atuin. With
`delta` installed, review `chezmoi diff` before running `chezmoi apply`.
A one-time script configures the checkout's Git diff driver for `.age` files;
viewing plaintext diffs still requires the key.

Applying creates Startup shortcuts for the AutoHotkey v2 launcher and the
Scoop version of Kanata, and removes the Kanata shortcut when its Scoop
shortcut is gone. If you installed Kanata after applying, run
`chezmoi apply "$HOME/.chezmoiscripts/set-up-kanata-launcher.bat"` to update it. Sign
out and back in to start both. Hold Right Alt and press Space for Bitwarden,
J for Glide, or K for Herdr. Each shortcut focuses the app if open or launches
it if installed.

### PowerShell and toolchains

Chezmoi manages [a profile fragment](dot_config/powershell/user_profile.ps1),
not `$PROFILE`. In **PowerShell 7** (`pwsh`), open your profile without
replacing any existing settings:

```powershell
if (-not (Test-Path $PROFILE)) {
    New-Item -ItemType File -Path $PROFILE -Force | Out-Null
}
notepad.exe $PROFILE
```

Append this line once, including the leading dot and space:

```powershell
. "$HOME\.config\powershell\user_profile.ps1"
```

Reopen `pwsh` and run `mise install`. The [mise config and lockfile](symlinks/mise/)
select the same Node and Python releases as macOS and Fedora. Rust is enabled
on Windows with the `x86_64-pc-windows-gnu` host so it can link with Scoop's
MinGW `gcc` rather than Visual Studio. Check the host with
`mise exec -- rustc -Vv | Select-String host`.

### Pi

After installing Node.js and npm, run from the checkout:

```powershell
chezmoi apply "$HOME/.pi/agent"
just pi-deps
```

Rerun `just pi-deps` after applying changes to the extension lockfiles.
It installs dependencies from the deployed lockfiles without running lifecycle scripts.

### Neovim

Neovim looks in `%LOCALAPPDATA%\nvim`, but chezmoi writes to `$HOME\.config\nvim`.
After applying, create a junction rather than setting `XDG_CONFIG_HOME` for
all applications. If the junction path already holds your config, move it
aside first:

```powershell
New-Item -ItemType Junction -Path "$env:LOCALAPPDATA\nvim" -Target "$HOME\.config\nvim"
```

Use `:MasonLockRestore` for the packages in the [Windows lockfile](symlinks/nvim/windows/mason-lock.json)
and `:MasonLock` to record changes. For `:TSUpdate`, Mason supplies the
Tree-sitter CLI; Scoop supplies the compiler. The [Neovim options](dot_config/nvim/lua/config/options.lua)
point `CC_x86_64_pc_windows_msvc` at `gcc` for that CLI without changing the
global compiler.

## Optional services

**SSH over Tailscale on Windows:** Install Tailscale with `just packages` and
sign in from the system tray. From the checkout in an **elevated PowerShell 7**,
run `just ssh-setup`. The recipe installs OpenSSH Server if needed,
scopes the standard SSH firewall rule to the Tailscale interface, and starts
`sshd` with automatic startup. `chezmoi apply` does not run this recipe.

From another device in the tailnet, connect with `ssh username@100.x.y.z` using
your Windows username and the displayed Tailscale IP. For access after a reboot
without signing in to Windows, enable **Run unattended** in Tailscale. If you
have custom tailnet access rules, allow TCP port 22 to this device.

**Mihomo on macOS and Fedora:** Install `mihomo` (Homebrew) or `clash-meta`
(DNF), apply the config, then run `just mihomo-setup` from the checkout as
your normal user. It validates the config and starts the service.

**Mihomo on Omarchy:** `just packages` installs `mihomo-bin` from the AUR.
Apply the config, then run `just mihomo-setup` from the checkout as your normal user.
It validates the config, links it over the packaged placeholder at
`/etc/mihomo/config.yaml`, and starts `mihomo.service`. Rerun the task after
upgrading `mihomo-bin`, which restores the placeholder.

**Mihomo on Windows:** WinGet supplies Mihomo and Scoop supplies `just`.
With the age identity in place, run `chezmoi apply "$HOME\.config\mihomo\config.yaml"`.
Otherwise, transfer a rendered `config.yaml` privately from a trusted machine
to that path. Ensure `tun.enable` is `true`; to avoid a first-run database
download, place `geoip.metadb` and `GeoSite.dat` beside the config.

Stop any manually started Mihomo, then run the following in an **elevated
PowerShell 7 under your own account**:

```powershell
Set-Location (chezmoi source-path)
just mihomo-setup
```

The recipe validates the config, registers or updates the `Mihomo` logon task,
and starts it without a console window. To stop Mihomo and remove autostart,
run these commands in an elevated PowerShell:

```powershell
Stop-ScheduledTask -TaskName Mihomo
Unregister-ScheduledTask -TaskName Mihomo
```

**Remote VPS:** `just vps-setup` and `just vps-firewall` act on the remote
host, not this machine. Follow the [VPS guide](servers/README.md) for
prerequisites and verification before running either recipe.
