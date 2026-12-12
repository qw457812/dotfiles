#Requires -Version 7.0
param(
    [Parameter(Mandatory)]
    [ValidateSet('install', 'snapshot')]
    [string] $Action
)

$ErrorActionPreference = 'Stop'
$identity = [Security.Principal.WindowsIdentity]::GetCurrent()
$principal = [Security.Principal.WindowsPrincipal]::new($identity)
if ($principal.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)) {
    throw 'Run this task as your normal user, not as Administrator.'
}

Get-Command winget.exe, scoop.cmd -CommandType Application | Out-Null

if ($Action -eq 'install') {
    $manifests = Join-Path $PSScriptRoot '..\system-packages\manifests\windows'
    winget.exe import --import-file (Join-Path $manifests 'winget.json') --no-upgrade
    if ($LASTEXITCODE -ne 0) {
        throw "WinGet import failed (exit $LASTEXITCODE)."
    }
    scoop.cmd import (Join-Path $manifests 'scoop.json')
    if ($LASTEXITCODE -ne 0) {
        throw "Scoop import failed (exit $LASTEXITCODE)."
    }
    return
}

$dest = Join-Path $PSScriptRoot '..\system-packages\snapshots\windows'
New-Item -ItemType Directory -Path $dest -Force | Out-Null
$stage = New-Item -ItemType Directory -Path (Join-Path $dest ([IO.Path]::GetRandomFileName()))
try {
    $winget = Join-Path $stage.FullName 'winget.json'
    winget.exe export --output $winget --include-versions
    if ($LASTEXITCODE -ne 0) {
        throw "WinGet export failed (exit $LASTEXITCODE)."
    }

    $scoop = Join-Path $stage.FullName 'scoop.json'
    scoop.cmd export | Set-Content -LiteralPath $scoop -Encoding utf8
    if ($LASTEXITCODE -ne 0) {
        throw "Scoop export failed (exit $LASTEXITCODE)."
    }

    # Validate both exports before replacing either previous inventory.
    $winInventory = Get-Content -Raw -LiteralPath $winget | ConvertFrom-Json
    $scoopInventory = Get-Content -Raw -LiteralPath $scoop | ConvertFrom-Json
    if ($null -eq $winInventory.Sources -or $null -eq $scoopInventory.apps) {
        throw 'Unexpected package inventory format.'
    }
    Move-Item -LiteralPath $winget, $scoop -Destination $dest -Force
    Write-Host "Snapshot written to $dest"
} finally {
    Remove-Item -LiteralPath $stage.FullName -Recurse -Force
}
