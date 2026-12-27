---
name: chezmoi-edit-encrypted
description: Edit a chezmoi-managed encrypted source file.
disable-model-invocation: true
---

# chezmoi-edit-encrypted

Confirm the target is managed, its source ends in `.age`, and chezmoi uses
age encryption. Work on the decrypted **source**, never the rendered output
of `chezmoi cat`. Preserve template directives and keep plaintext out of logs.

Set `target` to the absolute destination. Define `edit_source` as a
non-interactive edit of its file argument that fails if the expected text
is absent. Run the whole block in one Bash call so cleanup also runs on
failure. Use a private temp location outside the checkout (Termux sets
`TMPDIR`).

```bash
(
  set -eu
  umask 077
  src=$(chezmoi source-path "$target")
  case "$src" in *.age) ;; *) exit 1 ;; esac
  work=$(mktemp -d)
  trap 'rm -rf -- "$work"' EXIT
  trap 'exit 1' HUP INT TERM

  chezmoi decrypt "$src" > "$work/source.tmpl"
  edit_source "$work/source.tmpl"
  chezmoi encrypt --output "$work/new.age" "$work/source.tmpl"
  chezmoi decrypt "$work/new.age" > "$work/check"
  cmp -s "$work/source.tmpl" "$work/check"
  mv "$work/new.age" "$src"
  chezmoi apply --no-tty "$target"
)
```

Confirm the target is in sync with `chezmoi status "$target"`. If apply
fails, report the source change and failure without printing the plaintext.
