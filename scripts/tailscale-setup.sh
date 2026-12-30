#!/usr/bin/env bash
set -euo pipefail

fail() {
    printf '%s\n' "$*" >&2
    exit 1
}

write_managed_file() {
    local path=$1 mode=$2 marker='# Managed by dotfiles scripts/tailscale-setup.sh'
    local content
    content=$(cat)
    if [[ -L $path || ( -e $path && ! -f $path ) ]]; then
        fail "Refusing to replace $path: expected a regular file."
    fi
    if [[ -f $path ]] && ! grep -qF "$marker" "$path"; then
        fail "Refusing to overwrite unmanaged file $path. Move it aside before running this task again."
    fi
    mkdir -p -- "$(dirname "$path")"
    local tmp
    tmp=$(mktemp "$path.XXXXXX")
    printf '%s\n' "$content" > "$tmp"
    chmod "$mode" "$tmp"
    mv -f -- "$tmp" "$path"
}

[[ -x ${PREFIX:-}/bin/pkg && $(uname -o 2>/dev/null) == Android ]] || fail 'This task only supports Termux.'

missing=()
for package in openssh termux-services golang git; do
    [[ $(dpkg-query -W -f='${db:Status-Status}' "$package" 2>/dev/null) == installed ]] || missing+=("$package")
done
(( ${#missing[@]} == 0 )) || fail "Install the missing dependencies: pkg install ${missing[*]}"

version="${TAILSCALE_VERSION:-v1.106.8}"
version_no_v="${version#v}"
bin_dir="$HOME/.local/bin"
state_file="$HOME/.local/state/tailscale/tailscaled.state"
mkdir -p -- "$bin_dir"

needs_build=1
if [[ -x $bin_dir/tailscale && -x $bin_dir/tailscaled ]]; then
    if "$bin_dir/tailscaled" --version 2>/dev/null | grep -qF "$version_no_v"; then
        needs_build=0
    fi
fi

if (( needs_build )); then
    work=$(mktemp -d)
    trap 'rm -rf -- "$work"' EXIT
    trap 'exit 1' HUP INT TERM

    printf 'Cloning tailscale %s...\n' "$version"
    git clone --depth 1 --branch "$version" https://github.com/tailscale/tailscale.git "$work/src"

    printf 'Building tailscale and tailscaled (android/arm64, androidbin enabled)...\n'
    ldflags="-s -w -X tailscale.com/version.longStamp=${version_no_v} -X tailscale.com/version.shortStamp=${version_no_v}"
    (
        cd "$work/src"
        build_tags=ts_omit_systray,ts_omit_ssh,ts_omit_taildrop
        # Omit systray/ssh (unsupported on android) and taildrop (panics onChangeProfile in v1.106.8 without SAF/FileOps).
        # Limit parallelism so Go stays within Termux's available memory.
        CGO_ENABLED=0 GOOS=android GOARCH=arm64 \
            go build -p 2 -tags="$build_tags" -trimpath -ldflags "$ldflags" -o "$work/tailscale" ./cmd/tailscale
        CGO_ENABLED=0 GOOS=android GOARCH=arm64 \
            go build -p 2 -tags="$build_tags" -trimpath -ldflags "$ldflags" -o "$work/tailscaled" ./cmd/tailscaled
        tailscaled_deps=$(CGO_ENABLED=0 GOOS=android GOARCH=arm64 go list -tags="$build_tags" -deps ./cmd/tailscaled)
        if ! grep -qxF 'tailscale.com/feature/androidbin' <<< "$tailscaled_deps"; then
            fail 'Expected tailscale.com/feature/androidbin to be compiled into tailscaled.'
        fi
    )
    install -m 755 "$work/tailscale" "$bin_dir/tailscale"
    install -m 755 "$work/tailscaled" "$bin_dir/tailscaled"
    rm -rf -- "$work"
    trap - EXIT HUP INT TERM
fi

"$bin_dir/tailscaled" --version

sshd_dropin="$PREFIX/etc/ssh/sshd_config.d/10-local.conf"
write_managed_file "$sshd_dropin" 600 <<'EOF'
# Managed by dotfiles scripts/tailscale-setup.sh
PubkeyAuthentication yes
PasswordAuthentication no
KbdInteractiveAuthentication no
EOF
sshd -t

service_dir="$PREFIX/var/service/tailscaled"
write_managed_file "$service_dir/run" 700 <<EOF
#!/data/data/com.termux/files/usr/bin/sh
# Managed by dotfiles scripts/tailscale-setup.sh
mkdir -p "\$HOME/.local/state/tailscale"
# Inbound only: CMFA's tsnet outbound already routes 100.64.0.0/10.
# Add --socks5-server=127.0.0.1:1055 if Termux apps need outbound via this node.
exec "$bin_dir/tailscaled" \\
    --tun=userspace-networking \\
    --port=41641 \\
    --state="$state_file" \\
    --socket="\${TMPDIR:-$PREFIX/tmp}/tailscaled.sock" 2>&1
EOF

write_managed_file "$service_dir/log/run" 700 <<'EOF'
#!/data/data/com.termux/files/usr/bin/sh
# Managed by dotfiles scripts/tailscale-setup.sh
pwd=${PWD%/*}
service=${pwd##*/}
mkdir -p "$LOGDIR/sv/$service"
exec svlogd -tt "$LOGDIR/sv/$service"
EOF

sv-enable sshd
# runsvdir polls $SVDIR periodically; wait for it to pick up a brand-new service dir.
for _ in $(seq 1 10); do
    [[ -p $service_dir/supervise/ok ]] && break
    sleep 1
done
sv-enable tailscaled
sv status sshd tailscaled || true

if [[ ! -s $HOME/.ssh/authorized_keys ]]; then
    printf '\nNext: add your client SSH public key(s) to %s\n' "$HOME/.ssh/authorized_keys"
fi
if [[ ! -f $state_file ]]; then
    printf '\nNext: log in to Tailscale:\n  %s/tailscale up --hostname=mi-11-ultra-termux --accept-dns=false\n' "$bin_dir"
fi
printf '\nReminder:\n'
printf '  - Re-import %s into CMFA so the Tailscale UDP DIRECT rules take effect.\n' "$HOME/.config/mihomo/config.yaml"
printf '  - Disable battery optimization for Termux and run termux-wake-lock if connections drop when idle.\n'
