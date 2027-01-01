# Native Windows

Windows gets the shared dotfiles by default. The [Windows exclusions](../.chezmoiignore)
skip Unix setup scripts and parts of the Pi and desktop configs. Run
`chezmoi managed` after initialization to see the exact targets. For the
Linux side of WSL, use the [Arch Linux guide](wsl.md).

## Packages

Install Git, chezmoi and PowerShell 7:

```powershell
winget install --id Git.Git -e
winget install --id twpayne.chezmoi -e
winget install --id Microsoft.PowerShell -e
```

Open a new **non-elevated PowerShell 7** session and install [Scoop](https://scoop.sh/).
Leave `sourceDir` unset to use the default checkout at
`$HOME\.local\share\chezmoi`. Review the [WinGet](../system-packages/manifests/windows/winget.json)
and [Scoop](../system-packages/manifests/windows/scoop.json) manifests before
running `just packages`.

```powershell
chezmoi init https://github.com/qw457812/dotfiles.git
scoop install just
Set-Location (chezmoi source-path)
just packages
```

`just packages` checks both live inventories, installs missing WinGet packages,
then adds missing Scoop buckets and installs missing apps. It matches Scoop
buckets and apps by name and leaves existing sources unchanged. Afterward it
writes both inventories to `system-packages/snapshots/windows/`. Run
`just packages-snapshot` to update the snapshots without installing anything.

## Apply the dotfiles

Enable **Developer Mode** in Windows Settings or use an elevated shell when
applying: chezmoi creates file symlinks for Neovim, mise and Atuin.
Reopen PowerShell so `delta` is on PATH, then
[review the changes](../README.md#preview-and-apply).

Windows does **not** skip Mihomo when the [age identity](secrets.md) is
missing. Without it, exclude encrypted files from both commands:

```powershell
chezmoi diff --exclude=encrypted
chezmoi apply --exclude=encrypted
```

With the key in place, omit `--exclude=encrypted` to include Mihomo. A
one-time script configures the checkout's Git diff driver for `.age` files;
viewing plaintext diffs still requires the key.

## Keyboard shortcuts

Applying creates Startup shortcuts for the [AutoHotkey v2 launcher](../AppData/Roaming/kanata/launcher.ahk)
and the Scoop version of Kanata. It removes the Kanata shortcut when its
Scoop shortcut is gone. If you installed Kanata after applying, run
`chezmoi apply "$HOME/.chezmoiscripts/set-up-kanata-launcher.bat"` to update it.

Sign out and back in to start both. Hold Right Alt and press Space for
Bitwarden, J for Glide, K for Herdr or L for Windows Terminal. Each shortcut
focuses the app if open or launches it if installed.

## PowerShell and toolchains

Chezmoi manages [a profile fragment](../dot_config/powershell/user_profile.ps1),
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

Reopen `pwsh` and run `mise install`. The [mise config and lockfile](../symlinks/mise/)
select the same Node and Python releases as macOS and Fedora. Rust is enabled
on Windows with the `x86_64-pc-windows-gnu` host so it can link with Scoop's
MinGW `gcc` rather than Visual Studio. Check the host with
`mise exec -- rustc -Vv | Select-String host`.

## Pi

Chezmoi deploys selected Pi extensions but leaves `~/.pi/agent/settings.json`
local on Windows. After installing Node.js and npm, run from the checkout:

```powershell
chezmoi apply "$HOME/.pi/agent"
just pi-deps
```

Rerun `just pi-deps` after applying changes to the extension lockfiles.
It installs dependencies from the deployed lockfiles without running lifecycle scripts.

## Neovim

Neovim looks in `%LOCALAPPDATA%\nvim`, but chezmoi writes to `$HOME\.config\nvim`.
After applying, create a junction rather than setting `XDG_CONFIG_HOME` for
all applications. If the junction path already holds your config, move it
aside first:

```powershell
New-Item -ItemType Junction -Path "$env:LOCALAPPDATA\nvim" -Target "$HOME\.config\nvim"
```

Use `:MasonLockRestore` for the packages in the [Windows lockfile](../symlinks/nvim/windows/mason-lock.json)
and `:MasonLock` to record changes. For `:TSUpdate`, Mason supplies the
Tree-sitter CLI; Scoop supplies the compiler. The [Neovim options](../dot_config/nvim/lua/config/options.lua)
point `CC_x86_64_pc_windows_msvc` at `gcc` for that CLI without changing the
global compiler.

## Optional services

- [SSH over Tailscale](services.md#ssh-over-tailscale-on-windows)
- [Mihomo at logon](services.md#mihomo-on-windows)
