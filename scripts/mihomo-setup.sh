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
        if [[ ${ID:-} == fedora-asahi-remix ]]; then
            [[ -x /usr/bin/clash-meta ]] || fail "Install Clash Meta first: sudo dnf install clash-meta"

            sudo /usr/bin/clash-meta -t -f "$config" -d /var/lib/clash-meta
            link_config /etc/clash-meta/config.yaml sudo
            sudo systemctl enable --now clash-meta.service
        elif [[ ${ID:-} == omarchy && ${ID_LIKE:-} == arch ]]; then
            command -v mihomo >/dev/null || fail "Install Mihomo first: omarchy pkg aur add mihomo-bin"
            sudo mihomo -t -f "$config" -d /etc/mihomo
            link=/etc/mihomo/config.yaml
            if [[ -f $link && ! -L $link ]]; then
                [[ $(pacman -Qoq "$link" 2>/dev/null) == mihomo* ]] || fail "Refusing to replace unowned config: $link. Move it aside before running this task again."
                backup=$(sudo mktemp "$link.pkg.XXXXXX")
                sudo mv -f "$link" "$backup"
                printf 'Backed up the packaged config to %s\n' "$backup"
            fi
            link_config "$link" sudo
            sudo systemctl enable --now mihomo.service
        else
            fail "This task only supports macOS, Fedora Asahi, and Omarchy."
        fi
        ;;
    *) fail "This task only supports macOS, Fedora Asahi, and Omarchy." ;;
esac
