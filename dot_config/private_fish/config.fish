# Path
fish_add_path -g ~/go/bin
if set -q TERMUX_VERSION
    # Keep Termux Rust ahead of Rustup shims while exposing Cargo-installed tools.
    # https://github.com/rust-lang/rustup/blob/5e59246c45756b860ffa2c0e471e9989f0d56ff8/doc/user-guide/src/installation/already-installed-rust.md?plain=1#L63-L66
    fish_add_path --path --append ~/.cargo/bin
else
    fish_add_path -g ~/.cargo/bin
end
fish_add_path -g ~/.local/share/bob/nvim-bin
fish_add_path -g ~/.local/bin
fish_add_path -g ~/.opencode/bin
fish_add_path -g "$HOME/Library/Application Support/JetBrains/Toolbox/scripts"
fish_add_path -g "$HOME/Library/Application Support/Coursier/bin" # scalafmt
type -q brew; and fish_add_path -g (brew --prefix)/Caskroom/sqlcl/(command ls -t (brew --prefix)/Caskroom/sqlcl 2>/dev/null | head -1)/sqlcl/bin

# Exports
# set -q NEOVIDE_FRAME; and set -gx TERM xterm-256color # https://github.com/gpakosz/.tmux
if not set -q WSL_DISTRO_NAME
    set -gx LANG en_US.UTF-8
    set -gx LC_ALL en_US.UTF-8
    set -gx LC_CTYPE en_US.UTF-8
end
set -q XDG_CONFIG_HOME; or set -gx XDG_CONFIG_HOME "$HOME/.config"
set -gx EDITOR nvim
set -gx VISUAL $EDITOR
set -gx SUDO_EDITOR $EDITOR
if test -S "$HOME/.bitwarden-ssh-agent.sock"
    set -gx SSH_AUTH_SOCK "$HOME/.bitwarden-ssh-agent.sock"
else if test -S "$HOME/.var/app/com.bitwarden.desktop/data/.bitwarden-ssh-agent.sock"
    # Flatpak
    set -gx SSH_AUTH_SOCK "$HOME/.var/app/com.bitwarden.desktop/data/.bitwarden-ssh-agent.sock"
end

if status is-interactive # https://github.com/ndonfris/fish-lsp/blob/1be77fcfa37d9d3877994f14163c7faacf7a533e/fish_files/get-documentation.fish
    # set -x MANPAGER "sh -c 'col -bx | bat -l man -p'"
    set -x MANPAGER 'nvim --cmd "lua vim.g.manpager = true" -c "nnoremap d <C-d>|lua vim.defer_fn(function() vim.api.nvim_command(\"silent! nunmap dd|nnoremap u <C-u>\") end, 500)" +Man!'
end
# set -x MANROFFOPT -c
set -x EZA_MIN_LUMINANCE 50
set -x BOB_CONFIG "$XDG_CONFIG_HOME/bob/config.json"
set -x RIPGREP_CONFIG_PATH $HOME/.ripgreprc
test -f $HOME/.cache/nvim/lazygit-theme.yml; and set -x LG_CONFIG_FILE $HOME/.config/lazygit/config.yml,$HOME/.cache/nvim/lazygit-theme.yml
# set -x PI_WEBSEARCH_PROVIDER exa # https://github.com/qw457812/dotfiles/blob/4266930f4dd066876d33652c7be2771f0c759560/private_dot_pi/private_agent/extensions/websearch/index.ts#L71-L72
# set -x PI_NO_SLEEP_DISPLAY 1 # https://github.com/mitsuhiko/agent-stuff/blob/ab0a07b6d3b0e3a2846c4ee3753dee4c683e7ec2/extensions/no-sleep.ts#L41
set -x ANTIGRAVITY_ACP_DANGEROUSLY_SKIP_PERMISSIONS 1 # https://github.com/Rahularya01/pi-antigravity/blob/c888ef63f7027cffa2480c7380b2e81601ad4e7b/README.md?plain=1#L108
set -x ANTIGRAVITY_ACP_IDLE_TIMEOUT_MS 900000 # https://github.com/Rahularya01/pi-antigravity/blob/b0ba8743f75ce616899a6c1dd217c152353b34bf/README.md?plain=1#L111

