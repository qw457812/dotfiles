# Dotfiles

## Chezmoi

- Check `.chezmoiignore` for repo-only paths and host exclusions.
  `chezmoi target-path` also maps ignored files. For shared config, check
  template branches for macOS, Android (Termux), Fedora Asahi Remix, Arch on
  WSL, Omarchy, Debian headless, and Windows.
- Locate the source with `chezmoi source-path <target>`. Get the user's
  confirmation before tracking an unmanaged target.
  - `*.age`: follow the
    [encrypted edit procedure](.agents/skills/chezmoi-edit-encrypted/SKILL.md).
  - `symlink_*`: edit the backing file (e.g. `symlinks/pi/agent/settings.json`)
    for content and the link template for its destination.
  - Otherwise edit the source directly. To convert a plain file to a symlink,
    follow the [conversion procedure](.agents/skills/chezmoi-symlink/SKILL.md).
- Pi, Omp, Zaly, and agy file-edit hooks run `chezmoi apply` for managed
  sources and `chezmoi re-add` for managed targets. Hooks cover only the
  edited file. Check templates that include it separately.
- After shell edits (including formatters), run `chezmoi apply <target>` for
  each affected managed target on this host.

## Change conventions

- Read each file in full before editing it. For broad changes, investigations,
  and audits, read all relevant files in full.
- Stage or commit only on request. When asked to stage your changes, stage
  only your hunks. Match commit scopes to the affected paths' history
  (e.g. `pi/prompt-editor`).
- Inline one-line helpers with a single call site. Preserve backward
  compatibility only when requested.
- Use permalinks when citing upstream code in comments and docs.

## Verification

Run checks in the indicated source directory, not the deployed copy:

- **Pi TypeScript** (`private_dot_pi/private_agent/`): run `npm run check` and
  `npm test -- <path>` for the affected tests.
- **Omp TypeScript** (`dot_omp/private_agent/`): run `bun run verify`.
- **Neovim Lua** (`dot_config/nvim/`): format with StyLua, then run
  `just verify`. If optional plugin types are missing, run `just type-deps`
  to cache pinned sources without installing plugins, then retry.

For interactive TUI tests, follow the
[tmux test procedure](.agents/skills/interactive-testing/SKILL.md).

## Subsystem guidance

- **Pi extensions:** Consult `~/.local/share/nvim/lazy/pi` for extension APIs.
  Declare extension-only dependencies in `extensions/<name>/package.json`,
  update its lockfile, and keep tests in `extensions/<name>/tests/` so Vitest
  can resolve mocked dependencies.
- **Omp extensions:** Consult `~/.local/share/nvim/lazy/oh-my-pi` for
  extension APIs.
- **lazy.nvim updates:** For pending updates and post-update reviews, follow
  the [review workflow](.agents/skills/review-lazy-nvim-updates/SKILL.md).
  `dot_config/nvim/lua/plugins/ai.lua` defines build hooks for Pi, its
  packages, Omp, and Zaly. Omarchy updates Pi itself via `omarchy update`.
- **Neovim:** Check inherited defaults in `~/.local/share/nvim/lazy/LazyVim`
  and plugin behavior in sibling checkouts. Match neighboring specs, reuse
  helpers in `dot_config/nvim/lua/util/`, and keep host-specific locks and
  config in `symlinks/nvim/<host>/`.
- **System packages:** Edit declarations in `system-packages/manifests/`.
  `system-packages/snapshots/` contains generated inventories.
- **Herdr App:** Before working on the app or `herdr-core`, read
  `~/.config/herdr-app/AGENTS.md`. To sync `main-custom` with an app
  release, follow
  [sync-herdr-main-custom](.agents/skills/sync-herdr-main-custom/SKILL.md).
- **Rime:** Edit shared files in `private_Library/Rime/`. The templates in
  `dot_local/share/fcitx5/rime/`, `dot_config/trime/`, and
  `AppData/Roaming/Rime/` include them. Keep frontend overrides in their
  platform directory. For upstream TigerCode reviews or syncs, follow the
  [sync procedure](.agents/skills/sync-rime-tigercode/SKILL.md).
