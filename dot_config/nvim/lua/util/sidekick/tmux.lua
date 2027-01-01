local M = {}

---@class user.sidekick.TmuxSession: sidekick.cli.session.State
---@field mux_session string
---@field tool string
---@field tmux_pid integer
---@field tmux_pane_id string

local function command()
  -- Use the launch directory, not the current directory of a child process.
  local fields = vim.g.user_is_windows and "#{@sidekick-tool}\t#{@sidekick-cwd}"
    or "#{pane_id}\t#{?pane_start_path,#{pane_start_path},#{pane_current_path}}"
  return { "tmux", "list-sessions", "-F", "#{session_name}\t#{pane_pid}\t#{pane_dead}\t" .. fields }
end

---@param output string
---@return user.sidekick.TmuxSession[]
local function parse(output)
  local Session = require("sidekick.cli.session")
  local tools = require("sidekick.config").cli.tools
  local sessions = {} ---@type user.sidekick.TmuxSession[]
  for line in vim.gsplit(output, "\n", { plain = true, trimempty = true }) do
    local sid, pid, target, cwd = line:match("^([^\t]+)\t(%d+)\t0\t([^\t]+)\t(.+)$")
    if sid then
      local tool = vim.g.user_is_windows and target or sid:match("^(%S+) %x+$")
      if tool and tools[tool] and sid == Session.sid({ tool = tool, cwd = cwd }) then
        sessions[#sessions + 1] = {
          id = "tmux " .. pid,
          backend = "tmux",
          started = true,
          mux_session = sid,
          tool = tool,
          cwd = Session.cwd({ cwd = cwd }),
          tmux_pid = assert(tonumber(pid)),
          -- psmux reuses pane IDs across sessions.
          tmux_pane_id = vim.g.user_is_windows and sid or target,
        }
      end
    end
  end
  return sessions
end

---@param callback fun(sessions: user.sidekick.TmuxSession[])
function M.list(callback)
  local mux = require("sidekick.config").cli.mux
  if
    not mux.enabled
    or mux.backend ~= "tmux"
    or (mux.create or "terminal") ~= "terminal"
    or vim.fn.executable("tmux") == 0
  then
    vim.schedule(function()
      callback({})
    end)
    return
  end
  vim.system(
    command(),
    { text = true },
    vim.schedule_wrap(function(result)
      callback(parse(result.stdout or ""))
    end)
  )
end

local function sessions()
  local _, output = require("sidekick.util").exec(command(), { notify = false })
  local ret = parse(output or "")
  -- State.get deduplicates a mux session and its embedded terminal by overlapping PIDs.
  -- https://github.com/folke/sidekick.nvim/blob/1766d2d4e34613cfa32c805f4e3a0566e99de387/lua/sidekick/cli/state.lua#L76-L87
  local terminals = require("sidekick.cli.terminal").terminals
  for _, s in ipairs(ret) do
    s.pids = { s.tmux_pid }
    for _, t in pairs(terminals) do
      if t.mux_backend == "tmux" and t.mux_session == s.mux_session then
        vim.list_extend(s.pids, t.pids or {})
      end
    end
  end
  return ret
end

---@param opts sidekick.Config
function M.setup(opts)
  local mux = opts.cli and opts.cli.mux
  if not (mux and mux.enabled) then
    return
  end
  local defaults = require("sidekick.config").cli.mux
  if (mux.backend or defaults.backend) ~= "tmux" then
    return
  end
  local Util = require("sidekick.util")
  if (mux.create or defaults.create) ~= "terminal" then
    if not vim.g.user_is_windows then
      return
    end
    mux.create = "terminal"
    Util.warn('The psmux backend only supports `cli.mux.create = "terminal"`; using that instead.')
  end

  local Tmux = require("sidekick.cli.session.tmux")
  if Tmux.sessions == sessions then
    return
  end
  ---@diagnostic disable-next-line: duplicate-set-field
  Tmux.sessions = sessions
  if not vim.g.user_is_windows then
    return
  end

  local Session = require("sidekick.cli.session")
  local sid = Session.sid
  local start, attach = Tmux.start, Tmux.attach

  -- psmux reparses whitespace in session targets and buffer names.
  function Session.sid(session)
    return (sid(session):gsub(" ", "-"))
  end

  ---@diagnostic disable-next-line: duplicate-set-field
  function Tmux:attach()
    local cmd = attach(self)
    if cmd then
      -- An explicit .exe keeps Sidekick from sending the argv through the Windows shell.
      cmd.cmd[1] = "tmux.exe"
      cmd.env = { PSMUX_ALLOW_NESTING = "1" }
    end
    return cmd
  end

  ---@diagnostic disable-next-line: duplicate-set-field
  function Tmux:start()
    local cmd = assert(start(self)).cmd
    table.insert(cmd, 3, "-d")
    -- psmux reuses pane IDs across sessions; target the dedicated Sidekick session instead.
    self.tmux_pane_id = self.mux_session
    -- stylua: ignore
    vim.list_extend(cmd, {
      ";", "set-option", "@sidekick-tool", self.tool.name,
      ";", "set-option", "@sidekick-cwd", self.cwd,
    })
    if Util.exec(cmd) then
      return self:attach()
    end
  end
end

return M