# ==============================================================================
# EXIT IF NOT INTERACTIVE
# ==============================================================================
status is-interactive; or exit

# Cursor styles
set -gx fish_vi_force_cursor 1
set -gx fish_cursor_default block
set -gx fish_cursor_insert line blink
set -gx fish_cursor_visual block
set -gx fish_cursor_replace_one underscore

# Fish
set -g fish_greeting
set fish_emoji_width 2
alias ssh "TERM=xterm-256color command ssh"
alias mosh "TERM=xterm-256color command mosh"

# Files & Directories
set -l ll_cmd 'eza --all --color=always --color-scale all --icons=always --long --group --time-style=iso --git'
alias ll "$ll_cmd --group-directories-first"
alias lm "$ll_cmd --sort=modified --classify --header --modified --created"
alias lt 'eza --tree --level=2'
alias l ll
abbr f yazi
abbr ff vifm
abbr mv "mv -iv"
abbr cp "cp -riv"
abbr rm "rm -i"
abbr mkdir "mkdir -vp"
abbr zr "cd (git rev-parse --show-toplevel)"
abbr cdt "cd (mktemp -d)"
abbr ncdu "ncdu --color dark"
abbr pwdc "pwd | tr -d '\n' | fish_clipboard_copy"
abbr paths 'echo $PATH | tr " " "\n" | nl'
abbr dl "cd ~/Downloads"

# Editor & Pager
abbr v nvim
abbr v! "nvim -u NONE"
# abbr minimax "NVIM_APPNAME=nvim-minimax nvim"
alias vimpager 'nvim - --cmd "lua vim.g.pager = true" -c "lua require(\'util.terminal\').colorize()"'
alias cat 'bat --paging=never'
# abbr -a --position anywhere --set-cursor -- -h "% -h 2>&1 | bat --plain --language=help"
abbr -a --position anywhere --set-cursor L "% | bat --style=plain --paging=always"
abbr -a --position anywhere --set-cursor LL "% 2>&1 | bat --style=plain --paging=always"
abbr -a --position anywhere --set-cursor V '% | vimpager'
abbr -a --position anywhere --set-cursor VV '% 2>&1 | vimpager'
abbr -a --position anywhere --set-cursor C "% | fish_clipboard_copy"
abbr -a --position anywhere --set-cursor F '% | fzf'
abbr -a --position anywhere --set-cursor W '% | wc -l'
abbr -a --position anywhere --set-cursor NE '% 2> /dev/null'
abbr -a --position anywhere --set-cursor NUL '% > /dev/null 2>&1'
abbr -a --position anywhere H '| head'
abbr -a --position anywhere T '| tail'
abbr -a --position anywhere G '| grep'
abbr -a --position anywhere R '| rg'
abbr -a --position anywhere J '| jq'
abbr -a --position anywhere D '| delta'

# Tmux
alias tmux "TERM=xterm-256color command tmux" # https://github.com/gpakosz/.tmux
abbr t tmux
abbr tad 'tmux attach -d -t'
abbr ts 'tmux new -s'
abbr tl 'tmux ls'
abbr tk 'tmux kill-session -t'
abbr tksv 'tmux kill-server'

