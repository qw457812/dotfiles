# Dotfiles

I manage my dotfiles for macOS, Fedora Asahi Remix, Android (Termux), and a
minimal native Windows setup with [chezmoi](https://www.chezmoi.io/).

## Main tools

- **Editing and coding:** [Neovim](dot_config/nvim/) is my editor. The LazyVim
  configuration is shared, with separate [extras and lockfiles](symlinks/nvim/)
  for each platform. [Pi](private_dot_pi/private_agent/) is my coding agent.
  I use [tmux](dot_config/tmux/tmux.conf.local) largely for
  [Sidekick](dot_config/nvim/lua/plugins/ai.lua): I can start Pi from Neovim,
  detach, and reattach to the same session later.
- **Shell and files:** [Fish](dot_config/private_fish/) is my shell, and
  [Yazi](dot_config/yazi/) is my file manager.
- **Chinese input:** I use [Rime](private_Library/Rime/) with the TigerCode
  schema on all three platforms.
- **Desktop:** My terminals are [Herdr](dot_config/herdr-app/),
  [Rex](dot_config/rex/), and [kitty](dot_config/kitty/). I use
  [Glide](dot_config/glide/glide.ts) for browsing.

## Apply one configuration at a time

On a new machine, install Git, chezmoi, and `delta` (the configured diff viewer).
To see what would change in your Neovim configuration, fetch the source and
preview the diff:

```sh
chezmoi init https://github.com/qw457812/dotfiles.git
chezmoi diff ~/.config/nvim
```

If the diff looks right, run `chezmoi apply ~/.config/nvim` to apply just Neovim.

Before applying the whole repository, check the platform exclusions in
[.chezmoiignore](.chezmoiignore). A full apply also runs the applicable
`run_*` scripts at the repository root. These install Fish plugins, for
example, and compile the TigerCode table on Linux. Decrypting the Mihomo
configuration requires the age private key for the recipient in
[.chezmoi.toml.tmpl](.chezmoi.toml.tmpl). Keep the key at
`~/.config/chezmoi/key.txt`, outside the repository.

To find the source of a managed file, use `chezmoi source-path`, for example
`chezmoi source-path ~/.config/nvim/init.lua`. If it returns a
`symlink_*.tmpl` file, that template defines where the link points. To change
Pi's settings, edit [settings.json](symlinks/pi/agent/settings.json); edit the
[link template](private_dot_pi/private_agent/symlink_settings.json.tmpl) only
to change the destination. The [symlinks/](symlinks/) directory stays in this
checkout; chezmoi does not copy it to `~/symlinks/`.

### Native Windows

In PowerShell, install chezmoi with `winget install --id twpayne.chezmoi -e`,
then reopen the terminal. Leave `sourceDir` unset to use the default checkout
at `$HOME\.local\share\chezmoi`:

```powershell
chezmoi init https://github.com/qw457812/dotfiles.git
chezmoi managed
chezmoi diff
chezmoi apply
```

Review the diff before applying. Native Windows applies `.gitignore_global`,
`.inputrc`, `.ripgreprc`, `.vimrc`, a small PowerShell profile fragment,
portable Pi files, the shared [mise](dot_config/mise/) toolchains, and the
Neovim configuration, without an age key or `delta`. It does not run package
installers or Unix scripts, or install `~/.gitconfig`. A one-time Windows script
sets up the local Git diff driver for `.age` files in the chezmoi checkout;
viewing decrypted diffs still requires the age key.

Install Windows packages, including AutoHotkey v2, from the [WinGet manifest](windows/winget.json):

```powershell
winget import --import-file (Join-Path (chezmoi source-path) 'windows\winget.json') --no-upgrade
```

Tools that winget lacks or packages less well come from [Scoop](windows/scoop.json):
Neovide, Kanata, Maple Mono NF CN, gh, bat, ImageMagick, Starship, just, and
`mingw`, the C compiler that Tree-sitter invokes.

```powershell
scoop import (Join-Path (chezmoi source-path) 'windows\scoop.json')
```

Chezmoi deploys the [Kanata config and AutoHotkey launcher](AppData/Roaming/kanata/)
under `%APPDATA%\kanata` and creates a Startup shortcut for the launcher.
Start Kanata separately with the Scoop **Kanata** shortcut. With both running,
Right Alt + Space, J, and K launch or focus Bitwarden, Glide, and Herdr.

After `chezmoi apply`, open **PowerShell 7** (`pwsh`), not Windows PowerShell.
Create the profile if it does not exist, then open it without overwriting any
existing settings:

```powershell
$PROFILE
New-Item -ItemType Directory -Force -Path (Split-Path -Parent $PROFILE) | Out-Null
if (-not (Test-Path $PROFILE)) {
    New-Item -ItemType File -Path $PROFILE | Out-Null
}
notepad.exe $PROFILE
```

Append this line once, including the leading dot and space. Save the file and
reopen PowerShell 7 to activate mise:

```powershell
. "$HOME\.config\powershell\user_profile.ps1"
```

Chezmoi manages the fragment, not `$PROFILE`.

If the matching age identity is present at `$HOME\.config\chezmoi\key.txt`,
chezmoi also manages `$HOME\.config\mihomo\config.yaml`:

```powershell
chezmoi apply "$HOME\.config\mihomo\config.yaml"
```

Without the age identity, copy a rendered `config.yaml` from a trusted machine
instead and ensure `tun.enable` is `true`. To avoid downloading the rule
databases on first launch, place `geoip.metadb` and `GeoSite.dat` alongside
`config.yaml`.

The Scoop manifest installs `just`. If Mihomo is not on PATH, install it with
`winget install --id MetaCubeX.Mihomo -e` and reopen PowerShell. The setup task
accepts `mihomo.exe` and WinGet's architecture-specific executable. Stop any
manually started Mihomo process, then run this once in an **elevated PowerShell
7** under your own account:

```powershell
Set-Location (chezmoi source-path)
just mihomo-setup
```

This validates the config, registers the elevated `Mihomo` task for your logon,
and starts it without a console window. Rerunning the recipe updates and restarts
an existing task. `chezmoi apply` does not register the task. To stop Mihomo and
remove autostart, run `Stop-ScheduledTask -TaskName Mihomo` and then
`Unregister-ScheduledTask -TaskName Mihomo` in an elevated PowerShell.

### Toolchains on Windows

[mise](dot_config/mise/) manages the shared Node, Python, and Rust versions.
The lockfile pins the same releases on every platform, so `mise install` on
Windows installs what macOS and Fedora already run rather than the newest
release.

Rust uses the GNU ABI here: `rustup-init` would otherwise expect the MSVC
linker from Visual Studio, and this machine has none. `rust.default_host` selects
`x86_64-pc-windows-gnu`, which links with the MinGW `gcc` that Scoop installs.
The trade-off is that crates needing MSVC libraries will not build. Check the
result with:

```powershell
mise exec -- rustc -Vv | Select-String host
```

mise handles the Windows quirks for Python itself: the precompiled builds ship
only `python.exe`, so mise adds the `python3.exe` alias and `pip.cmd` wrappers
that Mason and other tools look for.

### Neovim on Windows

Neovim reads `%LOCALAPPDATA%\nvim`, but chezmoi writes `~\.config\nvim`. A
directory junction bridges the two without elevation and without exporting
`XDG_CONFIG_HOME`, which would redirect every other XDG-aware tool:

```powershell
cmd /c mklink /J "$env:LOCALAPPDATA\nvim" "$HOME\.config\nvim"
```

Neovim is the only configuration whose lock files are symlinks, so applying it
needs either **Developer Mode** (Settings → System → For developers) or an
elevated shell. This registry switch is what Developer Mode sets:

```powershell
New-ItemProperty -Path 'HKLM:\SOFTWARE\Microsoft\Windows\CurrentVersion\AppModelUnlock' `
  -Name AllowDevelopmentWithoutDevLicense -PropertyType DWord -Value 1 -Force
```

The three lock files link to [symlinks/nvim/windows/](symlinks/nvim/windows/),
which keeps a separate lock per platform. Its `mason-lock.json` starts empty
instead of copying another platform, because `:MasonLockRestore` reinstalls
every listed package: run `:MasonLock` once to record what this machine
actually needs.

Tree-sitter parsers compile locally. LazyVim requires both `tree-sitter-cli`
and a C compiler; Mason already ships the CLI (0.27.2, and `nvim-treesitter`
requires it to come from a package manager rather than npm), but no package
manager ships the compiler.

That CLI is an MSVC build, so the `cc` crate it drives looks for `cl.exe` on a
`-msvc` target and falls back to Visual Studio, neither of which exists here.
[options](dot_config/nvim/lua/config/options.lua) set the crate's documented
target-specific `CC_x86_64_pc_windows_msvc` to the MinGW `gcc` from the Scoop
manifest, leaving gnu-target builds to resolve `cc` from PATH. Install parsers
with `:TSUpdate`.

## Keyboards and input methods

On the MacBook, pressing `j` and `k` together sends `Esc` on both macOS and
Fedora. Goku defines the chord on macOS; Kanata defines it on Fedora.

| Platform | Keyboard and desktop | Rime frontend |
| --- | --- | --- |
| macOS | [Goku rules for Karabiner-Elements](dot_config/karabiner.edn), including Glove80 mappings; [yabai](executable_dot_yabairc) and [SketchyBar](dot_config/sketchybar/) | [Squirrel](private_Library/Rime/squirrel.custom.yaml) |
| Fedora Asahi Remix | [Kanata](dot_config/kanata/config.kbd) remaps only the built-in MacBook keyboard. See its [systemd user service](dot_config/systemd/user/kanata.service). | [Fcitx5 Rime](dot_local/share/fcitx5/rime/) |
| Android | [On-screen keyboard layouts and key bindings](dot_config/trime/custom.trime.yaml) | [Trime](dot_config/trime/) |

Edit the shared TigerCode schema and dictionaries in
[private_Library/Rime/](private_Library/Rime/). The Fcitx5 and Trime templates
include those files. Keep frontend-specific changes in the corresponding
frontend configuration.

## Repository tasks

Run `just --list` from the repository root to see the tasks in the
[justfile](justfile). They run separately from `chezmoi apply`.

- **macOS and Fedora Asahi Remix:** After applying the Mihomo configuration,
  run `just mihomo-setup` to configure and start the local service.
- **VPS:** `just vps-setup` and `just vps-firewall` change the remote host.
  Check the [VPS guide](servers/README.md) for prerequisites and verification steps.

### System packages

With `just` installed, run `just packages` to install this platform's declared
packages. Run `just packages-snapshot` separately to record what is actually
installed under [system-packages/snapshots/](system-packages/snapshots/).
Snapshots are inventories, not install inputs or version locks. Removing a
package or COPR from a declaration doesn't uninstall or disable it.

| Platform | Install declaration | Snapshot |
| --- | --- | --- |
| macOS | [Brewfile](symlinks/homebrew/dot_Brewfile), via Homebrew Bundle with `--no-upgrade` | `macos/Brewfile`, generated by `brew bundle dump` |
| Fedora Asahi Remix | [mise.toml](system-packages/fedora/mise.toml), including personal COPRs; the distribution manages its own repos | `fedora/packages.tsv` and `fedora/enabled-repos.txt` |
| Termux | [packages.txt](system-packages/termux/packages.txt), one APT package per line | `termux/manual-packages.txt`, from `apt-mark showmanual` |

On a new Mac, install Homebrew and `brew install just`; on Termux, use
`pkg install just`. Don't run these tasks with `sudo`.

On Termux, `just packages` installs missing packages, then marks any declared
packages still flagged as automatic as manual so `apt autoremove` keeps them.
For an X11 desktop, add `x11-repo` and the desired X11 packages to the list;
the task installs the repo first. With the F-Droid build of Termux, also install
[Termux:API](https://f-droid.org/packages/com.termux.api/) from F-Droid to use
the Android clipboard in Fish and Neovim. The `termux-api` package provides
the commands, not the Android app.

The Termux list includes Node.js LTS and npm. After `just packages`, install
Pi separately:

```sh
npm install -g --ignore-scripts @earendil-works/pi-coding-agent
```

The Fedora snapshot records DNF's `--userinstalled` selection, including group
installs, with columns `name`, `arch`, `reason`, and `from_repo`. It uses `jq`
to extract the enabled repository IDs and saves them in sorted order.

Fedora needs `just` and a version of `mise` with DNF COPR support. Bootstrap
mise before asking it to install anything: if `dnf5 copr` isn't available,
install `dnf5-plugins`, then run `sudo dnf5 copr enable jdxcode/mise` and
`sudo dnf5 install just mise`. Review the manifest, then trust it and preview
the install from the repository root:

```sh
mise trust system-packages/fedora/mise.toml
mise -C system-packages/fedora bootstrap packages apply --manager dnf --dry-run
```

### Oh My Pi on Termux

`just packages` enables the glibc repository and installs `grun`. On ARM64
Termux, apply the mise fragment, then install and check Oh My Pi:

```sh
chezmoi apply ~/.config/mise ~/.local/bin/omp
mise install "github:can1357/oh-my-pi"
omp --version
```

mise downloads the Linux ARM64 release; `~/.local/bin/omp` runs it through
`grun`, without PRoot. Use `mise upgrade "github:can1357/oh-my-pi"`, not
`omp update`.

To verify the Omp extensions from this checkout with Termux's Bun:

```sh
cd dot_omp/private_agent
bun install --frozen-lockfile --os=android --os=linux
bun run verify
```

The install keeps the Android lint and format binaries and adds the Linux ARM64
SDK addon. `bun run test` uses the managed Omp launcher's glibc Bun on Termux.

### Run Ansible locally on Termux

`just ansible-setup` installs Ansible Core in `~/.venvs/ansible` and tests it
by running a module locally. For subsequent local runs, give Ansible a writable
absolute path: Termux can resolve the default `~/.ansible/tmp` to
`/data/.ansible/tmp` instead of a directory under your home.

```sh
ansible -i localhost, -c local localhost -m ansible.builtin.ping \
  -e "ansible_remote_tmp=$HOME/.ansible/tmp"
```

If the same inventory also manages SSH hosts, set `ansible_remote_tmp` only in
the host variables for the Termux localhost, not globally.
