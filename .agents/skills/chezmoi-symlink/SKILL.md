---
name: chezmoi-symlink
description: Convert a chezmoi-managed plain config file into a symlink.
disable-model-invocation: true
---

# chezmoi-symlink

Move the content to a **backing file** under `symlinks/<app>/` and replace the source with a **pointer** (`symlink_*.tmpl`). Keep both in the same change. `.chezmoiignore` keeps backing files out of deployment; Git still tracks them.

1. **Check the source.** Given an absolute `target` path, confirm `chezmoi managed --path-style=absolute "$target"` lists that exact path and locate its source with `chezmoi source-path "$target"`. If the target is unmanaged, ask before tracking it. If the source already starts with `symlink_`, no conversion is needed. Otherwise proceed only with a Git-tracked, unencrypted, non-template regular file: a symlink points to raw source, not rendered or decrypted output. Check `chezmoi diff "$target"` for local edits and reconcile them before moving the source.

2. **Move the backing file.** Match the layout of existing files under `symlinks/<app>/`; otherwise mirror the path within the app (e.g. `dot_codex/rules/default.rules` → `symlinks/codex/rules/default.rules`). Check that the backing file can preserve any required file-level attributes; Git does not preserve private modes across checkouts. Check that both new paths are free and not Git-ignored. Record any staged changes to the affected paths. Create the backing file's parent and use `mv` to move the source without staging it. Set the mode as needed (e.g. `chmod 600` for a non-executable `private_` file).

3. **Write the pointer.** In the original source directory, name it `symlink_` plus the basename with only `dot_` retained, then `.tmpl` (e.g. `private_dot_config.toml` → `symlink_dot_config.toml.tmpl`). Leave directory prefixes unchanged.

   Use exactly one line with a trailing newline, rooted at `{{ .chezmoi.sourceDir }}` so the link works from any checkout location:

   ```text
   {{ .chezmoi.sourceDir }}/symlinks/<app>/<path>
   ```

   Verify `chezmoi target-path "$pointer"` prints the original target. Check `git status --short --untracked-files=all` for the old source deletion and both new files. The index must match its starting state unless staging was requested.

4. **Apply and verify.** Run `chezmoi apply "$target"`. Confirm `chezmoi dump "$target"` reports `"type": "symlink"` and a `linkname` equal to the absolute backing path. `readlink "$target"` must print the same path, and that file must exist.
