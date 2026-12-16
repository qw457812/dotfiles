-- Type-only fallbacks, never added to runtimepath. Harpoon uses the harpoon2 branch.
local pins = {
  ["akinsho/git-conflict.nvim"] = "a1badcd070d176172940eb55d9d59029dad1c5a6",
  ["aznhe21/actions-preview.nvim"] = "0ac9c2aa3cfc8c885321c0862b50b6b1c3392405",
  ["CopilotC-Nvim/CopilotChat.nvim"] = "2b7da97d655416462d4d5c38d0eb1f1eacc900a2",
  ["debugloop/telescope-undo.nvim"] = "928d0c2dc9606e01e2cc547196f48d2eaecf58e5",
  ["Exafunction/codeium.nvim"] = "821b570b526dbb05b57aa4ded578b709a704a38a",
  ["folke/edgy.nvim"] = "8bfd2808994a988c975694122f68624b8a219f5f",
  ["hat0uma/csvview.nvim"] = "f61cdcd2053f23df2620cc4f2c6b15bcd19725fa",
  ["hrsh7th/nvim-cmp"] = "fe29aba4117227a6df637bc41e4b4fb4e98864a0",
  ["ibhagwan/fzf-lua"] = "eabc3960f3b6748f4d799ab7d5774538b5150f4c",
  ["idelice/nvim-jls"] = "8f34e0ac9276503eec59c85fe3224ca74dc83473",
  ["johmsalas/text-case.nvim"] = "e898cfd46fa6cde0e83abb624a16e67d2ffc6457",
  ["kawre/leetcode.nvim"] = "4e8b3683940a8377379ce9398e7f329e3560b42c",
  ["kevinhwang91/nvim-ufo"] = "ab3eb124062422d276fae49e0dd63b3ad1062cfc",
  ["kevinhwang91/promise-async"] = "119e8961014c9bfaf1487bf3c2a393d254f337e2",
  ["L3MON4D3/LuaSnip"] = "8f449f085441b134cc7c14f7b4cb55b881f6871a",
  ["lewis6991/gitsigns.nvim"] = "af9d944f1975414b5642cc189fb80af65f04d547",
  ["lukas-reineke/indent-blankline.nvim"] = "241f445e6b6e71880a5c535d450e36d9e85c9f61",
  ["mikesmithgh/kitty-scrollback.nvim"] = "4994c85e0f291598d0748488653c83cb698fd281",
  ["milanglacier/minuet-ai.nvim"] = "cf9364bf6ad6168d21227d15ca2d6dd578895eec",
  ["nvchad/showkeys"] = "cb0a50296f11f1e585acffba8c253b9e8afc1f84",
  ["nvim-mini/mini.animate"] = "e9c962aaa2c51e856ba7efd553eeaab965e782ad",
  ["nvim-telescope/telescope.nvim"] = "1e1bab730218eaf97fce743be3f56e51075928ac",
  ["nvimtools/none-ls.nvim"] = "838f6f9df491bf0d3e5afc91866a052ed5d6e680",
  ["pajecawav/smart-splits-herdr"] = "bd93aba391c9db83eaf1f0445f090a2ff4e8b009",
  ["polirritmico/telescope-lazy-plugins.nvim"] = "b62c22fa46621c26e66ec454df40a2756fe02b73",
  ["rachartier/tiny-code-action.nvim"] = "91a9c32228e9a7761d241023d9ebb9d11d8fb10d",
  ["rachartier/tiny-glimmer.nvim"] = "b35d4f7b0eaedb75ff99fa694f4d1ea2ce8ce6c8",
  ["smart-splits-nvim/backend-kitty"] = "a17ad9730a5e63f05f698d0cd797a73ba0f41bb8",
  ["ThePrimeagen/harpoon"] = "87b1a3506211538f460786c23f98ec63ad9af4e5",
  ["vscode-neovim/vscode-neovim"] = "f8182fdc764e3631608f02ab67823d67bc5aa45f",
  ["y3owk1n/time-machine.nvim"] = "c5a013c31f62b70009cc07ec3240fbfe0be69327",
  ["zbirenbaum/copilot.lua"] = "e32af8b7a41e3fc8f57e6735d3a75973b32bbab1",
}

local function fetch(repo, revision, dest)
  vim.fn.mkdir(dest, "p")
  local tmp = assert(vim.uv.fs_mkdtemp(dest .. "/download-XXXXXX"))
  local function git(...)
    local result = vim.system({ "git", ... }, { cwd = tmp, env = { GIT_TERMINAL_PROMPT = "0" } }):wait()
    if result.code ~= 0 then
      error(result.stderr)
    end
  end

  local ok, err = pcall(function()
    local subdir = repo == "vscode-neovim/vscode-neovim" and "runtime/lua" or "lua"
    git("init", "-q")
    git("fetch", "-q", "--depth=1", "--no-tags", "https://github.com/" .. repo .. ".git", revision)
    git("checkout", "-q", revision, "--", subdir)
    -- Publish only a complete Lua tree, on the same filesystem.
    assert(vim.uv.fs_rename(tmp .. "/" .. subdir, dest .. "/lua"))
  end)
  vim.fn.delete(tmp, "rf")
  if not ok then
    error(("%s: %s"):format(repo, err))
  end
end

local paths = {} ---@type string[]
local cache = vim.fn.stdpath("cache") .. "/type-deps"
local repos = vim.tbl_keys(pins)
table.sort(repos)
for _, repo in ipairs(repos) do
  local revision = pins[repo]
  local dest = cache .. "/" .. revision .. "/" .. vim.fs.basename(repo)
  if arg[1] == "sync" and vim.fn.isdirectory(dest .. "/lua") == 0 then
    print("Fetching " .. repo)
    fetch(repo, revision, dest)
  end
  if vim.fn.isdirectory(dest .. "/lua") == 1 then
    table.insert(paths, dest)
  end
end
return paths
