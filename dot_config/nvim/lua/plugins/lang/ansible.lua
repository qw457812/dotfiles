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
      local template_syntax = { json = "json.jinja", service = "systemd.jinja" }
      vim.api.nvim_create_autocmd("FileType", {
        group = vim.api.nvim_create_augroup("dot_jinja_syntax", { clear = true }),
        pattern = "jinja",
        callback = function(ev)
          local syntax = template_syntax[vim.fs.basename(ev.file):match("%.([^.]+)%.j2$")]
          if not syntax then
            return
          end
          vim.schedule(function()
            if vim.api.nvim_buf_is_valid(ev.buf) and vim.bo[ev.buf].filetype == "jinja" then
              vim.bo[ev.buf].syntax = syntax
            end
          end)
        end,
      })
    end,
  },
}
