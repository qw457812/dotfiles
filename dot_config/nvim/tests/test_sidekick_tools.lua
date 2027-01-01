---@diagnostic disable: global-in-non-module
local eq = MiniTest.expect.equality
local child = MiniTest.new_child_neovim()
local root = vim.fn.fnamemodify(assert(debug.getinfo(1, "S")).source:sub(2), ":p:h:h")

local function setup(dir, flags)
  vim.opt.rtp:prepend(dir)
  vim.opt.rtp:prepend(vim.fn.stdpath("data") .. "/lazy/sidekick.nvim")
  _G.U = require("util")
  vim.g.user_explorer_width = 30
  vim.g.user_is_rex = flags.rex
  vim.env.PI_PROGRAM_STATUS = flags.pi_status
  vim.api.nvim_ui_send = function() end
  vim.fn.executable = function(bin)
    return bin == flags.missing and 0 or 1
  end
  local opts = {
    cli = {
      mux = { enabled = true, backend = "tmux" },
      tools = {
        pi = { env = { __AI_AGENT = "pi" }, keys = { prompt = false } },
        omp = { cmd = { "omp" }, env = { __AI_AGENT = "omp" } },
        claude = { cmd = { "command", "claude", "--teammate-mode", "in-process" } },
      },
    },
  }
  package.loaded.sidekick = {
    setup = function(config)
      _G.tools = config.cli.tools
    end,
  }
  for _, spec in ipairs(dofile(dir .. "/lua/plugins/ai.lua")) do
    if spec[1] == "folke/sidekick.nvim" and type(spec.config) == "function" then
      spec.config(nil, opts)
      return
    end
  end
  error("Sidekick config not found")
end

local T = MiniTest.new_set({ hooks = {
  pre_case = function()
    child.start()
  end,
  post_case = child.stop,
} })

T["numbered tools inherit upstream and local options without renaming commands or sharing state"] = function()
  child.lua_func(setup, root, {})
  eq(child.lua_get("tools.claude1.cmd"), { "claude", "--teammate-mode", "in-process" })
  eq(child.lua_get("type(tools.claude1.format)"), "function")
  eq(child.lua_get("tools.pi9.cmd"), { "pi" })
  eq(child.lua_get("tools.pi_tmp.cmd"), { "pi", "--no-context-files" })
  eq(child.lua_get("tools.omp5.cmd"), { "omp" })
  eq(child.lua_get("tools.omp2.env"), { __AI_AGENT = "omp" })
  child.lua([[tools.pi1.env.__AI_AGENT = 'other'; tools.pi1.keys.prompt = true]])
  eq(child.lua_get("tools.pi.env.__AI_AGENT"), "pi")
  eq(child.lua_get("tools.pi9.keys.prompt"), false)
  eq(child.lua_get("tools.pi_tmp.env.__AI_AGENT"), "pi")
end

T["OSC 7501 wraps each family once and preserves variant arguments"] = function()
  child.lua_func(setup, root, { rex = true })
  local launcher = vim.fn.expand("~/.local/bin/pi-sidekick")
  eq(child.lua_get("tools.pi3.cmd"), { launcher })
  eq(child.lua_get("tools.pi_tmp.cmd"), { launcher, "--no-context-files" })
  eq(child.lua_get("tools.pi_tmp.env.PI_SIDEKICK_OSC7501"), "1")
  local relay = vim.fs.joinpath(vim.fn.stdpath("config"), "scripts", "sidekick-osc7501.py")
  eq(child.lua_get("tools.omp2.cmd"), { "python3", relay, "omp" })
  eq(child.lua_get("tools.claude1.cmd[1]"), "claude")
end

T["Pi's opt-out leaves Omp status enabled"] = function()
  child.lua_func(setup, root, { rex = true, pi_status = "0" })
  eq(child.lua_get("tools.pi_tmp.cmd"), { "pi", "--no-context-files" })
  eq(child.lua_get("tools.pi1.env.PI_SIDEKICK_OSC7501"), vim.NIL)
  eq(child.lua_get("tools.omp1.cmd[1]"), "python3")
end

T["an installed PTY relay does not make a missing Omp executable available"] = function()
  child.lua_func(setup, root, { rex = true, missing = "omp" })
  eq(child.lua_get("tools.omp.cmd"), { "omp" })
  eq(child.lua_get("tools.omp2.cmd"), { "omp" })
end

return T
