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

function Export-WinGetInventory($Path) {
    winget.exe export --output $Path --include-versions --nowarn
    if ($LASTEXITCODE -ne 0) {
        throw "WinGet export failed (exit $LASTEXITCODE)."
    }
}

function Export-ScoopInventory($Path) {
    scoop.cmd export | Set-Content -LiteralPath $Path -Encoding utf8
    if ($LASTEXITCODE -ne 0) {
        throw "Scoop export failed (exit $LASTEXITCODE)."
    }
}

function Install-WinGetPackages($Manifest, $Installed, $PendingPath) {
    # Import can reinstall running portable apps like Mihomo even with --no-upgrade.
    foreach ($source in $Manifest.Sources) {
        $matching = $Installed.Sources | Where-Object {
            $_.SourceDetails.Identifier -eq $source.SourceDetails.Identifier
        }
        $ids = $matching.Packages.PackageIdentifier
        $source.Packages = @($source.Packages | Where-Object PackageIdentifier -NotIn $ids)
    }
    $Manifest.Sources = @($Manifest.Sources | Where-Object { $_.Packages.Count })
    if (-not $Manifest.Sources.Count) {
        Write-Host 'All declared WinGet packages are installed.'
        return
    }
    $Manifest | ConvertTo-Json -Depth 10 | Set-Content -LiteralPath $PendingPath
    winget.exe import --import-file $PendingPath --no-upgrade
    if ($LASTEXITCODE -ne 0) {
        throw "WinGet import failed (exit $LASTEXITCODE)."
    }
}

function Install-ScoopPackages($Manifest, $Installed) {
    $buckets = $Manifest.buckets | Where-Object Name -NotIn $Installed.buckets.Name
    $apps = $Manifest.apps | Where-Object Name -NotIn $Installed.apps.Name
    if (-not $buckets -and -not $apps) {
        Write-Host 'All declared Scoop buckets and apps are installed.'
        return
    }
    # Scoop import only resolves app names for buckets included in the same import.
    foreach ($bucket in $buckets) {
        scoop.cmd bucket add $bucket.Name $bucket.Source
        if ($LASTEXITCODE -ne 0) {
            throw "Failed to add Scoop bucket $($bucket.Name) (exit $LASTEXITCODE)."
        }
    }
    if ($apps) {
        $packages = @($apps | ForEach-Object { "$($_.Source)/$($_.Name)" })
        scoop.cmd install @packages
        if ($LASTEXITCODE -ne 0) {
            throw "Scoop install failed (exit $LASTEXITCODE)."
        }
    }
}

$root = Join-Path (Split-Path $PSScriptRoot) 'system-packages'
$parent = [IO.Path]::GetTempPath()
if ($Action -eq 'snapshot') {
    $parent = Join-Path $root 'snapshots\windows'
    New-Item -ItemType Directory -Path $parent -Force | Out-Null
}
$stage = New-Item -ItemType Directory -Path (Join-Path $parent ([IO.Path]::GetRandomFileName()))
try {
    $winget = Join-Path $stage.FullName 'winget.json'
    $scoop = Join-Path $stage.FullName 'scoop.json'
    Export-WinGetInventory $winget
    Export-ScoopInventory $scoop

    $winInventory = Get-Content -Raw -LiteralPath $winget | ConvertFrom-Json
    $scoopInventory = Get-Content -Raw -LiteralPath $scoop | ConvertFrom-Json
    if ($null -eq $winInventory.Sources) {
        throw 'Unexpected WinGet inventory format.'
    }
    if ($null -eq $scoopInventory.apps -or 'buckets' -notin $scoopInventory.PSObject.Properties.Name) {
        throw 'Unexpected Scoop inventory format.'
    }

    if ($Action -eq 'snapshot') {
        Move-Item -LiteralPath $winget, $scoop -Destination $parent -Force
        Write-Host "Snapshot written to $parent"
        return
    }

    $manifests = Join-Path $root 'manifests\windows'
    $winManifest = Get-Content -Raw -LiteralPath (Join-Path $manifests 'winget.json') | ConvertFrom-Json
    $scoopManifest = Get-Content -Raw -LiteralPath (Join-Path $manifests 'scoop.json') | ConvertFrom-Json
    Install-WinGetPackages $winManifest $winInventory (Join-Path $stage.FullName 'pending.json')
    Install-ScoopPackages $scoopManifest $scoopInventory
} finally {
    Remove-Item -LiteralPath $stage.FullName -Recurse -Force
}
