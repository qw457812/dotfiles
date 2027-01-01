local M = {}

---@class user.dashboard.Session
---@field id string
---@field sid string
---@field tool string
---@field cwd string
---@field tmux? user.sidekick.TmuxSession

---@param mux_sessions user.sidekick.TmuxSession[]
---@return user.dashboard.Session[]
local function collect(mux_sessions)
  local Session = require("sidekick.cli.session")
  local by_sid = {} ---@type table<string, user.dashboard.Session>
  for _, s in ipairs(mux_sessions) do
    by_sid[s.mux_session] = { id = s.id, sid = s.mux_session, tool = s.tool, cwd = s.cwd, tmux = s }
  end
  for _, s in pairs(Session.attached()) do
    if s.backend == "terminal" and not s.external then
      by_sid[s.sid] = { id = s.id, sid = s.sid, tool = s.tool.name, cwd = s.cwd }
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
  -- Session.new mutates its argument; the dashboard keeps its snapshot for change detection.
  local session = entry.tmux and Session.new(vim.deepcopy(entry.tmux)) or Session.attached()[entry.id]
  if session then
    State.attach(State.get_state(session), { show = true })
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
  local function finish(mux_sessions)
    pending = false
    if dirty and (visible() or selected) then
      return refresh()
    end
    if not visible() and not selected then
      return
    end
    local next_sessions = collect(mux_sessions)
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
        if entry.sid == target.entry.sid and entry.id == target.entry.id then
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
    require("util.sidekick.tmux").list(finish)
  end

  vim.api.nvim_create_autocmd("BufEnter", { group = d.augroup, buffer = d.buf, callback = refresh })
  vim.api.nvim_create_autocmd("FocusGained", { group = d.augroup, callback = refresh })
  vim.api.nvim_create_autocmd("User", {
    group = d.augroup,
    pattern = { "SidekickCliAttach", "SidekickCliDetach", "SidekickCliKill" },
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
          { entry.tmux and "○" or "●", width = 3, hl = "icon" },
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
