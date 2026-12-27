-- Options are automatically loaded before lazy.nvim startup
-- Default options that are always set: https://github.com/LazyVim/LazyVim/blob/main/lua/lazyvim/config/options.lua
-- Add any additional options here

vim.g.maplocalleader = ","

local opt = vim.opt

opt.relativenumber = false
opt.spelllang:append("cjk") -- exclude East Asian characters from spell checking
opt.timeoutlen = vim.g.vscode and 1000 or 500 -- increase timeoutlen for mini.operators `cX` since which-key v3
-- opt.shell = vim.fn.executable("fish") == 1 and "fish" or opt.shell
opt.exrc = true -- .nvim.lua
opt.backup = true
opt.backupdir = vim.fn.stdpath("state") .. "/backup"
-- ignore builtin colorschemes for Snacks.picker.colorschemes(), see #969
-- alternative: vim.opt.wildignore:append(vim.api.nvim_get_runtime_file("colors/*.{vim,lua}", true))
opt.wildignore:append({ vim.env.VIMRUNTIME .. "/colors/*.vim", vim.env.VIMRUNTIME .. "/colors/*.lua" })
-- copied from: https://github.com/nvim-mini/mini.nvim/blob/af673d8523c5c2c5ff0a53b1e42a296ca358dcc7/lua/mini/basics.lua#L535
-- stylua: ignore
local win_borders_fillchars = {
  bold   = 'vert:┃,horiz:━,horizdown:┳,horizup:┻,verthoriz:╋,vertleft:┫,vertright:┣',
  dot    = 'vert:·,horiz:·,horizdown:·,horizup:·,verthoriz:·,vertleft:·,vertright:·',
  double = 'vert:║,horiz:═,horizdown:╦,horizup:╩,verthoriz:╬,vertleft:╣,vertright:╠',
  single = 'vert:│,horiz:─,horizdown:┬,horizup:┴,verthoriz:┼,vertleft:┤,vertright:├',
  solid  = 'vert: ,horiz: ,horizdown: ,horizup: ,verthoriz: ,vertleft: ,vertright: ',
}
opt.fillchars:append(win_borders_fillchars["bold"])

-- close buffers, windows, or exit vim with the same single keypress
vim.g.user_close_key = "<BS>" -- easy to reach for Glove80
vim.g.user_exit_key = "<Leader><BS>" -- would overwrite "go up one level" of which-key
vim.g.user_term_close_key = "<S-BS>"
vim.g.user_is_wezterm = not vim.g.neovide and vim.env.WEZTERM_UNIX_SOCKET ~= nil
vim.g.user_is_kitty = not vim.g.neovide and vim.env.KITTY_PID ~= nil
vim.g.user_is_ghostty = not vim.g.neovide and vim.env.GHOSTTY_RESOURCES_DIR ~= nil
vim.g.user_is_rex = not vim.g.neovide and vim.env.REX_BLOCK ~= nil
vim.g.user_is_herdr_app = not vim.g.neovide and vim.env.HC_TERMINAL_ID ~= nil
vim.g.user_is_tmux = not vim.g.neovide and vim.env.TMUX ~= nil
local has_chezmoi, chezmoi = pcall(require, "config.chezmoi")
vim.g.user_is_headless = has_chezmoi and chezmoi ~= nil and chezmoi.host == "debian"
vim.g.user_is_termux = vim.env.TERMUX_VERSION ~= nil
vim.g.user_is_macos = vim.fn.has("mac") == 1
vim.g.user_is_windows = jit.os:find("Windows") ~= nil
vim.g.user_is_asahi = jit.os == "Linux" and (vim.uv.os_uname() or {}).machine == "aarch64"
vim.g.user_is_omarchy = vim.fn.isdirectory("/usr/share/omarchy") == 1
if vim.g.user_is_omarchy and vim.loader.find("config.remote_clipboard")[1] then
  ---@diagnostic disable-next-line: unresolved-require
  require("config.remote_clipboard").setup()
elseif vim.g.user_is_asahi and vim.g.user_is_kitty and not vim.g.user_is_tmux and not vim.g.neovide then
  vim.g.clipboard = "osc52" -- to avoid nvim freezing
end
-- using karabiner for neovide
vim.g.user_distinguish_ctrl_i_tab = vim.g.user_is_kitty or vim.g.user_is_wezterm or vim.g.neovide
vim.g.user_transparent_background = vim.g.user_is_wezterm
  or vim.g.user_is_kitty
  or vim.g.user_is_ghostty
  or vim.g.user_is_herdr_app
-- TODO: Snacks.explorer
vim.g.user_explorer_width = math.max(35, math.min(50, math.floor(vim.o.columns * 0.25)))
-- holding layout like no-neck-pain.nvim
-- the `vim.g.user_explorer_auto_open` setting will be ignored if `vim.g.user_explorer_auto_close` is set to true
vim.g.user_explorer_auto_open = not (vim.g.user_is_rex or vim.g.user_is_herdr_app)
  and vim.o.columns - vim.g.user_explorer_width >= 120
