# MeshEye — tray host (installed or portable): starts the server hidden, keeps it alive,
# icon next to the clock with a menu (open / restart / start with Windows / stop and exit).
param([switch]$NoBrowser)
$ErrorActionPreference = 'Continue'
$Root = $PSScriptRoot
$Node = Join-Path $Root 'node\node.exe'
$Server = Join-Path $Root 'server\server.js'
$Portable = Test-Path (Join-Path $Root 'portable.flag')
$Data = if ($Portable) { Join-Path $Root 'data' } else { Join-Path $env:LOCALAPPDATA 'MeshEye\data' }
New-Item -ItemType Directory -Force -Path $Data | Out-Null
$PortFile = Join-Path $Data 'port.txt'
$StopFlag = Join-Path $Data 'stop.flag'
$Log = Join-Path $Data 'mesheye.log'; $Err = Join-Path $Data 'mesheye-error.log'
Add-Type -AssemblyName System.Windows.Forms
Add-Type -AssemblyName System.Drawing
$Bg = -not ((Get-Culture).TwoLetterISOLanguageName -eq 'en')
function L([string]$b, [string]$e) { if ($Bg) { $b } else { $e } }
function Say([string]$Text, [string]$Icon = 'Information') { [void][System.Windows.Forms.MessageBox]::Show($Text, 'MeshEye', 'OK', $Icon) }
function Healthy([int]$P) { try { $r = Invoke-RestMethod -UseBasicParsing -TimeoutSec 2 -Uri "http://127.0.0.1:$P/api/health"; return [bool]($r.ok) } catch { return $false } }
$Version = '?'
try { $Version = (Get-Content (Join-Path $Root 'server\package.json') -Raw -Encoding UTF8 | ConvertFrom-Json).version } catch {}

if (-not (Test-Path $Node) -or -not (Test-Path $Server)) { Say ((L 'Липсват файлове на MeshEye в:' 'MeshEye files missing in:') + "`n$Root") 'Error'; exit 1 }

$Port = 8080
if (Test-Path $PortFile) { $v = (Get-Content $PortFile -ErrorAction SilentlyContinue | Select-Object -First 1); if ($v -match '^\d+$') { $Port = [int]$v } }
function Open-Ui { Start-Process "http://localhost:$script:Port" }

# ---------- an OLD MeshEye already running? (3.9.2) ----------
# Before 3.9.2 a second start only opened the browser — so a running older version (installed, or another
# portable folder) kept answering on the port and the new one never started. Now: same version → open it;
# another version → offer to stop it and start this one.
function Get-Health([int]$P) { try { return Invoke-RestMethod -UseBasicParsing -TimeoutSec 2 -Uri "http://127.0.0.1:$P/api/health" } catch { return $null } }
function Stop-Others([int]$OtherPort) {
  # every other tray (powershell running MeshEye.ps1 — also an old one from this same folder), then the MeshEye servers
  # (ours is not started yet at this point, so no node.exe of MeshEye is spared)
  Get-CimInstance Win32_Process -Filter "Name='powershell.exe' OR Name='pwsh.exe'" -ErrorAction SilentlyContinue |
    Where-Object { $_.ProcessId -ne $PID -and $_.CommandLine -and $_.CommandLine -match 'MeshEye\.ps1' } |
    ForEach-Object { try { Stop-Process -Id $_.ProcessId -Force } catch {} }
  Get-CimInstance Win32_Process -Filter "Name='node.exe'" -ErrorAction SilentlyContinue |
    Where-Object { $_.CommandLine -and $_.CommandLine -match 'server\.js' -and (($_.ExecutablePath -and ($_.ExecutablePath -ieq $Node)) -or $_.CommandLine -match 'MeshEye' -or $_.CommandLine -match 'Okoto') } |
    ForEach-Object { try { Stop-Process -Id $_.ProcessId -Force } catch {} }
  # whatever node.exe still listens on the old port (a copy in any folder)
  Get-NetTCPConnection -LocalPort $OtherPort -State Listen -ErrorAction SilentlyContinue | ForEach-Object {
    $pr = Get-Process -Id $_.OwningProcess -ErrorAction SilentlyContinue
    if ($pr -and $pr.ProcessName -eq 'node') { try { Stop-Process -Id $pr.Id -Force } catch {} }
  }
  Start-Sleep -Milliseconds 1200
}
$ports = @($Port, 8080) | Select-Object -Unique
$other = $null
foreach ($p in $ports) { $h = Get-Health $p; if ($h -and $h.ok -and $h.version -and $h.version -ne $Version) { $other = $h; $other | Add-Member -NotePropertyName port -NotePropertyValue $p -Force; break } }
if ($other) {
  $q = (L "Работи друга версия на MeshEye: v$($other.version) (localhost:$($other.port)).`n`nДа я спра и да пусна тази — v$($Version)?" "Another MeshEye version is running: v$($other.version) (localhost:$($other.port)).`n`nStop it and start this one — v$($Version)?")
  $a = [System.Windows.Forms.MessageBox]::Show($q, 'MeshEye', 'YesNo', 'Question')
  if ($a -eq 'Yes') {
    Stop-Others $other.port
    $t0 = Get-Date; while ((Get-Health $other.port) -and ((Get-Date) - $t0).TotalSeconds -lt 10) { Start-Sleep -Milliseconds 500 }
    if (Get-Health $other.port) { Say ((L 'Старата версия не спря сама. Спри я от иконата до часовника („Спри и излез“) или със СТОП-ОКОТО.bat / Stop-MeshEye.bat и пусни пак.' 'The old version did not stop. Stop it from the tray icon (“Stop and exit”) or with Stop-MeshEye.bat and start again.')) 'Warning'; exit 1 }
  } else { $Port = $other.port; if (-not $NoBrowser) { Open-Ui }; exit 0 }
}

