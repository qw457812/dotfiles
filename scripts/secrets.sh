#!/usr/bin/env bash
set -euo pipefail
umask 077

case $1 in
    local|vps) target=$1 ;;
    *) echo 'Usage: just secrets [local|vps]' >&2; exit 2 ;;
esac

unlock() {
    if [[ -z ${BW_SESSION:-} ]]; then
        BW_SESSION=$(bw unlock --raw)
        export BW_SESSION
    fi
}

if [[ $target == local ]]; then
    identity=$HOME/.config/chezmoi/key.txt
    skip_age=$(chezmoi execute-template '{{ or (includeTemplate "headless" .) (hasPrefix "wsl-" (includeTemplate "host" .)) }}')
    if [[ $skip_age == false && ! -e $identity && ! -L $identity ]]; then
        unlock
        mkdir -p "${identity%/*}"
        dir=$(mktemp -d "${identity%/*}/.bootstrap.XXXXXXXX")
        trap 'rm -rf "$dir"' EXIT
        bw get notes "${BW_AGE_ITEM:-chezmoi-age}" --raw > "$dir/key"
        # Check the identity against the encrypted target without writing its plaintext.
        jq -n --arg key "$dir/key" '{encryption:"age",age:{identity:$key}}' > "$dir/config.json"
        chezmoi -c "$dir/config.json" decrypt dot_config/mihomo/encrypted_private_config.yaml.tmpl.age >/dev/null
        mv -n "$dir/key" "$identity"
        [[ ! -e $dir/key ]] || exit 1
        rm -rf "$dir"
        trap - EXIT
        echo 'Installed chezmoi age identity.'
    fi
fi

# Atuin may still use its pre-migration data directory. Resolve it on the destination.
atuin_key() {
    set -eu
    umask 077
    info=$(atuin info)
    key=$(printf "%s\n" "$info" | sed -n "s/^key path: //p")
    case $key in /*) ;; *) echo "Cannot determine Atuin key path" >&2; exit 1 ;; esac

    mkdir -p "${key%/*}"
    if [[ $1 == vps && -f $key ]]; then
        tmp=$(mktemp /tmp/atuin-login.XXXXXXXXXX)
    else
        tmp=$(mktemp "$key.XXXXXXXX")
    fi
    trap 'rm -f "$tmp"' EXIT
    cat > "$tmp"
    expected=$(ATUIN_KEY_PATH="$tmp" atuin key --base64 2>/dev/null) || {
        echo "Invalid Atuin key; expected atuin key --base64" >&2
        exit 1
    }
    if [[ ! -e $key && ! -L $key ]]; then
        mv -n "$tmp" "$key"
        [[ ! -e $tmp ]] || exit 1
        echo installed
        return
    fi

    current=$(atuin key --base64)
    if [[ $current == "$expected" ]]; then
        echo match
        return
    fi

    # A network or authentication error must not be mistaken for a logged-out client.
    if status=$(LC_ALL=C NO_COLOR=1 atuin status 2>&1); then
        echo "Atuin is logged in with a different key. Check the account before migrating." >&2
        exit 1
    elif [[ $status != *"You are not logged in to a sync server"* ]]; then
        echo "Cannot confirm Atuin is logged out. Check atuin status." >&2
        exit 1
    fi
    if [[ $1 == vps ]]; then
        trap - EXIT
        echo "$tmp"
    else
        echo login
    fi
}

unlock
key_data=$(bw get notes "${BW_ATUIN_ITEM:-atuin-key}" --raw)
unset BW_SESSION
if [[ $target == vps ]]; then
    script=$(declare -f atuin_key)
    mode=check
    if [[ -t 0 ]]; then mode=vps; fi
    result=$(printf '%s' "$key_data" | ssh -T qw@vps "bash -c '${script//\'/\'\\\'\'}; atuin_key $mode'")
else
    result=$(printf '%s' "$key_data" | atuin_key local)
fi

case $result in
    installed) echo "Installed Atuin key."; exit 0 ;;
    match) echo "Atuin key matches Bitwarden."; exit 0 ;;
    login|/tmp/atuin-login.*) echo "Atuin key differs. Log in to migrate the local store with the Bitwarden key." ;;
    *) echo "Unexpected Atuin key check result." >&2; exit 1 ;;
esac

if [[ ! -t 0 ]]; then
    echo 'Run just secrets from an interactive terminal to log in.' >&2
    exit 1
fi
if [[ $target == local ]]; then
    ATUIN_ENCRYPTION_KEY=$key_data atuin login
else
    # Keep the key out of argv and the PTY. Remove the handoff file before prompting.
    [[ $result =~ ^/tmp/atuin-login\.[a-zA-Z0-9]{10}$ ]] || exit 1
    trap 'ssh -nT qw@vps "rm -f -- $result" || true' EXIT
    ssh -t qw@vps "bash -ec 'ATUIN_ENCRYPTION_KEY=\$(cat $result); rm -f $result; export ATUIN_ENCRYPTION_KEY; exec atuin login'"
    trap - EXIT
fi