vim.g.user_explorer_auto_close = U.is_narrow()
if vim.env.SHELL_COMMAND_EDITOR then
  -- set in fish_user_key_bindings.fish before calling `edit_command_buffer`
  vim.g.shell_command_editor = true
end
if vim.env.KITTY_SCROLLBACK_NVIM == "true" then
  vim.g.terminal_scrollback_pager = true
  -- Whether to disable pastebuf
  vim.g.user_kitty_scrollback_nvim_minimal = true
end
if lazyvim_docs then
  -- set in config.fish via `alias vimpager 'nvim - --cmd "lua vim.g.pager = true" -c "lua require(\'util.terminal\').colorize()"'`
  vim.g.pager = false
  -- set in config.fish via `set -x MANPAGER 'nvim --cmd "lua vim.g.manpager = true" +Man!'`
  vim.g.manpager = false
  -- set in kitty.conf via `scrollback_pager nvim --cmd "lua vim.g.terminal_scrollback_pager = true" -c "lua require('util.terminal').colorize()"`
  vim.g.terminal_scrollback_pager = false
end
-- TODO: https://github.com/A7Lavinraj/fyler.nvim
---@type "neo-tree.nvim"|"snacks.nvim"|"oil.nvim"|"mini.files"|"yazi.nvim"
vim.g.user_hijack_netrw = (
  vim.g.shell_command_editor
  or vim.g.pager
  or vim.g.manpager
  or vim.g.terminal_scrollback_pager
)
    and "snacks.nvim"
  or "oil.nvim"

-- https://github.com/monoira/.dotfiles/blob/bd69b59d228f4b23a3e190cbd3c67a79e6a396e2/nvim/.config/nvim/lua/config/options.lua#L36
-- https://github.com/ahmedkhalf/project.nvim/blob/8c6bad7d22eef1b71144b401c9f74ed01526a4fb/lua/project_nvim/config.lua#L17
-- https://github.com/yetone/avante.nvim/commit/f70c4b8
vim.g.root_spec = { { ".nvim.lua", ".lazy.lua" }, { ".git", ".svn" }, "lsp", { "lua" }, "cwd" }
vim.g.root_lsp_ignore = vim.list_extend(vim.g.root_lsp_ignore or {}, { "copilot_ls" })
vim.g.deprecation_warnings = true
vim.g.trouble_lualine = false
vim.g.lazyvim_blink_main = true
vim.g.ai_cmp = vim.loader.find("vim.lsp.inline_completion")[1] == nil -- for extras.ai.copilot-native
-- vim.g.lazyvim_python_lsp = not vim.g.user_is_termux and "basedpyright" or vim.g.lazyvim_python_lsp -- failed to install basedpyright on termux via mason
vim.g.lazyvim_lua_lsp = "emmylua_ls"
vim.g.lazyvim_python_lsp = "ty"
vim.g.lazyvim_ts_lsp = not vim.g.user_is_termux and "tsc" or vim.g.lazyvim_ts_lsp
-- vim.env.FZF_DEFAULT_OPTS = "" -- better coop with fzf-lua

vim.g.loaded_python3_provider = 0
vim.g.loaded_perl_provider = 0
vim.g.loaded_ruby_provider = 0
vim.g.loaded_node_provider = 0

if vim.env.SSH_CONNECTION and vim.g.user_is_macos then
  -- Share the remote macOS clipboard with Pi's pbpaste-based put.
  -- Related workflow: SSH from Termux tmux, then paste Neovim yanks with pi-vim's `p` in Sidekick's tmux backend.
  vim.opt.clipboard = "unnamedplus"
end

