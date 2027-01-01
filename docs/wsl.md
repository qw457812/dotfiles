# Arch Linux on WSL

[Windows](windows.md) handles keyboard mappings and TigerCode input. Keep
the dotfiles checkout in the Linux home directory, not under `/mnt/c`.

## Create the Linux account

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

## Packages and dotfiles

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
[`wsl-arch`](../symlinks/nvim/wsl-arch/). Before applying on another distribution,
create its profile (for example, `wsl-ubuntu`) with `lazyvim.json`,
`lazy-lock.json`, and `mason-lock.json`. There is no shared WSL fallback.

[Review the changes](../README.md#preview-and-apply) with `chezmoi diff`,
then run `chezmoi apply`. This also installs the Fish plugins. If you sync
Atuin, [restore its key](secrets.md) before starting Fish.

## Fish and Pi

Start `fish` and run the following from the checkout:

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

Optionally set Fish as your login shell with `chsh -s /usr/bin/fish`.

## Neovim

Open `nvim` to bootstrap LazyVim and Mason. On Arch WSL, Mason uses Lua 5.1
for LuaRocks packages because luacheck does not run on Lua 5.5. This does not
change the default Lua version elsewhere.
