---@diagnostic disable: global-in-non-module
local eq = MiniTest.expect.equality
local child = MiniTest.new_child_neovim()
local root = vim.fn.fnamemodify(assert(debug.getinfo(1, "S")).source:sub(2), ":p:h:h")

local function setup(dir, windows, floating)
  vim.opt.rtp:prepend(dir)
  vim.opt.rtp:prepend(vim.fn.stdpath("data") .. "/lazy/snacks.nvim")
  _G.LazyVim = {
    has = function()
      return true
    end,
  }
  _G.Snacks = require("snacks")
  Snacks.setup({ dashboard = { enabled = false } })
  vim.g.user_is_windows = windows
  local sid = windows and "pi-123" or "pi 123"
  local session = {
    sid = function()
      return sid
    end,
    cwd = function(opts)
      return opts and opts.cwd or "/project"
    end,
    attached = function()
      return {}
    end,
    setup = function() end,
    new = function(opts)
      _G.created_session = opts
      return opts
    end,
  }
  package.loaded["sidekick.cli.session"] = session
  package.loaded["sidekick.config"] = {
    cli = { mux = { enabled = true, backend = "tmux" }, tools = { pi = {} } },
  }
  package.loaded["sidekick.cli.state"] = {
    get_state = function(s)
      return s
    end,
    attach = function(s)
      _G.attached_session = s
    end,
  }
  vim.fn.executable = function(bin)
    return bin == "tmux" and 1 or 0
  end
  _G.pending_queries = {}
  vim.system = function(_, _, callback)
    table.insert(_G.pending_queries, callback)
    return {} --[[@as vim.SystemObj]]
  end
  _G.query_output = sid .. "\t123\t0\t" .. (windows and "pi" or "%42") .. "\t/project\n"
  local opts = {
    sections = { require("util.sidekick.dashboard").sessions, { key = "a", desc = "Other", action = function() end } },
  }
  if not floating then
    opts.win = 0
    opts.buf = 0
  end
  _G.dashboard = Snacks.dashboard.open(opts)
  vim.wait(1000, function()
    return #_G.pending_queries > 0
  end)
end

local function complete(output)
  local callback = table.remove(_G.pending_queries, 1)
  assert(callback)({ stdout = output or _G.query_output })
  local finished = false
  vim.schedule(function()
    finished = true
  end)
  assert(vim.wait(1000, function()
    return finished
  end))
end

local T = MiniTest.new_set({ hooks = {
  pre_case = function()
    child.start()
  end,
  post_case = child.stop,
} })

T["floating dashboard selection waits for a fresh query and attaches"] = function()
  child.lua_func(setup, root, false, true)
  child.lua_func(complete)
  child.lua([[vim.api.nvim_exec_autocmds("FocusGained", {})]])
  child.lua([[dashboard:action(dashboard.items[2].action)]])
  child.lua_func(complete)
  child.lua_func(complete)
  eq(child.lua_get("created_session.mux_session"), "pi 123")
  eq(child.lua_get("created_session.tmux_pane_id"), "%42")
  eq(child.lua_get("attached_session.started"), true)
end

T["closing a floating dashboard with a query in flight does not attach"] = function()
  child.lua_func(setup, root, false, true)
  child.lua([[dashboard:action(function() end)]])
  child.lua_func(complete)
  eq(child.lua_get("attached_session"), vim.NIL)
end

T["selection does not attach after the user changes buffers"] = function()
  child.lua_func(setup, root, false, true)
  child.lua_func(complete)
  child.lua(
    [[dashboard:action(dashboard.items[2].action); vim.api.nvim_set_current_buf(vim.api.nvim_create_buf(false, true))]]
  )
  child.lua_func(complete)
  eq(child.lua_get("attached_session"), vim.NIL)
end

T["selection does not attach to a replacement session with the same name"] = function()
  child.lua_func(setup, root, false, false)
  child.lua_func(complete)
  child.lua([[dashboard:action(dashboard.items[2].action)]])
  child.lua_func(complete, "pi 123\t456\t0\t%43\t/project\n")
  eq(child.lua_get("attached_session"), vim.NIL)
end

T["killing the last session removes the section and its shortcut"] = function()
  child.lua_func(setup, root, false, false)
  child.lua_func(complete)
  eq(child.lua_get([[vim.fn.maparg("1", "n", false, true).buffer]]), 1)
  child.lua([[vim.api.nvim_exec_autocmds("User", { pattern = "SidekickCliKill" })]])
  child.lua_func(complete, "")
  eq(child.lua_get("#dashboard.items"), 1)
  eq(child.lua_get([[vim.fn.maparg("1", "n")]]), "")
end

T["psmux sessions use the session name as pane target"] = function()
  child.lua_func(setup, root, true, false)
  child.lua_func(complete)
  child.lua([[dashboard:action(dashboard.items[2].action)]])
  child.lua_func(complete)
  eq(child.lua_get("created_session.tmux_pane_id"), "pi-123")
  eq(child.lua_get("attached_session.started"), true)
end

return T
