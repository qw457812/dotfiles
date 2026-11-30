_default:
    @just --list

# Install Ansible Core in a dedicated Termux virtual environment.
ansible-setup:
    #!/usr/bin/env bash
    set -euo pipefail

    if [[ ! -x ${PREFIX:-}/bin/pkg || $(uname -o 2>/dev/null) != Android ]]; then
        printf '%s\n' 'This task only supports Termux.' >&2
        exit 1
    fi

    missing=()
    for package in python python-pip python-cryptography openssh; do
        if [[ $(dpkg-query -W -f='${db:Status-Status}' "$package" 2>/dev/null) != installed ]]; then
            missing+=("$package")
        fi
    done
    if (( ${#missing[@]} )); then
        printf 'Install the missing dependencies: pkg install %s\n' "${missing[*]}" >&2
        exit 1
    fi

    venv="$HOME/.venvs/ansible"
    if [[ -L $venv || ( -e $venv && ! -f $venv/pyvenv.cfg ) ]]; then
        printf 'Refusing to overwrite %s: expected a virtual environment.\n' "$venv" >&2
        exit 1
    fi

    bin_dir="$HOME/.local/bin"
    pending=()
    for cli in ansible ansible-playbook ansible-galaxy ansible-vault; do
        link="$bin_dir/$cli"
        if [[ -L $link && $(realpath -m -- "$link") == "$(realpath -m -- "$venv/bin/$cli")" ]]; then
            continue
        fi
        if [[ -e $link || -L $link ]]; then
            printf 'Refusing to replace %s. Move it aside and run this task again.\n' "$link" >&2
            exit 1
        fi
        pending+=("$cli")
    done

    "$PREFIX/bin/python" -m venv --system-site-packages "$venv"
    source_packages=pyyaml
    source_modules=(yaml)
    # MarkupSafe publishes an Android ARM64 wheel, but not one for 32-bit ARM.
    if [[ $(dpkg --print-architecture) == arm ]]; then
        source_packages+=,markupsafe
        source_modules+=(markupsafe)
    fi
    if ! command -v clang >/dev/null; then
        for module in "${source_modules[@]}"; do
            if ! "$venv/bin/python" -c 'from importlib import import_module; import sys; import_module(sys.argv[1])' "$module" 2>/dev/null; then
                printf 'A source build for %s requires a compiler: pkg install clang\n' "$module" >&2
                exit 1
            fi
        done
    fi
    requirement='ansible-core==2.22.0'
    "$venv/bin/python" -m pip install --only-binary=:all: --no-binary="$source_packages" "$requirement"
    # A matching system package can satisfy pip without creating venv entry points.
    if [[ ! -x $venv/bin/ansible ]] || ! "$venv/bin/python" -c '
    from importlib.metadata import distributions
    from sysconfig import get_path

    raise SystemExit(not any(distributions(name="ansible-core", path=[get_path("purelib")])))'; then
        "$venv/bin/python" -m pip install --only-binary=:all: --ignore-installed --no-deps "$requirement"
    fi
    "$venv/bin/ansible" --version

    smoke_dir=$(mktemp -d)
    trap 'rm -rf -- "$smoke_dir"' EXIT
    touch "$smoke_dir/ansible.cfg"
    ANSIBLE_CONFIG="$smoke_dir/ansible.cfg" ANSIBLE_HOME="$smoke_dir" \
        "$venv/bin/ansible" -i localhost, -c local localhost -m ansible.builtin.ping \
        -e "ansible_remote_tmp=$smoke_dir/remote" -e "ansible_python_interpreter=$venv/bin/python"

    mkdir -p -- "$bin_dir"
    for cli in "${pending[@]}"; do
        ln -sT -- "$venv/bin/$cli" "$bin_dir/$cli"
    done

# Set up the Mihomo service on macOS or Fedora Asahi after chezmoi apply.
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

# Provision vps2 over SSH.
vps2-setup:
    ansible-playbook -i servers/inventory.ini servers/xray.yml --limit vps2
