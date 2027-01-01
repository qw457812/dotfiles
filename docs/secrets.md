# Restore keys from Bitwarden

The [chezmoi config](../.chezmoi.toml.tmpl) names the age recipient and expects
the matching identity at `~/.config/chezmoi/key.txt`, outside the checkout.
Only the Mihomo config needs it. Debian headless and WSL skip Mihomo entirely.

On other hosts, including Windows, a missing key does **not** exclude Mihomo.
To [preview and apply](../README.md#preview-and-apply) without the key, select
individual targets or add `--exclude=encrypted` to both `chezmoi diff` and
`chezmoi apply`. On Windows, transfer the identity privately if needed; the
[restore recipe](../scripts/secrets.sh) is Unix-only.

## Local machine (Unix)

After `chezmoi init`, install just, `bw` (Bitwarden CLI), `jq` and Atuin.
Run `bw login` once if needed. The recipe reads these secure notes:

| Bitwarden secure note | Notes field | Optional item ID override |
|---|---|---|
| `chezmoi-age` | Contents of `~/.config/chezmoi/key.txt` | `BW_AGE_ITEM` |
| `atuin-key` | Output of `atuin key --base64` on the original machine | `BW_ATUIN_ITEM` |

Run `just secrets` from the checkout **before starting Atuin** or opening a
shell that initializes it. Otherwise Atuin can generate its own key. The
recipe uses an existing `BW_SESSION` or prompts to unlock the vault.
`chezmoi apply` never calls `bw`.

On Debian headless and WSL, `just secrets` restores only the Atuin key.
Elsewhere it also checks a new age identity against the encrypted Mihomo
config before installing it. It leaves an existing identity alone.

## Remote VPS

Run `just secrets vps` from the local checkout. It uses local `bw` and sends
only the Atuin key to `qw@vps` over SSH. The remote account needs Atuin on
its PATH.

## If an Atuin key already exists

Both commands install a missing key and skip a matching one. If the keys differ:

- **Logged out:** Run the recipe interactively. It starts `atuin login` with
  the Bitwarden key. Enter your account credentials so Atuin can re-encrypt
  the local store. **Do not reset the server store.**
- **Logged in or status unclear:** The recipe stops without replacing the key.
  Check the account and `atuin status` before continuing.
