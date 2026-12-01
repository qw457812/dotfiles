if not LazyVim.has_extra("lang.ansible") then
  return {}
end

return {
  {
    "nvim-treesitter/nvim-treesitter",
    opts = { ensure_installed = { "twig" } },
  },
  {
    "nvim-treesitter/nvim-treesitter",
    opts = function()
      vim.filetype.add({ extension = { j2 = "jinja" } })
    end,
  },
}