# Git
abbr g git
alias lazygit "TERM=xterm-256color command lazygit"
alias glab "env -u HTTPS_PROXY -u https_proxy -u HTTP_PROXY -u http_proxy -u ALL_PROXY -u all_proxy command glab"
alias gitnp="env -u HTTPS_PROXY -u https_proxy -u HTTP_PROXY -u http_proxy -u ALL_PROXY -u all_proxy git"
abbr gg lazygit
abbr gl 'git l --color'
abbr gs "git status"
abbr gp "git pull"
abbr gpp "git push"
abbr gppd "git push --dry-run"
abbr gppf "git push --force-with-lease --force-if-includes"
abbr gppf! "git push --force"
# abbr gcp "git commit -p"
# abbr gpr "hub pr checkout"
# abbr gcm "git branch -l main | rg main > /dev/null 2>&1 && git checkout main || git checkout master"
abbr gdw "git diff --word-diff"
abbr gdsw "git diff --staged --word-diff"
abbr gdi "git diff --ignore-all-space --ignore-blank-lines --ignore-cr-at-eol"
abbr gdsi "git diff --staged --ignore-all-space --ignore-blank-lines --ignore-cr-at-eol"
abbr glgpi "git log --stat --patch --ignore-all-space --ignore-blank-lines --ignore-cr-at-eol"
abbr gwtab 'git worktree add -b'
abbr glor 'git log --oneline --decorate --reverse | vimpager'
abbr gcfurb git_fixup_rebase
# copied from: https://github.com/ohmyzsh/ohmyzsh/blob/750d3ac4b493dca13ef0ced55fa6a2cd02dc7ee8/plugins/git/git.plugin.zsh
abbr ga "git add"
abbr gaa "git add --all"
abbr gb "git branch"
abbr gba "git branch --all"
abbr gbd "git branch --delete"
abbr gbm "git branch --move"
abbr gbnm "git branch --no-merged"
abbr gbr 'git branch --remote'
# abbr gc "NVIM_FLATTEN_NEST=1 git commit --verbose"
abbr gc "git commit --verbose"
# abbr gc! 'NVIM_FLATTEN_NEST=1 git commit --verbose --amend'
abbr gc! 'git commit --verbose --amend'
abbr gcb "git checkout -b"
abbr gcd 'git checkout (git_develop_branch)'
abbr gcf "git config --list | vimpager"
abbr gcfu "git commit --fixup"
abbr gcl "git clone --recurse-submodules"
abbr gcl1 "git clone --depth 1"
abbr gcm 'git checkout (git_main_branch)'
abbr gco "git checkout"
abbr gcp "git cherry-pick"
abbr gcpa "git cherry-pick --abort"
abbr gcpc "git cherry-pick --continue"
abbr gd "git diff"
abbr gds "git diff --staged"
abbr gdt "git difftool -d"
abbr gdup 'git diff @{upstream}'
abbr gf "git fetch"
abbr ghh "git help"
abbr glg "git log --stat"
abbr glgp "git log --stat --patch"
abbr glo 'git log --oneline --decorate'
abbr gm 'git merge'
abbr gma 'git merge --abort'
abbr gmc 'git merge --continue'
abbr gmom 'git merge origin/(git_main_branch)'
abbr gms 'git merge --squash'
abbr gmtl "git mergetool --no-prompt"
abbr gmum 'git merge upstream/(git_main_branch)'
abbr gprav "git pull --rebase --autostash -v"
abbr grb 'git rebase'
abbr grba 'git rebase --abort'
abbr grbc 'git rebase --continue'
abbr grbd 'git rebase (git_develop_branch)'
abbr grbi 'git rebase --interactive'
abbr grbm 'git rebase (git_main_branch)'
abbr grbo 'git rebase --onto'
abbr grbom 'git rebase origin/(git_main_branch)'
abbr grbs 'git rebase --skip'
abbr grbum 'git rebase upstream/(git_main_branch)'
abbr grv "git remote --verbose"
abbr gsb "git status --short --branch"
abbr gss "git status --short"
abbr gsw "git switch"
abbr gswc 'git switch --create'
abbr gswd 'git switch (git_develop_branch)'
abbr gswm 'git switch (git_main_branch)'
abbr gwt 'git worktree'
abbr gwta 'git worktree add'
abbr gwtls 'git worktree list'
abbr gwtmv 'git worktree move'
abbr gwtrm 'git worktree remove'

# Git SVN
abbr gsv 'git svn'
abbr gsvd 'git svn dcommit'
abbr gsvr 'git svn rebase'
abbr gsvcl 'git svn clone'

