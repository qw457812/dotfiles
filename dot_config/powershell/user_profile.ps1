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
    $env:YAZI_CONFIG_HOME = "$HOME\.config\yazi"
}

$sevenZip = 'C:\Program Files\7-Zip'
if ((Test-Path $sevenZip) -and ($env:Path -split ';' -notcontains $sevenZip)) {
    $env:Path = "$sevenZip;$env:Path"
}

Set-Alias -Name v -Value nvim
Set-Alias -Name g -Value git
Set-Alias -Name gg -Value lazygit
Set-Alias -Name cz -Value chezmoi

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
    yazi.exe @args --cwd-file="$tmp"
    $cwd = Get-Content -Path $tmp -Encoding UTF8
    if ($cwd -and $cwd -ne $PWD.Path -and (Test-Path -LiteralPath $cwd -PathType Container)) {
        Set-Location -LiteralPath (Resolve-Path -LiteralPath $cwd).Path
    }
    Remove-Item -Path $tmp
}

function l {
    if (Get-Command eza -CommandType Application -ErrorAction SilentlyContinue) {
        eza --all --color=always --color-scale all --icons=always --long --group --time-style=iso --git --group-directories-first
    } else {
        Get-ChildItem -Force
    }
}
