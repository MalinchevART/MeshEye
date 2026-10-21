# MeshEye („Окото на Меша“) — Docker на Windows с всички проверки в един скрипт.
# Пуска се от ДОКЕР-ОКОТО.bat (той вдига правата). Работи с Windows PowerShell 5.1.
#   start  — проверява и при нужда инсталира WSL2, Docker Desktop, usbipd; предава USB радиото; build + старт
#   stop   — спира контейнера (по желание връща радиото на Windows)
#   remove — маха контейнера и образа (данните остават във volume okoto_data)
#   status — само проверки и състояние, без промени
param(
  [ValidateSet('start', 'stop', 'remove', 'status')][string]$Action = 'start',
  [switch]$Resume,
  [string]$BatPath = ''
)
$ErrorActionPreference = 'Continue'
try { $Host.UI.RawUI.WindowTitle = 'Okoto na Mesha - Docker' } catch {}
try { [Console]::OutputEncoding = [System.Text.Encoding]::UTF8; $OutputEncoding = [System.Text.Encoding]::UTF8 } catch {}
$Root = Split-Path -Parent $PSScriptRoot
Set-Location $Root
$Container = 'okoto-na-mesha'
$Steps = New-Object System.Collections.ArrayList
$Changes = New-Object System.Collections.ArrayList
$Started = Get-Date
$LogDir = Join-Path $Root 'logs'
if (-not (Test-Path $LogDir)) { New-Item -ItemType Directory -Path $LogDir | Out-Null }
$Stamp = $Started.ToString('yyyy-MM-dd_HHmm')
$ComposeLog = Join-Path $LogDir "docker-compose_$Stamp.log"
$Port = 8080
$UseUsb = $false
$RadioName = ''

# ---------- helpers ----------
function Step([string]$Name, [ValidateSet('ok', 'warn', 'fail', 'info')][string]$State, [string]$Detail = '') {
  [void]$Steps.Add([pscustomobject]@{ Time = (Get-Date).ToString('HH:mm:ss'); Name = $Name; State = $State; Detail = $Detail })
  $c = @{ ok = 'Green'; warn = 'Yellow'; fail = 'Red'; info = 'Cyan' }[$State]
  $tag = @{ ok = ' OK '; warn = 'ВНИМ'; fail = 'ГРЕШ'; info = 'ИНФО' }[$State]
  Write-Host ("[{0}] {1}" -f $tag, $Name) -ForegroundColor $c
  if ($Detail) { Write-Host ("       " + $Detail) -ForegroundColor DarkGray }
}
function Change([string]$What) { [void]$Changes.Add($What) }
function Ask([string]$Question, [bool]$Default = $true) {
  $hint = '[Д/н]'; if (-not $Default) { $hint = '[д/Н]' }
  $a = Read-Host ("  ? " + $Question + ' ' + $hint)
  if ([string]::IsNullOrWhiteSpace($a)) { return $Default }
  return ($a.Trim().ToLower() -match '^(д|да|y|yes|1)$')
}
function Run([string]$Exe, [string[]]$ArgList, [int]$Timeout = 120, [string]$Note = '') {
  # console program with a time limit — returns @{ Code; Out }; never hangs the script
  if ($Note) { Write-Host ("       … " + $Note) -ForegroundColor DarkGray }
  $cmd = Get-Command $Exe -CommandType Application -ErrorAction SilentlyContinue | Select-Object -First 1
  if (-not $cmd) { return @{ Code = -1; Out = "$Exe не е намерен" } }
  $psi = New-Object System.Diagnostics.ProcessStartInfo
  $psi.FileName = $cmd.Source
  $psi.Arguments = (($ArgList | ForEach-Object { if ($_ -match '[\s"]') { '"' + ($_ -replace '"', '\"') + '"' } else { $_ } }) -join ' ')
  $psi.UseShellExecute = $false; $psi.CreateNoWindow = $true
  $psi.RedirectStandardOutput = $true; $psi.RedirectStandardError = $true
  $enc = if ($Exe -match 'wsl') { [System.Text.Encoding]::Unicode } else { [System.Text.Encoding]::UTF8 }
  $psi.StandardOutputEncoding = $enc; $psi.StandardErrorEncoding = $enc
  try { $p = [System.Diagnostics.Process]::Start($psi) } catch { return @{ Code = -1; Out = $_.Exception.Message } }
  $o = $p.StandardOutput.ReadToEndAsync(); $e = $p.StandardError.ReadToEndAsync()
  if (-not $p.WaitForExit($Timeout * 1000)) { try { $p.Kill() } catch {}; return @{ Code = -2; Out = "прекъснато след $Timeout сек — програмата не отговаря" } }
  $p.WaitForExit()
  return @{ Code = $p.ExitCode; Out = (($o.Result + "`n" + $e.Result) -replace "`0", '').Trim() }
}
function Live([string]$Title, [string]$CmdLine, [string]$LogFile = '') {
  # long jobs (install, build): output goes straight to the window so progress is visible
  Write-Host ''
  Write-Host ("  ── " + $Title + " ──") -ForegroundColor Cyan
  if ($LogFile) { cmd.exe /c ($CmdLine + ' 2>&1') | Tee-Object -FilePath $LogFile | Out-Host }
  else { cmd.exe /c ($CmdLine + ' 2>&1') | Out-Host }
  $code = $LASTEXITCODE
  Write-Host ''
  return $code
}
function Esc([string]$s) { return [System.Net.WebUtility]::HtmlEncode($s) }

