---
name: chezmoi-edit-encrypted
description: Edit a chezmoi-managed encrypted source file.
disable-model-invocation: true
---

# chezmoi-edit-encrypted

1. **Verify.** `chezmoi source-path <target>` must end in `.age`, with `encryption = "age"` in `~/.config/chezmoi/chezmoi.toml`. Otherwise stop; plain sources do not use this path.

2. **Decrypt to a temp file outside the repo.** `chezmoi decrypt <source> > /tmp/<name>.tmpl`. It returns the source text itself (template directives intact), unlike `chezmoi cat`, whose rendered output must never be written back.

3. **Edit the temp file non-interactively** (edit tool or script) instead of `chezmoi edit` / `edit-encrypted`, which open `$EDITOR` and block agents.

4. **Write the source.** `chezmoi encrypt --output <source> /tmp/<name>.tmpl`.

5. **Apply and clean up.** `chezmoi apply <target>`, then `rm /tmp/<name>.tmpl`.
