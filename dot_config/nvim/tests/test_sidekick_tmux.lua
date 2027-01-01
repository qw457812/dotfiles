local eq = MiniTest.expect.equality
local child = MiniTest.new_child_neovim()
local root = vim.fn.fnamemodify(assert(debug.getinfo(1, "S")).source:sub(2), ":p:h:h")

local T = MiniTest.new_set({
  hooks = {
    pre_case = function()
      child.start()
      child.lua_func(function(dir)
        vim.opt.rtp:prepend(dir)
        vim.opt.rtp:prepend(vim.fn.stdpath("data") .. "/lazy/sidekick.nvim")
        local cli = require("sidekick.config").cli
        cli.tools = { omp = { cmd = { "omp" } }, omp2 = { cmd = { "omp" } } }
        cli.mux.enabled = true
        cli.mux.backend = "tmux"
        vim.fn.executable = function(bin)
          return bin == "tmux" and 1 or 0
        end
        vim.system = function(cmd)
          assert(cmd[1] == "tmux" and cmd[2] == "list-sessions")
          return {
            wait = function()
              return { code = 0, stdout = vim.g.tmux_output }
            end,
          } --[[@as vim.SystemObj]]
        end
      end, root)
    end,
    post_case = child.stop,
  },
})

T["only overrides discovery for dedicated tmux sessions"] = function()
  local unchanged = child.lua_func(function()
    local Tmux = require("sidekick.cli.session.tmux")
    local original = Tmux.sessions
    local managed = require("util.sidekick.tmux")
    managed.setup({ cli = { mux = { enabled = false, backend = "tmux" } } })
    managed.setup({ cli = { mux = { enabled = true, backend = "zellij" } } })
    managed.setup({ cli = { mux = { enabled = true, backend = "tmux", create = "split" } } })
    return Tmux.sessions == original
  end)
  eq(unchanged, true)
end

T["picker matches the exact tool and launch directory without scanning processes"] = function()
  local result = child.lua_func(function()
    local cli = require("sidekick.config").cli
    require("util.sidekick.tmux").setup({ cli = cli })
    local Session = require("sidekick.cli.session")
    local cwd = Session.cwd({ cwd = "project with spaces" })
    local sid = Session.sid({ tool = "omp2", cwd = cwd })
    vim.g.tmux_output = table.concat({
      sid .. "\t123\t0\t%42\t" .. cwd,
      sid .. "\t124\t0\t%43\t" .. cwd .. "-other",
      Session.sid({ tool = "omp", cwd = cwd }) .. "\t125\t1\t%44\t" .. cwd,
      Session.sid({ tool = "unknown", cwd = cwd }) .. "\t126\t0\t%45\t" .. cwd,
      "external\t127\t0\t%46\t" .. cwd,
    }, "\n")
    local states = require("sidekick.cli.state").get({ started = true })
    local s = assert(states[1]).session --[[@as sidekick.cli.muxer.Tmux]]
    local cmd = assert(s:attach()).cmd
    return { #states, s.tool.name, s.id, s:pane_id(), s.cwd == cwd, cmd[2], cmd[4] == sid }
  end)
  eq(result, { 1, "omp2", "tmux 123", "%42", true, "attach-session", true })
end

T["picker does not duplicate an embedded terminal or hide the same tool in another directory"] = function()
  local result = child.lua_func(function()
    require("util.sidekick.tmux").setup({ cli = require("sidekick.config").cli })
    local Session = require("sidekick.cli.session")
    Session.setup()
    local cwd = Session.cwd()
    local sid = Session.sid({ tool = "omp", cwd = cwd })
    local other = Session.sid({ tool = "omp", cwd = cwd .. "/other" })
    vim.g.tmux_output = sid .. "\t123\t0\t%42\t" .. cwd .. "\n" .. other .. "\t124\t0\t%43\t" .. cwd .. "/other"
    Session.new({
      id = "terminal: " .. sid,
      tool = "omp",
      cwd = cwd,
      backend = "terminal",
      mux_backend = "tmux",
      mux_session = sid,
      pids = { 456 },
      started = true,
    })
    local states = require("sidekick.cli.state").get({ started = true })
    local first, second = assert(states[1]), assert(states[2])
    return { #states, assert(first.session).backend, assert(second.session).mux_session == other }
  end)
  eq(result, { 2, "terminal", true })
end

T["psmux uses stored tool and cwd and targets the session instead of the pane"] = function()
  local result = child.lua_func(function()
    vim.g.user_is_windows = true
    require("util.sidekick.tmux").setup({ cli = require("sidekick.config").cli })
    local Session = require("sidekick.cli.session")
    local cwd = Session.cwd()
    local sid = Session.sid({ tool = "omp2", cwd = cwd })
    vim.g.tmux_output = sid .. "\t123\t0\tomp2\t" .. cwd .. "\n" .. sid .. "\t124\t0\tomp\t" .. cwd
    local states = require("sidekick.cli.state").get({ started = true })
    local s = assert(states[1]).session --[[@as sidekick.cli.muxer.Tmux]]
    return { #states, sid:sub(1, 5), s:pane_id() == sid, assert(s:attach()).cmd[1] }
  end)
  eq(result, { 1, "omp2-", true, "tmux.exe" })
end

return T
