local M = {}

M.numbered = { claude = 1, pi = 9, omp = 5 }

local variants = {
  pi_tmp = { base = "pi", args = { "--no-context-files" } },
}

---@param tools table<string, sidekick.cli.Config|{}>
function M.setup(tools)
  local Config = require("sidekick.config")

  -- Sidekick only loads sk/cli/<name>.lua for the exact tool name, not its aliases.
  local function derive(name)
    local tool = vim.deepcopy(vim.tbl_deep_extend("force", Config.get_tool(name).config, tools[name] or {}))
    -- Claude's shell-function bypass must not become the executable checked for its aliases.
    if tool.cmd[1] == "command" then
      table.remove(tool.cmd, 1)
    end
    -- An alias must not claim an external process belonging to the base tool.
    tool.is_proc = nil
    return tool
  end

  for name, count in pairs(M.numbered) do
    local tool = derive(name)
    for i = 1, count do
      tools[name .. i] = vim.deepcopy(tool)
    end
  end
  for name, variant in pairs(variants) do
    local tool = derive(variant.base)
    vim.list_extend(tool.cmd, variant.args)
    tools[name] = tool
  end
end

return M