function Save-Report {
  $rows = ($Steps | ForEach-Object {
      "<tr class='$($_.State)'><td class='t'>$($_.Time)</td><td class='s'>$(@{ok='✔';warn='!';fail='✖';info='i'}[$_.State])</td><td><b>$(Esc $_.Name)</b><div class='d'>$(Esc $_.Detail)</div></td></tr>"
    }) -join "`n"
  $chg = if ($Changes.Count) { '<ul>' + (($Changes | ForEach-Object { '<li>' + (Esc $_) + '</li>' }) -join '') + '</ul>' } else { '<p>Няма промени по системата.</p>' }
  $fails = @($Steps | Where-Object { $_.State -eq 'fail' }).Count
  $warns = @($Steps | Where-Object { $_.State -eq 'warn' }).Count
  $verdict = if ($fails) { "<div class='v fail'>Има $fails грешки — виж червените редове</div>" } elseif ($warns) { "<div class='v warn'>Готово с $warns предупреждения</div>" } else { "<div class='v ok'>Всичко е наред</div>" }
  $html = @"
<!doctype html><html lang="bg"><head><meta charset="utf-8"><title>Окото — Docker отчет $Stamp</title>
<style>
body{font:18px/1.5 Segoe UI,Arial,sans-serif;background:#071526;color:#e6f1ff;margin:0;padding:24px 32px}
h1{font-size:30px;margin:0 0 6px}.m{color:#8fb0d0;font-size:16px}
table{width:100%;border-collapse:collapse;margin-top:18px}td{padding:12px 14px;border-bottom:1px solid #143252;vertical-align:top}
td.t{width:90px;color:#8fb0d0}td.s{width:40px;font-size:22px;text-align:center}.d{color:#9fb7d3;font-size:16px;white-space:pre-wrap}
tr.ok td.s{color:#21e66f}tr.warn td.s{color:#facc15}tr.fail td.s{color:#ff5d5d}tr.info td.s{color:#38bdf8}
tr.fail{background:rgba(255,93,93,.08)}tr.warn{background:rgba(250,204,21,.06)}
.v{font-size:24px;font-weight:700;padding:14px 18px;border-radius:12px;margin-top:16px}.v.ok{background:#0e3b24;color:#21e66f}.v.warn{background:#3b3209;color:#facc15}.v.fail{background:#3b0e0e;color:#ff7b7b}
h2{font-size:22px;margin-top:28px;color:#22d3ee}code{background:#0d2238;padding:2px 6px;border-radius:5px}
</style></head><body>
<h1>Окото на Меша — Docker ($Action)</h1>
<div class="m">$($Started.ToString('dd.MM.yyyy HH:mm')) · компютър $env:COMPUTERNAME · папка $(Esc $Root)</div>
$verdict
<table>$rows</table>
<h2>Промени по системата</h2>$chg
<h2>Полезно</h2>
<p>Адрес: <code>http://localhost:$Port</code> · Лог на build-а: <code>$(Esc $ComposeLog)</code><br>
Спиране / премахване / състояние — пак <code>ДОКЕР-ОКОТО.bat</code>, точки 2–4.</p>
</body></html>
"@
  $file = Join-Path $LogDir "docker-okoto_$Stamp.html"
  [System.IO.File]::WriteAllText($file, $html, (New-Object System.Text.UTF8Encoding($true)))
  Start-Process $file
}

# Meshtastic USB chips by vendor id
$UsbChips = @{ '1A86' = 'CH340/CH9102'; '10C4' = 'CP210x'; '303A' = 'ESP32-S3/C3 (вграден USB)'; '239A' = 'nRF52 (Adafruit/RAK)'; '0403' = 'FTDI'; '2E8A' = 'RP2040'; '1915' = 'Nordic nRF' }

function Find-Radios {
  $found = @()
  $devs = Get-PnpDevice -PresentOnly -ErrorAction SilentlyContinue | Where-Object { $_.InstanceId -match '^USB\\VID_([0-9A-F]{4})&PID_([0-9A-F]{4})' }
  foreach ($d in $devs) {
    if ($d.InstanceId -match 'VID_([0-9A-F]{4})&PID_([0-9A-F]{4})') {
      $vid = $Matches[1]; $productId = $Matches[2]
      if ($UsbChips.ContainsKey($vid) -and ($d.Class -eq 'Ports' -or $d.FriendlyName -match 'COM\d+')) {
        $com = ''; if ($d.FriendlyName -match '\((COM\d+)\)') { $com = $Matches[1] }
        $found += [pscustomobject]@{ Name = $d.FriendlyName; Vid = $vid; Pid = $productId; Com = $com; Chip = $UsbChips[$vid] }
      }
    }
  }
  return $found
}
function Usbipd-Exe {
  $c = Get-Command usbipd -ErrorAction SilentlyContinue
  if ($c) { return $c.Source }
  $p = Join-Path $env:ProgramFiles 'usbipd-win\usbipd.exe'
  if (Test-Path $p) { return $p }
  return $null
}
function Docker-Ready { $r = Run 'docker' @('info', '--format', '{{.ServerVersion}}') 20; return ($r.Code -eq 0 -and $r.Out -match '^\d') }

# docker CLI path for this session (fresh installs are not in PATH yet)
$DockerBin = Join-Path $env:ProgramFiles 'Docker\Docker\resources\bin'
if (Test-Path $DockerBin) { $env:Path = "$DockerBin;$env:Path" }
$DockerExe = Join-Path $env:ProgramFiles 'Docker\Docker\Docker Desktop.exe'

try {
  Write-Host ''
  Write-Host '  ОКОТО НА МЕША — Docker' -ForegroundColor Cyan
  Write-Host ('  Действие: ' + $Action + $(if ($Resume) { ' (продължение след рестарт)' } else { '' })) -ForegroundColor DarkGray
  Write-Host ''

  # ---------- 1. Windows ----------
  $isAdmin = ([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
  if ($isAdmin) { Step 'Администраторски права' 'ok' } else { Step 'Администраторски права' 'fail' 'Пусни ДОКЕР-ОКОТО.bat — той сам иска права.'; throw 'stop' }
  $os = Get-CimInstance Win32_OperatingSystem
  $build = [int]$os.BuildNumber
  if ($build -ge 19041 -and [Environment]::Is64BitOperatingSystem) { Step 'Windows' 'ok' "$($os.Caption) (build $build, 64-bit)" }
  else { Step 'Windows' 'fail' "$($os.Caption) build $build — нужен е Windows 10 2004+ или Windows 11, 64-bit"; throw 'stop' }

  if ($Action -eq 'start' -or $Action -eq 'status') {
    # ---------- 2. virtualisation ----------
    $cs = Get-CimInstance Win32_ComputerSystem
    $cpu = Get-CimInstance Win32_Processor | Select-Object -First 1
    if ($cs.HypervisorPresent -or $cpu.VirtualizationFirmwareEnabled) { Step 'Виртуализация (VT-x / AMD-V)' 'ok' $cpu.Name.Trim() }
    else { Step 'Виртуализация (VT-x / AMD-V)' 'fail' 'Изключена в BIOS/UEFI. Влез в BIOS и включи Intel VT-x / AMD SVM, после пусни пак.'; throw 'stop' }

    # ---------- 3. WSL2 ----------
    $needReboot = $false
    $feat = @{}
    Write-Host '       … проверявам компонентите на WSL2' -ForegroundColor DarkGray
    foreach ($f in 'Microsoft-Windows-Subsystem-Linux', 'VirtualMachinePlatform') {
      $o = Get-CimInstance -ClassName Win32_OptionalFeature -Filter "Name='$f'" -ErrorAction SilentlyContinue
      $feat[$f] = if ($o -and $o.InstallState -eq 1) { 'Enabled' } elseif ($o) { 'Disabled' } else { 'Missing' }
    }
    if ($feat['VirtualMachinePlatform'] -eq 'Enabled' -and $feat['Microsoft-Windows-Subsystem-Linux'] -eq 'Enabled') {
      $wv = Run 'wsl.exe' @('--version') 30
      Step 'WSL2' 'ok' $(if ($wv.Code -eq 0) { (($wv.Out -replace "`0", '') -split "`r?`n" | Select-Object -First 1) } else { 'Компонентите са включени' })
    } elseif ($Action -eq 'start') {
      Step 'WSL2' 'warn' "Липсва (WSL: $($feat['Microsoft-Windows-Subsystem-Linux']), VM Platform: $($feat['VirtualMachinePlatform'])) — инсталирам"
      $code = Live 'Инсталация на WSL2' 'wsl.exe --install --no-distribution'
      if ($code -eq 0) { Step 'WSL2 инсталация' 'ok' 'wsl --install --no-distribution'; Change 'Инсталиран WSL2 (wsl --install --no-distribution)'; $needReboot = $true }
      else { Step 'WSL2 инсталация' 'fail' "код $code — виж текста в прозореца"; throw 'stop' }
    } else { Step 'WSL2' 'fail' 'Не е инсталиран' }

    # ---------- 4. Docker Desktop ----------
    if (Test-Path $DockerExe) {
      $ver = (Get-Item $DockerExe).VersionInfo.ProductVersion
      Step 'Docker Desktop' 'ok' "инсталиран, версия $ver"
    } elseif ($Action -eq 'start') {
      Step 'Docker Desktop' 'warn' 'Липсва — инсталирам (няколко минути, ~600 MB)'
      $winget = Get-Command winget -ErrorAction SilentlyContinue
      $ok = $false
      if ($winget) {
        $code = Live 'Инсталация на Docker Desktop (winget)' 'winget install -e --id Docker.DockerDesktop --accept-source-agreements --accept-package-agreements --silent --override "install --quiet --accept-license --backend=wsl-2"'
        $ok = (Test-Path $DockerExe)
        if (-not $ok) { Step 'winget' 'warn' "winget завърши с код $code — пробвам с официалния инсталатор" }
      }
      if (-not $ok) {
        $inst = Join-Path $env:TEMP 'DockerDesktopInstaller.exe'
        Step 'Docker Desktop' 'info' 'Свалям официалния инсталатор от docker.com'
        Invoke-WebRequest -UseBasicParsing -Uri 'https://desktop.docker.com/win/main/amd64/Docker%20Desktop%20Installer.exe' -OutFile $inst
        $p = Start-Process -FilePath $inst -ArgumentList 'install', '--quiet', '--accept-license', '--backend=wsl-2' -Wait -PassThru
        $ok = (Test-Path $DockerExe)
      }
      if ($ok) { Step 'Docker Desktop инсталация' 'ok'; Change 'Инсталиран Docker Desktop (WSL2 backend)'; $needReboot = $true; if (Test-Path $DockerBin) { $env:Path = "$DockerBin;$env:Path" } }
      else { Step 'Docker Desktop инсталация' 'fail' 'Инсталирай ръчно от https://www.docker.com/products/docker-desktop/ и пусни пак.'; throw 'stop' }
    } else { Step 'Docker Desktop' 'fail' 'Не е инсталиран — точка 1 (Старт) ще го инсталира' }

    # docker-users group (Docker Desktop needs it for a normal, non-admin start)
    $grp = Get-LocalGroup -Name 'docker-users' -ErrorAction SilentlyContinue
    if ($grp) {
      $me = "$env:USERDOMAIN\$env:USERNAME"
      $isMember = @(Get-LocalGroupMember -Group 'docker-users' -ErrorAction SilentlyContinue | Where-Object { $_.Name -ieq $me }).Count -gt 0
      if ($isMember) { Step 'Група docker-users' 'ok' $me }
      elseif ($Action -eq 'start') { Add-LocalGroupMember -Group 'docker-users' -Member $me -ErrorAction SilentlyContinue; Step 'Група docker-users' 'warn' "$me е добавен — важи след излизане/влизане в Windows"; Change "Потребител $me добавен в docker-users" }
    }

    # ---------- reboot needed? ----------
    if ($needReboot) {
      $bat = if ($BatPath -and (Test-Path $BatPath)) { $BatPath } else { Join-Path $Root 'ДОКЕР-ОКОТО.bat' }
      New-ItemProperty -Path 'HKCU:\Software\Microsoft\Windows\CurrentVersion\RunOnce' -Name 'OkotoDockerResume' -Value ('"' + $bat + '" resume') -PropertyType String -Force | Out-Null
      Change 'Добавено еднократно продължение след рестарт (RunOnce: OkotoDockerResume)'
      Step 'Нужен е рестарт' 'warn' 'След рестарта ДОКЕР-ОКОТО.bat продължава сам (ще поиска права).'
      if (Ask 'Рестартирам компютъра сега?' $true) { Save-Report; Restart-Computer -Force; exit 0 }
      throw 'stop'
    }

    # ---------- 5. Docker engine ----------
    if (Docker-Ready) { Step 'Docker двигател' 'ok' 'работи' }
    elseif (Test-Path $DockerExe) {
      if ($Action -eq 'status') { Step 'Docker двигател' 'warn' 'Docker Desktop не е пуснат' }
      else {
        Step 'Docker двигател' 'info' 'Пускам Docker Desktop и чакам до 4 минути…'
        Start-Process -FilePath $DockerExe | Out-Null
        $t0 = Get-Date; $ready = $false
        while (((Get-Date) - $t0).TotalSeconds -lt 240) { Start-Sleep 5; if (Docker-Ready) { $ready = $true; break }; Write-Host '.' -NoNewline }
        Write-Host ''
        if ($ready) { Step 'Docker двигател' 'ok' ("тръгна за {0:N0} сек" -f ((Get-Date) - $t0).TotalSeconds) }
        else { Step 'Docker двигател' 'fail' 'Не тръгна. Отвори Docker Desktop, приеми условията (първо пускане) и пусни пак.'; throw 'stop' }
      }
    }
    $cv = Run 'docker' @('compose', 'version', '--short') 30
    if ($cv.Code -eq 0) { Step 'docker compose' 'ok' $cv.Out } elseif ($Action -eq 'start') { Step 'docker compose' 'fail' $cv.Out; throw 'stop' }
  }

  # ---------- STOP / REMOVE ----------
  if ($Action -eq 'stop' -or $Action -eq 'remove') {
    if (-not (Docker-Ready)) { Step 'Docker двигател' 'warn' 'Не работи — няма какво да спирам' }
    else {
      $args2 = @('compose', '-f', 'docker-compose.yml', '-f', 'docker-compose.usb.yml', 'down')
      if ($Action -eq 'remove') { $args2 += @('--rmi', 'local') }
      $r = Run 'docker' $args2
      if ($r.Code -eq 0) { Step $(if ($Action -eq 'remove') { 'Контейнерът и образът са премахнати' } else { 'Контейнерът е спрян' }) 'ok' 'Данните остават във volume okoto_data'; Change "docker compose down ($Action)" }
      else { Step 'docker compose down' 'fail' $r.Out }
    }
    $u = Usbipd-Exe
    if ($u) {
      $l = Run $u @('list')
      if ($l.Out -match 'Attached') {
        if (Ask 'Да върна ли USB радиото на Windows (за СТАРТ-ОКОТО / браузъра)?' $true) {
          $r = Run $u @('detach', '--all'); if ($r.Code -eq 0) { Step 'USB радиото е върнато на Windows' 'ok'; Change 'usbipd detach --all' } else { Step 'usbipd detach' 'warn' $r.Out }
        }
      }
    }
  }

  # ---------- START ----------
  if ($Action -eq 'start') {
    # port: native MeshEye (node.exe) and the container cannot share 8080
    $own = Get-NetTCPConnection -LocalPort 8080 -State Listen -ErrorAction SilentlyContinue | Select-Object -First 1
    if ($own) {
      $proc = Get-Process -Id $own.OwningProcess -ErrorAction SilentlyContinue
      $pn = if ($proc) { $proc.ProcessName } else { '?' }
      $ours = (Run 'docker' @('ps', '--filter', "name=$Container", '--format', '{{.Names}}')).Out -eq $Container
      if ($ours) { Step 'Порт 8080' 'info' 'Зает от работещия контейнер — ще бъде обновен' }
      elseif ($pn -eq 'node') {
        if (Ask 'На порт 8080 работи нативното Окото (СТАРТ-ОКОТО). Да го спра? (Не = ползвам порт 8081)' $true) { Stop-Process -Id $own.OwningProcess -Force; Start-Sleep 2; Step 'Порт 8080' 'ok' 'Нативното Окото е спряно'; Change 'Спрян node.exe (нативно Окото) на порт 8080' }
        else { $Port = 8081 }
      } else { Step 'Порт 8080' 'warn' "Зает от $pn — ползвам 8081"; $Port = 8081 }
    } else { Step 'Порт 8080' 'ok' 'свободен' }
    if ($Port -ne 8080) {
      while (Get-NetTCPConnection -LocalPort $Port -State Listen -ErrorAction SilentlyContinue) { $Port++ }
      Step "Порт $Port" 'info' 'Окото ще е на този порт'
    }
    [System.IO.File]::WriteAllText((Join-Path $Root '.env'), "OKOTO_PORT=$Port`n", (New-Object System.Text.UTF8Encoding($false)))

    # USB radio → WSL2 (usbipd)
    $radios = @(Find-Radios)
    if (-not $radios.Count) { Step 'USB радио' 'info' 'Не е намерено включено радио (CH340/CP210x/ESP32/nRF…). Може да се свържеш и по TCP/IP от Окото.' }
    else {
      foreach ($r0 in $radios) { Step 'USB радио намерено' 'ok' ("{0} · {1} · VID:PID {2}:{3}" -f $r0.Name, $r0.Chip, $r0.Vid, $r0.Pid) }
      $radio = $radios[0]
      if ($radios.Count -gt 1) {
        for ($i = 0; $i -lt $radios.Count; $i++) { Write-Host ("    [{0}] {1}" -f ($i + 1), $radios[$i].Name) }
        $n = Read-Host '  ? Кое радио да предам на Docker (номер, Enter = 1)'
        if ($n -match '^\d+$' -and [int]$n -ge 1 -and [int]$n -le $radios.Count) { $radio = $radios[[int]$n - 1] }
      }
      if (Ask ("Да предам ли {0} на Docker? Докато е там, Windows и браузърът няма да го виждат." -f $radio.Name) $true) {
        $u = Usbipd-Exe
        if (-not $u) {
          Step 'usbipd-win' 'warn' 'Липсва — инсталирам'
          $code = Live 'Инсталация на usbipd-win (winget)' 'winget install -e --id dorssel.usbipd-win --accept-source-agreements --accept-package-agreements --silent'
          $u = Usbipd-Exe
          if ($u) { Step 'usbipd-win инсталация' 'ok'; Change 'Инсталиран usbipd-win' } else { Step 'usbipd-win инсталация' 'fail' "winget код $code" }
        } else { Step 'usbipd-win' 'ok' ((Run $u @('--version')).Out) }
        if ($u) {
          $hw = ('{0}:{1}' -f $radio.Vid, $radio.Pid).ToLower()
          $list = (Run $u @('list') 30 'питам usbipd за USB устройствата').Out
          $line = ($list -split "`r?`n" | Where-Object { $_ -match ('^\s*(\d+-\d+)\s+' + [regex]::Escape($hw)) } | Select-Object -First 1)
          if ($line -and $line -match '^\s*(\d+-\d+)') {
            $busid = $Matches[1]
            if ($line -notmatch 'Shared|Attached') { $b = Run $u @('bind', '--busid', $busid); if ($b.Code -eq 0) { Change "usbipd bind --busid $busid ($hw)" } else { Step 'usbipd bind' 'warn' $b.Out } }
            if ($line -match 'Attached') { Step 'USB → Docker' 'ok' "вече е закачено (BUSID $busid)"; $UseUsb = $true }
            else {
              $a = Run $u @('attach', '--wsl', '--busid', $busid) 60 'предавам радиото на WSL2'
              if ($a.Code -eq 0) { Step 'USB → Docker' 'ok' "BUSID $busid ($hw) е предаден на WSL2"; Change "usbipd attach --wsl --busid $busid"; $UseUsb = $true; $RadioName = $radio.Name }
              else { Step 'USB → Docker' 'fail' ($a.Out + "`nАко радиото е отворено в браузъра или в СТАРТ-ОКОТО — затвори ги и пусни пак.") }
            }
          } else { Step 'USB → Docker' 'fail' "usbipd не вижда $hw`n$list" }
        }
      } else { Step 'USB радио' 'info' 'Остава в Windows (без USB в контейнера)' }
    }

    # build + start
    $files = @('-f', 'docker-compose.yml'); if ($UseUsb) { $files += @('-f', 'docker-compose.usb.yml') }
    Step 'Build и старт' 'info' ('docker compose ' + ($files -join ' ') + ' up -d --build  (първия път — няколко минути)')
    $code = Live 'Build и старт на контейнера' ('docker compose ' + ($files -join ' ') + ' up -d --build') $ComposeLog
    if ($code -ne 0) { $tail = ''; if (Test-Path $ComposeLog) { $tail = (Get-Content $ComposeLog -Tail 8) -join "`n" }; Step 'docker compose up' 'fail' $tail; throw 'stop' }
    Step 'docker compose up' 'ok' "Лог: $ComposeLog"
    Change "Контейнер $Container е build-нат и пуснат (порт $Port)"
  }

  # ---------- health (start + status) ----------
  if ($Action -eq 'start' -or $Action -eq 'status') {
    if ($Action -eq 'status' -and (Test-Path (Join-Path $Root '.env'))) { $m = Select-String -Path (Join-Path $Root '.env') -Pattern 'OKOTO_PORT=(\d+)'; if ($m) { $Port = [int]$m.Matches[0].Groups[1].Value } }
    $h = $null; $t0 = Get-Date
    do {
      try { $h = Invoke-RestMethod -UseBasicParsing -TimeoutSec 3 -Uri "http://localhost:$Port/api/health" } catch { $h = $null }
      if ($h -or $Action -eq 'status') { break }
      Start-Sleep 3
    } while (((Get-Date) - $t0).TotalSeconds -lt 90)
    if ($h -and $h.ok) { Step 'Окото отговаря' 'ok' ("MeshEye v{0} на http://localhost:{1}" -f $h.version, $Port) }
    else { Step 'Окото отговаря' $(if ($Action -eq 'status') { 'warn' } else { 'fail' }) "Няма отговор на http://localhost:$Port/api/health — виж: docker compose logs" }
    $st = (Run 'docker' @('inspect', '-f', '{{.State.Status}} / health: {{if .State.Health}}{{.State.Health.Status}}{{else}}-{{end}}', $Container))
    if ($st.Code -eq 0) { Step 'Контейнер' 'info' $st.Out }
    $tty = Run 'docker' @('exec', $Container, 'sh', '-c', 'ls /dev/ttyUSB* /dev/ttyACM* 2>/dev/null') 20
    if ($tty.Out) { Step 'Серийни портове в контейнера' 'ok' (($tty.Out -replace "`r?`n", '  ') + '  → в Окото: Свържи → радио A → Сериен порт') }
    elseif ($UseUsb) { Step 'Серийни портове в контейнера' 'warn' 'Радиото е предадено, но контейнерът още не го вижда — изчакай 10 сек и натисни „Обнови“ в Свържи' }
    if ($h -and $h.ok -and $Action -eq 'start') { Start-Process "http://localhost:$Port" }
  }
} catch {
  if ($_.Exception.Message -ne 'stop') { Step 'Неочаквана грешка' 'fail' ($_.Exception.Message + "`n" + $_.ScriptStackTrace) }
} finally {
  Save-Report
}
