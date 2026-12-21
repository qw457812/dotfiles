-- nvim --headless --noplugin -u ~/.local/share/chezmoi/dot_config/nvim/scripts/minimal_init.lua -c "lua MiniTest.run()"
-- nvim --headless --noplugin -u ~/.config/nvim/scripts/minimal_init.lua -c "lua MiniTest.run()"
local init_path = vim.fn.fnamemodify(assert(debug.getinfo(1, "S")).source:sub(2), ":p")
local root = vim.fs.dirname(vim.fs.dirname(init_path))

vim.opt.runtimepath:append(root)
vim.opt.runtimepath:prepend(vim.fn.stdpath("data") .. "/lazy/mini.test")

_G.U = require("util")

require("mini.test").setup({
  collect = {
    find_files = function()
      return vim.fn.globpath(root .. "/tests", "**/test_*.lua", true, true)
    end,
  },
})

-- alternative:
-- - https://github.com/LazyVim/LazyVim/blob/8546f6232ecb1305a4ef9df281bad3512ba09da5/tests/minit.lua
-- - https://github.com/y3owk1n/undo-glow.nvim/commit/60dbbea
