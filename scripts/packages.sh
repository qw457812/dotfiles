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
        arch|omarchy|debian) platform=$ID ;;
        fedora-asahi-remix) platform=fedora ;;
    esac
fi
if [[ -z $platform ]]; then
    echo 'Supported platforms: macOS, Arch Linux, Omarchy, Debian, Fedora Asahi Remix, and Termux.' >&2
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

configure_debian_repos() {
    local manifest=$1 dest=/etc/apt/sources.list.d/fish.sources
    if [[ ${VERSION_ID:-} == 13 ]] && ! cmp -s "$manifest/fish.sources" "$dest"; then
        sudo install -m 0644 "$manifest/fish.sources" "$dest"
    fi
    if [[ ! -f /etc/apt/sources.list.d/extrepo_mise.sources ]] && grep -qx mise "$manifest/packages.txt"; then
        if ! command -v extrepo >/dev/null; then
            sudo apt-get update --error-on=any
            sudo apt-get install -y --no-install-recommends --no-remove extrepo
        fi
        sudo extrepo enable mise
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
                aur_manifest=system-packages/manifests/omarchy/aur.txt
                # Omarchy uses --noconfirm, which declines removal of the conflicting stable package.
                if grep -Fxq neovim-nightly-bin "$aur_manifest" && [[ $(pacman -Qq neovim 2>/dev/null) == neovim ]]; then
                    yay -S --needed -- neovim-nightly-bin
                fi
                install_missing_pacman "$aur_manifest" omarchy pkg aur add
                ;;
            debian|termux)
                command -v dpkg-query >/dev/null || { echo 'This platform requires APT.' >&2; exit 1; }
                manifest=system-packages/manifests/$platform
                as_root=()
                if [[ $platform == debian ]]; then
                    as_root=(sudo)
                    configure_debian_repos "$manifest"
                fi
                mapfile -t lines < "$manifest/packages.txt"
                declared=()
                missing=()
                for package in "${lines[@]}"; do
                    [[ -z $package || $package == \#* ]] && continue
                    declared+=("$package")
                    [[ $(dpkg-query -W -f='${db:Status-Status}' "$package" 2>/dev/null) == installed ]] && continue
                    if [[ $platform == termux && ( $package == x11-repo || $package == glibc-repo ) ]]; then
                        pkg install --no-remove "$package"
                    else
                        missing+=("$package")
                    fi
                done
                if (( ${#missing[@]} )); then
                    if [[ $platform == debian ]]; then
                        sudo apt-get update --error-on=any
                        sudo apt-get install -y --no-install-recommends --no-remove -- "${missing[@]}"
                    else
                        pkg update
                        pkg install --no-remove "${missing[@]}"
                    fi
                fi
                # With no package arguments, showauto would select every automatic package.
                if (( ${#declared[@]} )); then
                    automatic=$(apt-mark showauto -- "${declared[@]}")
                    if [[ -n $automatic ]]; then
                        mapfile -t automatic_packages <<< "$automatic"
                        "${as_root[@]}" apt-mark manual -- "${automatic_packages[@]}"
                    fi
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
            debian|termux) apt-mark showmanual | LC_ALL=C sort -u > "$stage/manual-packages.txt" ;;
        esac
        mv -f "$stage"/* "$dest/"
        printf 'Snapshot written to %s\n' "$dest"
        ;;
    *) echo "Usage: $0 {install|snapshot}" >&2; exit 2 ;;
esac
