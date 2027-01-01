# Restore keys from Bitwarden

Only Mihomo needs the [age identity](../.chezmoi.toml.tmpl) at
`~/.config/chezmoi/key.txt`. Debian headless and WSL skip Mihomo. On Windows,
transfer the key separately or [exclude encrypted files](windows.md#apply-the-dotfiles).
The [Bitwarden recipe](../scripts/secrets.sh) runs on Unix.

## Local machine (Unix)

After `chezmoi init`, install just, `bw` (Bitwarden CLI), `jq` and Atuin.
Run `bw login` once if needed. The recipe reads these secure notes:

| Bitwarden secure note | Notes field | Optional item ID override |
|---|---|---|
| `chezmoi-age` | Contents of `~/.config/chezmoi/key.txt` | `BW_AGE_ITEM` |
| `atuin-key` | Output of `atuin key --base64` on the original machine | `BW_ATUIN_ITEM` |

Run `just secrets` from the checkout **before starting Atuin** so it doesn't
generate a new key. The recipe uses `BW_SESSION` or prompts to unlock the
vault. It leaves existing age identities alone and restores only the Atuin
key on Debian headless and WSL. `chezmoi apply` never calls `bw`.

## Remote VPS

Run `just secrets vps` locally to send only the Atuin key to `qw@vps` over SSH.
The remote account needs Atuin on PATH.

## If an Atuin key already exists

Both commands install a missing key and skip a matching one. If the keys differ:

- **Logged out:** Run the recipe interactively. It starts `atuin login` with
  the Bitwarden key. Enter your account credentials so Atuin can re-encrypt
  the local store. **Do not reset the server store.**
- **Logged in or status unclear:** The recipe stops without replacing the key.
  Check the account and `atuin status` before continuing.
