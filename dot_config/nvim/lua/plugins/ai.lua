---@class vim.var_accessor
---@field user_sidekick_indicator? { win: number }

local sidekick_cli_toggle_key = "<M-;>"
local is_narrow = U.is_narrow()
local copilot_available = not vim.g.user_is_termux or vim.fn.executable("copilot-language-server") == 1

---@type LazySpec
return {
  -- https://github.com/disler/pi-vs-claude-code
  -- https://github.com/w-winter/dot314
  -- https://github.com/default-anton/dotfiles/tree/master/pi
  -- https://github.com/richardgill/nix/tree/main/out-of-store-config/ai-agents/pi/extensions
  -- https://github.com/kaofelix/dotfiles/tree/main/pi/.pi/agent
  -- https://github.com/aliou/pi-harness
  --
  -- https://github.com/tmustier/pi-extensions
  -- https://github.com/knoopx/pi
  -- https://github.com/rytswd/pi-agent-extensions
  -- https://github.com/audibleblink/pi-harness
  --
  -- https://github.com/HerbertGao/pi-extensions
  --
  -- https://github.com/IgorWarzocha/howaboua-pi-stuff/tree/main/packages/pi-explore-subagents
  --
  -- https://github.com/QwenLM/Qwen-MM-Plugins
  -- https://github.com/cathrynlavery/diagram-design
  -- https://github.com/emilkowalski/skills
  -- https://github.com/blader/humanizer
  --
  -- https://github.com/NVlabs/SoL-Pi
  --
  -- https://github.com/badlogic/pi-skills/blob/90bb51cae36515a648515b633a81c0c6efc8c74d/browser-tools/SKILL.md
  -- https://github.com/badlogic/pi-termux-mobile
  --
  -- https://github.com/earendil-works/pi-durable-cloudflare
  -- https://github.com/earendil-works/pi-claude-code
  -- https://github.com/earendil-works/pi-chat
  --
  -- https://github.com/morluto/rea
  --
  -- https://github.com/google/artemis
  --
  -- https://github.com/unclebob/ub-mode
  --
  -- https://github.com/NVIDIA/auto-ontology
  --
  -- https://github.com/vercel-labs/durable-harness
  {
    "earendil-works/pi",
    version = "*",
    lazy = true,
    build = "pi update --self",
    config = function() end,
    specs = {
      {
        "mitsuhiko/agent-stuff",
        build = "pi update --extension git:github.com/mitsuhiko/agent-stuff",
        lazy = true,
        config = function() end,
      },
      {
        "badlogic/pi-subagent",
        build = function(plugin)
          local bin = vim.fn.expand("~/.pi/agent/bin")
          vim.fn.mkdir(bin, "p")
          local res = vim.system({ "ln", "-sf", plugin.dir .. "/subagent.ts", bin .. "/subagent" }):wait()
          assert(res.code == 0, "Failed to link subagent: " .. (res.stderr or ""))
        end,
        lazy = true,
        config = function() end,
      },
      {
        "earendil-works/explainer",
        build = "npm install --ignore-scripts",
        lazy = true,
        config = function() end,
      },
      -- private_dot_pi/private_agent/extensions/review.ts
      { "earendil-works/pi-review", lazy = true, config = function() end },
      {
        "mattpocock/skills",
        name = "mattpocock-skills",
        build = "pi update --extension git:github.com/mattpocock/skills",
        lazy = true,
        config = function() end,
      },
      {
        "anthropics/skills",
        name = "anthropics-skills",
        build = "pi update --extension git:github.com/anthropics/skills",
        lazy = true,
        config = function() end,
      },
      { "vercel-labs/skills", name = "vercel-labs-skills", version = "*", lazy = true, config = function() end },
      { "obsidianmd/obsidian-skills", lazy = true, config = function() end },
      -- TODO: https://github.com/getsentry/skills/blob/main/skills/agents-md/SKILL.md
      {
        "addyosmani/agent-skills",
        name = "addyosmani-agent-skills",
        build = "pi update --extension git:github.com/addyosmani/agent-skills",
        lazy = true,
        config = function() end,
      },
      { "typesafe-ai/skills", name = "typesafe-ai-skills", lazy = true, config = function() end },
      { "humanlayer/skills", name = "humanlayer-skills", lazy = true, config = function() end },
      { "QingYunA/answer-me-with-html", lazy = true, config = function() end },
      {
        "DietrichGebert/ponytail",
        build = "pi update --extension git:github.com/DietrichGebert/ponytail",
        lazy = true,
        config = function() end,
      },
      {
        "telagod/pi-agent-colony",
        build = "pi update --extension git:github.com/telagod/pi-agent-colony",
        lazy = true,
        config = function() end,
      },
      {
        "lajarre/pi-vim",
        -- version = "*",
        -- build = "pi update --extension npm:pi-vim",
        lazy = true,
        config = function() end,
      },
      -- -- alternative: https://github.com/mitsuhiko/agent-stuff/blob/ab0a07b6d3b0e3a2846c4ee3753dee4c683e7ec2/extensions/no-sleep.ts
      -- {
      --   "georgebashi/pi-caffeinate",
      --   build = "pi update --extension npm:pi-caffeinate",
      --   lazy = true,
      --   config = function() end,
      -- },
      {
        "aliou/pi-guardrails",
        pin = true,
        build = "pi update --extension npm:@aliou/pi-guardrails",
        lazy = true,
        config = function() end,
      },
      {
        "monotykamary/pi-neuralwatt-provider",
        build = "pi update --extension git:github.com/monotykamary/pi-neuralwatt-provider",
        lazy = true,
        config = function() end,
      },
      {
        "Coral-Bricks-AI/pi-coralbricks-provider",
        build = "pi update --extension git:github.com/Coral-Bricks-AI/pi-coralbricks-provider",
        lazy = true,
        config = function() end,
      },
      {
        "patlux/pi-commandcode-provider",
        build = "pi uninstall git:github.com/patlux/pi-commandcode-provider && pi install git:github.com/patlux/pi-commandcode-provider@0137ace",
        commit = "0137ace",
        lazy = true,
        config = function() end,
      },
      -- Providers that offer Opus models with a coding plan:
      -- 1. https://kilo.ai/pricing
      --    - https://github.com/Kilo-Org/kilo-pi-provider
      --
      -- 2. https://kiro.dev/docs/models/
      --    - see also the fork of mikeyobrien/pi-provider-kiro: https://github.com/simonsmh/pi-provider-kiro
      {
        "mikeyobrien/pi-provider-kiro",
        version = "*",
        build = "pi update --extension npm:pi-provider-kiro",
        lazy = true,
        config = function() end,
      },
      {
        "monotykamary/pi-invisible-continue",
        build = "pi update --extension git:github.com/monotykamary/pi-invisible-continue",
        lazy = true,
        config = function() end,
      },
      -- See also:
      -- - https://github.com/deepseek-ai/deepseek-harness/commit/7078918
      -- - https://github.com/arhen/pi-extensions/tree/21d3e6476f076a889f659d7201e680099165d902/packages/core/pi-core-vision
      {
        "monotykamary/pi-vision-handoff",
        build = "pi update --extension git:github.com/monotykamary/pi-vision-handoff",
        lazy = true,
        config = function() end,
      },
      -- alternative: https://github.com/tunnckoCore/pi-gpt-fast-mode
      {
        "diegopetrucci/pi-extensions",
        name = "diegopetrucci-pi-extensions",
        build = "pi update --extension npm:@diegopetrucci/pi-fast",
        lazy = true,
        config = function() end,
      },
      -- {
      --   "99percentpeople/pi-extensions",
      --   name = "99percentpeople-pi-extensions",
      --   version = "*",
      --   build = "pi update --extension npm:@99percentpeople/pi-codex-api",
      --   lazy = true,
      --   config = function() end,
      -- },
      -- alternative:
      -- - https://github.com/trycua/cua
      -- - https://github.com/vercel-labs/agent-desktop
      {
        "injaneity/pi-computer-use",
        version = "*",
        build = "pi update --extension npm:@injaneity/pi-computer-use",
        lazy = true,
        config = function() end,
      },
      -- { "openclaw/Peekaboo", version = "*", lazy = true, config = function() end },
      {
        "earendil-works/pi-voice",
        build = "pi install git:github.com/qw457812/pi-voice@termux",
        lazy = true,
        config = function() end,
      },
      { "dannote/dot-pi", pin = true, name = "dannote-dot-pi", lazy = true, config = function() end },
      {
        "vercel-labs/just-bash",
        pin = true,
        version = "*",
        enabled = vim.g.user_is_termux,
        lazy = true,
        config = function() end,
      },
      {
        "LazyVim/LazyVim",
        keys = {
          {
            "<leader>lp",
            function()
              vim.cmd("Lazy")
              vim.defer_fn(function()
                vim.cmd("silent! /○ pi ")
              end, 200)
            end,
            desc = "Pi",
          },
        },
      },
    },
  },
  { "qw457812/claude-code-sourcemap", pin = true, lazy = true, config = function() end },

  -- omp plugin install 'github:patlux/pi-commandcode-provider#0137ace'
  -- omp plugin link "$HOME/.local/share/nvim/lazy/pi-commandcode-provider"
  {
    "can1357/oh-my-pi",
    version = "*",
    lazy = true,
    build = vim.g.user_is_termux and 'mise upgrade "github:can1357/oh-my-pi"' or "omp update",
    config = function() end,
  },

  {
    "folke/zaly",
    version = "*",
    lazy = true,
    build = "npm install -g @zaly/cli",
    config = function() end,
  },

  -- https://github.com/deepseek-ai/dsh-superagent-prototype
  -- https://github.com/Mooling0602/dsh-termux-fix
  {
    "deepseek-ai/deepseek-harness",
    -- version = "*",
    tag = "dsh-v0.1.5-rc.1",
    enabled = vim.fn.executable("dsh") == 1,
    build = "npm install -g @deepseek-ai/dsh",
    lazy = true,
    config = function() end,
    specs = {
      {
        "ccch1mneyyy/dsh-TUI",
        pin = true,
        build = function(plugin)
          U.ai.dsh.update_plugin(plugin, "dsh-tui")
        end,
        version = "*",
        lazy = true,
        config = function() end,
      },
    },
  },

  -- sidekick cli
  {
    "folke/sidekick.nvim",
    optional = true,
    ---@type sidekick.Config
    opts = {
      cli = {
        watch = not vim.g.user_is_termux and nil, -- disable fs watch on termux to prevent ENOSPC
        ---@type table<string, sidekick.cli.Config|{}>
        tools = {
          claude = {
            cmd = vim.list_extend(vim.fn.executable("command") == 1 and {
              "command", -- ignore ~/.config/fish/functions/claude.fish
              "claude",
            } or { "claude" }, {
              "--teammate-mode",
              "in-process",
              -- "--model",
              -- "haiku",
              -- "--continue",
              -- "--resume",
              -- "255b938c-0cb9-4858-83a0-6929fa42b927", -- specific session ID
              -- "--fork-session",
            }),
            env = vim.deepcopy(U.ai.claude.provider.payg.neuralwatt),
          },
        },
      },
    },
  },

  -- HACK: multiple claude/opencode sessions per cwd
  {
    "folke/sidekick.nvim",
    optional = true,
    keys = function(_, keys)
      local mappings = {}
      local tools = {
        ["<leader>ac"] = "claude",
        ["<leader>ax"] = "codex",
        -- ["<leader>ao"] = "opencode",
        ["<leader>ai"] = "pi",
        -- ["<leader>ag"] = "claude_glm",
        ["<leader>at"] = "pi_tmp",
        -- ["<leader>ae"] = "dsh",
        ["<leader>az"] = "zaly",
        ["<leader>ao"] = "omp",
      }
      local favourite_tool = "pi"
      for i = 1, 9 do
        local key, tool = "<leader>a" .. i, favourite_tool .. i
        local desc = tool:gsub("_", " "):gsub("^%l", string.upper)
        -- stylua: ignore
        vim.list_extend(mappings, {
          { key, function() U.ai.sidekick.cli.quick.show(tool) end, desc = desc },
          { key, function() U.ai.sidekick.cli.quick.send(tool, { msg = "{this}" }) end, mode = "x", desc = desc },
        })
      end
      for key, tool in pairs(tools) do
        local desc = tool:gsub("_", " "):gsub("^%l", string.upper)
        -- stylua: ignore
        vim.list_extend(mappings, {
          { key, function() U.ai.sidekick.cli.quick.show(tool .. (vim.v.count == 0 and "" or vim.v.count)) end, desc = desc },
          { key, function() U.ai.sidekick.cli.quick.send(tool, { msg = "{this}" }) end, mode = "x", desc = desc },
          -- HACK: use current buffer's git root as cwd for the cli
          {
            key:sub(1, -2) .. key:sub(-1):upper(), -- <leader>aC
            function()
              local git_root = Snacks.git.get_root()
              if not git_root then
                LazyVim.warn("Not a git repo", { title = "Terminal" })
                return
              end
              local orig_cwd = vim.fn.chdir(git_root)
              -- TODO: need to detach `tool` first if it's already attached
              U.ai.sidekick.cli.quick.show(tool .. (vim.v.count == 0 and "" or vim.v.count))
              if orig_cwd ~= "" then
                vim.schedule(function()
                  vim.fn.chdir(orig_cwd)
                end)
              end
            end,
            desc = desc .. " (Git Root Dir)",
          },
        })
      end
      return vim.list_extend(keys, mappings)
    end,
    ---@param opts sidekick.Config
    config = function(_, opts)
      local Config = require("sidekick.config")

      opts.cli = opts.cli or {}
      opts.cli.tools = opts.cli.tools or {}

      ---@param _opts { name: string, base_tool?: string, tool_opts?: sidekick.cli.Config|{}, count?: number }
      local function numbered_tools(_opts)
        ---@param name string
        ---@return sidekick.cli.Config|{}
        local function get_tool(name)
          local tool = vim.tbl_deep_extend("force", Config.get_tool(name).config or {}, opts.cli.tools[name] or {})
          tool = vim.deepcopy(tool)
          if tool.cmd and tool.cmd[1] == "command" then
            table.remove(tool.cmd, 1)
          end
          return tool
        end

        local name, base_name = _opts.name, _opts.base_tool or _opts.name
        local base = get_tool(base_name)
        local base_exepath = base.cmd and vim.fn.exepath(base.cmd[1]) or ""
        if base_exepath == "" then
          return
        end

        local function register(tool)
          opts.cli.tools[tool] = vim.tbl_deep_extend("force", vim.deepcopy(base), _opts.tool_opts or {})
          if vim.g.user_is_windows then
            -- The `U.ai.sidekick.cli.mux.psmux.setup` stores the tool name, so Windows can keep the original .exe or .cmd.
            return
          end

          local dest = vim.fs.joinpath(vim.fn.expand("~/.local/bin"), tool)
          if not vim.uv.fs_stat(dest) then
            vim.uv.fs_symlink(base_exepath, dest) -- use symlink to make `is_proc` behave
          end
          opts.cli.tools[tool].cmd[1], opts.cli.tools[tool].is_proc = dest, "\\<" .. tool .. "\\>"
        end

        if name ~= base_name and not get_tool(name).cmd then
          register(name) -- for `claude_glm` (without number suffix)
        end
        for i = 1, _opts.count or 5 do
          register(name .. i)
        end
      end

      numbered_tools({ name = "claude", count = 1 })
      -- numbered_tools({ name = "codex", count = 1 })
      -- numbered_tools({ name = "opencode", count = 1 })
      numbered_tools({ name = "pi", count = 9 })
      -- numbered_tools({
      --   name = "claude_glm",
      --   base_tool = "claude",
      --   tool_opts = { env = vim.deepcopy(U.ai.claude.provider.plan.glm) },
      --   count = 0,
      -- })
      numbered_tools({
        name = "pi_tmp",
        base_tool = "pi",
        tool_opts = {
          cmd = {
            "pi",
            "--no-context-files",
            -- "--no-session",
            -- "--no-extensions",
            -- "--no-sandbox", -- https://github.com/qw457812/dotfiles/blob/f47596acf973a7e416dbd1bd820a435657c57b7c/private_dot_pi/private_agent/extensions/sandbox/index.ts
          },
        },
        count = 0,
      })
      -- numbered_tools({ name = "dsh", count = 1 })
      -- numbered_tools({ name = "zaly", count = 1 })
      for i = 1, 5 do
        local name = "omp" .. i
        local tool = vim.deepcopy(opts.cli.tools.omp)
        tool.env.__SIDEKICK_OMP = name
        opts.cli.tools[name] = tool
      end

      require("sidekick").setup(opts)
    end,
  },

  {
    "folke/sidekick.nvim",
    optional = true,
    keys = function(_, keys)
      local filter = { installed = true } ---@type sidekick.cli.Filter
      -- stylua: ignore
      return vim.list_extend(keys, {
        { "<c-.>", false, mode = { "n", "x", "i", "t" } },
        { sidekick_cli_toggle_key, function() require("sidekick.cli").focus({ filter = filter }) end, mode = { "n", "x", "t" }, desc = "Sidekick" },
        { "<c-q>", function() U.ai.sidekick.cli.scrollback({ filter = filter }) end, desc = "Scrollback (Sidekick)" },
        -- { "<cr>", function() U.ai.sidekick.cli.submit_or_focus({ filter = filter }) end, desc = "Submit or Focus (Sidekick)" },
        -- { "<cr>", function() require("sidekick.cli").send({ msg = "{this}", filter = filter }) end, mode = "x", desc = "Sidekick" },
        { "<leader>av", false, mode = "x" },
        -- { "<leader>at", false, mode = { "n", "x" } },
        { "<leader>aa", sidekick_cli_toggle_key, desc = "Sidekick", remap = true },
        { "<leader>aa", function() require("sidekick.cli").send({ msg = "{this}", filter = filter }) end, mode = "x", desc = "Sidekick" },
        { "<leader>as", function() require("sidekick.cli").select({ filter = filter }) end, desc = "Select (Sidekick)" },
        { "<leader>as", function() require("sidekick.cli").send({ msg = "{selection}", filter = filter }) end, mode = "x", desc = "Send (Sidekick)" },
        { "<leader>ad", function() require("sidekick.cli").close() end, desc = "Detach (Sidekick)" },
        { "<leader>ak", U.ai.sidekick.cli.kill, desc = "Kill (Sidekick)" },
        {
          "<leader>ap",
          function()
            require("sidekick.cli").prompt({
              -- add filter
              cb = function(msg)
                if msg then
                  require("sidekick.cli").send({ msg = msg, render = false, filter = filter })
                end
              end,
            })
          end,
          mode = { "n", "x" },
          desc = "Prompt (Sidekick)",
        },
        { "<leader>af", function() require("sidekick.cli").send({ msg = "{file}", filter = filter }) end, desc = "File (Sidekick)" },
        { "<leader>ab", function() U.ai.sidekick.cli.quick.show("codebuddy") end, desc = "CodeBuddy" },
        { "<leader>ab", function() U.ai.sidekick.cli.quick.send("codebuddy", { msg = "{this}" }) end, mode = "x", desc = "CodeBuddy" },
      })
    end,
    ---@module "sidekick"
    ---@type sidekick.Config
    opts = {
      cli = {
        ---@type sidekick.win.Opts
        win = {
          ---@param terminal sidekick.cli.Terminal
          config = vim.schedule_wrap(function(terminal)
            if terminal:buf_valid() then
              vim.b[terminal.buf].user_lualine_filename = terminal.tool.name
            end

            vim.api.nvim_create_autocmd("FileType", {
              group = vim.api.nvim_create_augroup("sidekick_scrollback", { clear = false }),
              pattern = "sidekick_terminal",
              callback = function(ev)
                local buf = ev.buf
                local sb = terminal.scrollback
                if not (sb and sb.buf == buf) then
                  return
                end

                -- vim.b[buf].sidekick_scrollback = true
                -- vim.b[buf].sidekick_cli = vim.b[buf].sidekick_cli or terminal.tool -- `vim.w.sidekick_cli` does not need this kind of fix, use that instead
                vim.b[buf].user_lualine_filename = vim.b[buf].user_lualine_filename or terminal.tool.name

                if terminal.tool.name:find("^claude") then
                  vim.keymap.set("n", "J", function()
                    if vim.fn.search(vim.g.user_is_termux and "^● " or "^⏺ ", "W") == 0 then
                      LazyVim.warn("No more assistant messages", { title = "Sidekick" })
                    end
                  end, { buffer = buf, desc = "Jump to next assistant message (Sidekick)" })
                  vim.keymap.set("n", "K", function()
                    if vim.fn.search(vim.g.user_is_termux and "^● " or "^⏺ ", "Wb") == 0 then
                      LazyVim.warn("No more assistant messages", { title = "Sidekick" })
                    end
                  end, { buffer = buf, desc = "Jump to previous assistant message (Sidekick)" })

                  -- schedule to overwrite `]]` and `[[` defined in https://github.com/neovim/neovim/blob/520568f40f22d77e623ddda77cf751031774384b/runtime/lua/vim/_defaults.lua#L651-L656
                  vim.schedule(function()
                    if not vim.api.nvim_buf_is_valid(buf) then
                      return
                    end

                    -- jump to input/select prompt, save some `k` presses
                    if vim.api.nvim_get_current_buf() == buf then
                      vim.fn.search("❯", "Wb")
                    end

                    vim.keymap.set("n", "]]", function()
                      if vim.fn.search("^❯ ", "W") == 0 then
                        LazyVim.warn("No more user messages", { title = "Sidekick" })
                      end
                    end, { buffer = buf, desc = "Jump to next user message (Sidekick)" })
                    vim.keymap.set("n", "[[", function()
                      if vim.fn.search("^❯ ", "Wb") == 0 then
                        LazyVim.warn("No more user messages", { title = "Sidekick" })
                      end
                    end, { buffer = buf, desc = "Jump to previous user message (Sidekick)" })
                  end)
                elseif terminal.tool.name:find("^codex") then
                  -- TODO: duplicate code with claude
                  vim.keymap.set("n", "J", function()
                    if vim.fn.search("^• ", "W") == 0 then
                      LazyVim.warn("No more assistant messages", { title = "Sidekick" })
                    end
                  end, { buffer = buf, desc = "Jump to next assistant message (Sidekick)" })
                  vim.keymap.set("n", "K", function()
                    if vim.fn.search("^• ", "Wb") == 0 then
                      LazyVim.warn("No more assistant messages", { title = "Sidekick" })
                    end
                  end, { buffer = buf, desc = "Jump to previous assistant message (Sidekick)" })

                  vim.schedule(function()
                    if not vim.api.nvim_buf_is_valid(buf) then
                      return
                    end

                    if vim.api.nvim_get_current_buf() == buf then
                      vim.fn.search("› ", "Wb")
                    end

                    vim.keymap.set("n", "]]", function()
                      if vim.fn.search("^› ", "W") == 0 then
                        LazyVim.warn("No more user messages", { title = "Sidekick" })
                      end
                    end, { buffer = buf, desc = "Jump to next user message (Sidekick)" })
                    vim.keymap.set("n", "[[", function()
                      if vim.fn.search("^› ", "Wb") == 0 then
                        LazyVim.warn("No more user messages", { title = "Sidekick" })
                      end
                    end, { buffer = buf, desc = "Jump to previous user message (Sidekick)" })
                  end)
                elseif terminal.tool.name:find("^pi") then
                  vim.schedule(function()
                    if not vim.api.nvim_buf_is_valid(buf) then
                      return
                    end

                    if vim.api.nvim_get_current_buf() == buf then
                      -- https://github.com/qw457812/dotfiles/blob/c8e39a021ee14d17b1f3d3526f16ff4d227991b3/private_dot_pi/private_agent/extensions/prompt-editor/index.ts
                      local stopline = math.max(1, vim.fn.line(".") - 20)
                      local insert_pos = vim.fn.searchpos("^❯", "Wbn", stopline)
                      local normal_pos = vim.fn.searchpos("^❮", "Wbn", stopline)
                      local prompt_pos = insert_pos[1] > normal_pos[1] and insert_pos or normal_pos
                      if prompt_pos[1] > 0 then
                        vim.api.nvim_win_set_cursor(0, { prompt_pos[1], prompt_pos[2] - 1 })
                      end
                    end

                    -- https://github.com/qw457812/dotfiles/blob/555d55f91f12eea199cee9ed5b3ff13f0b54a9e5/private_dot_pi/private_agent/extensions/user-message.ts
                    U.keymap("n", { "]]", "J" }, function()
                      if vim.fn.search("^❯ ", "W") == 0 then
                        LazyVim.warn("No more user messages", { title = "Sidekick" })
                      end
                    end, { buffer = buf, desc = "Jump to next user message (Sidekick)" })
                    U.keymap("n", { "[[", "K" }, function()
                      if vim.fn.search("^❯ ", "Wb") == 0 then
                        LazyVim.warn("No more user messages", { title = "Sidekick" })
                      end
                    end, { buffer = buf, desc = "Jump to previous user message (Sidekick)" })
                  end)
                end
              end,
            })
          end),
          layout = is_narrow and "float" or "right", ---@type "float"|"left"|"bottom"|"top"|"right"
          ---@type vim.api.keyset.win_config
          float = {
            row = 0,
            col = is_narrow and 0 or vim.g.user_explorer_width,
            width = vim.o.columns - (is_narrow and 0 or (vim.g.user_explorer_width + 2)), -- 2 for border width (left + right)
            height = vim.o.lines - 3, -- see: U.snacks.win.fullscreen_height
            border = not is_narrow and { "│", " ", " ", " ", " ", " ", "│", "│" } or nil,
          },
          ---@type vim.api.keyset.win_config
          split = {
            width = math.max(80, math.floor(vim.o.columns * 0.6)),
            height = math.max(20, math.floor(vim.o.lines * 0.5)),
          },
          ---@type table<string, sidekick.cli.Keymap|false|nil>
          keys = {
            hide_ctrl_dot = false,
            hide_ctrl_z = { "<c-z>", "hide", mode = "nt" },
            hide_toggle_key = { sidekick_cli_toggle_key, "hide", mode = "nt" },
            down_ctrl_j = not is_narrow and { "<c-j>", "<Down>" } or false, -- this overrides the window navigation
            up_ctrl_k = not is_narrow and { "<c-k>", "<Up>" } or false, -- this overrides the window navigation
            -- down_ctrl_n = { "<c-n>", "<Down>" },
            -- up_ctrl_p = { "<c-p>", "<Up>" },
            -- prompt = { "<a-p>", "prompt" }, -- claude code uses <a-p> for its own functionality
            buffers = { "<a-b>", "buffers", mode = "nt" }, -- tmux prefix
            files = { "<a-f>", "files", mode = "nt" },
            blur_t = { "<c-o>", "blur" },
            blur_n = { "<c-o>", "blur", mode = "n" },
            -- blur_esc = {
            --   "<esc>",
            --   function(t)
            --     if not U.keymap.clear_ui_esc() then
            --       t:blur()
            --     end
            --   end,
            --   desc = "Clear UI or Blur",
            --   mode = "n",
            -- },
            term_enter = {
              "<esc>",
              function()
                if not U.keymap.clear_ui_esc() then
                  vim.cmd.startinsert()
                end
              end,
              desc = "Clear UI or Enter Terminal Mode",
              mode = "n",
            },
            newline = {
              "<S-CR>",
              function(t)
                t:send("\n")
              end,
            },
            -- we already have global mappings for window navigation (plugins.extras.util.mux)
            nav_down = vim.F.if_nil(vim.g.neovide, false) and nil, -- HACK: fix "'kitty @ kitten neighboring_window.py right' returned 1", same for nav_up and nav_right
            nav_up = vim.F.if_nil(vim.g.neovide, false) and nil,
            nav_right = vim.F.if_nil(vim.g.neovide, false) and nil,
            nav_left = vim.F.if_nil(vim.g.neovide, false) and nil, -- not necessary, but for consistency
            editor_open = {
              "<C-g>",
              function(t)
                local name = t.tool.name
                if
                  name:find("^claude")
                  or name:find("^codex")
                  or name:find("^opencode")
                  or name:find("^pi")
                  or name:find("^dsh")
                  or name:find("^codebuddy")
                  or name:find("^omp")
                then
                  U.ai.sidekick.cli.tools.actions.send_keys({ "<C-g>" })(t)
                  vim.cmd.startinsert()
                else
                  vim.api.nvim_feedkeys(vim.keycode("<C-g>"), "n", false)
                end
              end,
              mode = "n",
            },
            pageup_t = {
              "<PageUp>",
              function(t)
                local name = t.tool.name
                if name:find("^pi") or name:find("^claude") or name:find("^codex") then
                  vim.cmd.stopinsert()
                  vim.schedule(function()
                    vim.api.nvim_feedkeys(vim.keycode("<C-u>"), "n", false)
                  end)
                else
                  vim.api.nvim_feedkeys(vim.keycode("<PageUp>"), "n", false)
                end
              end,
              desc = "Scrollback and Scroll Up",
            },
            pagedown_t = {
              "<PageDown>",
              function(t)
                local name = t.tool.name
                if name:find("^pi") or name:find("^claude") or name:find("^codex") then
                  vim.cmd.stopinsert()
                  vim.schedule(function()
                    vim.api.nvim_feedkeys(vim.keycode("<C-d>"), "n", false)
                  end)
                else
                  vim.api.nvim_feedkeys(vim.keycode("<PageDown>"), "n", false)
                end
              end,
              desc = "Scrollback and Scroll Down",
            },
            pageup_n = {
              "<PageUp>",
              function()
                return "<C-u>"
              end,
              expr = true,
              mode = "n",
              desc = "Scroll Up",
            },
            pagedown_n = {
              "<PageDown>",
              function()
                return "<C-d>"
              end,
              expr = true,
              mode = "n",
              desc = "Scroll Down",
            },
          },
        },
        ---@type sidekick.cli.Mux
        mux = {
          enabled = true,
          dump = 10000,
        },
        ---@type table<string, sidekick.cli.Config|{}>
        tools = {
          claude = {
            env = {
              __AI_AGENT = "claude",
              __IS_CLAUDECODE_NVIM = "1", -- flag to make statusline shorter, see ~/.claude/statusline.sh
              NVIM_FLATTEN_NEST = "1", -- allow ctrl-g to edit prompt in nvim" to be nested for flatten.nvim
              CLAUDE_CODE_TMPDIR = vim.g.user_is_termux and vim.env.TMPDIR or "", -- https://github.com/anthropics/claude-code/issues/18342#issuecomment-3936122160
            },
            keys = {
              blur_t = false, -- claude code uses <c-o> for its own functionality
            },
          },
          codex = {
            cmd = {
              "codex",
              "-c",
              string.format('notify=["python3", "%s/.codex/notify.py"]', vim.fn.expand("~")),
              "--no-alt-screen", -- for https://github.com/folke/sidekick.nvim/blob/41dec4dcdf0c8fe17f5f2e9eeced4645a88afb0d/lua/sidekick/cli/session/tmux.lua#L194 (not sure if `--no-alt-screen` makes any difference)
            },
            env = {
              MANPAGER = "col -bx",
              __AI_AGENT = "codex",
            },
          },
          opencode = {
            env = {
              MANPAGER = "col -bx",
              __AI_AGENT = "opencode",
              NVIM_FLATTEN_NEST = "1",
              OPENCODE_THEME = "", -- undo https://github.com/folke/sidekick.nvim/blob/c302dbaf0fcbde909838b296719bbf84e3db6e20/lua/sidekick/config.lua#L119-L119
            },
            keys = {
              prompt = false, -- opencode uses <c-p> for its own functionality
              -- up_ctrl_p = false, -- opencode uses <c-p> for its own functionality
            },
          },
          pi = {
            env = {
              MANPAGER = "col -bx",
              __AI_AGENT = "pi",
              NVIM_FLATTEN_NEST = "1",
            },
            keys = {
              blur_t = false, -- pi uses <c-o> for its own functionality
              prompt = false, -- pi uses <c-p> for its own functionality
            },
          },
          codebuddy = {
            cmd = { "codebuddy" },
            is_proc = "\\<codebuddy\\>",
            url = "https://www.codebuddy.ai/cli",
            env = {
              __AI_AGENT = "codebuddy",
              __IS_CLAUDECODE_NVIM = "1", -- flag to make statusline shorter, see ~/.claude/statusline.sh
              NVIM_FLATTEN_NEST = "1",
            },
            keys = {
              blur_t = false, -- codebuddy uses <c-o> for its own functionality
            },
          },
          dsh = {
            cmd = { "dsh", "--profile", "dsh-tui" },
            is_proc = "\\<dsh\\>",
            url = "https://github.com/deepseek-ai/deepseek-harness",
            env = {
              __AI_AGENT = "dsh",
              NVIM_FLATTEN_NEST = "1",
            },
            keys = {
              blur_t = false, -- dsh uses <c-o> for its own functionality
              prompt = false, -- dsh uses <c-p> for its own functionality
            },
          },
          zaly = {
            cmd = { "zaly" },
            is_proc = "\\<zaly\\>",
            url = "https://github.com/folke/zaly",
            env = {
              MANPAGER = "col -bx",
              __AI_AGENT = "zaly",
              NVIM_FLATTEN_NEST = "1",
            },
          },
          omp = {
            cmd = { "omp" },
            is_proc = function(self, proc)
              if vim.fn.match(proc.cmd, [[\%(^\|\s\|/\)omp\%(-linux-arm64\)\?\%(\s\|$\)]]) == -1 then
                return false
              end
              -- Numbered Omp sessions share the same launch command; distinguish them by environment.
              return ((proc.env and proc.env.__SIDEKICK_OMP) or "omp") == self.name
            end,
            url = "https://github.com/can1357/oh-my-pi",
            env = {
              MANPAGER = "col -bx",
              __AI_AGENT = "omp",
              __SIDEKICK_OMP = "omp",
              NVIM_FLATTEN_NEST = "1",
            },
            keys = {
              blur_t = false,
              prompt = false,
              buffers = false,
            },
          },
          -- debug = { cmd = { "bash", "-c", "env | sort | bat -l env" } },
        },
        ---@type table<string, sidekick.context.Fn>
        context = {
          -- mirroring pi's at-paths extension
          file = function(ctx)
            local Loc = require("sidekick.cli.context.location")
            if not Loc.is_file(ctx.buf) then
              return
            end
            return "@" .. vim.fn.fnamemodify(vim.api.nvim_buf_get_name(ctx.buf), ":~")
          end,
        },
        ---@type table<string, sidekick.Prompt|string|fun(ctx:sidekick.context.ctx):(string?)>
        prompts = {
          refactor = "Please refactor {this} to be more maintainable",
          security = "Review {file} for security vulnerabilities",
          commit = "Commit only the staged changes",
          review_staged = "Review only the staged changes",
          review_unstaged = "Review only the unstaged changes",
        },
      },
      ui = {
        icons = {
          installed = "󰒲 ", -- 󰞃 󰯡
        },
      },
    },
    specs = {
      {
        "folke/snacks.nvim",
        optional = true,
        ---@module "snacks"
        ---@type snacks.Config
        opts = {
          picker = {
            sources = {
              select = {
                ---@type table<string, snacks.picker.Config|{}>
                kinds = {
                  -- https://github.com/folke/sidekick.nvim/blob/756882545e4fcb50185e3089ee77a67706951139/lua/sidekick/cli/ui/select.lua#L46
                  sidekick_cli = {
                    win = {
                      input = {
                        keys = {
                          [sidekick_cli_toggle_key] = { "close", mode = { "i", "n" }, desc = "Close (Sidekick)" },
                        },
                      },
                    },
                  },
                  -- https://github.com/folke/sidekick.nvim/blob/756882545e4fcb50185e3089ee77a67706951139/lua/sidekick/cli/ui/prompt.lua#L108
                  sidekick_prompt = {
                    layout = {
                      preset = function()
                        local layouts = { "vscode", "narrow" }
                        return layouts[math.random(#layouts)]
                      end,
                    },
                    win = {
                      input = {
                        keys = {
                          ["<c-y>"] = false,
                          ["y"] = false,
                          ["<localleader>y"] = { "yank" },
                        },
                      },
                    },
                  },
                },
              },
            },
          },
        },
      },
    },
  },

  {
    "folke/sidekick.nvim",
    optional = true,
    ---@param opts sidekick.Config
    opts = function(_, opts)
      U.ai.sidekick.cli.mux.psmux.setup(opts)
    end,
  },

  {
    "folke/sidekick.nvim",
    optional = true,
    ---@param opts sidekick.Config
    opts = function(_, opts)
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

      local tools = opts.cli.tools
      -- Omp emits reports inside tmux without probing, but tmux drops the bare OSCs.
      tools.omp.cmd = vim.list_extend({
        "python3",
        vim.fs.joinpath(vim.fn.stdpath("config"), "scripts", "sidekick-osc7501.py"),
      }, tools.omp.cmd)
      if vim.env.PI_PROGRAM_STATUS ~= "0" then
        -- pi-sidekick skips Pi's probe and wraps its reports for tmux DCS passthrough.
        tools.pi.cmd = { vim.fn.expand("~/.local/bin/pi-sidekick") }
        tools.pi.env.PI_SIDEKICK_OSC7501 = "1"
      end
    end,
  },

  {
    "folke/sidekick.nvim",
    optional = true,
    opts = function()
      local Terminal = require("sidekick.cli.terminal")

      -- HACK: resize window after opening sidekick terminal (split)
      -- see: https://github.com/folke/sidekick.nvim/pull/203
      -- https://github.com/folke/sidekick.nvim/blob/83b6815c0ed738576f101aad31c79b885c892e0f/lua/sidekick/cli/terminal.lua#L340-L378
      ---@param self sidekick.cli.Terminal
      Terminal.open_win = U.patch_func(Terminal.open_win, function(orig, self)
        local ret = orig(self)
        if self.opts.layout ~= "float" then
          vim.cmd("wincmd =")
        end
        return ret
      end)

      vim.api.nvim_create_autocmd("BufWinEnter", {
        group = vim.api.nvim_create_augroup("fix_sidekick_render", { clear = false }),
        callback = function(ev)
          if vim.bo[ev.buf].filetype ~= "sidekick_terminal" then
            return
          end
          local win = vim.fn.bufwinid(ev.buf)
          if win == -1 then
            return
          end
          vim.schedule(function() -- schedule to make sure `vim.w.sidekick_cli` is set
            if not vim.api.nvim_win_is_valid(win) then
              return
            end
            local tool = vim.w[win].sidekick_cli
            if not tool then
              return
            end
            if tool.name:find("^opencode") then
              -- HACK: fix opencode render issue by showing then hiding line numbers
              vim.wo[win][0].number = true -- vim.wo.number will be restored to the original value for some unknown reason
            elseif tool.name:find("^claude") then
              -- local session_id = assert(vim.w[win].sidekick_session_id)
              -- local terminal = assert(Terminal.get(session_id))
              -- -- HACK: fix claude render issue by ctrl-o twice
              -- if not vim.w[win].user_sidekick_claude_render_fixing then
              --   vim.w[win].user_sidekick_claude_render_fixing = true
              --   vim.defer_fn(function()
              --     if vim.fn.mode() ~= "t" then -- do not ctrl-o twice when <c-q> U.ai.sidekick.cli.scrollback
              --       vim.w[win].user_sidekick_claude_render_fixing = nil
              --       return
              --     end
              --     U.ai.sidekick.cli.tools.actions.send_keys({ "<C-o>" })(terminal)
              --     U.ai.sidekick.cli.tools.actions.send_keys({ "<C-o>" })(terminal)
              --     vim.schedule(function()
              --       vim.w[win].user_sidekick_claude_render_fixing = nil
              --     end)
              --   end, 10)
              -- end
            end
          end)
        end,
      })

      -- rarely, `/` triggers blink.cmp when using Pi in the sidekick (terminal mode), not sure why
      vim.api.nvim_create_autocmd("FileType", {
        group = vim.api.nvim_create_augroup("sidekick_disable_blink_cmp", { clear = false }),
        pattern = "sidekick_terminal",
        callback = function(ev)
          vim.b[ev.buf].completion = false
        end,
      })

      -- opencode does not have scrollback since its `native_scroll` is `true`
      vim.api.nvim_create_autocmd("FileType", {
        group = vim.api.nvim_create_augroup("sidekick_opencode_norm", { clear = false }),
        pattern = "sidekick_terminal",
        -- schedule_wrap since `vim.w.sidekick_cli` and `vim.w.sidekick_session_id` is set after `vim.bo.filetype`
        -- see: https://github.com/folke/sidekick.nvim/blob/83b6815c0ed738576f101aad31c79b885c892e0f/lua/sidekick/cli/terminal.lua#L153-L157
        ---@param ev vim.api.keyset.create_autocmd.callback_args
        callback = vim.schedule_wrap(function(ev)
          local buf = ev.buf
          if not vim.api.nvim_buf_is_valid(buf) then
            return
          end
          local win = vim.fn.bufwinid(buf)
          if win == -1 then
            return
          end
          local tool = assert(vim.w[win].sidekick_cli)
          local session_id = assert(vim.w[win].sidekick_session_id)
          local terminal = assert(Terminal.get(session_id))
          -- TODO: claude code without mux enabled also needs keymaps created here
          if not tool.name:find("^opencode") then
            return
          end

          -- putting opencode keymaps in `opts.cli.tools.opencode.keys` causes errors, related to `mode = "n"`
          -- putting opencode keymaps in `opts.cli.win.keys` needs fallbacks for other tools
          U.keymap("n", { "<C-u>", "u" }, function()
            U.ai.sidekick.cli.tools.opencode.actions.norm_messages_scroll("u")(terminal)
          end, { buffer = buf, desc = "Messages Scroll Up (Sidekick)" })
          U.keymap("n", { "<C-d>", "d" }, function()
            U.ai.sidekick.cli.tools.opencode.actions.norm_messages_scroll("d")(terminal)
          end, { buffer = buf, desc = "Messages Scroll Down (Sidekick)" })

          vim.keymap.set("n", "gg", function()
            U.ai.sidekick.cli.tools.opencode.actions.norm_messages_edge("top")(terminal)
          end, { buffer = buf, desc = "Go to top, or first message (Sidekick)" })
          vim.keymap.set("n", "G", function()
            U.ai.sidekick.cli.tools.opencode.actions.norm_messages_edge("bottom")(terminal)
          end, { buffer = buf, desc = "Go to bottom, or last message (Sidekick)" })

          -- schedule is needed to overwrite `]]` and `[[` defined in https://github.com/neovim/neovim/blob/520568f40f22d77e623ddda77cf751031774384b/runtime/lua/vim/_defaults.lua#L651-L656
          vim.keymap.set("n", "]]", function()
            U.ai.sidekick.cli.tools.actions.send_keys({ "<A-j>" })(terminal)
          end, { buffer = buf, desc = "Jump to next user message (Sidekick)" })
          vim.keymap.set("n", "[[", function()
            U.ai.sidekick.cli.tools.actions.send_keys({ "<A-k>" })(terminal)
          end, { buffer = buf, desc = "Jump to previous user message (Sidekick)" })

          -- TODO: more useful keymaps: https://opencode.ai/docs/keybinds/
        end),
      })

      -- work-around for pi-vim auto insert
      vim.api.nvim_create_autocmd("TermEnter", {
        group = vim.api.nvim_create_augroup("sidekick_pi_vi_mode", { clear = true }),
        callback = function(ev)
          local buf = ev.buf
          if vim.bo[buf].filetype ~= "sidekick_terminal" then
            return
          end
          local win = vim.fn.bufwinid(buf)
          if win == -1 then
            return
          end
          local tool = vim.w[win].sidekick_cli
          if not tool or not tool.name:find("^pi") then
            return
          end
          vim.defer_fn(function()
            if not (vim.api.nvim_get_current_buf() == buf and vim.api.nvim_get_current_win() == win) then
              return
            end
            -- pi prompt-editor uses ❮ for normal mode prefix and ❯ for insert mode prefix
            -- https://github.com/qw457812/dotfiles/blob/4e28970c14da2e0f9aab8b18014ef5d7c309235d/private_dot_pi/private_agent/extensions/prompt-editor/index.ts
            local cursor_row = vim.api.nvim_win_get_cursor(win)[1]
            for row = cursor_row, math.max(1, cursor_row - 20), -1 do
              local line = vim.api.nvim_buf_get_lines(buf, row - 1, row, false)[1] or ""
              if line:match("^❮") then
                vim.api.nvim_feedkeys("i", "n", false)
                return
              elseif line:match("^❯") then
                return
              end
            end
          end, 10)
        end,
      })

      Snacks.util.set_hl({
        SidekickCliInstalled = "Comment",
        SidekickCliIndicatorTerminal = "lualine_c_filename_terminal",
        SidekickCliIndicatorScrollback = { fg = "#FF007C", bold = true },
      })

      -- shown indicator when the sidekick window is focused
      -- https://github.com/folke/snacks.nvim/blob/3c2d79162f8174d5e1c33539a72025a25f4af590/lua/snacks/zen.lua#L69-L80
      Snacks.config.style("sidekick_indicator", {
        text = function()
          return ("▍ %s    "):format((vim.w.sidekick_cli or {}).name or "sidekick")
        end,
        minimal = true,
        enter = false,
        focusable = false,
        height = 1,
        relative = "win",
        zindex = 51, -- sidekick_terminal + 1
        row = 0, -- 1
        col = -1,
        backdrop = false,
        bo = { filetype = "sidekick_indicator" },
      })

      -- https://github.com/folke/snacks.nvim/blob/3c2d79162f8174d5e1c33539a72025a25f4af590/lua/snacks/zen.lua#L160-L204
      local indicator_group = vim.api.nvim_create_augroup("sidekick_indicator", { clear = true })
      vim.api.nvim_create_autocmd("WinEnter", {
        group = indicator_group,
        callback = function()
          local win = vim.api.nvim_get_current_win()
          if not vim.w[win].sidekick_cli then
            return
          end
          if vim.w[win].user_sidekick_indicator then
            return -- already shown (likely not needed, but kept as a safeguard)
          end

          local indicator = Snacks.win({ show = false, style = "sidekick_indicator" })
          ---@diagnostic disable-next-line: invisible
          indicator:open_buf()
          local lines = vim.api.nvim_buf_get_lines(indicator.buf, 0, -1, false)
          indicator.opts.width = vim.api.nvim_strwidth(lines[1] or "")
          indicator:show()
          vim.w[win].user_sidekick_indicator = { win = indicator.win }

          ---@param w number
          ---@param is_sb boolean
          local function winhl(w, is_sb)
            local hl = is_sb and "SidekickCliIndicatorScrollback" or "SidekickCliIndicatorTerminal"
            vim.wo[w][0].winhighlight = "NormalFloat:" .. hl
          end

          -- schedule for vim.fn.mode()
          vim.schedule(function()
            if indicator:win_valid() then
              winhl(indicator.win, vim.fn.mode() ~= "t")
            end
          end)
          indicator:on("TermEnter", function(self)
            if vim.w.sidekick_cli and self:win_valid() then
              winhl(self.win, false)
            end
          end)
          indicator:on("TermLeave", function(self)
            if vim.w.sidekick_cli and self:win_valid() then
              winhl(self.win, true)
            end
          end)
        end,
      })

      vim.api.nvim_create_autocmd("WinLeave", {
        group = indicator_group,
        callback = function()
          if not vim.w.sidekick_cli then
            return
          end
          local indicator = vim.w.user_sidekick_indicator
          if indicator then
            vim.w.user_sidekick_indicator = nil
            vim.api.nvim_win_close(indicator.win, false)
          end
        end,
      })
    end,
  },

  {
    "LazyVim/LazyVim",
    opts = function()
      local tmpdir = (vim.env.TMPDIR or "/tmp"):gsub("/$", "")
      local wintmp = (vim.env.TMP or vim.env.TEMP or ""):gsub("\\", "/"):gsub("/$", "")
      vim.api.nvim_create_autocmd("BufRead", {
        group = vim.api.nvim_create_augroup("ai_cli_prompt", { clear = true }),
        pattern = {
          tmpdir .. "/claude-prompt-*.md", -- claude code
          vim.fn.resolve("/tmp/claude-prompt-*.md"), -- claude code
          tmpdir .. "/[0-9]*.md", -- https://github.com/sst/opencode/blob/041353f4ff992e7be4455eaf6e71f492a97a123f/packages/opencode/src/cli/cmd/tui/util/editor.ts#L12
          tmpdir .. "/.*.md", -- https://github.com/openai/codex/blob/f6b563ec6403392aadbc31f449226aaabd881c01/codex-rs/tui/src/external_editor.rs#L60
          tmpdir .. "/pi-editor-*/prompt.md", -- https://github.com/earendil-works/pi/blob/75e6123aba58342d5e464c5b8417effa3dc441d2/packages/coding-agent/src/modes/interactive/external-editor.ts#L14-L15
          wintmp .. "/pi-editor-*/prompt.md",
          tmpdir .. "/omp-editor-*.omp.md", -- https://github.com/can1357/oh-my-pi/blob/f94a57db67fa91670ef89787e5f9ea4bf547848f/packages/coding-agent/src/utils/external-editor.ts#L83-L84
          tmpdir .. "/dsh-tui-prompt-*/input.md", -- https://github.com/ccch1mneyyy/dsh-TUI/blob/d7ba76d70dfcf3821268ae3d1e116160dabd62f1/src/utils/externalEditor.ts#L251-L253
          tmpdir .. "/codebuddy_edit_*.md",
        },
        once = true,
        callback = function(ev)
          vim.opt_local.wrap = true
          vim.diagnostic.enable(false, { bufnr = ev.buf })

          -- for "Show last response in external editor"
          if ev.match:match("/claude%-prompt%-.+%.md$") then
            vim.schedule(function()
              vim.cmd("normal! G")
            end)
          end

          -- vim.keymap.set("n", "<Esc>", function()
          --   if not U.keymap.clear_ui_esc() then
          --     vim.cmd([[quitall]])
          --   end
          -- end, { buffer = ev.buf, desc = "Clear UI or Exit" })

          vim.keymap.set({ "n", "i" }, "<C-s>", function()
            vim.cmd([[wqa]])
          end, { buffer = ev.buf, desc = "Save and Exit" })

          vim.api.nvim_create_autocmd({ "InsertLeave", "TextChanged" }, {
            group = vim.api.nvim_create_augroup("ai_cli_prompt_autowrite", { clear = true }),
            buffer = ev.buf,
            callback = function()
              vim.api.nvim_buf_call(ev.buf, function()
                vim.cmd("silent! noautocmd lockmarks write")
              end)
            end,
          })
        end,
      })

      vim.api.nvim_create_autocmd("BufRead", {
        group = vim.api.nvim_create_augroup("my_pi_extension_pager", { clear = true }),
        pattern = {
          tmpdir .. "/pi-extension-pager-*/*", -- https://github.com/qw457812/dotfiles/blob/6dd88d5a84d4c3beeea754faf2b8f82d452ea874/private_dot_pi/private_agent/extensions/skill-visibility.ts
          tmpdir .. "/omp-extension-pager-*/*",
        },
        once = true,
        callback = function(ev)
          vim.bo[ev.buf].modifiable = false
          vim.diagnostic.enable(false, { bufnr = ev.buf })
        end,
      })

      vim.api.nvim_create_autocmd("FileType", {
        pattern = "markdown",
        callback = function(ev)
          local path = vim.api.nvim_buf_get_name(ev.buf)
          if
            path:match("/CLAUDE%.md$")
            or path:match("/CLAUDE%.local%.md$")
            or path:match("/AGENTS%.md$")
            or path:match("/AGENTS%.override%.md$")
            or path:match("/SKILL%.md$")
            or path:find("/%.claude/rules/")
          then
            vim.diagnostic.enable(false, { bufnr = ev.buf })
          end
        end,
      })
    end,
  },

  -- sidekick nes
  {
    "folke/sidekick.nvim",
    optional = true,
    event = "LazyFile",
    keys = function(_, keys)
      if vim.g.user_distinguish_ctrl_i_tab or vim.g.user_is_termux then
        table.insert(keys, {
          "<tab>",
          LazyVim.cmp.map({ "ai_nes" }, function()
            vim.cmd("wincmd w")
          end),
          desc = "Jump/Apply Next Edit Suggestions or Next Window (Sidekick)",
        })
      end
      return keys
    end,
    ---@param opts sidekick.Config
    opts = function(_, opts)
      if copilot_available then
        U.toggle.ai_cmps.sidekick_nes = Snacks.toggle({
          name = "Sidekick NES",
          get = function()
            return require("sidekick.nes").enabled
          end,
          set = function(state)
            require("sidekick.nes").enable(state)
          end,
        })
      else
        opts.nes = opts.nes or {}
        opts.nes.enabled = false
      end

      return U.extend_tbl(opts, {
        nes = {
          clear = {
            esc = false, -- handled by U.keymap.clear_ui_esc()
          },
        },
      } --[[@as sidekick.Config]])
    end,
    specs = {
      copilot_available and vim.g.ai_cmp and not LazyVim.has_extra("ai.copilot") and {
        "saghen/blink.cmp",
        optional = true,
        dependencies = "fang2hou/blink-copilot",
        opts = {
          sources = {
            default = { "copilot" },
            providers = {
              copilot = {
                module = "blink-copilot",
                score_offset = 100,
                async = true,
              },
            },
          },
        },
      } or { import = "foobar", enabled = false }, -- dummy import
    },
  },

  {
    "neovim/nvim-lspconfig",
    ---@param opts PluginLspOpts
    opts = function(_, opts)
      local servers = opts.servers
      if servers.copilot then
        servers.copilot = servers.copilot == true and {} or servers.copilot
        if vim.g.user_is_termux then
          -- latest version of copilot-language-server failed to start on termux
          -- using `npm install -g @github/copilot-language-server@1.380.0`
          -- tested `copilot-language-server --version` without errors
          servers.copilot.mason = false
        end
        servers.copilot.root_dir = function(bufnr, on_dir)
          local root = LazyVim.root({ buf = bufnr })
          on_dir(root ~= vim.uv.cwd() and root or vim.fs.root(bufnr, vim.lsp.config.copilot.root_markers))
        end

        if servers.copilot.enabled ~= false then
          U.toggle.ai_cmps.copilot = Snacks.toggle({
            name = "copilot-language-server",
            get = function()
              return vim.lsp.is_enabled("copilot")
            end,
            set = function(state)
              vim.lsp.enable("copilot", state)
            end,
          })
        end
      end
    end,
  },

  -- ===========================================================================
  -- ALL LAZY SPECS BELOW ARE UNUSED
  -- ===========================================================================

  {
    "zbirenbaum/copilot.lua",
    optional = true,
    opts = {
      root_dir = function()
        return LazyVim.root()
      end,
      filetypes = { ["*"] = true },
    },
  },
  {
    "zbirenbaum/copilot.lua",
    optional = true,
    opts = function()
      U.toggle.ai_cmps.copilot_lua = Snacks.toggle({
        name = "copilot.lua",
        get = function()
          return not require("copilot.client").is_disabled()
        end,
        set = function(state)
          if state then
            require("copilot.command").enable()
          else
            require("copilot.command").disable()
          end
        end,
      })
    end,
  },

  {
    "Exafunction/codeium.nvim",
    optional = true,
    opts = function()
      local Source = require("codeium.source")

      U.toggle.ai_cmps.codeium = Snacks.toggle({
        name = "Codeium",
        get = function()
          return not vim.g.user_codeium_disable
        end,
        set = function(state)
          vim.g.user_codeium_disable = not state
        end,
      })

      -- HACK: toggle, see: https://github.com/Exafunction/codeium.nvim/issues/136#issuecomment-2127891793
      Source.is_available = U.patch_func(Source.is_available, function(orig, self)
        return not vim.g.user_codeium_disable and orig(self)
      end)
    end,
    specs = {
      {
        "nvim-cmp",
        optional = true,
        opts = function(_, opts)
          for _, source in ipairs(opts.sources or {}) do
            if source.name == "codeium" then
              source.priority = 99 -- lower than copilot
              break
            end
          end
        end,
      },
      {
        "saghen/blink.cmp",
        optional = true,
        opts = function(_, opts)
          if vim.tbl_get(opts, "sources", "providers", "codeium", "score_offset") then
            opts.sources.providers.codeium.score_offset = 99 -- lower than copilot
          end
        end,
      },
      {
        "folke/noice.nvim",
        optional = true,
        opts = function(_, opts)
          opts.routes = vim.list_extend(opts.routes or {}, {
            {
              filter = {
                event = "msg_show",
                find = "^%[codeium/codeium%] ",
              },
              opts = { skip = true },
            },
            {
              filter = {
                event = "notify",
                find = "^completion request failed$",
              },
              opts = { skip = true },
            },
          })
        end,
      },
    },
  },

  {
    "CopilotC-Nvim/CopilotChat.nvim",
    optional = true,
    cmd = { "CopilotChatModels", "CopilotChatPrompts" },
    dependencies = {
      { "MeanderingProgrammer/render-markdown.nvim", optional = true, ft = "copilot-chat" },
    },
    -- stylua: ignore
    keys = {
      { "<leader>aa", mode = { "n", "x" }, false },
      { "<leader>ax", mode = { "n", "x" }, false },
      { "<leader>ap", mode = { "n", "x" }, false },
      { "<leader>aq", mode = { "n", "x" }, false },
      {
        "<leader>app",
        mode = { "n", "x" },
        function()
          local copilot_chat = require("CopilotChat")
          copilot_chat.open()

          -- copied from: https://github.com/CopilotC-Nvim/CopilotChat.nvim/blob/294bcb620ff66183e142cd8a43a7c77d5bc77a16/lua/CopilotChat/ui/chat.lua#L366-L375
          local chat = copilot_chat.chat
          if chat:focused() and vim.bo[chat.bufnr].modifiable then
            vim.cmd("startinsert!") -- add `!`
          end
        end,
        desc = "Chat",
      },
      { "<leader>apa", function() require("CopilotChat").select_prompt() end, desc = "Prompt Actions", mode = { "n", "x" } },
      { "<localleader>c", function() require("CopilotChat").reset() end, desc = "Clear", mode = { "n", "x" }, ft = "copilot-chat" },
      { "<localleader>m", "<cmd>CopilotChatModels<cr>", desc = "Switch Model", ft = "copilot-chat" },
      { "<localleader>s", "<cmd>CopilotChatStop<cr>", desc = "Stop", ft = "copilot-chat" },
    },
    opts = function(_, opts)
      vim.api.nvim_create_autocmd("FileType", {
        pattern = "copilot-chat",
        callback = function(ev)
          -- see: https://github.com/LazyVim/LazyVim/pull/5754
          -- path sources triggered by "/" interfere with CopilotChat commands
          vim.b[ev.buf].user_blink_path = false

          vim.keymap.set(
            "n",
            "<Esc>",
            U.keymap.clear_ui_or_unfocus_esc,
            { buffer = ev.buf, desc = "Clear UI or Unfocus (CopilotChat)" }
          )
        end,
      })

      return U.extend_tbl(opts, {
        -- model = "claude-sonnet-4.5",
        -- show_help = false,
        language = "Chinese",
        -- stylua: ignore
        mappings = {
          reset            = { normal = "<localleader>c"  },
          toggle_sticky    = { normal = "<localleader>p"  },
          clear_stickies   = { normal = "<localleader>x"  },
          accept_diff      = { normal = "<localleader>a"  },
          jump_to_diff     = { normal = "<localleader>j"  },
          quickfix_answers = { normal = "<localleader>qa" },
          quickfix_diffs   = { normal = "<localleader>qd" },
          yank_diff        = { normal = "<localleader>y"  },
          show_diff        = { normal = "<localleader>d"  },
          show_info        = { normal = "<localleader>i"  },
          show_help        = { normal = "g?"              },
        },
        headers = {
          user = "##   User ",
          assistant = "##   Copilot ",
          tool = "## 󱁤  Tool ",
        },
        window = {
          layout = function()
            return vim.o.columns >= 120 and "vertical" or "horizontal"
          end,
        },
      } --[[@as CopilotChat.config.Config]])
    end,
    specs = {
      {
        "folke/which-key.nvim",
        opts = {
          spec = {
            {
              mode = { "n", "x" },
              { "<leader>ap", group = "copilot" },
            },
          },
        },
      },
      {
        "folke/edgy.nvim",
        optional = true,
        opts = function(_, opts)
          if vim.o.columns >= 120 then
            return
          end
          opts.right = opts.right or {}
          local copilot_chat_view
          for i, view in ipairs(opts.right) do
            if view.ft == "copilot-chat" then
              copilot_chat_view = table.remove(opts.right, i)
              break
            end
          end
          if copilot_chat_view then
            opts.bottom = opts.bottom or {}
            copilot_chat_view.size = { height = 0.4 }
            table.insert(opts.bottom, copilot_chat_view)
          end
        end,
      },
    },
  },
}
