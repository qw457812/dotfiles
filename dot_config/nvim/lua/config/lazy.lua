local lazypath = vim.fn.stdpath("data") .. "/lazy/lazy.nvim"
if not vim.uv.fs_stat(lazypath) then
  local lazyrepo = "https://github.com/folke/lazy.nvim.git"
  local out = vim.fn.system({ "git", "clone", "--filter=blob:none", "--branch=stable", lazyrepo, lazypath })
  if vim.v.shell_error ~= 0 then
    vim.api.nvim_echo({
      { "Failed to clone lazy.nvim:\n", "ErrorMsg" },
      { out, "WarningMsg" },
      { "\nPress any key to exit..." },
    }, true, {})
    vim.fn.getchar()
    os.exit(1)
  end
end
vim.opt.rtp:prepend(lazypath)

-- On a fresh install, lazy.nvim resolves specs once before LazyVim can load config.options.
local function lazyvim_ready()
  return _G.LazyVim ~= nil
end

require("lazy").setup({
  ---@type LazySpec
  spec = {
    -- add LazyVim and import its plugins
    { "LazyVim/LazyVim", import = "lazyvim.plugins" },
    -- import/override with your plugins
    { import = "plugins", enabled = lazyvim_ready },
    -- import plugins.lang, plugins.util, etc.
    (function()
      local specs = {}
      for name, type in vim.fs.dir(vim.fn.stdpath("config") .. "/lua/plugins") do
        if type == "directory" and name ~= "specs" and name ~= "extras" then
          table.insert(specs, { import = "plugins." .. name, enabled = lazyvim_ready })
        end
      end
      return specs
    end)(),
    -- Keep this last: enforce defaults.cond AND plugin.cond, not lazy's fallback.
    -- https://github.com/folke/lazy.nvim/blob/306a05526ada86a7b30af95c5cc81ffba93fef97/lua/lazy/core/meta.lua#L267-L270
    -- These overrides do not cover project-local or package specs added later.
    {
      name = "enforce-defaults-cond",
      import = function()
        local Config = require("lazy.core.config")
        local defaults_cond = Config.options.defaults.cond -- Used by plugins/{pager,remote,shell-command-editor}.lua and LazyVim's extras/vscode.lua
        if defaults_cond == nil then
          return {}
        end

        local overrides = {}
        for name, plugin in pairs(Config.spec.plugins) do
          ---@type boolean|(fun(plugin: LazyPlugin): boolean)|nil
          local orig_cond = plugin.cond
          if orig_cond ~= nil then
            table.insert(overrides, {
              name,
              name = name,
              optional = true,
              cond = function(p)
                if defaults_cond == false or (type(defaults_cond) == "function" and not defaults_cond(p)) then
                  return false
                end
                return not (orig_cond == false or (type(orig_cond) == "function" and not orig_cond(p)))
              end,
            })
          end
        end
        return overrides
      end,
    },
  },
  defaults = {
    -- By default, only LazyVim plugins will be lazy-loaded. Your custom plugins will load during startup.
    -- If you know what you're doing, you can set this to `true` to have all your custom plugins lazy-loaded by default.
    lazy = false,
    -- It's recommended to leave version=false for now, since a lot the plugin that support versioning,
    -- have outdated releases, which may break your Neovim install.
    version = false, -- always use the latest git commit
    -- version = "*", -- try installing the latest stable version for plugins that support semver
  },
  concurrency = (U.is_headless() or jit.os:find("Windows") or vim.env.TERMUX_VERSION or vim.env.GHOSTTY_RESOURCES_DIR)
      and (vim.uv.available_parallelism() * 2)
    or nil,
  git = {
    log = { "--since=7 days ago" }, -- show commits from the last x days
    -- building some plugins (like blink.cmp) can take a long time
    timeout = vim.env.TERMUX_VERSION and 600 or 300, -- kill processes that take more than x seconds
  },
  rocks = { hererocks = true },
  install = { colorscheme = { "tokyonight", "habamax" } },
  ui = {
    border = "rounded",
    size = U.is_narrow() and {
      width = 1,
      height = vim.o.lines - 4, -- see: U.snacks.win.fullscreen_height
    } or nil,
    wrap = false,
    icons = {
      keys = "󰥻 ",
    },
    custom_keys = {
      ["<leader><space>"] = {
        function(plugin)
          if (LazyVim.pick.picker or {}).name == "snacks" then
            local win = vim.api.nvim_get_current_win()
            Snacks.picker.files({
              cwd = plugin.dir,
              title = plugin.name,
              layout = {
                preset = vim.o.columns >= 120 and "based_borderless" or "based_borderless_narrow",
              },
              actions = {
                confirm = function(...)
                  vim.api.nvim_win_close(win, false)
                  Snacks.picker.actions.confirm(...)
                end,
              },
            })
          else
            vim.cmd.close()
            LazyVim.pick("files", { cwd = plugin.dir })()
          end
        end,
        desc = "Find Plugin File",
      },
      ["<leader>/"] = {
        function(plugin)
          if (LazyVim.pick.picker or {}).name == "snacks" then
            local win = vim.api.nvim_get_current_win()
            Snacks.picker.grep({
              cwd = plugin.dir,
              title = plugin.name,
              layout = {
                preset = vim.o.columns >= 120 and "based_borderless" or "based_borderless_narrow",
              },
              actions = {
                confirm = function(...)
                  vim.api.nvim_win_close(win, false)
                  Snacks.picker.actions.confirm(...)
                end,
              },
            })
          else
            vim.cmd.close()
            LazyVim.pick("live_grep", { cwd = plugin.dir })()
          end
        end,
        desc = "Search Plugin Code",
      },
      ["<leader><cr>"] = {
        function(plugin)
          require("yazi").yazi({ open_multiple_tabs = false }, plugin.dir)
        end,
        desc = "Yazi (Plugin Dir)",
      },
      ["<leader>fy"] = {
        function(plugin)
          local path = vim.fn.fnamemodify(plugin.dir, ":p:~")
          vim.fn.setreg(vim.v.register, path)
          LazyVim.info(path, { title = "Copied Plugin Path" })
        end,
        desc = "Yank Plugin Path",
      },
      ["<leader>ao"] = {
        function(plugin)
          vim.cmd.close()
          local orig_cwd = vim.fn.chdir(plugin.dir)
          U.ai.sidekick.cli.quick.show("omp" .. (vim.v.count == 0 and "" or vim.v.count))
          if orig_cwd ~= "" then
            vim.schedule(function()
              vim.fn.chdir(orig_cwd)
            end)
          end
        end,
        desc = "omp",
      },
      ["<leader>ai"] = {
        function(plugin)
          vim.cmd.close()
          local orig_cwd = vim.fn.chdir(plugin.dir)
          U.ai.sidekick.cli.quick.show("pi" .. (vim.v.count == 0 and "" or vim.v.count))
          if orig_cwd ~= "" then
            vim.schedule(function()
              vim.fn.chdir(orig_cwd)
            end)
          end
        end,
        desc = "Pi",
      },
      ["<leader>af"] = {
        function(plugin)
          vim.cmd.close()
          require("sidekick.cli").send({ msg = "@" .. U.path.home_to_tilde(plugin.dir), filter = { installed = true } })
        end,
        desc = "Plugin Dir (Sidekick)",
      },
      ["<localleader>r"] = {
        function(plugin)
          vim.cmd.close()
          require("sidekick.cli").send({
            msg = "/skill:review-lazy-nvim-updates " .. plugin.name,
            filter = { installed = true },
          })
        end,
        desc = "Review Plugin Updates (Sidekick)",
      },
      ["<localleader>c"] = {
        function(plugin)
          local commit = vim.api.nvim_get_current_line():match("%f[%w](" .. string.rep("[a-f0-9]", 7) .. ")%f[%W]")
          if commit then
            require("sidekick.cli").send({
              msg = plugin.url:gsub("%.git$", "") .. "/commit/" .. commit,
              filter = { installed = true },
              focus = false,
            })
          else
            LazyVim.warn("Not a commit", { title = "Sidekick" })
          end
        end,
        desc = "Send Plugin Commit (Sidekick)",
      },
      ["<leader>gg"] = {
        function(plugin)
          Snacks.lazygit({ cwd = plugin.dir })
        end,
        desc = "Lazygit (Plugin Dir)",
      },
      ["<leader>gl"] = {
        function(plugin)
          if (LazyVim.pick.picker or {}).name == "snacks" then
            Snacks.picker.git_log({ cwd = plugin.dir, title = ("Git Log (%s)"):format(plugin.name) })
          end
        end,
        desc = "Plugin Git Log",
      },
      ["<leader>gO"] = {
        function(plugin)
          U.open_in_browser(plugin.url:gsub("%.git$", ""))
        end,
        desc = "Plugin Git Browse (open)",
      },
      ["<leader>gY"] = {
        function(plugin)
          local url = plugin.url:gsub("%.git$", "")
          local commit = vim.api.nvim_get_current_line():match("%f[%w](" .. string.rep("[a-f0-9]", 7) .. ")%f[%W]")
          if commit then
            url = url .. "/commit/" .. commit
          end
          vim.fn.setreg(vim.v.register, url)
          LazyVim.info(url, { title = "Copied URL" })
        end,
        desc = "Plugin Git Browse (copy)",
      },
      ["<leader>gi"] = {
        function(plugin)
          local gh_repo = plugin.url:match("github%.com[:/](.+/.+)%.git") or plugin.url:match("github%.com[:/](.+/.+)$")
          if gh_repo and (LazyVim.pick.picker or {}).name == "snacks" then
            -- normalize mini.* and mini-git repos to mini.nvim
            gh_repo = gh_repo:match("^nvim%-mini/mini[%.%-]") and "nvim-mini/mini.nvim" or gh_repo
            local win = vim.api.nvim_get_current_win()
            Snacks.picker.gh_issue({
              repo = gh_repo,
              state = "all",
              layout = {
                preset = vim.o.columns >= 120 and "based_borderless" or "based_borderless_narrow",
              },
              actions = {
                confirm = function(picker)
                  vim.api.nvim_win_close(win, false)
                  picker:action("gh_open")
                end,
              },
            })
          end
        end,
        desc = "Plugin GitHub Issues",
      },
      ["<leader>gp"] = {
        function(plugin)
          local gh_repo = plugin.url:match("github%.com[:/](.+/.+)%.git") or plugin.url:match("github%.com[:/](.+/.+)$")
          if gh_repo and (LazyVim.pick.picker or {}).name == "snacks" then
            gh_repo = gh_repo:match("^nvim%-mini/mini[%.%-]") and "nvim-mini/mini.nvim" or gh_repo
            local win = vim.api.nvim_get_current_win()
            Snacks.picker.gh_pr({
              repo = gh_repo,
              state = "all",
              layout = {
                preset = vim.o.columns >= 120 and "based_borderless" or "based_borderless_narrow",
              },
              actions = {
                confirm = function(picker)
                  vim.api.nvim_win_close(win, false)
                  picker:action("gh_open")
                end,
              },
            })
          end
        end,
        desc = "Plugin GitHub Pull Requests",
      },
      ["gi"] = {
        function(plugin)
          local url = plugin.url:gsub("%.git$", "")
          local line = vim.api.nvim_get_current_line()
          local issue = line:match("#(%d+)")
          local commit = line:match("%f[%w](" .. string.rep("[a-f0-9]", 7) .. ")%f[%W]")
          if issue then
            url = url:gsub("(github%.com[:/]nvim%-mini/mini)[%.%-].+$", "%1.nvim")
            local gh_repo = url:match("github%.com[:/](.+/.+)$")
            if gh_repo then
              local float = require("lazy.util").float({
                file = string.format("gh://%s/issue/%d", gh_repo, issue), -- snacks gh, see: https://www.reddit.com/r/neovim/s/hVCpOdakDs
                title = string.format("  Issue #%d (%s)", issue, gh_repo),
                title_pos = "center",
              })
              vim.bo[float.buf].readonly = false
              vim.bo[float.buf].modifiable = true
              vim.keymap.set({ "n", "x" }, "d", "<C-d>", {
                buffer = float.buf,
                silent = true,
                desc = "Scroll Down",
                nowait = true,
              })
            else
              U.open_in_browser(url .. "/issues/" .. issue)
            end
          elseif commit then
            U.open_in_browser(url .. "/commit/" .. commit)
          end
        end,
        desc = "Open Issue / Commit",
      },
      ["gp"] = {
        function(plugin)
          local pr = vim.api.nvim_get_current_line():match("#(%d+)")
          if not pr then
            return
          end
          local url = plugin.url:gsub("%.git$", "")
          url = url:gsub("(github%.com[:/]nvim%-mini/mini)[%.%-].+$", "%1.nvim")
          local gh_repo = url:match("github%.com[:/](.+/.+)$")
          if gh_repo then
            local float = require("lazy.util").float({
              file = string.format("gh://%s/pr/%d", gh_repo, pr),
              title = string.format("  PR #%d (%s)", pr, gh_repo),
              title_pos = "center",
            })
            vim.bo[float.buf].readonly = false
            vim.bo[float.buf].modifiable = true
            vim.keymap.set({ "n", "x" }, "d", "<C-d>", {
              buffer = float.buf,
              silent = true,
              desc = "Scroll Down",
              nowait = true,
            })
          else
            U.open_in_browser(url .. "/pull/" .. pr)
          end
        end,
        desc = "Open Pull request",
      },
      ["gx"] = {
        function(plugin)
          U.open_in_browser(plugin.url:gsub("%.git$", ""))
        end,
        desc = "Plugin Repo",
      },
      ["<c-space>"] = {
        function(plugin)
          U.terminal(nil, { win = { position = "float" }, cwd = plugin.dir }, "<c-space>")
        end,
        desc = "Snacks Terminal (Plugin Dir)",
      },
      ["<localleader>d"] = {
        function(plugin)
          dd(plugin)
        end,
        desc = "Inspect Plugin (Snacks Debug)",
      },
    },
  },
  diff = { cmd = "terminal_git_ignore_space" }, -- terminal_git
  checker = {
    enabled = true, -- check for plugin updates periodically
    notify = false, -- notify on update
    -- concurrency = vim.env.TERMUX_VERSION and 1 or nil,
  }, -- automatically check for plugin updates
  performance = {
    rtp = {
      -- disable some rtp plugins
      disabled_plugins = {
        "gzip",
        -- "matchit",
        -- "matchparen",
        "netrwPlugin", -- using oil.nvim
        "dir", -- using oil.nvim
        "tarPlugin",
        "tohtml",
        "tutor",
        "zipPlugin",
        "zip",
      },
    },
  },
})

