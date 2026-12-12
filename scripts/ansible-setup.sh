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
