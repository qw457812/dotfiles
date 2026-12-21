#!/usr/bin/env bash
set -euo pipefail

if [[ $EUID == 0 ]]; then
    echo 'Run this task as your normal user, not with sudo.' >&2
    exit 1
fi

os=$(uname -s)
platform=
if [[ $os == Darwin ]]; then
    platform=macos
elif [[ $os == Linux && -x ${PREFIX:-}/bin/pkg && $(uname -o 2>/dev/null) == Android ]]; then
    platform=termux
elif [[ $os == Linux && -r /etc/os-release ]]; then
    # shellcheck source=/dev/null
    . /etc/os-release
    case ${ID:-} in
        arch|omarchy) platform=$ID ;;
        fedora-asahi-remix) platform=fedora ;;
    esac
fi
if [[ -z $platform ]]; then
    echo 'Supported platforms: macOS, Arch Linux, Omarchy, Fedora Asahi Remix, and Termux.' >&2
    exit 1
fi

install_missing_pacman() {
    local manifest=$1 package
    local -a lines missing=()
    shift
    mapfile -t lines < "$manifest"
    for package in "${lines[@]}"; do
        [[ -z $package || $package == \#* ]] && continue
        pacman -Qq -- "$package" >/dev/null 2>&1 || missing+=("$package")
    done
    if (( ${#missing[@]} )); then
        "$@" "${missing[@]}"
    fi
}

case ${1:-} in
    install)
        case $platform in
            macos) exec brew bundle install --no-upgrade --file=system-packages/manifests/macos/Brewfile ;;
            fedora) exec mise -C system-packages/manifests/fedora bootstrap packages apply --manager dnf ;;
            arch)
                install_missing_pacman system-packages/manifests/arch/packages.txt sudo pacman -S --needed --
                ;;
            omarchy)
                install_missing_pacman system-packages/manifests/omarchy/packages.txt omarchy pkg add
                install_missing_pacman system-packages/manifests/omarchy/aur.txt omarchy pkg aur add
                ;;
            termux)
                command -v dpkg-query >/dev/null || { echo 'Termux packages require APT.' >&2; exit 1; }
                mapfile -t lines < system-packages/manifests/termux/packages.txt
                declared=()
                missing=()
                for package in "${lines[@]}"; do
                    [[ -z $package || $package == \#* ]] && continue
                    declared+=("$package")
                    [[ $(dpkg-query -W -f='${db:Status-Status}' "$package" 2>/dev/null) == installed ]] && continue
                    if [[ $package == x11-repo || $package == glibc-repo ]]; then
                        pkg install --no-remove "$package"
                    else
                        missing+=("$package")
                    fi
                done
                if (( ${#missing[@]} )); then
                    pkg update
                    pkg install --no-remove "${missing[@]}"
                fi
                # With no package arguments, showauto would select every automatic package.
                if (( ${#declared[@]} )); then
                    automatic=$(apt-mark showauto -- "${declared[@]}")
                    xargs -r apt-mark manual -- <<< "$automatic"
                fi
                ;;
        esac
        ;;
    snapshot)
        dest=system-packages/snapshots/$platform
        mkdir -p "$dest"
        # Stage every export before replacing any of this platform's previous snapshot.
        stage=$(mktemp -d "$dest/.snapshot.XXXXXXXX")
        trap 'rm -rf -- "$stage"' EXIT
        case $platform in
            macos) brew bundle dump --file="$stage/Brewfile" ;;
            fedora)
                export LC_ALL=C
                {
                    printf 'name\tarch\treason\tfrom_repo\n'
                    dnf5 --cacheonly repoquery --userinstalled \
                        --qf $'%{name}\t%{arch}\t%{reason}\t%{from_repo}\n' | sort -u
                } > "$stage/packages.tsv"
                dnf5 --cacheonly repo list --enabled --json | jq -r 'map(.id) | sort[]' > "$stage/enabled-repos.txt"
                ;;
            arch|omarchy)
                export LC_ALL=C
                pacman -Qqe | sort -u > "$stage/explicit-packages.txt"
                if [[ $platform == omarchy ]]; then
                    # pacman -Qqem exits nonzero when no foreign packages are installed.
                    pacman -Qqen | sort -u | comm -23 "$stage/explicit-packages.txt" - > "$stage/foreign-packages.txt"
                fi
                ;;
            termux) apt-mark showmanual | LC_ALL=C sort -u > "$stage/manual-packages.txt" ;;
        esac
        mv -f "$stage"/* "$dest/"
        printf 'Snapshot written to %s\n' "$dest"
        ;;
    *) echo "Usage: $0 {install|snapshot}" >&2; exit 2 ;;
esac
