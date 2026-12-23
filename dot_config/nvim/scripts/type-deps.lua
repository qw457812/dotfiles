-- Type-only fallbacks, never added to runtimepath. Harpoon uses the harpoon2 branch.
local pins = {
  ["akinsho/git-conflict.nvim"] = "a1badcd070d176172940eb55d9d59029dad1c5a6",
  ["aznhe21/actions-preview.nvim"] = "9f52a01c374318e91337697ebed51c6fae57f8a4",
  ["CopilotC-Nvim/CopilotChat.nvim"] = "1e06be97df058fa0bb4af54659c39918a4999c86",
  ["killitar/obscure.nvim"] = "5b35a4e1b1df49c3f66747355c75bee871c6a60f",
  ["navarasu/onedark.nvim"] = "fae34f7c635797f4bf62fb00e7d0516efa8abe37",
  ["scottmckendry/cyberdream.nvim"] = "66da16e2aea751831b52221f912019345bc8f9b2",
  ["Zeioth/neon.nvim"] = "50537d23b2ca3b482b95e572b86b26a699ab2ce4",
  ["debugloop/telescope-undo.nvim"] = "2971cc9f193ec09e0c5de3563f99cbea16b63f10",
  ["Exafunction/codeium.nvim"] = "ebed4f7cc8a18184d8332d421ca10bed5f7d59a1",
  ["folke/edgy.nvim"] = "7e8dedc39abebe40c289b8012cc89b11c69aa7a0",
  ["hat0uma/csvview.nvim"] = "f61cdcd2053f23df2620cc4f2c6b15bcd19725fa",
  ["hrsh7th/nvim-cmp"] = "b555203ce4bd7ff6192e759af3362f9d217e8c89",
  ["ibhagwan/fzf-lua"] = "ab9617d6f61075aec53d648416d61aa9c0b1f8cf",
  ["idelice/nvim-jls"] = "c4f5b3f989c26328c94185f10fa16ab7812b15c6",
  ["johmsalas/text-case.nvim"] = "e898cfd46fa6cde0e83abb624a16e67d2ffc6457",
  ["kawre/leetcode.nvim"] = "fdd3f91800b3983e27bc9fcfb99cfa7293d7f11a",
  ["kevinhwang91/nvim-ufo"] = "a026364df62e88037b26d37c9f14c17c006fd577",
  ["kevinhwang91/promise-async"] = "119e8961014c9bfaf1487bf3c2a393d254f337e2",
  ["L3MON4D3/LuaSnip"] = "ce0a05ab4e2839e1c48d072c5236cce846a387bc",
  ["lewis6991/gitsigns.nvim"] = "1ce96a464fdbc24208e24c117e2021794259005d",
  ["lukas-reineke/indent-blankline.nvim"] = "259357fa4097e232730341fa60988087d189193a",
  ["mikesmithgh/kitty-scrollback.nvim"] = "4994c85e0f291598d0748488653c83cb698fd281",
  ["milanglacier/minuet-ai.nvim"] = "094a23ed3b0c679b73181087d0ad8a3451411e09",
  ["nvchad/showkeys"] = "cb0a50296f11f1e585acffba8c253b9e8afc1f84",
  ["nvim-mini/mini.animate"] = "d14190ac3040116540889e2ebc25f488b195799e",
  ["nvim-telescope/telescope.nvim"] = "415af52339215926d705cccc08145f3782c4d132",
  ["nvimtools/none-ls.nvim"] = "cfa65d86e21eeb60544d5e823f6db43941322a53",
  ["pajecawav/smart-splits-herdr"] = "bd93aba391c9db83eaf1f0445f090a2ff4e8b009",
  ["polirritmico/telescope-lazy-plugins.nvim"] = "4ae88661a35c0b16aae5bf6ae31e094a9af5baab",
  ["rachartier/tiny-code-action.nvim"] = "8888f593c04c8acb29b04a71f6187ef6956be0cd",
  ["rachartier/tiny-glimmer.nvim"] = "1c5cde0516c989444089ad20dfb761d40cff4e32",
  ["smart-splits-nvim/backend-kitty"] = "3d2a42abbe7545b406757f8a303813e49dc0449a",
  ["ThePrimeagen/harpoon"] = "ed1f853847ffd04b2b61c314865665e1dadf22c7",
  ["vscode-neovim/vscode-neovim"] = "f8182fdc764e3631608f02ab67823d67bc5aa45f",
  ["y3owk1n/time-machine.nvim"] = "c5a013c31f62b70009cc07ec3240fbfe0be69327",
  ["zbirenbaum/copilot.lua"] = "f7732213e41995439171f35bdd2bf1c809f8e8e7",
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
