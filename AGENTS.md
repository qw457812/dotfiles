## Chezmoi

- For a managed target, edit the source returned by `chezmoi source-path <target>`. If the source is encrypted (`*.age`), follow [.agents/skills/chezmoi-edit-encrypted/SKILL.md](.agents/skills/chezmoi-edit-encrypted/SKILL.md) instead. Get the user's confirmation before tracking an unmanaged target.
- For linked config, edit the backing file (e.g. `symlinks/pi/agent/settings.json`) to change content; edit `symlink_*` to change the destination. To convert a managed plain file to a symlink, follow the [conversion procedure](.agents/skills/chezmoi-symlink/SKILL.md).
- Pi's `write`/`edit` hook runs `chezmoi apply` for managed source edits and `chezmoi re-add` for managed target edits. After `bash` edits to managed sources, run `chezmoi apply <target>` for each affected target.
- Check `.chezmoiignore` for repo-only paths. For shared config, check its exclusions and the template branches for macOS, Android (Termux), Fedora Asahi Remix, Arch on WSL, Omarchy, and Windows.

## Change conventions

- Read each file in full before editing it. For broad changes, investigations, and audits, read all relevant files in full.
- Inline one-line helpers with a single call site. Preserve backward compatibility only when requested.
- For interactive TUI tests, follow the [tmux test procedure](.agents/skills/interactive-testing/SKILL.md).
- For commits, match the subsystem/component scope in the affected paths' history (e.g. `pi/prompt-editor`).

## Subsystem guidance

- **Pi extensions:** Consult `~/.local/share/nvim/lazy/pi` for extension APIs. After TypeScript changes under `private_dot_pi/private_agent/`, run `npm run check` and affected tests (`npm test -- <path>`) there.
- **Pi updates:** The lazy.nvim build hooks for Pi itself and its packages are in `dot_config/nvim/lua/plugins/ai.lua`. Omarchy updates Pi itself via `omarchy update`.
- **Omp extensions:** Consult `~/.local/share/nvim/lazy/oh-my-pi` for extension APIs. After any TypeScript change under `dot_omp/private_agent/`, run `bun run verify` in that directory.
- **Neovim:** Check inherited defaults in `~/.local/share/nvim/lazy/LazyVim` and plugin behavior in sibling checkouts. Match neighboring specs, reuse helpers in `dot_config/nvim/lua/util/`, and format Lua with StyLua. After Lua changes under `dot_config/nvim/`, run `just verify` there. If optional plugin types are missing, run `just type-deps` there to cache pinned sources without installing plugins. Keep host-specific locks and config in `symlinks/nvim/<host>/`.
- **Herdr:** Read `~/.config/herdr-app/AGENTS.md` before any Herdr-related task. To sync `main-custom` with a Herdr release, follow [sync-herdr-main-custom](.agents/skills/sync-herdr-main-custom/SKILL.md).
- **Rime:** Edit shared files in `private_Library/Rime/`; `dot_local/share/fcitx5/rime/` and `dot_config/trime/` include them. Keep frontend overrides in their platform directory. For upstream TigerCode reviews or syncs, follow the [sync procedure](.agents/skills/sync-rime-tigercode/SKILL.md).