# SVN
abbr sva 'svn add'
# abbr svc 'NVIM_FLATTEN_NEST=1 svn commit'
abbr svc 'svn commit'
abbr svs 'svn status'
abbr svu 'svn update'
abbr svl --set-cursor 'svn log -v % 2>&1 | vimpager'
abbr svll --set-cursor 'svn log -l % 2>&1 | vimpager'

# Chezmoi
abbr cz chezmoi
abbr czz 'cd (chezmoi source-path)' # chezmoi cd
abbr czs 'chezmoi status'
abbr cza 'chezmoi add'
abbr czat 'chezmoi add --template'
abbr czct 'chezmoi chattr +template'
abbr czet --set-cursor "chezmoi execute-template '%'"
abbr czd 'chezmoi diff'
abbr czap 'chezmoi apply'
# abbr czapv 'chezmoi apply -v'
abbr cze 'chezmoi edit'
# abbr czeap 'chezmoi edit --apply'
# abbr czeapv 'chezmoi edit --apply --verbose'
abbr czu 'chezmoi update'
abbr czm 'chezmoi managed --path-style=absolute .'
abbr czum 'chezmoi unmanaged --path-style=absolute .'
# abbr czg 'chezmoi git --'

# Docker
abbr d docker
abbr dls "docker container ls"
abbr dlsa "docker container ls -a"
abbr dlg "docker container logs"
abbr dpo "docker container port"
abbr dr "docker container run"
abbr drit "docker container run -it"
abbr drm "docker container rm"
abbr dst "docker container start"
abbr drs "docker container restart"
abbr dstp "docker container stop"
abbr dils "docker image ls"
abbr dirm "docker image rm"
abbr dps "docker ps"
abbr dpsa "docker ps -a"
abbr dvi "docker volume inspect"
abbr dvls "docker volume ls"
abbr dvprune "docker volume prune"
abbr dxc "docker container exec"
abbr dxcit "docker container exec -it"
# Docker Compose
abbr dc "docker compose"
abbr dcps "docker compose ps"
abbr dcup "docker compose up"
abbr dcupd "docker compose up -d"
abbr dcdn "docker compose down"
abbr dclg "docker compose logs"
abbr dclgf "docker compose logs -f"

# Homebrew
abbr bo 'brew update && brew outdated'
abbr bu 'brew upgrade'
abbr bi 'brew info'
abbr bI 'brew install'
abbr bl 'brew list | fzf'
abbr bs 'brew search'

# npm
abbr npmig 'npm i -g'
abbr npmog 'npm outdated -g'
abbr npmlg 'npm list --global --depth 0'

# AI
if type -q pi
    abbr pic "pi --continue"
    abbr pir "pi --resume"
    abbr pit "pi --no-context-files --no-session"
end
if type -q claude
    # claude mcp add -s user context7 -- npx -y @upstash/context7-mcp --api-key $CONTEXT7_API_KEY
    # claude mcp add -s user --transport http context7 https://mcp.context7.com/mcp --header "CONTEXT7_API_KEY: $CONTEXT7_API_KEY"
    # claude mcp add -s user -t http exa "https://mcp.exa.ai/mcp?exaApiKey=$EXA_API_KEY"
    # claude mcp add -s user websearch -e EXA_API_KEY=$EXA_API_KEY -- npx -y exa-mcp-server tools=web_search_exa
    # claude mcp add -s user -t http websearch "https://mcp.exa.ai/mcp?tools=web_search_exa&exaApiKey=$EXA_API_KEY"
    # claude mcp add -s user --transport http grep_app https://mcp.grep.app
    # claude mcp add -s user webfetch -- uvx mcp-server-fetch
    # claude mcp add -s user webfetch -- npx -y mcp-fetch-server
    abbr cl claude
    abbr clt claude_temp
    abbr clc "claude --continue"
    abbr clr "claude --resume"
    set -l ccusage (type -q bunx; and echo "bunx ccusage@latest"; or echo "npx -y ccusage@latest")
    abbr ccu "$ccusage"
    abbr ccum "$ccusage daily --breakdown"
