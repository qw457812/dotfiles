[windows]
set shell := ["pwsh", "-NoProfile", "-Command"]

_default:
    @just --list

# Install the system packages declared for this machine.
packages:
    @bash system-packages/manage.sh install

# Record this machine's package inventory without installing anything.
packages-snapshot:
    @bash system-packages/manage.sh snapshot

# Install Ansible Core in a dedicated Termux virtual environment.
ansible-setup:
    #!/usr/bin/env bash
    set -euo pipefail

    fail() {
        printf '%s\n' "$1" >&2
        exit 1
    }

    [[ -x ${PREFIX:-}/bin/pkg && $(uname -o 2>/dev/null) == Android ]] || fail 'This task only supports Termux.'

    missing=()
    for package in python python-pip python-cryptography openssh; do
        [[ $(dpkg-query -W -f='${db:Status-Status}' "$package" 2>/dev/null) == installed ]] || missing+=("$package")
    done
    (( ${#missing[@]} == 0 )) || fail "Install the missing dependencies: pkg install ${missing[*]}"

    venv="$HOME/.venvs/ansible"
    if [[ -L $venv || ( -e $venv && ! -f $venv/pyvenv.cfg ) ]]; then
        fail "Refusing to overwrite $venv: expected a virtual environment."
    fi

    bin_dir="$HOME/.local/bin"
    # A link conflict must be reported before the install touches the venv.
    pending=()
    for cli in ansible ansible-playbook ansible-galaxy ansible-vault; do
        link="$bin_dir/$cli"
        if [[ -L $link && $(realpath -m -- "$link") == "$(realpath -m -- "$venv/bin/$cli")" ]]; then
            continue
        fi
        [[ ! -e $link && ! -L $link ]] || fail "Refusing to replace $link. Move it aside and run this task again."
        pending+=("$cli")
    done

    "$PREFIX/bin/python" -m venv --system-site-packages "$venv"
    python="$venv/bin/python"
    pip_formats=(--only-binary=:all:)
    allow_source_build() {
        local package=$1 module=$2
        if ! command -v clang >/dev/null && ! "$python" -c "import $module" 2>/dev/null; then
            fail "A source build for $module requires a compiler: pkg install clang"
        fi
        pip_formats+=("--no-binary=$package")
    }

    allow_source_build pyyaml yaml
    # MarkupSafe publishes an Android ARM64 wheel, but not one for 32-bit ARM.
    if [[ $(dpkg --print-architecture) == arm ]]; then
        allow_source_build markupsafe markupsafe
    fi
    requirement='ansible-core==2.22.0'
    "$python" -m pip install "${pip_formats[@]}" "$requirement"
    # A matching system package can satisfy pip without creating venv entry points.
    if [[ ! -x $venv/bin/ansible ]] || ! "$python" -c '
    from importlib.metadata import distributions
    from sysconfig import get_path

    local_core = distributions(name="ansible-core", path=[get_path("purelib")])
    raise SystemExit(not any(local_core))'; then
        "$python" -m pip install --only-binary=:all: --ignore-installed --no-deps "$requirement"
    fi
    "$venv/bin/ansible" --version

    smoke_dir=$(mktemp -d)
    trap 'rm -rf -- "$smoke_dir"' EXIT
    touch "$smoke_dir/ansible.cfg"
    ANSIBLE_CONFIG="$smoke_dir/ansible.cfg" ANSIBLE_HOME="$smoke_dir" \
        "$venv/bin/ansible" -i localhost, -c local localhost -m ansible.builtin.ping \
        -e "ansible_remote_tmp=$smoke_dir/remote" -e "ansible_python_interpreter=$python"

    mkdir -p -- "$bin_dir"
    for cli in "${pending[@]}"; do
        ln -sT -- "$venv/bin/$cli" "$bin_dir/$cli"
    done

# Set up the Mihomo login task from an elevated PowerShell after chezmoi apply.
[script("pwsh", "-NoProfile", "-File")]
[windows]
mihomo-setup:
    $ErrorActionPreference = 'Stop'
    $identity = [Security.Principal.WindowsIdentity]::GetCurrent()
    $principal = [Security.Principal.WindowsPrincipal]::new($identity)
    if (-not $principal.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)) {
        throw 'Run just mihomo-setup from PowerShell as Administrator.'
    }

    $dataDir = Join-Path $HOME '.config\mihomo'
    $config = Join-Path $dataDir 'config.yaml'
    if (-not (Test-Path -LiteralPath $config -PathType Leaf)) {
        throw "Missing config: $config. Run chezmoi apply first."
    }
    $executables = 'mihomo.exe', 'mihomo-windows-amd64.exe', 'mihomo-windows-arm64.exe', 'mihomo-windows-386.exe'
    $mihomo = Get-Command $executables -CommandType Application -ErrorAction SilentlyContinue | Select-Object -First 1
    if (-not $mihomo) {
        throw 'Install Mihomo and make its executable available on PATH before running this task.'
    }
    & $mihomo.Source -t -d $dataDir
    if ($LASTEXITCODE -ne 0) {
        throw "Mihomo config validation failed (exit $LASTEXITCODE)."
    }

    $conhost = Join-Path ([Environment]::SystemDirectory) 'conhost.exe'
    $action = New-ScheduledTaskAction -Execute $conhost -Argument ('--headless "{0}" -d "{1}"' -f $mihomo.Source, $dataDir)
    $trigger = New-ScheduledTaskTrigger -AtLogOn -User $identity.Name
    $taskUser = New-ScheduledTaskPrincipal -UserId $identity.Name -LogonType Interactive -RunLevel Highest
    $settings = New-ScheduledTaskSettingsSet -ExecutionTimeLimit ([TimeSpan]::Zero) `
        -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries
    if ((Get-ScheduledTask -TaskName 'Mihomo' -ErrorAction SilentlyContinue).State -eq 'Running') {
        Stop-ScheduledTask -TaskName 'Mihomo'
    }
    Register-ScheduledTask -TaskName 'Mihomo' -Action $action -Trigger $trigger -Principal $taskUser -Settings $settings -Force | Out-Null
    Start-ScheduledTask -TaskName 'Mihomo'

# Set up the Mihomo service on macOS or Fedora Asahi after chezmoi apply.
[unix]
mihomo-setup:
    #!/usr/bin/env bash
    set -euo pipefail

    fail() {
        printf '%s\n' "$*" >&2
        exit 1
    }

    link_config() {
        local link=$1
        shift
        if [[ -L $link && $(readlink "$link") == "$config" ]]; then
            return
        fi
        if [[ -e $link || -L $link ]]; then
            fail "Refusing to replace $link. Move it aside before running this task again."
        fi
        "$@" ln -s "$config" "$link"
    }

    [[ $EUID != 0 ]] || fail "Run this task as your normal user, not with sudo."
    config="$HOME/.config/mihomo/config.yaml"
    [[ -f $config && -r $config ]] || fail "Missing or unreadable config: $config. Run chezmoi apply first."

    case $(uname -s) in
        Darwin)
            command -v brew >/dev/null || fail "Install Homebrew first."
            prefix=$(brew --prefix)
            mihomo="$prefix/opt/mihomo/bin/mihomo"
            [[ -x $mihomo ]] || fail "Install Mihomo first: brew install mihomo"
            data_dir="$prefix/etc/mihomo"
            [[ ! -L $data_dir ]] || fail "Expected a real directory, not a symlink: $data_dir"
            mkdir -p "$data_dir"
            "$mihomo" -t -f "$config" -d "$data_dir"

            link="$data_dir/config.yaml"
            action=start
            if [[ -f $link && ! -L $link ]] && cmp -s "$link" <(printf '%s\n' '# Document: https://wiki.metacubex.one/config/' 'mixed-port: 7890'); then
                backup=$(mktemp "$link.homebrew.XXXXXX")
                mv -f "$link" "$backup"
                printf 'Backed up the Homebrew default config to %s\n' "$backup"
                # A running service may still be using the placeholder.
                action=restart
            fi
            link_config "$link"
            brew services "$action" mihomo
            ;;
        Linux)
            . /etc/os-release
            [[ ${ID:-} == fedora-asahi-remix ]] || fail "This task only supports macOS and Fedora Asahi."
            [[ -x /usr/bin/clash-meta ]] || fail "Install Clash Meta first: sudo dnf install clash-meta"

            sudo /usr/bin/clash-meta -t -f "$config" -d /var/lib/clash-meta
            link_config /etc/clash-meta/config.yaml sudo
            sudo systemctl enable --now clash-meta.service
            ;;
        *) fail "This task only supports macOS and Fedora Asahi." ;;
    esac

# Configure system defaults and deploy Xray on vps.
vps-setup:
    ansible-playbook -i servers/inventory.ini servers/playbook.yml --limit vps

# Allow inbound Xray traffic through the existing UFW policy on vps.
vps-firewall:
    ansible-galaxy collection install -r servers/requirements.yml
    ansible-playbook -i servers/inventory.ini servers/playbook.yml --limit vps --tags firewall
