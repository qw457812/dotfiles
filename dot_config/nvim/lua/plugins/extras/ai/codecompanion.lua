---@return boolean True if focus changed, false otherwise
local function focus_last_chat()
  local chat = require("codecompanion").last_chat()
  if not (chat and chat.ui:is_visible()) then
    return false
  end
  local input = chat.ui.input
  vim.api.nvim_set_current_win(input and input:is_visible() and input.winnr or chat.ui.winnr)
  U.stop_visual_mode()
  -- vim.cmd("startinsert!")
  return true
end

---@type LazySpec
return {
  {
    "olimorris/codecompanion.nvim",
    cmd = { "CodeCompanion", "CodeCompanionCLI" },
    keys = {
      {
        "<leader>am",
        -- "<cmd>CodeCompanionChat Toggle<CR>",
        function()
          -- https://github.com/olimorris/codecompanion.nvim/blob/3f7fd6292b9d43d38e9760f43b581652210b0349/lua/codecompanion/init.lua#L178-L192
          if not focus_last_chat() then
            require("codecompanion").toggle()
          end
        end,
        desc = "CodeCompanion",
        -- mode = { "n", "x" }, -- not working in visual mode, using `:CodeCompanionChat Add` instead
      },
      {
        "<leader>am",
        function()
          vim.cmd("CodeCompanionChat Add")
          focus_last_chat()
        end,
        desc = "CodeCompanion",
        mode = "x",
      },
      {
        "<leader>anf",
        function()
          require("codecompanion").toggle({
            window_opts = {
              layout = "float",
              height = 0.8,
              width = 0.8,
              border = "rounded",
              title = "   CodeCompanion ",
            },
          })
        end,
        desc = "Floating",
      },
      { "<leader>ani", "<cmd>CodeCompanion<CR>", desc = "Inline", mode = { "n", "x" } },
      { "<leader>ana", "<cmd>CodeCompanionActions<CR>", desc = "Actions", mode = { "n", "x" } },
      { "<leader>anr", "<cmd>CodeCompanionCodeReview<CR>", desc = "Code Review" },
      {
        "<leader>anh",
        function()
          require("codecompanion").sessions()
        end,
        desc = "Chat Sessions",
      },
      { "<leader>ann", "<cmd>CodeCompanionChat<CR>", desc = "New Chat", mode = { "n", "x" } },
      {
        "<leader>anc",
        "<cmd>CodeCompanionChat adapter=claude_code<CR>",
        desc = "Claude Code ACP",
        mode = { "n", "x" },
      },
      { "<leader>anp", "<cmd>CodeCompanionChat adapter=pi<CR>", desc = "Pi ACP", mode = { "n", "x" } },
      { "<leader>anw", "<cmd>CodeCompanionChat adapter=neuralwatt<CR>", desc = "Neuralwatt", mode = { "n", "x" } },
      {
        "<leader>anl",
        function()
          require("codecompanion").cli({ prompt = true })
        end,
        desc = "CLI Prompt (Pi)",
        mode = { "n", "x" },
      },
    },
    opts = {
      adapters = {
        http = {
          neuralwatt = function()
            return require("codecompanion.adapters").extend("openai_compatible", {
              name = "neuralwatt",
              formatted_name = "Neuralwatt",
              env = {
                api_key = "NEURALWATT_API_KEY",
                url = "https://api.neuralwatt.com/v1",
                chat_url = "/chat/completions",
                models_endpoint = "/models",
              },
              schema = {
                model = {
                  default = "deepseek-v4.1-flash",
                },
              },
            })
          end,
          extend = {
            copilot = {
              schema = {
                model = {
                  -- https://docs.github.com/en/copilot/concepts/billing/copilot-requests#model-multipliers
                  default = "gpt-5-mini",
                },
              },
            },
          },
        },
        acp = {
          -- requires `npm i -g @agentclientprotocol/claude-agent-acp`
          claude_code = function()
            return require("codecompanion.adapters").extend("claude_code", {
              env = (function()
                local env = vim.deepcopy(U.ai.claude.provider.payg.neuralwatt)
                for k, v in pairs(env) do
                  if v == "" then
                    env[k] = nil
                  end
                end
                return env
              end)(),
            })
          end,
          -- requires `pi-acp` on PATH, e.g. `npm install -g pi-acp`
          pi = function()
            local helpers = require("codecompanion.adapters.acp.helpers")
            return {
              name = "pi",
              formatted_name = "Pi",
              type = "acp",
              roles = { llm = "assistant", user = "user" },
              opts = { vision = true },
              env = {
                PI_SKIP_VERSION_CHECK = "1",
              },
              commands = {
                default = { "pi-acp" },
              },
              defaults = {
                mcpServers = {},
                timeout = 20000,
                session_config_options = {
                  model = "openai-codex/gpt-6-luna",
                  thought_level = "max",
                },
              },
              parameters = {
                protocolVersion = 1,
                clientCapabilities = {
                  fs = { readTextFile = true, writeTextFile = true },
                },
                clientInfo = {
                  name = "CodeCompanion.nvim",
                  version = "1.0.0",
                },
              },
              handlers = {
                lifecycle = {
                  setup = function()
                    return true
                  end,
                  auth = function()
                    return true
                  end,
                  on_exit = function() end,
                },
                request = {
                  build_messages = helpers.build_messages,
                },
              },
            }
          end,
        },
      },
      interactions = {
        inline = {
          adapter = "neuralwatt",
        },
        chat = {
          adapter = vim.fn.executable("pi-acp") == 1 and "pi" or "neuralwatt",
          sessions = {
            autosave = true,
          },
          slash_commands = {
            fetch = {
              opts = {
                adapter = vim.g.user_is_termux and "jina" or nil,
              },
            },
            fork = {
              opts = {
                auto_save_session = true,
              },
            },
          },
          roles = {
            ---@param adapter CodeCompanion.HTTPAdapter|CodeCompanion.ACPAdapter
            ---@return string
            llm = function(adapter)
              return adapter.formatted_name
            end,
            user = "User",
          },
          tools = {
            fetch_webpage = {
              opts = {
                adapter = vim.g.user_is_termux and "jina" or nil,
              },
            },
            run_command = {
              opts = {
                safe_commands = { "git status", "git log", "git diff", "ls", "pwd", "rg" },
              },
            },
            opts = {
              approval_mode = "auto",
            },
          },
          -- stylua: ignore
          keymaps = {
            options                = { modes = { n = { "g?", "<localleader>?" } } },
            regenerate             = { modes = { n = "<localleader>r" } },
            close                  = { modes = { n = "<localleader>C", i = {} } },
            stop                   = { modes = { n = "<localleader>s" } },
            clear                  = { modes = { n = "<localleader>c" } },
            codeblock              = { modes = { n = "<localleader>`" } },
            yank_code              = { modes = { n = "<localleader>y" } },
            sync_all               = { modes = { n = "<localleader>ba" } },
            sync_diff              = { modes = { n = "<localleader>bd" } },
            next_chat              = { modes = { n = "<localleader>j" } },
            previous_chat          = { modes = { n = "<localleader>k" } },
            change_adapter         = { modes = { n = "<localleader>m" } },
            fold_code              = { modes = { n = "<localleader>f" } },
            debug                  = { modes = { n = "<localleader>D" } },
            system_prompt          = { modes = { n = "<localleader>P" } },
            rules                  = { modes = { n = "<localleader>M" } },
            clear_approvals        = { modes = { n = "<localleader>X" } },
            yolo_mode              = { modes = { n = "<localleader>Y" } },
            goto_file_under_cursor = { modes = { n = "<localleader>F" } },
            copilot_stats          = { modes = { n = "<localleader>S" } },
            tool_call_details      = { modes = { n = "gk" } },
            scroll_chat_down       = { modes = { n = "J", i = "<C-f>" } },
            scroll_chat_up         = { modes = { n = "K", i = "<C-b>" } },
            _btw                   = { modes = { n = "<localleader>B" } },
          },
        },
        cli = {
          agent = "pi",
          agents = {
            pi = {
              cmd = "env",
              args = {
                "MANPAGER=col -bx",
                "__AI_AGENT=pi",
                "NVIM_FLATTEN_NEST=1",
                "pi",
              },
              resume_args = { "--continue" },
              description = "Pi CLI",
            },
          },
          opts = {
            auto_insert = true,
          },
        },
        shared = {
          keymaps = {
            view_diff = { modes = { n = "<localleader>d" } },
            always_accept = { modes = { n = "<localleader>A" } },
            accept_change = { modes = { n = "<CR>" } },
            reject_change = { modes = { n = "<C-C>" } },
            cancel = { modes = { n = "<localleader>x" } },
            next_hunk = { modes = { n = "]h" } },
            previous_hunk = { modes = { n = "[h" } },
          },
        },
      },
      rules = {
        pi = {
          description = "Pi's context files not covered by the default group",
          files = {
            "~/.pi/agent/AGENTS.md",
            "~/.pi/agent/AGENTS.override.md",
            "~/.pi/agent/AGENTS.local.md",
            "AGENTS.override.md",
            "AGENTS.local.md",
          },
        },
        opts = {
          chat = {
            autoload = { "default", "pi" },
            ---@param chat CodeCompanion.Chat
            ---@return boolean
            enabled = function(chat)
              return chat.adapter ~= nil and chat.adapter.type ~= "acp"
            end,
          },
        },
      },
      skills = {
        dirs = {
          "~/.config/codecompanion/skills",
          ".codecompanion/skills",
          "~/.agents/skills",
          ".agents/skills",
          "~/.claude/skills",
          ".claude/skills",
          "~/.pi/agent/skills",
          ".pi/skills",
        },
      },
      display = {
        action_palette = {
          provider = "default",
        },
        chat = {
          -- show_settings = true,
          -- start_in_insert_mode = true,
          input = { layout = "split" },
          window = {
            layout = vim.o.columns >= 120 and "vertical" or "horizontal",
            height = 0.5,
            width = 0.4,
          },
        },
      },
      opts = {
        language = "Chinese",
      },
    },
  },
  {
    "folke/which-key.nvim",
    opts = {
      spec = {
        {
          mode = { "n", "x" },
          { "<leader>an", group = "codecompanion" },
        },
      },
    },
  },
  {
    "olimorris/codecompanion.nvim",
    optional = true,
    opts = function()
      -- `opts.interactions.chat.tools.opts.default_tools` applies to every adapter, so load
      -- tools here instead to skip ACP chats (their agent provides its own)
      vim.api.nvim_create_autocmd("User", {
        group = vim.api.nvim_create_augroup("codecompanion_tools", { clear = true }),
        pattern = "CodeCompanionChatCreated",
        callback = function(ev)
          local chat = require("codecompanion").buf_get_chat(ev.data.bufnr)
          if not chat or not chat.adapter or chat.adapter.type == "acp" then
            return
          end
          for _, tool in ipairs({
            "agent",
            "web_search",
            "fetch_webpage",
            -- "search_help",
            -- "memory",
          }) do
            chat.tool_registry:add(tool)
          end
        end,
      })

      vim.api.nvim_create_autocmd("FileType", {
        group = vim.api.nvim_create_augroup("codecompanion_keymaps", { clear = true }),
        pattern = { "codecompanion", "codecompanion_chat_input" },
        callback = function(ev)
          local buf = ev.buf
          vim.b[buf].user_blink_path = false
          vim.b[buf].user_lualine_filename = "codecompanion"

          vim.keymap.set("n", "<Esc>", function()
            local chat = require("codecompanion").buf_get_chat(buf)
            U.keymap.clear_ui_or_unfocus_esc({
              exclude = function(win)
                return win == (chat and chat.ui.winnr)
                  or win == (chat and chat.ui.input and chat.ui.input.winnr)
                  or U.is_floating_win(win)
              end,
            })
          end, { buffer = buf, desc = "Clear UI or Unfocus (CodeCompanion)" })

          vim.api.nvim_create_autocmd("BufLeave", {
            group = vim.api.nvim_create_augroup("codecompanion_keymaps_" .. buf, { clear = true }),
            buffer = buf,
            callback = function()
              -- for i_<C-C>
              vim.cmd("stopinsert")
            end,
          })
        end,
      })

      -- stop insert mode on send via `i_CTRL-S`
      vim.api.nvim_create_autocmd("User", {
        pattern = "CodeCompanionRequestStarted",
        callback = function()
          vim.cmd("stopinsert")
        end,
      })

      -- Approval prompts overwrite and delete their buffer-local mappings.
      -- Save <CR>/<C-C> before that happens and restore their original mappings afterward.
      local approval_maps = {}
      local approval_group = vim.api.nvim_create_augroup("codecompanion_approval_keymaps", { clear = true })
      vim.api.nvim_create_autocmd("User", {
        group = approval_group,
        pattern = "CodeCompanionToolApprovalRequested",
        callback = function(ev)
          local chat_buf = ev.data.bufnr
          if not vim.api.nvim_buf_is_valid(chat_buf) or approval_maps[chat_buf] then
            return
          end
          local chat = require("codecompanion").buf_get_chat(chat_buf)
          local prompt_bufs = chat and chat.prompt:get_bufnrs() or { chat_buf }
          approval_maps[chat_buf] = {}
          for _, prompt_buf in ipairs(prompt_bufs) do
            approval_maps[chat_buf][prompt_buf] = vim.api.nvim_buf_call(prompt_buf, function()
              local mappings = {}
              for _, key in ipairs({ "<CR>", "<C-C>" }) do
                mappings[key] = vim.fn.maparg(key, "n", false, true)
              end
              return mappings
            end)
          end
        end,
      })
      vim.api.nvim_create_autocmd("User", {
        group = approval_group,
        pattern = "CodeCompanionToolApprovalFinished",
        callback = function(ev)
          local chat_buf = ev.data.bufnr
          local maps_by_buf = approval_maps[chat_buf]
          approval_maps[chat_buf] = nil
          if not maps_by_buf then
            return
          end
          for prompt_buf, mappings in pairs(maps_by_buf) do
            if vim.api.nvim_buf_is_valid(prompt_buf) then
              for key, mapping in pairs(mappings) do
                pcall(vim.keymap.del, "n", key, { buffer = prompt_buf })
                if mapping.buffer == 1 then
                  vim.api.nvim_buf_call(prompt_buf, function()
                    vim.fn.mapset("n", false, mapping)
                  end)
                end
              end
            end
          end
        end,
      })
      vim.api.nvim_create_autocmd("BufWipeout", {
        group = approval_group,
        callback = function(ev)
          approval_maps[ev.buf] = nil
        end,
      })

      vim.api.nvim_create_autocmd("BufWinEnter", {
        group = vim.api.nvim_create_augroup("codecompanion_diff_keymaps", { clear = true }),
        callback = vim.schedule_wrap(function(ev)
          local buf = ev.buf
          if not (vim.api.nvim_buf_is_valid(buf) and U.ai.codecompanion.is_diff(buf)) then
            return
          end

          local shared_keymaps = require("codecompanion.config").config.interactions.shared.keymaps
          local accept_key = shared_keymaps.accept_change.modes.n
          accept_key = type(accept_key) == "table" and accept_key[1] or accept_key
          if Snacks.util.normkey(accept_key) ~= "<CR>" then
            vim.keymap.set(
              "n",
              "<CR>",
              accept_key,
              { buffer = buf, remap = true, desc = "Accept Diff (CodeCompanion)" }
            )
          end
          local reject_key = shared_keymaps.reject_change.modes.n
          reject_key = type(reject_key) == "table" and reject_key[1] or reject_key
          if Snacks.util.normkey(reject_key) ~= "<C-C>" then
            vim.keymap.set(
              "n",
              "<C-C>",
              reject_key,
              { buffer = buf, remap = true, desc = "Reject Diff (CodeCompanion)" }
            )
          end
        end),
      })
    end,
  },

  -- status
  {
    "olimorris/codecompanion.nvim",
    dependencies = "franco-ruggeri/codecompanion-spinner.nvim",
    optional = true,
    opts = {
      extensions = {
        spinner = {},
      },
    },
  },
  -- TODO: check:
  -- - https://github.com/olimorris/codecompanion.nvim/commit/f962b2e
  -- - https://github.com/lalitmee/codecompanion-spinners.nvim
  {
    "folke/snacks.nvim",
    opts = function()
      -- see:
      -- - https://github.com/olimorris/codecompanion.nvim/discussions/813#discussioncomment-13081665
      -- - https://github.com/olimorris/dotfiles/blob/450300040e03c389db76136565da9337018c0fb6/.config/nvim/lua/plugins/custom/spinner.lua
      vim.api.nvim_create_autocmd("User", {
        pattern = { "CodeCompanionRequestStarted", "CodeCompanionRequestStreaming", "CodeCompanionRequestFinished" },
        group = vim.api.nvim_create_augroup("codecompanion_snacks_notifier", {}),
        callback = function(ev)
          local msg
          if ev.match == "CodeCompanionRequestStarted" then
            msg = "  Sending..."
          elseif ev.match == "CodeCompanionRequestStreaming" then
            msg = "  Generating..."
          elseif ev.data.status == "success" then
            msg = "󰗡  Done!"
          elseif ev.data.status == "error" then
            msg = "  Failed"
          else
            msg = "󰜺  Cancelled"
          end

          local title
          local adapter = ev.data.adapter
          if adapter then
            title = (adapter.formatted_name or adapter.name or "")
              .. (adapter.model and adapter.model ~= "" and " (" .. adapter.model .. ")" or "")
          else
            title = "CodeCompanion"
          end

          local processing = ev.match ~= "CodeCompanionRequestFinished"
          vim.g.user_esc_keep_notify = processing

          vim.notify(msg, vim.log.levels.INFO, {
            id = "codecompanion_status",
            title = title,
            timeout = 500,
            keep = function(notif)
              -- if notif.win and notif.win:valid() then
              --   vim.w[notif.win.win].user_notify_keep = processing
              --   vim.b[notif.win.buf].user_notify_keep = processing
              -- end
              return processing
            end,
            opts = function(notif)
              notif.icon = processing and Snacks.util.spinner() or ""
            end,
            -- style = "history",
            style = function(buf, notif, ctx)
              ctx.opts.border = "none"
              -- copied from: https://github.com/folke/snacks.nvim/blob/a13c891a59ec0e67a75824fe1505a9e57fbfca0f/lua/snacks/notifier.lua#L186-L212
              local lines = vim.split(notif.msg, "\n", { plain = true })
              local prefix = {
                { notif.icon, ctx.hl.icon },
                { notif.title, ctx.hl.title },
              }
              prefix = vim.tbl_filter(function(v)
                return (v[1] or "") ~= ""
              end, prefix)
              local prefix_width = 0
              for i = 1, #prefix do
                prefix_width = prefix_width + vim.fn.strdisplaywidth(prefix[i * 2 - 1][1]) + 1
                table.insert(prefix, i * 2, { " " })
              end
              local top = vim.api.nvim_buf_line_count(buf)
              local empty = top == 1 and #vim.api.nvim_buf_get_lines(buf, 0, 1, false)[1] == 0
              top = empty and 0 or top
              lines[1] = string.rep(" ", prefix_width) .. (lines[1] or "")
              vim.api.nvim_buf_set_lines(buf, top, -1, false, lines)
              vim.api.nvim_buf_set_extmark(buf, ctx.ns, top, 0, {
                virt_text = prefix,
                virt_text_pos = "overlay",
                priority = 10,
              })
            end,
          } --[[@as snacks.notifier.Notif.opts]])
        end,
      })
    end,
  },
  -- {
  --   "nvim-lualine/lualine.nvim",
  --   optional = true,
  --   opts = function(_, opts)
  --     local codecompanion = require("lualine.component"):extend()
  --
  --     function codecompanion:init(options)
  --       codecompanion.super.init(self, options)
  --
  --       self.processing = false
  --       vim.api.nvim_create_autocmd("User", {
  --         group = vim.api.nvim_create_augroup("codecompanion_lualine", {}),
  --         pattern = { "CodeCompanionRequestStarted", "CodeCompanionRequestFinished" },
  --         callback = function(ev)
  --           self.processing = ev.match == "CodeCompanionRequestStarted"
  --         end,
  --       })
  --     end
  --
  --     function codecompanion:update_status()
  --       return self.processing and Snacks.util.spinner() or ""
  --     end
  --
  --     table.insert(opts.sections.lualine_x, 1, {
  --       codecompanion,
  --       color = function()
  --         return { fg = Snacks.util.color("MiniIconsPurple") }
  --       end,
  --     })
  --   end,
  -- },

  { "svkozak/pi-acp", build = "npm install -g pi-acp", version = "*", lazy = true, config = function() end },
}
