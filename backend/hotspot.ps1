# Optional troubleshooting for an Android phone acting as the laptop's Wi-Fi gateway.
# Default mode only displays the addresses. No automatic elevation or policy changes.
[CmdletBinding()]
param([ValidateSet('Preview','Allow','Remove')][string]$Mode='Preview')
$ErrorActionPreference='Stop'
$name='YonglianDemo-AndroidGateway-TCP8765'
$program='D:\YLMiniconda3\envs\maxiaohei\python.exe'
if ($Mode -ne 'Preview') {
    $identity=[Security.Principal.WindowsIdentity]::GetCurrent()
    $principal=[Security.Principal.WindowsPrincipal]::new($identity)
    if (!$principal.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)) {
        throw 'Use an Administrator PowerShell window for Allow or Remove.'
    }
}
if ($Mode -eq 'Remove') {
    $rule=Get-NetFirewallRule -Name $name -ErrorAction SilentlyContinue
    if ($rule) {
        $rule | Remove-NetFirewallRule
        Write-Output 'Removed the Yonglian demo rule.'
    } else { Write-Output 'The demo rule was not found.' }
    return
}
$wifi=@([Net.NetworkInformation.NetworkInterface]::GetAllNetworkInterfaces() | Where-Object {
    $_.NetworkInterfaceType -eq 'Wireless80211' -and $_.OperationalStatus -eq 'Up' -and
    $_.GetIPProperties().GatewayAddresses.Count -gt 0
})
if ($wifi.Count -ne 1) { throw 'Connect a single wireless adapter to the phone hotspot first.' }
$config=$wifi[0].GetIPProperties()
$gateway=@($config.GatewayAddresses | Where-Object {$_.Address.AddressFamily -eq 'InterNetwork'})
$local=@($config.UnicastAddresses | Where-Object {$_.Address.AddressFamily -eq 'InterNetwork'})
if ($gateway.Count -ne 1 -or $local.Count -ne 1) { throw 'Expected a single Wi-Fi IPv4 address and gateway.' }
$phone=$gateway[0].Address.ToString()
$laptop=$local[0].Address.ToString()
foreach ($ip in @($phone,$laptop)) {
    if ($ip -notmatch '^(10\.|192\.168\.|172\.(1[6-9]|2[0-9]|3[01])\.)') {
        throw 'This tool only supports private IPv4 hotspots.'
    }
}
Write-Output "Phone gateway $phone -> laptop $laptop TCP 8765 on $($wifi[0].Name)"
Write-Output $program
if ($Mode -eq 'Preview') { Write-Output 'Preview only. No settings changed.'; return }
if (!(Test-Path -LiteralPath $program -PathType Leaf)) { throw 'Demo Python not found.' }
if (Get-NetFirewallRule -Name $name -ErrorAction SilentlyContinue) { throw 'Rule already exists. Use -Mode Remove before changing hotspots.' }
if ((Read-Host "Only if this is YOUR phone hotspot, type the gateway address $phone to confirm") -ne $phone) {
    Write-Output 'Cancelled. No changes made.'
    return
}
New-NetFirewallRule -Name $name -DisplayName 'Yonglian Demo - Android Hotspot Gateway' -Direction Inbound -Action Allow -Protocol TCP -LocalPort 8765 -Program $program -LocalAddress $laptop -RemoteAddress $phone -InterfaceAlias $wifi[0].Name -Profile Public,Private
Write-Output 'After the demo run this script with -Mode Remove.'
