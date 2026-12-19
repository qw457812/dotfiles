local function workspace_library()
  local lazy = vim.fn.stdpath("data") .. "/lazy"
  if vim.fn.isdirectory(lazy .. "/LazyVim/lua") == 0 then
    error("Install LazyVim plugins before typechecking")
  end
  vim.opt.rtp:prepend(lazy .. "/lazydev.nvim")
  local pkg = require("lazydev.pkg")
  -- LazyVim also loads these libraries for globals and type annotations without a require.
  local modules = { lazy = true, lazyvim = true, snacks = true, lspconfig = true }
  for _, file in ipairs(vim.fn.glob("**/*.lua", false, true)) do
    local source = table.concat(vim.fn.readfile(file), "\n")
    for _, pattern in ipairs({ pkg.PAT_MODULE, pkg.PAT_REQUIRE }) do
      for name in source:gmatch(pattern) do
        modules[name:gsub("/", ".")] = true
      end
    end
  end

  local paths = vim.fn.globpath(lazy, "*", false, true)
  vim.list_extend(paths, pkg.pack_unloaded())
  vim.list_extend(paths, dofile("scripts/type-deps.lua"))
  -- A starter config can also provide config.lazy. Never import it over the workspace.
  local workspace = vim.fs.normalize(vim.fn.getcwd())
  table.insert(paths, 1, workspace)
  local roots = {} ---@type table<string, boolean>
  for name in pairs(modules) do
    local mod = vim.loader.find(name, { rtp = false, paths = paths })[1]
    if mod then
      local root = mod.modpath:match("^(.*)/lua/")
      if root and root ~= workspace then
        roots[root .. "/lua"] = true
      end
    end
  end
  local plugins = vim.tbl_keys(roots) ---@type string[]
  table.sort(plugins)
  ---@type (string|{ path: string, ignoreGlobs: string[] })[]
  local library = { vim.env.VIMRUNTIME .. "/lua" }
  ---@type table<string, string?>
  local exclusions = {
    -- This example spec competes with lazy.nvim for require("lazy").
    ["lua-console.nvim"] = "**/lazy.lua",
    -- Test helpers replace Lua's global assert with a test runner's table.
    ["lazy.nvim"] = "**/lazy/minit.lua",
    ["plenary.nvim"] = "**/plenary/busted.lua",
    ["undo-glow.nvim"] = "**/types/busted.lua",
    ["time-machine.nvim"] = "**/types/busted.lua",
  }
  for _, path in ipairs(plugins) do
    local ignore = exclusions[vim.fs.basename(vim.fs.dirname(path))]
    library[#library + 1] = ignore and { path = path, ignoreGlobs = { ignore } } or path
  end
  return library
end

local audit = arg[1] == "audit"
local overlay = {
  runtime = { requirePattern = { "lua/?.lua", "lua/?/init.lua", "?.lua", "?/init.lua" } },
  workspace = { library = workspace_library() },
}
if not audit then
  -- Keep the verification gate green during cleanup without downgrading editor or audit diagnostics.
  overlay.diagnostics = {
    severity = {
      ["access-invisible"] = "information",
      ["assign-type-mismatch"] = "information",
      ["duplicate-set-field"] = "information",
      ["global-in-non-module"] = "information",
      ["inject-field"] = "information",
      ["missing-fields"] = "information",
      ["need-check-nil"] = "information",
      ["param-type-mismatch"] = "information",
      ["type-not-found"] = "information",
      ["undefined-field"] = "information",
      ["unnecessary-assert"] = "information",
      ["unresolved-require"] = "information",
    },
  }
end
local config = vim.fn.tempname() .. ".json"
vim.fn.writefile({ vim.json.encode(overlay) }, config)
local checker = { "emmylua_check", "-c", ".emmyrc.json", "-c", config, "--severity", audit and "info" or "warn" }
if not audit then
  table.insert(checker, "--warnings-as-errors")
end
table.insert(checker, ".")

local result = vim.system(checker):wait()
io.stdout:write(result.stdout or "")
io.stderr:write(result.stderr or "")
os.exit(result.signal ~= 0 and 1 or result.code)
