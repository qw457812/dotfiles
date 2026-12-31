# Native Windows

Windows gets the shared dotfiles by default, with [exclusions](../.chezmoiignore)
for Unix scripts and parts of the Pi and desktop configs. For WSL, see
[Arch Linux](wsl.md).

## Packages

Install Git, chezmoi and PowerShell 7:

```powershell
winget install --id Git.Git -e
winget install --id twpayne.chezmoi -e
winget install --id Microsoft.PowerShell -e
```

Open a new **non-elevated PowerShell 7** session and install [Scoop](https://scoop.sh/).
Keep `sourceDir` unset for the default checkout at `$HOME\.local\share\chezmoi`.
Review the [WinGet and Scoop manifests](../system-packages/manifests/windows/).

```powershell
chezmoi init https://github.com/qw457812/dotfiles.git
scoop install just
Set-Location (chezmoi source-path)
just packages
```

## Apply the dotfiles

Enable Developer Mode or use an elevated shell for the Neovim, mise and
Atuin symlinks. Reopen PowerShell for `delta`. Without the [age key](secrets.md),
exclude encrypted files explicitly:

```powershell
chezmoi diff --exclude=encrypted
chezmoi apply --exclude=encrypted
```

Omit `--exclude=encrypted` to include Mihomo once the key is in place.

## Keyboard shortcuts

Sign out and back in to start [Kanata and AutoHotkey v2](../AppData/Roaming/kanata/)
for Bitwarden, Glide, Herdr and Windows Terminal.
If you installed Kanata after applying, refresh its Startup shortcut with
`chezmoi apply "$HOME/.chezmoiscripts/set-up-kanata-launcher.bat"`.

## PowerShell and toolchains

Chezmoi manages [a profile fragment](../dot_config/powershell/user_profile.ps1),
not `$PROFILE`. In PowerShell 7, create `$PROFILE` if needed and append this
line once, including the leading dot and space:

```powershell
. "$HOME\.config\powershell\user_profile.ps1"
```

Reopen `pwsh` and run `mise install` for Node.js, Python and Rust. The
[shared config](../symlinks/mise/) selects `x86_64-pc-windows-gnu` for Scoop's MinGW `gcc`.
Check with `mise exec -- rustc -Vv | Select-String host`.

## Pi

Chezmoi deploys the shared Pi config, including a symlink from
`~/.pi/agent/settings.json` to the [repository copy](../symlinks/pi/agent/settings.json).
Changes made in Pi's `/settings` appear in the dotfiles Git diff. After
installing Node.js and npm, run from the checkout:

```powershell
chezmoi apply "$HOME/.pi/agent"
just pi-deps
```

## Neovim

After deploying `$HOME\.config\nvim`, `chezmoi apply` creates a junction
from `%LOCALAPPDATA%\nvim` to it. If you already have a separate config at
`%LOCALAPPDATA%\nvim`, move it aside before applying; the script never
replaces an existing path.

Once Neovim has installed its plugins, the next `chezmoi apply` also links
`$HOME\.local\share\nvim\lazy` to `%LOCALAPPDATA%\nvim-data\lazy` so shared
Pi settings can use the same plugin paths on Windows and Unix.

Use `:MasonLockRestore` to restore the [Windows lockfile](../symlinks/nvim/windows/mason-lock.json)
and `:MasonLock` to record changes. For `:TSUpdate`, [Neovim](../dot_config/nvim/lua/config/options.lua)
points `CC_x86_64_pc_windows_msvc` at Scoop's `gcc` for Mason's Tree-sitter CLI.

## Optional services

- [SSH over Tailscale](services.md#ssh-over-tailscale-on-windows)
- [Mihomo at logon](services.md#mihomo-on-windows)
