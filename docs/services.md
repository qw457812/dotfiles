# Optional services

Run these [just recipes](../justfile) from the checkout.

## SSH over Tailscale on Windows

Install Tailscale with [`just packages`](windows.md#packages) and sign in from
the system tray. Run [`just ssh-setup`](../scripts/ssh-setup.ps1) in an elevated
PowerShell 7 to enable OpenSSH Server on the Tailscale interface. Connect with
`ssh username@100.x.y.z` using your Windows username and Tailscale IP.

For access after reboot without signing in, enable **Run unattended** in
Tailscale. Custom tailnet rules must allow TCP port 22.

## Mihomo on macOS and Fedora

Install `mihomo` (Homebrew) or `clash-meta` (DNF). With the [age key](secrets.md)
in place, run the [setup script](../scripts/mihomo-setup.sh) as your normal user:

```sh
chezmoi apply ~/.config/mihomo/config.yaml
just mihomo-setup
```

## Mihomo on Omarchy

[`just packages`](omarchy.md#packages) installs `mihomo-bin` from the AUR.
Use the [Fedora commands](#mihomo-on-macos-and-fedora). Rerun `just mihomo-setup`
after upgrades: `mihomo-bin` replaces the `/etc/mihomo/config.yaml` symlink
with its packaged placeholder.

## Mihomo on Windows

After [package setup](windows.md#packages), run
`chezmoi apply "$HOME\.config\mihomo\config.yaml"` with the [age key](secrets.md)
or transfer a rendered config privately to that path. Set `tun.enable` to
`true`. To skip the first-run download, put `geoip.metadb` and `GeoSite.dat`
beside the config.

Stop any manually started Mihomo. In an elevated PowerShell 7 under your own
account, register the [logon task](../scripts/mihomo-setup.ps1):

```powershell
Set-Location (chezmoi source-path)
just mihomo-setup
```

To stop Mihomo and remove autostart:

```powershell
Stop-ScheduledTask -TaskName Mihomo
Unregister-ScheduledTask -TaskName Mihomo
```

## Remote VPS

Follow the [VPS guide](../servers/README.md) before running `just vps-setup`
or `just vps-firewall` against the remote host.
