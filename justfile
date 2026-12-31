[windows]
set shell := ["pwsh", "-NoProfile", "-Command"]

_default:
    @just --list

# Install the system packages declared for this machine and record its inventory.
[unix]
packages:
    @bash scripts/packages.sh install
    @bash scripts/packages.sh snapshot

# Install the system packages declared for this machine and record its inventory.
[windows]
packages:
    @pwsh -NoProfile -File scripts/packages.ps1 install
    @pwsh -NoProfile -File scripts/packages.ps1 snapshot

# Record this machine's package inventory without installing anything.
[unix]
packages-snapshot:
    @bash scripts/packages.sh snapshot

# Record this machine's package inventory without installing anything.
[windows]
packages-snapshot:
    @pwsh -NoProfile -File scripts/packages.ps1 snapshot

# Restore age and reconcile the Atuin key locally, or only reconcile Atuin on qw@vps.
[unix]
secrets target="local":
    @bash scripts/secrets.sh {{quote(target)}}

# Set up Kanata permissions and the user service on Omarchy or Fedora Asahi.
[linux]
kanata-setup:
    @bash scripts/kanata-setup.sh

# Install runtime dependencies for the deployed Pi agent and local extensions.
[unix]
pi-deps:
    #!/usr/bin/env bash
    set -euo pipefail
    cd private_dot_pi/private_agent
    for lock in package-lock.json extensions/*/package-lock.json; do
        [[ -f "$HOME/.pi/agent/$lock" ]] || continue
        dir="$HOME/.pi/agent/$(dirname "$lock")"
        npm ci --prefix "$dir" --omit=dev --ignore-scripts --no-audit --no-fund
    done

# Install runtime dependencies for the deployed Pi agent and local extensions.
[windows]
[script("pwsh", "-NoProfile", "-File")]
pi-deps:
    $ErrorActionPreference = 'Stop'
    Set-Location -LiteralPath 'private_dot_pi/private_agent'
    foreach ($lock in Get-Item -Path 'package-lock.json', 'extensions/*/package-lock.json') {
        $relative = [IO.Path]::GetRelativePath($PWD.Path, $lock.FullName)
        $deployedLock = Join-Path "$HOME/.pi/agent" $relative
        if (-not (Test-Path -LiteralPath $deployedLock -PathType Leaf)) { continue }
        npm ci --prefix (Split-Path -LiteralPath $deployedLock) --omit=dev --ignore-scripts --no-audit --no-fund
        if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
    }

# Install Ansible Core in a dedicated Termux virtual environment.
[android]
ansible-setup:
    @bash scripts/ansible-setup.sh

# Build Tailscale (with androidbin) and configure sshd and tailscaled services in Termux.
[android]
tailscale-setup:
    @bash scripts/tailscale-setup.sh

# Set up OpenSSH Server for Tailscale from an elevated PowerShell.
[windows]
ssh-setup:
    @pwsh -NoProfile -File scripts/ssh-setup.ps1

# Set up the Mihomo login task from an elevated PowerShell after chezmoi apply.
[windows]
mihomo-setup:
    @pwsh -NoProfile -File scripts/mihomo-setup.ps1

# Set up the Mihomo service on macOS or Fedora Asahi after chezmoi apply.
[linux]
[macos]
mihomo-setup:
    @bash scripts/mihomo-setup.sh

# Configure system defaults and deploy Xray on vps.
[unix]
vps-setup:
    ansible-playbook -i servers/inventory.ini servers/playbook.yml --limit vps

# Allow inbound Xray traffic through the existing UFW policy on vps.
[unix]
vps-firewall:
    ansible-galaxy collection install -r servers/requirements.yml
    ansible-playbook -i servers/inventory.ini servers/playbook.yml --limit vps --tags firewall
