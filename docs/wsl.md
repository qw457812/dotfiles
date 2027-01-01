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

`just packages` installs missing pacman packages. Use `sudo pacman -Syu` for updates.

WSL skips Linux desktop, input method and Mihomo configs. Arch uses the
[`wsl-arch` Neovim profile](../symlinks/nvim/wsl-arch/). Other distributions
need `symlinks/nvim/wsl-<id>/` with `lazyvim.json`, `lazy-lock.json` and
`mason-lock.json`. Use the `ID` from `/etc/os-release`; there's no fallback.

Review `chezmoi diff`, then run `chezmoi apply`. If you sync Atuin,
[restore its key](secrets.md) before starting Fish.

## Fish and Pi

Start `fish` and run the following from the checkout:

```fish
mise install
just pi-deps
curl -fsSL https://pi.dev/install.sh | sh
type -a pi
pi --version
```

Check that the Linux launcher precedes any `/mnt/c/` entry. Start `pi` and
use `/login` inside WSL. Sidekick skips the Windows proxy because WSL's
`localhost` doesn't reach it in NAT mode.

Optionally set Fish as your login shell with `chsh -s /usr/bin/fish`.

## Neovim

Open `nvim` to bootstrap LazyVim and Mason. Mason uses Lua 5.1 for LuaRocks
on Arch WSL because luacheck doesn't run on Lua 5.5.
