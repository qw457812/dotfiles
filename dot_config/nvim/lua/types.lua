---@meta

---@class (partial) LazyVimGlobals
---@field statusline_winid integer
---@field neovide? boolean
---@field neovide_cursor_animate_command_line? boolean
---@field vscode? boolean
---@field db_ui_tmp_query_location? string
---@field user_ui2? boolean
---@field user_last_file? { buf: integer, path: string, root: string }
---@field pager? boolean
---@field manpager? boolean
---@field terminal_scrollback_pager? boolean
---@field shell_command_editor? boolean

---@class (partial) vim.var_accessor
---@field user_sidekick_indicator? { win: number }
---https://github.com/folke/sidekick.nvim/blob/83b6815c0ed738576f101aad31c79b885c892e0f/lua/sidekick/cli/terminal.lua#L375
---https://github.com/folke/sidekick.nvim/blob/83b6815c0ed738576f101aad31c79b885c892e0f/lua/sidekick/cli/terminal.lua#L154
---@field sidekick_cli? sidekick.cli.Tool
---https://github.com/folke/sidekick.nvim/blob/83b6815c0ed738576f101aad31c79b885c892e0f/lua/sidekick/cli/terminal.lua#L376
---@field sidekick_session_id? string
---https://github.com/folke/snacks.nvim/blob/8c501965beff9a741b29eea53c7f876b039bddea/lua/snacks/terminal.lua#L111
---@field snacks_terminal? { cmd?: string | string[], id: integer, cwd?: string, env?: table<string, string> }

-- Explicit global aliases for EmmyLua when using lazydev.
-- lazydev loads the plugin sources, but EmmyLua does not resolve these globals automatically.
-- Not needed with lua_ls + lazydev.
_G.Layers = require("layers")
_G.MiniFiles = require("mini.files")
_G.MiniPairs = require("mini.pairs")
_G.MiniSnippets = require("mini.snippets")
_G.MiniSurround = require("mini.surround")
_G.MiniTest = require("mini.test")
_G.MiniTrailspace = require("mini.trailspace")
