param(
  [ValidateSet("status", "set-port", "uninstall")]
  [string]$Action = "status",
  [int]$Port = 9229
)

$ErrorActionPreference = "Stop"
$PluginRoot = Split-Path -Parent $PSScriptRoot
$ConfigPath = Join-Path $PluginRoot "config.json"
$StatusPath = Join-Path $PluginRoot "runtime-status.json"

function Get-Config {
  if (Test-Path $ConfigPath) {
    return Get-Content $ConfigPath -Raw | ConvertFrom-Json
  }
  return [pscustomobject]@{ cdpHost = "127.0.0.1"; cdpPort = 9229 }
}

switch ($Action) {
  "status" {
    $cfg = Get-Config
    Write-Output "Plugin Path : $PluginRoot"
    Write-Output "CDP Target  : http://$($cfg.cdpHost):$($cfg.cdpPort)"
    if (Test-Path $StatusPath) {
      Write-Output "Runtime     :"
      Get-Content $StatusPath -Raw
    } else {
      Write-Output "Runtime     : not started yet"
    }
  }
  "set-port" {
    if ($Port -lt 1 -or $Port -gt 65535) { throw "Invalid port: $Port" }
    $cfg = Get-Config
    $cfg.cdpPort = $Port
    $cfg | ConvertTo-Json -Depth 4 | Set-Content $ConfigPath -Encoding UTF8
    Write-Output "Updated CDP port to $Port in $ConfigPath"
  }
  "uninstall" {
    # Attempt to unmount live DOM via CDP before removing plugin directory
    $cfg = Get-Config
    try {
      $targets = Invoke-RestMethod -Uri "http://$($cfg.cdpHost):$($cfg.cdpPort)/json" -TimeoutSec 2
      $pages = $targets | Where-Object { $_.type -eq 'page' -and $_.url -match '^http://127\.0\.0\.1:\d+/' }
      foreach ($p in $pages) {
        try {
          $ws = New-Object System.Net.WebSockets.ClientWebSocket
          $ct = [System.Threading.CancellationToken]::None
          $ws.ConnectAsync([Uri]$p.webSocketDebuggerUrl, $ct).Wait()
          $msg = '{"id":1,"method":"Runtime.evaluate","params":{"expression":"window.__aurUnmount && window.__aurUnmount();"}}'
          $bytes = [System.Text.Encoding]::UTF8.GetBytes($msg)
          $ws.SendAsync([ArraySegment[byte]]::new($bytes), [System.Net.WebSockets.WebSocketMessageType]::Text, $true, $ct).Wait()
          $ws.CloseAsync([System.Net.WebSockets.WebSocketCloseStatus]::NormalClosure, '', $ct).Wait()
        } catch {}
      }
    } catch {}
    Write-Output "Live UI unmounted. To complete uninstall, remove plugin in Antigravity Customizations/Plugins or delete: $PluginRoot"
  }
}