# one tray per folder: a second start of the SAME copy only opens the browser
$created = $false
$mutexName = 'Local\MeshEyeTray-' + ([BitConverter]::ToString([Security.Cryptography.MD5]::Create().ComputeHash([Text.Encoding]::UTF8.GetBytes($Root.ToLower()))) -replace '-', '').Substring(0, 12)
$mutex = New-Object System.Threading.Mutex($true, $mutexName, [ref]$created)
if (-not $created) {
  $t0 = Get-Date
  while (-not (Healthy $Port) -and ((Get-Date) - $t0).TotalSeconds -lt 15) { Start-Sleep -Milliseconds 500 }
  if (-not $NoBrowser) { Open-Ui }
  exit 0
}
Remove-Item $StopFlag -Force -ErrorAction SilentlyContinue

$script:Proc = $null
function Start-Server {
  $h = Get-Health $script:Port
  if ($h -and $h.ok -and $h.version -eq $Version) { return $true }   # our version already answers here
  if ($h -and $h.ok) { $script:Port++ }                                # someone else (another copy) — never reuse it
  while (Get-NetTCPConnection -LocalPort $script:Port -State Listen -ErrorAction SilentlyContinue) { $script:Port++ }
  Set-Content -Path $PortFile -Value $script:Port -Encoding ASCII
  $env:PORT = "$script:Port"; $env:DATA_DIR = $Data; $env:NODE_ENV = 'production'
  $script:Proc = Start-Process -FilePath $Node -ArgumentList ('"' + $Server + '"') -WorkingDirectory (Join-Path $Root 'server') -WindowStyle Hidden -RedirectStandardOutput $Log -RedirectStandardError $Err -PassThru
  $t0 = Get-Date
  while (((Get-Date) - $t0).TotalSeconds -lt 30) { Start-Sleep -Milliseconds 600; if (Healthy $script:Port) { return $true }; if ($script:Proc.HasExited) { break } }
  return $false
}
function Stop-Server {
  if ($script:Proc -and -not $script:Proc.HasExited) { try { $script:Proc.Kill() } catch {} }
  Get-CimInstance Win32_Process -Filter "Name='node.exe'" -ErrorAction SilentlyContinue | Where-Object { $_.ExecutablePath -and ($_.ExecutablePath -ieq $Node) } | ForEach-Object { try { Stop-Process -Id $_.ProcessId -Force } catch {} }
}

if (-not (Start-Server)) {
  $tail = ''; if (Test-Path $Err) { $tail = (Get-Content $Err -Tail 12 -ErrorAction SilentlyContinue) -join "`n" }
  Say ((L 'MeshEye не тръгна за 30 секунди.' 'MeshEye did not start within 30 seconds.') + "`n`n$Err`n`n" + $tail) 'Error'
  Stop-Server; $mutex.ReleaseMutex(); exit 1
}
if (-not $NoBrowser) { Open-Ui }