if vim.g.user_is_termux then
  opt.swapfile = false

  -- Keep unnamedplus sync without waiting indefinitely for Termux:API.
  -- Builtin Termux commands (Neovim v0.12.6):
  -- https://github.com/neovim/neovim/blob/779c36969e31080503be2dfccbcc3f999e289606/runtime/autoload/provider/clipboard.vim#L156-L162
  -- 3s timeout precedents: Termux uses it for clipboard-set; x-cmd uses it for get and set.
  -- https://github.com/termux/termux-tools/blob/f5865c30a6a32346217cbb3bcfc70080a9fb7c9e/scripts/termux-info.in#L161-L162
  -- https://github.com/x-cmd/x-cmd/blob/4529288ac227a66da44aac2fa90c5b52b5e368a4/mod/pb/lib/main#L34
  -- https://github.com/x-cmd/x-cmd/blob/4529288ac227a66da44aac2fa90c5b52b5e368a4/mod/pb/lib/main#L71
  -- Another Termux clipboard implementation uses 5s for copy:
  -- https://github.com/can1357/oh-my-pi/blob/74df786d4586e2882b107bc963764601b71bfe0b/packages/coding-agent/src/utils/clipboard.ts#L134
  if vim.fn.executable("timeout") == 1 and vim.fn.executable("termux-clipboard-set") == 1 then
    ---@return string[]|0
    local function paste()
      -- The default provider merges stderr into the pasted text (e.g. Termux:API's --el warning).
      local result = vim.system({ "timeout", "-k", "1s", "3s", "termux-clipboard-get" }):wait()
      if result.code ~= 0 then
        local stderr = vim.trim(result.stderr or "")
        vim.notify_once(
          "clipboard: termux-clipboard-get exited with code " .. result.code .. (stderr ~= "" and ": " .. stderr or ""),
          vim.log.levels.WARN
        )
        return 0
      end
      local stdout = result.stdout or ""
      if stdout == "" then
        return {}
      end
      local lines = vim.split(stdout, "\n", { plain = true })
      for i, line in ipairs(lines) do
        -- Match systemlist(): Neovim represents a NUL within a register line as a newline.
        lines[i] = line:gsub("%z", "\n")
      end
      return lines
    end

    vim.g.clipboard = {
      name = "termux-clipboard (bounded)",
      copy = {
        ["+"] = { "timeout", "-k", "1s", "3s", "termux-clipboard-set" },
        ["*"] = { "timeout", "-k", "1s", "3s", "termux-clipboard-set" },
      },
      paste = { ["+"] = paste, ["*"] = paste },
      -- Match the builtin default to preserve asynchronous copy and caching.
      -- https://github.com/neovim/neovim/blob/779c36969e31080503be2dfccbcc3f999e289606/runtime/autoload/provider/clipboard.vim#L177
      cache_enabled = 1,
    }
  end

  -- FIXME: PREFIX is not set in Pi just-bash sandbox (when `/skill:review-lazy-nvim-updates`)
  -- https://github.com/qw457812/dotfiles/blob/481cd77492094ee91199d0f21afb9c0dc53e12fb/.pi/skills/lazy-update-review/scripts/dump-plugin-state.lua
  -- https://github.com/qw457812/dotfiles/blob/04037799adf20f008d2971303f642e1cf6ad102c/private_dot_pi/private_agent/extensions/sandbox/just-bash-ops.ts
  if vim.env.PREFIX then
    -- https://github.com/nvim-lua/plenary.nvim/issues/536#issuecomment-1799807408
    -- https://github.com/nvim-lua/plenary.nvim/blob/f031bef84630f556c2fb81215826ea419d81f4e9/lua/plenary/curl.lua#L81
    vim.env.XDG_RUNTIME_DIR = vim.env.XDG_RUNTIME_DIR or vim.env.PREFIX .. "/tmp"
  end
end

if vim.g.user_is_windows then
  -- Mason's tree-sitter CLI is an MSVC build, so the cc crate it drives looks
  -- for cl.exe. Point only the msvc target at the MinGW gcc; gnu-target builds
  -- still resolve `cc` from PATH.
  vim.env.CC_x86_64_pc_windows_msvc = vim.env.CC_x86_64_pc_windows_msvc or "gcc"

  LazyVim.terminal.setup("pwsh")
  if vim.o.shell == "powershell" then
    -- Neovim cannot stat Microsoft Store's pwsh app execution alias, so LazyVim falls back to Windows PowerShell 5.1.
    local ok, pwsh = pcall(vim.uv.fs_readlink, vim.env.LOCALAPPDATA .. "\\Microsoft\\WindowsApps\\pwsh.exe")
    if ok and pwsh and vim.fn.executable(pwsh) == 1 then
      vim.o.shell = '"' .. pwsh .. '"'
    end
  end
end

if vim.g.neovide then
  vim.g.user_auto_root = true -- what's the point of using "/" as cwd?
  -- vim.g.user_auto_session = true
  vim.g.snacks_animate = false

  vim.g.neovide_hide_mouse_when_typing = true
  vim.g.neovide_input_macos_option_key_is_meta = "both"
  vim.g.neovide_scroll_animation_length = 0.150
  vim.g.neovide_cursor_animation_length = 0.04
  -- vim.g.neovide_cursor_vfx_mode = "railgun" -- railgun, torpedo, pixiedust
  vim.g.neovide_opacity = vim.g.user_transparent_background and 0.0 or vim.g.neovide_opacity
end

if vim.g.vscode then
  opt.laststatus = 0
end

U.on_very_very_lazy(function()
  -- after VeryLazy
  vim.g.user_very_very_lazy = true
end)

-- vim.g.user_ui2 = true
-- TODO: try https://github.com/rachartier/tiny-cmdline.nvim
if vim.g.user_ui2 then
  opt.cmdheight = 0
  require("vim._core.ui2").enable()
end
