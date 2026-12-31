# Must precede atuin init: -EditMode re-applies default bindings and drops atuin's Ctrl+r.
# -ViModeIndicator Cursor is overridden by starship init, so set a handler it can wrap instead.
Set-PSReadLineOption -EditMode Vi -ViModeIndicator Script -ViModeChangeHandler {
    param($mode)
    if ($mode -eq 'Command') { $env:PS_VI_MODE = 'N' } else { $env:PS_VI_MODE = 'I' }
}

$env:EDITOR = 'nvim'
$env:VISUAL = 'nvim'

# ViEditVisually spawns $VISUAL as a child, so the flag only needs to cover that call.
# https://github.com/PowerShell/PSReadLine/blob/98d5610f7210924b79f553d982e10a9bd64dd52f/PSReadLine/VisualEditing.vi.cs#L17-L61
Set-PSReadLineKeyHandler -Chord v -ViMode Command -BriefDescription ViEditVisually -ScriptBlock {
    $previous = $env:SHELL_COMMAND_EDITOR
    try {
        $env:SHELL_COMMAND_EDITOR = 1
        [Microsoft.PowerShell.PSConsoleReadLine]::ViEditVisually()
    }
    finally {
        $env:SHELL_COMMAND_EDITOR = $previous
    }
}

if (Get-Command mise -CommandType Application -ErrorAction SilentlyContinue) {
    (& mise activate pwsh) | Out-String | Invoke-Expression
}

if (Get-Command starship -CommandType Application -ErrorAction SilentlyContinue) {
    Invoke-Expression (& starship init powershell)
}

if (Get-Command atuin -CommandType Application -ErrorAction SilentlyContinue) {
    atuin init powershell | Out-String | Invoke-Expression
}

if (Get-Command zoxide -CommandType Application -ErrorAction SilentlyContinue) {
    Invoke-Expression (& { (zoxide init powershell | Out-String) })
}

if (-not $env:YAZI_FILE_ONE) {
    $fileOne = 'C:\Program Files\Git\usr\bin\file.exe'
    if (Test-Path $fileOne) {
        $env:YAZI_FILE_ONE = $fileOne
    }
}

if (-not $env:YAZI_CONFIG_HOME) {
    $env:YAZI_CONFIG_HOME = Join-Path $HOME '.config\yazi'
}

if (-not $env:BAT_CONFIG_PATH) {
    $env:BAT_CONFIG_PATH = Join-Path $HOME '.config\bat\config'
}

$sevenZip = 'C:\Program Files\7-Zip'
if ((Test-Path $sevenZip) -and ($env:Path -split ';' -notcontains $sevenZip)) {
    $env:Path = "$sevenZip;$env:Path"
}

Set-Alias -Name v -Value nvim
Set-Alias -Name j -Value just
Set-Alias -Name g -Value git
Set-Alias -Name gg -Value lazygit
Set-Alias -Name cz -Value chezmoi

# psmux
if (Get-Command tmux.exe -CommandType Application -ErrorAction SilentlyContinue) {
    Set-Alias -Name t -Value tmux
    function tad { tmux attach -d -t @args }
    function ts { tmux new -s @args }
    function tl { tmux ls @args }
    function tk { tmux kill-session -t @args }
    function tksv { tmux kill-server @args }

    function ta {
        if ($args.Count -eq 0 -or "$($args[0])".StartsWith('-')) {
            tmux attach @args
        }
        else {
            tmux attach -t @args
        }
    }

    Register-ArgumentCompleter -CommandName ta -Native -ScriptBlock {
        param($wordToComplete, $commandAst, $cursorPosition)
        tmux list-sessions -F '#{session_name}' 2>$null |
            Where-Object { $_ -like "$wordToComplete*" } |
            ForEach-Object {
                [System.Management.Automation.CompletionResult]::new($_, $_, 'ParameterValue', $_)
            }
    }
}

function gs { git status @args }
function gp { git pull @args }
function gpp { git push @args }
function gppf { git push --force-with-lease --force-if-includes @args }
function gd { git diff @args }
function gds { git diff --staged @args }
function gf { git fetch @args }
function glgp { git log --stat --patch @args }
function gm { git merge @args }
function grb { git rebase @args }
function grv { git remote --verbose @args }
function gss { git status --short @args }
function gsw { git switch @args }
function gswc { git switch --create @args }
function gwt { git worktree @args }
function gwta { git worktree add @args }
function gwtls { git worktree list @args }
function gwtmv { git worktree move @args }
function gwtrm { git worktree remove @args }

function czs { chezmoi status @args }
function cza { chezmoi add @args }
function czd { chezmoi diff @args }
function czap { chezmoi apply @args }
function czu { chezmoi update @args }
function czz { Set-Location (chezmoi source-path) }
function czm { chezmoi managed --path-style=absolute . @args }
function czum { chezmoi unmanaged --path-style=absolute . @args }

function b { Set-Location - }

function f {
    $tmp = (New-TemporaryFile).FullName
    $previousPwd = $env:PWD
    try {
        # Yazi prefers $env:PWD over the native process working directory.
        $env:PWD = $PWD.Path
        yazi.exe @args --cwd-file="$tmp"
        $cwd = Get-Content -Path $tmp -Encoding UTF8
        if ($cwd -and $cwd -ne $PWD.Path -and (Test-Path -LiteralPath $cwd -PathType Container)) {
            Set-Location -LiteralPath (Resolve-Path -LiteralPath $cwd).Path
        }
    }
    finally {
        $env:PWD = $previousPwd
        Remove-Item -Path $tmp
    }
}

function l {
    if (Get-Command eza -CommandType Application -ErrorAction SilentlyContinue) {
        eza --all --color=always --color-scale all --icons=always --long --group --time-style=iso --git --group-directories-first
    } else {
        Get-ChildItem -Force
    }
}
