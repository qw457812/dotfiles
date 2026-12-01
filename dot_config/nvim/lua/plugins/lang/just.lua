---@type LazySpec
return {
  {
    "nvim-treesitter/nvim-treesitter",
    opts = { ensure_installed = { "just" } },
  },

  {
    "neovim/nvim-lspconfig",
    opts = {
      servers = {
        just = {
          mason = not vim.g.user_is_termux and nil, -- run `cargo install --locked just-lsp` on termux
        },
      },
    },
  },
}