-- HACK: add `--ignore-all-space --ignore-blank-lines --ignore-cr-at-eol` to terminal_git
-- see: https://github.com/folke/lazy.nvim/blob/6ca90a21202808796418e46d3cebfbb5a44e54a2/lua/lazy/view/init.lua#L287
-- copied from: https://github.com/folke/lazy.nvim/blob/a32e307981519a25dd3f05a33a6b7eea709f0fdc/lua/lazy/view/diff.lua#L49-L61
---@type LazyDiffFun
require("lazy.view.diff").handlers.terminal_git_ignore_space = function(plugin, diff)
  local cmd = { "git" }
  local flags = { "--ignore-all-space", "--ignore-blank-lines", "--ignore-cr-at-eol" }
  if diff.commit then
    cmd[#cmd + 1] = "show"
    vim.list_extend(cmd, flags)
    cmd[#cmd + 1] = diff.commit
  else
    cmd[#cmd + 1] = "diff"
    vim.list_extend(cmd, flags)
    cmd[#cmd + 1] = diff.from
    cmd[#cmd + 1] = diff.to
  end
  local float = require("lazy.util").float_term(cmd, { cwd = plugin.dir, interactive = false, env = { PAGER = "cat" } })

  local win, buf = float.win, float.buf
  vim.wo[win].sidescrolloff = 0
  vim.wo[win].scrolloff = math.floor((vim.api.nvim_win_get_height(win) - 1) / 2)
  vim.api.nvim_create_autocmd("TermEnter", { buffer = buf, command = "stopinsert" })
  vim.api.nvim_create_autocmd("TermClose", {
    buffer = buf,
    callback = function()
      U.terminal.hide_process_exited(buf)
      vim.api.nvim_win_call(win, function()
        vim.cmd.normal({ "M", bang = true })
      end)
    end,
  })
end
