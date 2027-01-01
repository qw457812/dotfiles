# Optional services

Run the [just recipes](../justfile) from the dotfiles checkout. None of these
services require running a full `chezmoi apply`.

## SSH over Tailscale on Windows

Install Tailscale with [`just packages`](windows.md#packages) and sign in from
the system tray. In an **elevated PowerShell 7**, run `just ssh-setup`. The
[setup script](../scripts/ssh-setup.ps1) installs OpenSSH Server if needed,
scopes the standard SSH firewall rule to the Tailscale interface, and starts
`sshd` with automatic startup. `chezmoi apply` does not run this recipe.

From another device in the tailnet, connect with `ssh username@100.x.y.z` using
your Windows username and the displayed Tailscale IP. For access after a reboot
without signing in to Windows, enable **Run unattended** in Tailscale. If you
have custom tailnet access rules, allow TCP port 22 to this device.

## Mihomo on macOS and Fedora

Install `mihomo` (Homebrew) or `clash-meta` (DNF). With the [age identity](secrets.md)
in place, run the following as your normal user:

```sh
chezmoi apply ~/.config/mihomo/config.yaml
just mihomo-setup
```

The [setup script](../scripts/mihomo-setup.sh) validates the config, links it
into the service directory and starts the service.

## Mihomo on Omarchy

[`just packages`](omarchy.md#packages) installs `mihomo-bin` from the AUR.
Run the [same two commands as on Fedora](#mihomo-on-macos-and-fedora) as your
normal user. The recipe backs up the packaged config, links
`/etc/mihomo/config.yaml` to the applied config and starts `mihomo.service`.
Rerun `just mihomo-setup` after upgrading `mihomo-bin`, which restores the
placeholder.

## Mihomo on Windows

[WinGet and Scoop](windows.md#packages) supply Mihomo and `just`. With the
[age identity](secrets.md) in place, run
`chezmoi apply "$HOME\.config\mihomo\config.yaml"`. Otherwise, transfer a
rendered `config.yaml` privately from a trusted machine to that path and
continue to [exclude encrypted files](windows.md#apply-the-dotfiles).
Ensure `tun.enable` is `true`. To avoid a first-run database download, place
`geoip.metadb` and `GeoSite.dat` beside the config.

Stop any manually started Mihomo, then run the following in an **elevated
PowerShell 7 under your own account**:

```powershell
Set-Location (chezmoi source-path)
just mihomo-setup
```

The [recipe](../scripts/mihomo-setup.ps1) validates the config, registers or
updates the `Mihomo` logon task and starts it without a console window. To
stop Mihomo and remove autostart, run these commands in an elevated PowerShell:

```powershell
Stop-ScheduledTask -TaskName Mihomo
Unregister-ScheduledTask -TaskName Mihomo
```

## Remote VPS

`just vps-setup` and `just vps-firewall` act on the remote
host, not this machine. Follow the [VPS guide](../servers/README.md) for
prerequisites and verification before running either recipe.
