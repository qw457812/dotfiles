local M = {}

---@param sequence string
---@return string? state, string? app
local function parse_root(sequence)
  local body = sequence:match("^\27%]7501;(.*)$")
  if not body then
    return
  end

  local state, app
  for pair in body:gmatch("[^:]+") do
    local key, value = pair:match("^([^=]+)=(.*)$")
    key = key and vim.trim(key)
    -- Only an absent id denotes the root; even an empty id is not a root report.
    if key == "id" then
      return
    end
    if key == "state" then
      state = vim.trim(value)
    elseif key == "app" then
      app = vim.trim(value)
    end
  end
  return state, app
end

local function track_sessions()
  -- Herdr and Rex see one terminal, even when Neovim hosts several Sidekick sessions.
  local group = vim.api.nvim_create_augroup("sidekick_osc7501", { clear = true })
  -- Keep unreviewed results visible while other sessions are working.
  local priority = { idle = 1, working = 2, done = 3, error = 4, blocked = 5 }
  local reports = {}
  local focused = true
  local sequence_number = 0
  local published

  local function publish()
    local best, best_rank
    for _, report in pairs(reports) do
      local rank = report.state == "done" and report.done_seen and priority.idle or priority[report.state]
      if not best or rank > best_rank or (rank == best_rank and report.order > best.order) then
        best, best_rank = report, rank
      end
    end
    local sequence = best and best.sequence
    if best and best.state == "done" and best.done_seen then
      sequence = "\27]7501;state=idle" .. (best.app and ":app=" .. best.app or "") .. "\27\\"
    end
    if sequence ~= published then
      vim.api.nvim_ui_send(sequence or "\27]7501;state=clear\27\\")
      published = sequence
    end
  end

  vim.api.nvim_create_autocmd("TermRequest", {
    group = group,
    callback = function(ev)
      if vim.bo[ev.buf].filetype ~= "sidekick_terminal" then
        return
      end
      local sequence = ev.data.sequence
      local state, app = parse_root(sequence)

      if state == "clear" then
        reports[ev.buf] = nil
      elseif priority[state] then
        local previous = reports[ev.buf]
        -- Pi repeats done on rename and restores it after a blocking dialog closes.
        local done_seen = previous and previous.done_seen
        if state == "done" then
          done_seen = done_seen or (focused and vim.api.nvim_get_current_buf() == ev.buf)
        elseif state ~= "blocked" then
          done_seen = false
        end
        sequence_number = sequence_number + 1
        reports[ev.buf] = {
          app = app,
          state = state,
          done_seen = done_seen,
          order = sequence_number,
          sequence = sequence .. (ev.data.terminator or "\27\\"),
        }
      else
        return
      end
      publish()
    end,
  })

  vim.api.nvim_create_autocmd({ "FocusLost", "VimSuspend" }, {
    group = group,
    callback = function()
      focused = false
    end,
  })

  vim.api.nvim_create_autocmd({ "BufEnter", "TermEnter", "FocusGained", "VimResume" }, {
    group = group,
    callback = function(ev)
      if ev.event == "FocusGained" or ev.event == "VimResume" then
        focused = true
      end
      local buf = vim.api.nvim_get_current_buf()
      local report = reports[buf]
      if focused and report and report.state == "done" and not report.done_seen then
        -- Commands like :windo visit buffers without leaving the user there.
        vim.schedule(function()
          if focused and vim.api.nvim_get_current_buf() == buf and reports[buf] == report then
            report.done_seen = true
            publish()
          end
        end)
      end
    end,
  })

  -- Hiding keeps the terminal client alive; detaching closes it, even if the agent keeps running.
  vim.api.nvim_create_autocmd({ "TermClose", "BufWipeout" }, {
    group = group,
    callback = function(ev)
      if reports[ev.buf] then
        reports[ev.buf] = nil
        publish()
      end
    end,
  })

  vim.api.nvim_create_autocmd("VimLeavePre", {
    group = group,
    callback = function()
      reports = {}
      publish()
    end,
  })
end

---@param opts sidekick.Config
function M.setup(opts)
  if vim.g.user_is_windows then
    return
  end

  local mux = opts.cli and opts.cli.mux
  if not (mux and mux.enabled and (mux.backend or (vim.env.ZELLIJ and "zellij" or "tmux")) == "tmux") then
    return
  end

  if not ((vim.g.user_is_herdr_app or vim.g.user_is_rex) and not vim.g.user_is_tmux and vim.api.nvim_ui_send) then
    return
  end

  track_sessions()

  local tools = opts.cli.tools
  -- Omp emits reports inside tmux without probing, but tmux drops the bare OSCs.
  tools.omp.cmd = vim.list_extend({
    "python3",
    vim.fs.joinpath(vim.fn.stdpath("config"), "scripts", "sidekick-osc7501.py"),
  }, tools.omp.cmd)
  if vim.env.PI_PROGRAM_STATUS ~= "0" then
    -- pi-sidekick skips Pi's probe and wraps its reports for tmux DCS passthrough.
    tools.pi.cmd = { vim.fn.expand("~/.local/bin/pi-sidekick") }
    tools.pi.env = tools.pi.env or {}
    tools.pi.env.PI_SIDEKICK_OSC7501 = "1"
  end
end

return M
