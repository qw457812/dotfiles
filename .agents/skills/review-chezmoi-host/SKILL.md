---
name: review-chezmoi-host
description: Preview what these dotfiles would change on a given host.
disable-model-invocation: true
---

# Review a chezmoi host

Review only. Scope the report to the requested host and paths, or the current
host and checkout by default. Do not apply, track files, run setup scripts,
install packages or change the host to simulate another one.

## 1. Identify the host

From the repo root, compare `chezmoi source-path` with this checkout. Resolve
the host using [the selector](../../../.chezmoitemplates/host) and the
[host notes](../../../README.md). Distinguish native Windows from WSL and
Omarchy from other Arch installs.

Use live checks only on the matching host and checkout. Otherwise trace the
branches statically. For a simulated render, override the selector inputs
with `--override-data` (e.g. `'{"chezmoi":{"os":"windows"}}'`). Include the
distribution id and kernel release for Linux. Filesystem checks and external
commands still see the real host.

## 2. Trace the affected targets

- Follow [ignore rules](../../../.chezmoiignore), including negations, and
  template includes. Check all consumers of a shared source even if the source
  itself is excluded. Resolve symlinks to their backing files and check for
  missing host profiles.
- Inspect related [scripts](../../../.chezmoiscripts/), their triggers and
  side effects outside the target tree. Check for removals, exact directories,
  and conflicts with host defaults or user data. Inspect template commands
  before rendering: even a preview can invoke them.
- Check that the tool versions installed or available on the target host
  support the syntax and flags used. Parsers can reject an entire file
  because of an unused recipe (e.g. a newer attribute in the [justfile](../../../justfile)).
- Trace first setup separately from updates. At each step, check that
  required files exist and commands resolve on that shell's `PATH`.
  Follow indirect installs and updates through shell startup and plugin
  build hooks. For example, lazy.nvim runs `build` when installing or
  updating a Neovim plugin even if `lazy = true`.
- On the host, confirm each exact path in
  `chezmoi managed --path-style=absolute <target>` and check its owner with
  `chezmoi source-path <target>`. Use `chezmoi unmanaged <directory>` for
  existing directories. An ignored source is not a deletion.
- Run `chezmoi status --no-tty --refresh-externals=never <target>...` for the
  scope, including relevant scripts. The first column shows local drift; the
  second predicts apply actions. Inspect scoped diffs only for non-sensitive
  files. Report missing keys or failed renders as unchecked, not unchanged.

## 3. Report before any apply

Group targets by create, modify, delete, script run, unchanged or unmanaged.
List host exclusions separately. Distinguish effects of `chezmoi apply` from
those triggered by first launch or later updates.
Identify overwrites and broken links by path, including the source or rule
responsible. Separate observed host results from predictions and list any
blockers. A scoped preview says nothing about a full apply.
