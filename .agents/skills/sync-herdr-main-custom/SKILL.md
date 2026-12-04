---
name: sync-herdr-main-custom
description: Sync Herdr’s main-custom layout with the released main layout, preserving local customizations.
disable-model-invocation: true
---

# Sync Herdr main-custom

1. **Pin the bases.** Use the requested Herdr App release, or the installed `herdr-app --version` if none is specified. Read `~/.config/herdr-app/AGENTS.md` (and `AGENTS.local.md` if present). Resolve the managed layout with `chezmoi source-path ~/.config/herdr-app/layouts/main-custom.json`; read it and take its `cloned_from.version` as the old base. Read the shipped `main` layout at both release tags (`defaults/layouts/main.json` in the Herdr App checkout). If the new release is installed, compare its `layouts/main.json` to that tag before using it as a base. If the old base cannot be verified, recover it from history or report the blocker rather than guessing the local delta.
2. **Rebase the local delta.** Compare old upstream → local and old upstream → new upstream. Start from new upstream and transplant local intent by node ID, not by old tree position. Read every affected local file and the upstream mods whose props, assets, or settings the new layout changes. Use the checks below to account for every local behavior. Ask before dropping a customization or changing another layout. Edit the chezmoi sources only; update `cloned_from` to the release actually used. Leave shipped files and `layouts/.state/` alone.
3. **Verify the result.** Review the diff against new upstream and confirm the applied targets match the sources. Run `herdr-app check <mod-folder>` for each modified mod. In a window running the target release, verify `herdr-app status` reports `main-custom`, the `pane-nav` float, and no errors. If the layout is not active, switch to it only with the user's go-ahead. Capture an app screenshot with `herdr-app shot` and verify wallpaper behind an ordinary terminal and its pane header. Test Ctrl+h/j/k/l for a plain split and for an app with passthrough; test another layout for the no-mod fallback. Report any checks you could not run. Leave changes uncommitted unless asked.

## Local behavior to preserve

- **Wallpaper:** Keep one root image and a translucent tint over it. The terminal, its ancestors, and the pane header must let that image through; `terminal_opacity` alone cannot remove an opaque layer. Check `pane_gaps` overrides too. Rebase the transparent `pane-glass` header on the new upstream header when it changes, retaining its new behavior without the opaque fill. Programs still control their own cell backgrounds.
- **Navigation:** Keep a rendered, zero-size `pane-nav` floating block and the `layout:main-custom` bindings in `keys.json`. Installing the mod alone does not load a copy when the layout changes. Keep the global `pane.go` fallback for layouts without `pane-nav`; it moves Herdr panes but does not do smart passthrough.
- **Paste menu:** Preserve the root `terminal_menu` hook for the local right-click paste menu.
