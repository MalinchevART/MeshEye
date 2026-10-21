# MeshEye — stop (tray + server started from this folder)
param([switch]$Quiet)
$Root = $PSScriptRoot
$Node = Join-Path $Root 'node\node.exe'
$Portable = Test-Path (Join-Path $Root 'portable.flag')
$Data = if ($Portable) { Join-Path $Root 'data' } else { Join-Path $env:LOCALAPPDATA 'MeshEye\data' }
$running = @(Get-CimInstance Win32_Process -Filter "Name='node.exe'" -ErrorAction SilentlyContinue | Where-Object { $_.ExecutablePath -and ($_.ExecutablePath -ieq $Node) })
# ask the tray to exit by itself (otherwise its watchdog would start the server again)
if (Test-Path $Data) { Set-Content -Path (Join-Path $Data 'stop.flag') -Value 'stop' -Encoding ASCII }
$t0 = Get-Date
while (((Get-Date) - $t0).TotalSeconds -lt 8) {
  Start-Sleep -Milliseconds 500
  $left = @(Get-CimInstance Win32_Process -Filter "Name='node.exe'" -ErrorAction SilentlyContinue | Where-Object { $_.ExecutablePath -and ($_.ExecutablePath -ieq $Node) })
  if (-not $left.Count) { break }
}
Get-CimInstance Win32_Process -Filter "Name='node.exe'" -ErrorAction SilentlyContinue | Where-Object { $_.ExecutablePath -and ($_.ExecutablePath -ieq $Node) } | ForEach-Object { try { Stop-Process -Id $_.ProcessId -Force } catch {} }
Start-Sleep -Milliseconds 300
# no tray was running → the flag would stop the next start; the tray removes stale flags anyway
if (-not $Quiet) {
  Add-Type -AssemblyName System.Windows.Forms
  $bg = -not ((Get-Culture).TwoLetterISOLanguageName -eq 'en')
  $msg = if ($running.Count) { if ($bg) { 'MeshEye е спрян.' } else { 'MeshEye stopped.' } } else { if ($bg) { 'MeshEye не работеше.' } else { 'MeshEye was not running.' } }
  [void][System.Windows.Forms.MessageBox]::Show($msg, 'MeshEye', 'OK', 'Information')
}
exit 0
