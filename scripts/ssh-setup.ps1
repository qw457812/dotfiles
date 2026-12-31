$ErrorActionPreference = 'Stop'
$identity = [Security.Principal.WindowsIdentity]::GetCurrent()
$principal = [Security.Principal.WindowsPrincipal]::new($identity)
if (-not $principal.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)) {
    throw 'Run just ssh-setup from PowerShell as Administrator.'
}

$tailscale = Get-Command tailscale.exe -CommandType Application -ErrorAction SilentlyContinue
if (-not $tailscale) {
    throw 'Run just packages and reopen PowerShell to make Tailscale available on PATH.'
}
$tailscaleIP = & $tailscale.Source ip -4
if ($LASTEXITCODE -ne 0 -or -not $tailscaleIP) {
    throw 'Connect this machine to Tailscale before enabling SSH.'
}
$interface = (Get-NetIPAddress -AddressFamily IPv4 -IPAddress $tailscaleIP -ErrorAction SilentlyContinue).InterfaceAlias
if (-not $interface) {
    throw "No local network interface has the Tailscale address $tailscaleIP. Check that Tailscale is connected."
}

# The DISM module can fail with a COM registration error in PowerShell 7.
& powershell.exe -NoProfile -NonInteractive -Command {
    $ErrorActionPreference = 'Stop'
    $capability = 'OpenSSH.Server~~~~0.0.1.0'
    if ((Get-WindowsCapability -Online -Name $capability).State -ne 'Installed') {
        $installation = Add-WindowsCapability -Online -Name $capability
        if ($installation.RestartNeeded) { exit 3010 }
    }
    exit 0
}
if ($LASTEXITCODE -eq 3010) {
    throw 'Restart Windows to finish installing OpenSSH Server, then rerun just ssh-setup.'
}
if ($LASTEXITCODE -ne 0) {
    throw "Windows PowerShell failed to check or install OpenSSH Server (exit $LASTEXITCODE)."
}

$rule = 'OpenSSH-Server-In-TCP'
if (Get-NetFirewallRule -Name $rule -ErrorAction SilentlyContinue) {
    Set-NetFirewallRule -Name $rule -Enabled True -InterfaceAlias $interface
} else {
    New-NetFirewallRule -Name $rule -DisplayName 'OpenSSH Server (sshd)' -Direction Inbound `
        -Action Allow -Protocol TCP -LocalPort 22 -InterfaceAlias $interface | Out-Null
}

Set-Service -Name sshd -StartupType Automatic
Start-Service -Name sshd
Write-Host "OpenSSH Server is running. Connect over Tailscale: ssh <Windows-username>@$tailscaleIP"
