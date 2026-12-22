local eq = MiniTest.expect.equality
local child = MiniTest.new_child_neovim()
local root = vim.fn.fnamemodify(assert(debug.getinfo(1, "S")).source:sub(2), ":p:h:h")
local editor, win, pi, omp

local function setup(dir)
  vim.opt.rtp:prepend(dir)
  ---@diagnostic disable-next-line: global-in-non-module
  _G.U = require("util")
  vim.g.user_is_rex = true
  vim.g.user_explorer_width = 30
  vim.api.nvim_ui_send = function(sequence)
    vim.g.last_report = sequence
  end

  local opts = {
    cli = {
      mux = { enabled = true, backend = "tmux" },
      tools = { pi = { env = {} }, omp = { cmd = { "omp" } } },
    },
  }
  for _, spec in ipairs(dofile(dir .. "/lua/plugins/ai.lua")) do
    if spec[1] == "folke/sidekick.nvim" and type(spec.opts) == "function" then
      spec.opts(nil, opts)
      if vim.fn.exists("#sidekick_osc7501#TermRequest") == 1 then
        break
      end
    end
  end

  local function terminal()
    local buf = vim.api.nvim_create_buf(false, true)
    local chan = vim.api.nvim_open_term(buf, {})
    vim.bo[buf].filetype = "sidekick_terminal"
    return buf, chan
  end

  local buf, pi_chan = terminal()
  local _, omp_chan = terminal()
  local editor_win = vim.api.nvim_get_current_win()
  local pi_win = vim.api.nvim_open_win(buf, false, { split = "left" })
  return { editor_win, pi_win, pi_chan, omp_chan }
end

local function osc(body)
  return "\27]7501;state=" .. body .. "\27\\"
end

local function expect(body)
  eq(child.g.last_report, osc(body))
end

local T = MiniTest.new_set({
  hooks = {
    pre_case = function()
      child.start()
      editor, win, pi, omp = unpack(child.lua_func(setup, root))
      child.api.nvim_chan_send(omp, osc("working:app=omp"))
      child.api.nvim_chan_send(pi, osc("done:app=pi"))
      expect("done:app=pi")
    end,
    post_case = child.stop,
  },
})

T["windo visits a terminal without acknowledging its result"] = function()
  child.cmd("windo setlocal nowrap")
  eq(child.api.nvim_get_current_win(), editor)
  expect("done:app=pi")
  child.api.nvim_set_current_win(win)
  expect("working:app=omp")
end

T["losing focus before the scheduled acknowledgement keeps done unread"] = function()
  child.lua_func(function(w)
    vim.api.nvim_set_current_win(w)
    vim.api.nvim_exec_autocmds("FocusLost", { group = "sidekick_osc7501" })
  end, win)
  expect("done:app=pi")
  child.api.nvim_exec_autocmds("FocusGained", { group = "sidekick_osc7501" })
  expect("working:app=omp")
end

T["a completion in the focused terminal does not mask other work"] = function()
  child.api.nvim_set_current_win(win)
  child.api.nvim_chan_send(pi, osc("working:app=pi"))
  expect("working:app=pi")
  child.api.nvim_chan_send(pi, osc("done:app=pi"))
  expect("working:app=omp")
  child.api.nvim_chan_send(omp, osc("clear"))
  expect("idle:app=pi")
end

T["a blocking dialog preserves a seen completion but a new turn does not"] = function()
  child.api.nvim_set_current_win(win)
  expect("working:app=omp")
  child.api.nvim_chan_send(pi, osc("blocked:app=pi:kind=auth"))
  expect("blocked:app=pi:kind=auth")
  child.api.nvim_exec_autocmds("FocusLost", { group = "sidekick_osc7501" })
  child.api.nvim_chan_send(pi, osc("done:app=pi"))
  expect("working:app=omp")
  child.api.nvim_chan_send(pi, osc("working:app=pi"))
  child.api.nvim_chan_send(pi, osc("done:app=pi"))
  expect("done:app=pi")
end

return T