end
if type -q codex
    # codex completion fish >~/.config/fish/completions/codex.fish
    set -l codex_cmd "codex -c 'notify=[\"python3\", \"$HOME/.codex/notify.py\"]'"
    abbr cx "$codex_cmd"
    abbr cxc "$codex_cmd resume --last"
    abbr cxr "$codex_cmd resume"
end
if type -q opencode
    abbr oc opencode
    abbr occ 'opencode --continue'
end
alias synthetic_quota 'curl -s https://api.synthetic.new/v2/quotas -H "Authorization: Bearer $SYNTHETIC_API_KEY" | jq .'
alias synthetic_models 'curl -s https://api.synthetic.new/openai/v1/models -H "Authorization: Bearer $SYNTHETIC_API_KEY" | jq \'.data[] | select(.provider == "synthetic")\''
alias neuralwatt_quota 'curl https://api.neuralwatt.com/v1/quota -H "Authorization: Bearer $NEURALWATT_API_KEY" | jq .'
alias neuralwatt_usage 'curl https://api.neuralwatt.com/v1/usage/energy -H "Authorization: Bearer $NEURALWATT_API_KEY" | jq .'
alias neuralwatt_models 'curl https://api.neuralwatt.com/v1/models -H "Authorization: Bearer $NEURALWATT_API_KEY" | jq .'

# Other
abbr j just
abbr b "cd -"
abbr q exit
abbr reload "exec fish -l"
abbr fda "fd -IH"
abbr rga "rg -uu"
abbr lzd lazydocker
abbr zj zellij
abbr py python3
abbr mk make

if set -q TERMUX_VERSION
    # for uv
    set -gx ANDROID_API_LEVEL (command getprop ro.build.version.sdk)

    abbr pkgu 'pkg upgrade'
    abbr pkgi 'pkg install'
    abbr pkgs 'pkg search'
    abbr pkgl 'pkg list-installed'
    abbr open termux-open
    set ll_cmd 'eza --all --color=always --color-scale all --icons=always --long --time-style=iso --git --no-user'
    alias l "$ll_cmd --group-directories-first"
    alias lm "$ll_cmd --sort=modified --classify"
    abbr -a --position anywhere --set-cursor ghh 'git help % | eval $MANPAGER'
    alias himalaya $HOME/.pi/agent/bin/himalaya
    abbr dl 'cd ~/storage/downloads'
    abbr rime 'cd ~/storage/shared/trime'

    # herdr-core on Termux: `curl -fsSL https://releases.herdr.dev/core/install.sh | sh` (upgrade: `hc update`).
    # Refresh a herdr-core serve started remotely with a stripped env (0.1.23 lacks remote-connect).
    # Removable once a release with these changes ships to both sides:
    # https://github.com/herdrdev/herdr-core/blob/d9b3e0d5723bb79cbc462d862b191aeb395afccd/crates/herdr-core/src/machines.rs#L256-L277
    # https://github.com/herdrdev/herdr-core/blob/d9b3e0d5723bb79cbc462d862b191aeb395afccd/crates/herdr-core/src/platform/unix_login.rs#L93-L96
    if not set -q SSH_CONNECTION; and not set -q HC_TERMINAL_ID; and not set -q TMUX; and command -q hc
        for pid in (pgrep -u (id -u) -f '/herdr-core serve$')
            if test -r /proc/$pid/environ; and not tr '\0' '\n' < /proc/$pid/environ | rg -q '^TERMUX_VERSION='
                hc server restart --fresh >/dev/null 2>&1
                break
            end
        end
    end

    # ==============================================================================
    # AUTO START TMUX ON TERMUX
    # ==============================================================================
    if not set -q TMUX; and not set -q SSH_CONNECTION; and not set -q HC_TERMINAL_ID
        tmux attach || tmux
    end
else if test (uname) != Linux
    proxy env on
end