# ---------- tray icon ----------
$RunKey = 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Run'
$RunCmd = '"' + "$env:SystemRoot\System32\WindowsPowerShell\v1.0\powershell.exe" + '" -NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File "' + (Join-Path $Root 'MeshEye.ps1') + '" -NoBrowser'
$ni = New-Object System.Windows.Forms.NotifyIcon
$ico = Join-Path $Root 'icon.ico'
$ni.Icon = if (Test-Path $ico) { New-Object System.Drawing.Icon($ico) } else { [System.Drawing.SystemIcons]::Application }
function Set-Tip { $ni.Text = ("MeshEye v$Version · localhost:$script:Port" + $(if ($Portable) { (L ' · преносима' ' · portable') } else { '' })).Substring(0, [Math]::Min(63, ("MeshEye v$Version · localhost:$script:Port" + $(if ($Portable) { (L ' · преносима' ' · portable') } else { '' })).Length)) }
Set-Tip
$menu = New-Object System.Windows.Forms.ContextMenuStrip
$menu.Font = New-Object System.Drawing.Font('Segoe UI', 11)
$mOpen = $menu.Items.Add((L 'Отвори MeshEye' 'Open MeshEye'))
$mOpen.Font = New-Object System.Drawing.Font('Segoe UI', 11, [System.Drawing.FontStyle]::Bold)
$mRestart = $menu.Items.Add((L 'Рестартирай сървъра' 'Restart server'))
$mLogs = $menu.Items.Add((L 'Отвори папката с данни и логове' 'Open data and logs folder'))
$mAuto = New-Object System.Windows.Forms.ToolStripMenuItem((L 'Пускай с Windows' 'Start with Windows'))
$mAuto.Checked = [bool](Get-ItemProperty -Path $RunKey -Name 'MeshEye' -ErrorAction SilentlyContinue)
if (-not $Portable) { [void]$menu.Items.Add($mAuto) }
[void]$menu.Items.Add((New-Object System.Windows.Forms.ToolStripSeparator))
$mQuit = $menu.Items.Add((L 'Спри MeshEye и изход' 'Stop MeshEye and exit'))
$ni.ContextMenuStrip = $menu
$ni.Visible = $true

$script:Stopping = $false
$script:Restarts = New-Object System.Collections.ArrayList
function Quit-All { $script:Stopping = $true; $timer.Stop(); Stop-Server; $ni.Visible = $false; $ni.Dispose(); [System.Windows.Forms.Application]::Exit() }
$mOpen.add_Click({ Open-Ui })
$ni.add_DoubleClick({ Open-Ui })
$mRestart.add_Click({ Stop-Server; Start-Sleep 1; if (Start-Server) { Set-Tip; $ni.ShowBalloonTip(3000, 'MeshEye', (L 'Сървърът е рестартиран.' 'Server restarted.'), 'Info') } else { $ni.ShowBalloonTip(5000, 'MeshEye', (L 'Сървърът не тръгна — виж логовете.' 'Server did not start — see logs.'), 'Error') } })
$mLogs.add_Click({ Start-Process explorer.exe $Data })
$mAuto.add_Click({
  if ($mAuto.Checked) { Remove-ItemProperty -Path $RunKey -Name 'MeshEye' -ErrorAction SilentlyContinue; $mAuto.Checked = $false }
  else { New-ItemProperty -Path $RunKey -Name 'MeshEye' -Value $RunCmd -PropertyType String -Force | Out-Null; $mAuto.Checked = $true }
})
$mQuit.add_Click({ Quit-All })

# watchdog: stop request from MeshEye-Stop.ps1 / uninstaller, or the server died → restart (max 5 in 10 min)
$timer = New-Object System.Windows.Forms.Timer
$timer.Interval = 4000
$timer.add_Tick({
  if ($script:Stopping) { return }
  if (Test-Path $StopFlag) { Remove-Item $StopFlag -Force -ErrorAction SilentlyContinue; Quit-All; return }
  $dead = ($script:Proc -and $script:Proc.HasExited) -or (-not $script:Proc -and -not (Healthy $script:Port))
  if ($dead) {
    $now = Get-Date
    $recent = @($script:Restarts | Where-Object { ($now - $_).TotalMinutes -lt 10 })
    $script:Restarts = New-Object System.Collections.ArrayList; foreach ($r in $recent) { [void]$script:Restarts.Add($r) }
    if ($script:Restarts.Count -ge 5) { $ni.ShowBalloonTip(8000, 'MeshEye', (L 'Сървърът спира непрекъснато — спрях опитите. Виж логовете (десен бутон → папката с данни).' 'The server keeps crashing — gave up. See the logs.'), 'Error'); $script:Stopping = $true; return }
    [void]$script:Restarts.Add($now)
    if (Start-Server) { Set-Tip; $ni.ShowBalloonTip(3000, 'MeshEye', (L 'Сървърът беше спрял — пуснат е отново.' 'The server had stopped — restarted.'), 'Warning') }
  }
})
$timer.Start()
if ($NoBrowser) { $ni.ShowBalloonTip(3000, 'MeshEye', (L "Работи на localhost:$script:Port" "Running on localhost:$script:Port"), 'Info') }
[System.Windows.Forms.Application]::Run()
try { $mutex.ReleaseMutex() } catch {}
