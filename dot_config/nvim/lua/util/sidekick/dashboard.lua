local M = {}

---@class user.dashboard.Session
---@field sid string
---@field tool string
---@field cwd string
---@field pid? number
---@field attached boolean

---@param output string
---@return user.dashboard.Session[]
local function collect(output)
  local Session = require("sidekick.cli.session")
  local tools = require("sidekick.config").tools()
  local by_sid = {} ---@type table<string, user.dashboard.Session>
  for line in vim.gsplit(output, "\n", { plain = true, trimempty = true }) do
    local sid, pid, tool, cwd = line:match("^([^\t]+)\t(%d+)\t0\t([^\t]*)\t(.+)$")
    if sid then
      tool = vim.g.user_is_windows and tool or sid:match("^(%S+) %x+$")
      if tool and tools[tool] and Session.sid({ tool = tool, cwd = cwd }) == sid then
        by_sid[sid] =
          { sid = sid, tool = tool, cwd = Session.cwd({ cwd = cwd }), pid = tonumber(pid), attached = false }
      end
    end
  end
  for _, s in pairs(Session.attached()) do
    if s.backend == "terminal" and not s.external then
      by_sid[s.sid] = { sid = s.sid, tool = s.tool.name, cwd = s.cwd, attached = true }
    end
  end

  local sessions = vim.tbl_values(by_sid)
  local cwd = Session.cwd()
  local function natural(name)
    return (name:gsub("%d+", function(n)
      return ("%012d"):format(tonumber(n))
    end))
  end
  table.sort(sessions, function(a, b)
    if a.cwd ~= b.cwd then
      return a.cwd == cwd or (b.cwd ~= cwd and a.cwd < b.cwd)
    end
    return natural(a.tool) < natural(b.tool)
  end)
  return sessions
end

---@param entry user.dashboard.Session
local function show(entry)
  local Session = require("sidekick.cli.session")
  local State = require("sidekick.cli.state")
  Session.setup()
  for _, s in pairs(Session.attached()) do
    if s.backend == "terminal" and s.sid == entry.sid then
      State.attach(State.get_state(s), { show = true })
      return
    end
  end
  if entry.pid then
    -- A started session uses attach-session, never new-session, even if it just exited.
    local s = Session.new({
      backend = "tmux",
      id = "tmux " .. entry.pid,
      tool = entry.tool,
      cwd = entry.cwd,
      mux_session = entry.sid,
      tmux_pane_id = vim.g.user_is_windows and entry.sid or nil,
      started = true,
    })
    State.attach(State.get_state(s), { show = true })
  end
end

---@param d snacks.dashboard.Class
local function setup(d)
  local pending, dirty = false, false
  local sessions = {} ---@type user.dashboard.Session[]
  local selected ---@type { entry: user.dashboard.Session, win: integer, buf: integer }?

  local function visible()
    return d.win ~= nil and vim.api.nvim_win_is_valid(d.win) and vim.api.nvim_win_get_buf(d.win) == d.buf
  end

  local refresh ---@type fun()
  local function finish(output)
    pending = false
    if dirty and (visible() or selected) then
      return refresh()
    end
    if not visible() and not selected then
      return
    end
    local next_sessions = collect(output)
    if visible() and not vim.deep_equal(sessions, next_sessions) then
      local current = d:find(vim.api.nvim_win_get_cursor(d.win))
      -- Snacks installs current bindings on update but doesn't remove obsolete ones.
      for i = #next_sessions + 1, math.min(#sessions, 9) do
        vim.keymap.del("n", tostring(i), { buffer = d.buf })
      end
      sessions = next_sessions
      d:update()
      local id = current and (current.sid or current.key)
      for _, item in ipairs(d.items) do
        local pos = rawget(item, "_")
        if pos and id and (item.sid or item.key) == id then
          vim.api.nvim_win_set_cursor(d.win, { pos.row, 0 })
          break
        end
      end
    end
    local target = selected
    selected = nil
    if target and vim.api.nvim_get_current_win() == target.win and vim.api.nvim_get_current_buf() == target.buf then
      for _, entry in ipairs(next_sessions) do
        if entry.sid == target.entry.sid and entry.pid == target.entry.pid then
          show(entry)
          break
        end
      end
    end
  end

  refresh = function()
    if not visible() and not selected then
      return
    end
    if pending then
      dirty = true
      return
    end
    pending, dirty = true, false
    local mux = require("sidekick.config").cli.mux
    if not mux.enabled or mux.backend ~= "tmux" or vim.fn.executable("tmux") == 0 then
      vim.schedule(function()
        finish("")
      end)
      return
    end
    -- Avoid Sidekick's synchronous process-tree scan; psmux records the original cwd explicitly.
    local format = "#{session_name}\t#{pane_pid}\t#{pane_dead}\t"
      .. (
        vim.g.user_is_windows and "#{@sidekick-tool}\t#{@sidekick-cwd}"
        or "\t#{?pane_start_path,#{pane_start_path},#{pane_current_path}}"
      )
    vim.system(
      { "tmux", "list-sessions", "-F", format },
      { text = true },
      vim.schedule_wrap(function(result)
        finish(result.stdout or "")
      end)
    )
  end

  vim.api.nvim_create_autocmd("BufEnter", { group = d.augroup, buffer = d.buf, callback = refresh })
  vim.api.nvim_create_autocmd("FocusGained", { group = d.augroup, callback = refresh })
  vim.api.nvim_create_autocmd("User", {
    group = d.augroup,
    pattern = { "SidekickCliAttach", "SidekickCliDetach" },
    callback = refresh,
  })
  vim.schedule(refresh)

  return function()
    if #sessions == 0 then
      return
    end
    local section = { title = "Sidekick Sessions", icon = " ", indent = 2, padding = 1 }
    local tool_width = 6
    for _, entry in ipairs(sessions) do
      tool_width = math.max(tool_width, vim.api.nvim_strwidth(entry.tool))
    end
    for i, entry in ipairs(sessions) do
      section[i] = {
        sid = entry.sid,
        -- Snacks subtracts the icon block, but not desc, from the file formatter's width.
        icon = {
          { entry.attached and "●" or "○", width = 3, hl = "icon" },
          { entry.tool, width = tool_width, hl = "desc" },
        },
        file = entry.cwd,
        key = i <= 9 and tostring(i) or nil,
        action = function()
          selected = { entry = entry, win = vim.api.nvim_get_current_win(), buf = vim.api.nvim_get_current_buf() }
          refresh()
        end,
      }
    end
    return section
  end
end

---@class user.sidekick.Dashboard: snacks.dashboard.Class
---@field user_sessions? fun():snacks.dashboard.Section?

---@param d user.sidekick.Dashboard
function M.sessions(d)
  if LazyVim.has("sidekick.nvim") then
    d.user_sessions = d.user_sessions or setup(d)
    return d.user_sessions()
  end
end

return M
