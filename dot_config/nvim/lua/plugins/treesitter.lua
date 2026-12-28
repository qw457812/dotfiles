-- GCC can exhaust memory even with a single large parser on the 1 GiB VPS.
if vim.g.user_is_headless and not vim.env.CC and vim.fn.executable("clang") == 1 then
  vim.env.CC = "clang"
end

---@type LazySpec
return {
  {
    "neovim/nvim-lspconfig",
    opts = {
      servers = {
        ts_query_ls = {
          mason = not vim.g.user_is_termux and nil, -- run `cargo install ts_query_ls` on termux
        },
      },
    },
  },

  -- HACK: Steps to fix Neovim segfaults after nvim-treesitter upgrades:
  -- 1. Uninstall nvim-treesitter plugin via lazy.nvim UI
  -- 2. Exit Neovim
  -- 3. Run `rm -rf ~/.local/share/nvim/site/` (see: https://github.com/nvim-treesitter/nvim-treesitter/blob/1927c76aec829d40dcad24b6469cb639f1334096/lua/nvim-treesitter/config.lua#L10)
  -- 4. Open Neovim (lazy.nvim will reinstall nvim-treesitter and LazyVim will reinstall parsers)
  {
    "nvim-treesitter/nvim-treesitter",
    -- The first build can run before lazy.nvim evaluates opts.
    build = vim.g.user_is_headless and function()
      LazyVim.treesitter.build(function()
        require("nvim-treesitter").update(nil, { summary = true, max_jobs = 1 })
      end)
    end or nil,
    ---@type lazyvim.TSConfig|{}
    opts = {
      ensure_installed = {
        "awk",
        "groovy",
        "jq",
        "mermaid",
        "latex",
        "promql",
        "scss", -- vue
      },
    },
  },
  {
    "nvim-treesitter/nvim-treesitter",
    keys = {
      { "<leader>it", vim.cmd.TSInfo, desc = "Treesitter" },
    },
    ---@module "lazyvim"
    ---@param opts lazyvim.TSConfig
    opts = function(_, opts)
      if vim.g.user_is_headless then
        -- LazyVim and the TS commands share these entry points; max_jobs is per call, not a setup option.
        local installer = require("nvim-treesitter.install")
        for _, method in ipairs({ "install", "update" }) do
          local run = installer[method]
          installer[method] = function(languages, options)
            return run(languages, vim.tbl_extend("force", options or {}, { max_jobs = 1 }))
          end
        end
      end

      -- Setup highlight on our own in favor of chezmoi templates
      opts.highlight.enable = false
      local has_chezmoi_vim = LazyVim.has("chezmoi.vim")
      vim.api.nvim_create_autocmd("FileType", {
        callback = function(ev)
          if
            LazyVim.treesitter.have(ev.match, "highlights")
            and not (has_chezmoi_vim and ev.match:find("chezmoitmpl"))
          then
            pcall(vim.treesitter.start, ev.buf)
          end
        end,
      })

      vim.api.nvim_create_user_command("TSInfo", function()
        local TS = require("nvim-treesitter")

        -- `:=LazyVim.opts("nvim-treesitter").ensure_installed`
        local available, installed = TS.get_available(), TS.get_installed("parsers")
        local not_installed = vim.tbl_filter(function(p)
          return not vim.list_contains(installed, p)
        end, available)

        local function fmt(parsers)
          return #parsers == 0 and "" or "`" .. table.concat(parsers, "`, `") .. "`"
        end

        LazyVim.info(
          ("- Installed: %s\n- Not installed: %s"):format(fmt(installed), fmt(not_installed)),
          { title = ("Treesitter Installed (%d/%d)"):format(#installed, #available) }
        )
      end, { desc = "Show treesitter parsers info" })
    end,
  },

  {
    "OXY2DEV/helpview.nvim",
    ft = "help",
    dependencies = {
      "nvim-treesitter/nvim-treesitter",
      opts = { ensure_installed = { "vimdoc" } },
    },
    keys = {
      { "<leader>uH", "<cmd>Helpview Toggle<cr>", desc = "Helpview" },
    },
    ---@type helpview.config|{}
    opts = {
      preview = {
        icon_provider = "mini",
      },
    },
    config = function(_, opts)
      require("helpview").setup(opts)

      vim.api.nvim_create_autocmd("FileType", {
        group = vim.api.nvim_create_augroup("helpview_fix_lazy", { clear = true }),
        pattern = "help",
        once = true,
        callback = function()
          vim.cmd("Helpview attach")
        end,
      })
    end,
  },

  {
    "fei6409/log-highlight.nvim",
    event = "BufRead *.log",
    ft = "log",
    opts = {},
  },
}
