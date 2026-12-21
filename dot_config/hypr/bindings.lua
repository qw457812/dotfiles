-- Keep only your personal keybinding overrides here. Add new bindings with
-- o.bind or replace defaults with o.rebind.

-- See current bindings and descriptions:
--   omarchy menu keybindings --print

-- To disable every Omarchy default binding, set this in
-- ~/.config/hypr/hyprland.lua before require("default.hypr.omarchy"), then add
-- only the bindings you want below:
--   omarchy_default_bindings = false

-- To disable only the preinstalled app/webapp bindings, set this in the same
-- place in ~/.config/hypr/hyprland.lua:
--   omarchy_preinstalled_bindings = false

-- Add a new binding. xdg-terminal-exec opens the default terminal.
-- o.bind("SUPER + SHIFT + R", "SSH", "xdg-terminal-exec -e ssh your-server")

-- Change an existing binding. o.rebind takes the same arguments as o.bind.
-- This example replaces the default file manager with Flea.
-- o.rebind("SUPER + SHIFT + F", "File manager", { launch = "flea" })

-- Disable a default binding without replacing it.
-- hl.unbind("SUPER + SHIFT + B")

-- Logitech MX Keys examples:
-- o.bind("SUPER + H", nil, "voxtype record toggle")
-- o.bind("SUPER + PERIOD", nil, { panel = "omarchy.emojis" })

-- Kanata: right Alt + Space / J / K / L on the built-in keyboard.
o.bind("CTRL + SHIFT + ALT + B", "Bitwarden", { launch = "bitwarden", focus = "^bitwarden$" })
o.bind("CTRL + SHIFT + ALT + J", "Browser", "omarchy-launch-or-focus '^google-chrome$' -- omarchy-launch-browser")
o.bind("CTRL + SHIFT + ALT + K", "Herdr Desktop", { launch = "herdr-app", focus = "^herdr-app$" })
o.bind("CTRL + SHIFT + ALT + L", "Foot", { launch = "foot", focus = "^foot$" })
