$ErrorActionPreference = 'Stop'
$identity = [Security.Principal.WindowsIdentity]::GetCurrent()
$principal = [Security.Principal.WindowsPrincipal]::new($identity)
if (-not $principal.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)) {
    throw 'Run just mihomo-setup from PowerShell as Administrator.'
}

$dataDir = Join-Path $HOME '.config\mihomo'
$config = Join-Path $dataDir 'config.yaml'
if (-not (Test-Path -LiteralPath $config -PathType Leaf)) {
    throw "Missing config: $config. Run chezmoi apply first."
}
$executables = 'mihomo.exe', 'mihomo-windows-amd64.exe', 'mihomo-windows-arm64.exe', 'mihomo-windows-386.exe'
$mihomo = Get-Command $executables -CommandType Application -ErrorAction SilentlyContinue | Select-Object -First 1
if (-not $mihomo) {
    throw 'Install Mihomo and make its executable available on PATH before running this task.'
}
& $mihomo.Source -t -d $dataDir
if ($LASTEXITCODE -ne 0) {
    throw "Mihomo config validation failed (exit $LASTEXITCODE)."
}

$conhost = Join-Path ([Environment]::SystemDirectory) 'conhost.exe'
$action = New-ScheduledTaskAction -Execute $conhost -Argument ('--headless "{0}" -d "{1}"' -f $mihomo.Source, $dataDir)
$trigger = New-ScheduledTaskTrigger -AtLogOn -User $identity.Name
$taskUser = New-ScheduledTaskPrincipal -UserId $identity.Name -LogonType Interactive -RunLevel Highest
$settings = New-ScheduledTaskSettingsSet -ExecutionTimeLimit ([TimeSpan]::Zero) `
    -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries
if ((Get-ScheduledTask -TaskName 'Mihomo' -ErrorAction SilentlyContinue).State -eq 'Running') {
    Stop-ScheduledTask -TaskName 'Mihomo'
}
Register-ScheduledTask -TaskName 'Mihomo' -Action $action -Trigger $trigger -Principal $taskUser -Settings $settings -Force | Out-Null
Start-ScheduledTask -TaskName 'Mihomo'
