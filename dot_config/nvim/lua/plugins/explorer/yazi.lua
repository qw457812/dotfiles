local H = {}

---@param plugin LazyPlugin
function H.build_plugin(plugin)
  require("yazi.plugin").build_plugin(plugin)
end

--- HACK: Ignore yazi's startup `go://boot/...` URL, which is not a real directory.
---@param plugin LazyPlugin
function H.build_starship_plugin(plugin)
  local main = vim.fs.joinpath(plugin.dir, "main.lua")
  local lines = vim.fn.readfile(main)
  local text = table.concat(lines, "\n")
  if text:find("go://", 1, true) then
    H.build_plugin(plugin)
    return
  end
  local old = table.concat({
    "        local callback = function()",
    "            local cwd = cx.active.current.cwd",
    "            if st.cwd ~= cwd then",
    "                st.cwd = cwd",
    "",
  }, "\n")
  local new = old
    .. table.concat({
      '                if tostring(cwd):match("^go://") then',
      "                    return",
      "                end",
      "",
    }, "\n")
  local start = text:find(old, 1, true)
  if not start then
    error("failed to patch starship.yazi: callback not found")
  end
  text = text:sub(1, start - 1) .. new .. text:sub(start + #old)
  -- Keep lazy.nvim's checkout clean so its update check can run.
  local dir = vim.fs.joinpath(vim.fn.stdpath("data"), "yazi", plugin.name)
  vim.fn.mkdir(dir, "p")
  vim.fn.writefile(vim.split(text, "\n", { plain = true }), vim.fs.joinpath(dir, "main.lua"))
  require("yazi.plugin").build_plugin({ name = plugin.name, dir = dir })
end

---@type LazySpec
return {
  -- https://github.com/sxyazi/dotfiles/blob/79828c4b3f33a9b0286f2c8f5e60dcc052ace632/nvim/lua/plugins/ui.lua#L557
  -- https://github.com/mikavilpas/dotfiles/blob/4e99cc0c933abd614bd362e2555630b528ebb0fe/.config/nvim/lua/plugins/my-file-manager.lua
  {
    "mikavilpas/yazi.nvim",
    version = "*",
    dependencies = "folke/snacks.nvim",
    build = function(plugin)
      require("yazi.plugin").build_plugin(plugin, {
        sub_dir = "yazi-plugin/nvim.yazi",
        name = "nvim.yazi",
      })
    end,
    cmd = "Yazi",
    keys = {
      { "<leader><cr>", mode = { "n", "x" }, "<cmd>Yazi<cr>", desc = "Yazi (Buffer Dir)" },
    },
    init = function(plugin)
      local opts = LazyVim.opts("yazi.nvim")
      if opts.open_for_directories then
        U.explorer.load_on_directory(plugin.name)
      end
    end,
    opts = function()
      -- alternative: `opts.hooks.yazi_opened`
      vim.api.nvim_create_autocmd("TermOpen", {
        pattern = "term://*yazi*",
        callback = function(event)
          local buf = event.buf
          if vim.bo[buf].filetype ~= "yazi" then
            return
          end

          -- vim.keymap.set("t", "<esc>", "<esc>", { buffer = buf, nowait = true })
          vim.keymap.set("t", "<c-h>", "<c-h>", { buffer = buf, nowait = true })
          vim.keymap.set("t", "<c-j>", "<c-j>", { buffer = buf, nowait = true })
          vim.keymap.set("t", "<c-k>", "<c-k>", { buffer = buf, nowait = true })
          vim.keymap.set("t", "<c-l>", "<c-l>", { buffer = buf, nowait = true })
          -- Let nvim.yazi receive keys intercepted by global terminal mappings.
          vim.keymap.set("t", "<c-v>", "<c-v>", { buffer = buf, nowait = true })
          vim.keymap.set("t", "<c-space>", "<c-space>", { buffer = buf, nowait = true })
          -- after closing `show_help` by <bs>, yazi goes to normal mode
          vim.api.nvim_create_autocmd("BufEnter", {
            buffer = buf,
            callback = function()
              vim.cmd.startinsert()
            end,
          })
        end,
      })

      -- -- already done, see: https://github.com/mikavilpas/yazi.nvim/blob/d09f94e79fc0a28f7242ff94af17ca96d8a41878/lua/yazi/event_handling/yazi_event_handling.lua#L76
      -- vim.api.nvim_create_autocmd("User", {
      --   pattern = "YaziRenamedOrMoved",
      --   ---@module 'yazi'
      --   ---@param event {data: YaziNeovimEvent.YaziRenamedOrMovedData}
      --   callback = function(event)
      --     for from, to in pairs(event.data.changes) do
      --       Snacks.rename.on_rename_file(from, to)
      --     end
      --   end,
      -- })

      local picker = ({
        snacks = "snacks.picker",
        fzf = "fzf-lua",
        telescope = "telescope",
      })[(LazyVim.pick.picker or {}).name]

      ---@module "yazi"
      ---@type YaziConfig
      return {
        open_for_directories = vim.g.user_hijack_netrw == "yazi.nvim",
        future_features = {
          yazi_plugin_keymaps = {
            open_file_in_vertical_split = "<C-v>",
            open_file_in_horizontal_split = "<C-x>",
            grep_in_directory = "<c-g>",
            replace_in_directory = "<A-r>",
            cycle_open_buffers = "<c-space>",
            send_to_quickfix_list = "<c-q>",
          },
        },
        -- open_multiple_tabs = true,
        -- floating_window_scaling_factor = U.is_narrow() and 1 or { height = 0.9, width = 0.9 }, -- see `opts.hooks.before_opening_window`
        -- yazi_floating_window_border = U.is_narrow() and "none" or nil, -- see `opts.hooks.before_opening_window`
        keymaps = {
          open_file_in_vertical_split = false,
          open_file_in_horizontal_split = false,
          open_file_in_tab = false,
          grep_in_directory = "<c-g>",
          replace_in_directory = "<m-r>",
          -- do not map `<tab>` or `~`, otherwise they will not be available in `shell "$SHELL" --block`
          -- see: https://github.com/mikavilpas/yazi.nvim/pull/894
          cycle_open_buffers = "<c-space>",
          copy_relative_path_to_selected_files = "<M-y>", -- relative to nvim current file
          change_working_directory = false,
          open_and_pick_window = "<m-o>",
        },
        integrations = {
          grep_in_directory = picker,
          grep_in_selected_files = picker,
          -- -- for copy_relative_path_to_selected_files, relative to root instead of current file
          -- resolve_relative_path_implementation = function(args, get_relative_path)
          --   return get_relative_path({ selected_file = args.selected_file, source_dir = LazyVim.root() })
          -- end,
        },
        ---@diagnostic disable-next-line: missing-fields
        hooks = {
          -- fullscreen
          before_opening_window = function(win_opts)
            local bottom = (vim.o.cmdheight + (vim.o.laststatus == 3 and 1 or 0)) or 0
            local top = (vim.o.showtabline == 2 or (vim.o.showtabline == 1 and #vim.api.nvim_list_tabpages() > 1)) and 1
              or 0
            local border = 2 -- top + bottom of border (rounded)
            win_opts.row = top
            win_opts.col = 0
            win_opts.height = vim.o.lines - top - bottom - border
            win_opts.width = vim.o.columns
          end,
        },
      }
    end,
    -- use lazy.nvim instead of `ya pkg` as package manager
    specs = {
      {
        "yazi-rs/flavors",
        name = "yazi-flavors",
        lazy = true,
        build = function(plugin)
          require("yazi.plugin").build_flavor(plugin, { sub_dir = "catppuccin-frappe.yazi" })
        end,
        config = function() end,
      },
      {
        "yazi-rs/plugins",
        name = "yazi-plugins",
        lazy = true,
        build = function(plugin)
          local sub_dirs = {
            "smart-enter.yazi",
            "full-border.yazi",
            "chmod.yazi",
            "git.yazi",
            "vcs-files.yazi",
            "smart-filter.yazi",
            "mount.yazi",
            "zoom.yazi",
            "compress.yazi",
            "types.yazi",
            "rclone.yazi",
          }
          for _, sub_dir in ipairs(sub_dirs) do
            require("yazi.plugin").build_plugin(plugin, { sub_dir = sub_dir })
          end
        end,
        config = function() end,
        specs = {
          {
            "folke/lazydev.nvim",
            opts = function(_, opts)
              opts.library = opts.library or {}
              table.insert(opts.library, {
                path = "yazi-plugins/types.yazi",
                words = {
                  "yazi%-rs/", -- for ~/.config/yazi/init.lua
                  "ya%.emit", -- for ~/.config/yazi/plugins/folder-rules.yazi/main.lua
                  "ya%.sync",
                },
              })
            end,
          },
        },
      },
      {
        "Rolv-Apneseth/starship.yazi",
        lazy = true,
        build = H.build_starship_plugin,
        config = function() end,
      },
      { "qw457812/bookmarks.yazi", lazy = true, build = H.build_plugin, config = function() end },
    },
  },

  (LazyVim.pick.picker or {}).name == "snacks" and {
    "mikavilpas/yazi.nvim",
    ---@type YaziConfig
    opts = {
      integrations = {
        picker_add_copy_relative_path_action = "snacks.picker",
      },
    },
    specs = {
      {
        "folke/snacks.nvim",
        ---@type snacks.Config
        opts = {
          picker = {
            win = {
              input = {
                keys = {
                  yazi_copy_relative_path = {
                    "<M-y>",
                    function(self)
                      require("lazy").load({ plugins = { "yazi.nvim" } })
                      self:execute("yazi_copy_relative_path") -- relative to alternate-file, same behavior as copy_relative_path_to_selected_files
                      local paths = vim.fn.getreg(require("yazi").config.clipboard_register)
                      LazyVim.info(paths, { title = "Copied Path" })
                    end,
                    mode = { "n", "i" },
                    desc = "yazi_copy_relative_path",
                  },
                },
              },
            },
          },
        },
      },
    },
  } or nil,
}
