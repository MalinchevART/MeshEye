# MeshEye — генерира тестова версия за Windows: инсталатор (Setup.exe) и преносима (Portable.exe).
# Пуска се от ГЕНЕРИРАЙ-ВЕРСИЯ.bat. Проверява и при нужда сваля/инсталира: преносим Node 22, npm пакетите, NSIS.
# Windows PowerShell 5.1.
param([switch]$SkipTests)
$ErrorActionPreference = 'Continue'
try { $Host.UI.RawUI.WindowTitle = 'MeshEye - build' } catch {}
try { [Console]::OutputEncoding = [System.Text.Encoding]::UTF8; $OutputEncoding = [System.Text.Encoding]::UTF8 } catch {}
$Root = Split-Path -Parent $PSScriptRoot
Set-Location $Root
$Steps = New-Object System.Collections.ArrayList
$Changes = New-Object System.Collections.ArrayList
$Started = Get-Date
$Stamp = $Started.ToString('yyyy-MM-dd_HHmm')
$LogDir = Join-Path $Root 'logs'; if (-not (Test-Path $LogDir)) { New-Item -ItemType Directory -Path $LogDir | Out-Null }
$Dist = Join-Path $Root 'dist'
$Version = '?'
$OutList = '<p>—</p>'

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
<!doctype html><html lang="bg"><head><meta charset="utf-8"><title>MeshEye — build $Stamp</title>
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
<h1>MeshEye — генериране на версия $Version</h1>
<div class="m">$($Started.ToString('dd.MM.yyyy HH:mm')) · компютър $env:COMPUTERNAME · папка $(Esc $Root)</div>
$verdict
<table>$rows</table>
<h2>Промени по системата</h2>$chg
<h2>Готови файлове</h2>$OutList
<p>Папка: <code>$(Esc $Dist)</code></p>
</body></html>
"@
  $file = Join-Path $LogDir "build_$Stamp.html"
  [System.IO.File]::WriteAllText($file, $html, (New-Object System.Text.UTF8Encoding($true)))
  Start-Process $file
}


function Copy-Tree([string]$From, [string]$To, [string[]]$ExcludeDirs, [string[]]$ExcludeFiles) {
  $a = @($From, $To, '/E', '/NFL', '/NDL', '/NJH', '/NJS', '/NP', '/R:1', '/W:1')
  if ($ExcludeDirs) { $a += '/XD'; $a += $ExcludeDirs }
  if ($ExcludeFiles) { $a += '/XF'; $a += $ExcludeFiles }
  $r = Run 'robocopy' $a 300
  return ($r.Code -ge 0 -and $r.Code -lt 8)
}

try {
  Write-Host ''
  Write-Host '  MeshEye — генериране на версия (инсталатор + преносима)' -ForegroundColor Cyan
  Write-Host ''

  # ---------- 1. version ----------
  $pkgPath = Join-Path $Root 'server\package.json'
  try { $pkg = Get-Content $pkgPath -Raw -Encoding UTF8 | ConvertFrom-Json; $Version = $pkg.version } catch {}
  if ($Version -match '^\d+\.\d+\.\d+$') { Step 'Версия' 'ok' "v$Version (от server\package.json)" } else { Step 'Версия' 'fail' "Не чета версията от $pkgPath"; throw 'stop' }
  $srvVer = (Select-String -Path (Join-Path $Root 'server\server.js') -Pattern "const VERSION = '([^']+)'" | Select-Object -First 1)
  if ($srvVer -and $srvVer.Matches[0].Groups[1].Value -ne $Version) { Step 'Версия в server.js' 'warn' ("server.js казва v" + $srvVer.Matches[0].Groups[1].Value + " — различна от package.json") }

  # ---------- 2. portable Node ----------
  $nodeDir = Get-ChildItem -Path (Join-Path $Root 'tools') -Directory -Filter 'node-v22*-win-x64' -ErrorAction SilentlyContinue | Sort-Object Name -Descending | Select-Object -First 1
  if (-not $nodeDir) {
    Step 'Преносим Node.js 22' 'warn' 'Липсва — свалям (~30 MB, с проверка на SHA256)'
    $code = Live 'Сваляне на Node.js 22' ('powershell -NoProfile -ExecutionPolicy Bypass -File "' + (Join-Path $Root 'tools\get-node.ps1') + '"')
    $nodeDir = Get-ChildItem -Path (Join-Path $Root 'tools') -Directory -Filter 'node-v22*-win-x64' -ErrorAction SilentlyContinue | Sort-Object Name -Descending | Select-Object -First 1
    if ($nodeDir) { Change "Свален преносим Node: $($nodeDir.Name)" }
  }
  if (-not $nodeDir) { Step 'Преносим Node.js 22' 'fail' 'Не успях да го сваля — провери интернета и пусни пак.'; throw 'stop' }
  $NodeExe = Join-Path $nodeDir.FullName 'node.exe'
  $nv = Run $NodeExe @('-v') 20
  if ($nv.Code -eq 0 -and $nv.Out -match '^v22\.(\d+)' -and [int]$Matches[1] -ge 5) { Step 'Преносим Node.js 22' 'ok' "$($nv.Out) — $($nodeDir.Name)" }
  else { Step 'Преносим Node.js 22' 'fail' "Нужен е Node 22.5+, а е: $($nv.Out)"; throw 'stop' }

  # ---------- 3. npm packages ----------
  $nm = Join-Path $Root 'server\node_modules'
  $needNpm = -not (Test-Path (Join-Path $nm 'protobufjs')) -or -not (Test-Path (Join-Path $nm '@serialport\bindings-cpp\prebuilds\win32-x64'))
  if ($needNpm) {
    Step 'npm пакети' 'warn' 'Липсват — инсталирам (npm install --omit=dev)'
    $npm = Join-Path $nodeDir.FullName 'npm.cmd'
    $code = Live 'npm install' ('cd /d "' + (Join-Path $Root 'server') + '" && set "PATH=' + $nodeDir.FullName + ';%PATH%" && "' + $npm + '" install --omit=dev --no-audit --no-fund')
    $needNpm = -not (Test-Path (Join-Path $nm 'protobufjs')) -or -not (Test-Path (Join-Path $nm '@serialport\bindings-cpp\prebuilds\win32-x64'))
    if ($needNpm) { Step 'npm пакети' 'fail' "npm install не успя (код $code)"; throw 'stop' } else { Change 'npm install в server\' }
  }
  Step 'npm пакети' 'ok' 'protobufjs, serialport (с готов модул за win32-x64)'

  # ---------- 4. tests ----------
  if ($SkipTests) { Step 'Автоматични тестове' 'warn' 'пропуснати (-SkipTests)' }
  else {
    $t = Run $NodeExe @((Join-Path $Root 'tests\run-tests.js')) 300 'пускам автоматичните тестове (до 3 минути)'
    $res = ($t.Out -split "`r?`n" | Where-Object { $_ -match 'РЕЗУЛТАТ|RESULT' } | Select-Object -Last 1)
    if ($t.Code -eq 0) { Step 'Автоматични тестове' 'ok' $res }
    else {
      Step 'Автоматични тестове' 'fail' (($t.Out -split "`r?`n" | Where-Object { $_ -match 'FAIL' } | Select-Object -First 6) -join "`n") 
      if (-not (Ask 'Тестовете имат грешки. Да генерирам ли въпреки това?' $false)) { throw 'stop' }
    }
  }

  # ---------- 5. NSIS ----------
  function Find-Makensis {
    $c = Get-Command makensis -CommandType Application -ErrorAction SilentlyContinue | Select-Object -First 1
    if ($c) { return $c.Source }
    foreach ($p in @("${env:ProgramFiles(x86)}\NSIS\makensis.exe", "$env:ProgramFiles\NSIS\makensis.exe")) { if ($p -and (Test-Path $p)) { return $p } }
    return $null
  }
  $mk = Find-Makensis
  if (-not $mk) {
    Step 'NSIS (прави .exe инсталаторите)' 'warn' 'Липсва — инсталирам през winget (ще поиска права)'
    $code = Live 'Инсталация на NSIS' 'winget install -e --id NSIS.NSIS --accept-source-agreements --accept-package-agreements --silent'
    $mk = Find-Makensis
    if ($mk) { Change 'Инсталиран NSIS (winget NSIS.NSIS)' }
  }
  if (-not $mk) { Step 'NSIS' 'fail' 'Не е инсталиран. Свали го от https://nsis.sourceforge.io и пусни пак.'; throw 'stop' }
  $mv = Run $mk @('/VERSION') 20
  Step 'NSIS' 'ok' "$($mv.Out) — $mk"

  # ---------- 6. stage ----------
  if (-not (Test-Path $Dist)) { New-Item -ItemType Directory -Path $Dist | Out-Null }
  $Stage = Join-Path $Dist "stage-$Version"
  if (Test-Path $Stage) { Remove-Item $Stage -Recurse -Force -ErrorAction SilentlyContinue }
  New-Item -ItemType Directory -Path (Join-Path $Stage 'node') -Force | Out-Null
  Write-Host '       … подготвям файловете' -ForegroundColor DarkGray
  Copy-Item $NodeExe (Join-Path $Stage 'node\node.exe')
  if (Test-Path (Join-Path $nodeDir.FullName 'LICENSE')) { Copy-Item (Join-Path $nodeDir.FullName 'LICENSE') (Join-Path $Stage 'node\LICENSE') }
  $okCopy = Copy-Tree (Join-Path $Root 'server') (Join-Path $Stage 'server') @('data', '.git') @('capture.bin', 'read-capture.js', '*.log', 'patch-ui.js')
  if (-not $okCopy) { Step 'Подготовка на файловете' 'fail' 'robocopy не успя'; throw 'stop' }
  Copy-Item (Join-Path $Root 'packaging\app\*') $Stage -Force
  Copy-Item (Join-Path $Root 'packaging\icon.ico') $Stage -Force
  foreach ($f in 'LICENSE', 'CHANGELOG.md') { if (Test-Path (Join-Path $Root $f)) { Copy-Item (Join-Path $Root $f) $Stage -Force } }
  # Docker variant (optional component of the installer): compose files + the checked launcher
  foreach ($f in 'docker-compose.yml', 'docker-compose.usb.yml') { if (Test-Path (Join-Path $Root $f)) { Copy-Item (Join-Path $Root $f) $Stage -Force } }
  New-Item -ItemType Directory -Path (Join-Path $Stage 'tools') -Force | Out-Null
  Copy-Item (Join-Path $Root 'tools\Docker-Okoto.ps1') (Join-Path $Stage 'tools\Docker-Okoto.ps1') -Force
  $dockBat = Get-ChildItem -Path $Root -Filter '*.bat' | Where-Object { (Get-Content $_.FullName -Raw -ErrorAction SilentlyContinue) -match 'Docker-Okoto\.ps1' } | Select-Object -First 1
  if ($dockBat) { Copy-Item $dockBat.FullName (Join-Path $Stage 'MeshEye-Docker.bat') -Force } else { Step 'Docker стартер' 'warn' 'Не намерих .bat за Docker — вариантът няма да има стартер' }
  $rd = Join-Path $Stage 'README-TEST.txt'
  if (Test-Path $rd) { $txt = [System.IO.File]::ReadAllText($rd); [System.IO.File]::WriteAllText($rd, $txt.Replace('{VERSION}', $Version), (New-Object System.Text.UTF8Encoding($true))) }
  $sizeMB = [math]::Round(((Get-ChildItem $Stage -Recurse -File | Measure-Object Length -Sum).Sum / 1MB), 1)
  $leak = @(Get-ChildItem $Stage -Recurse -File -Include 'settings.json', 'meshstate.json', 'mesheye.db', 'auth.json' -ErrorAction SilentlyContinue)
  if ($leak.Count) { Step 'Лични данни в пакета' 'fail' (($leak | ForEach-Object { $_.FullName }) -join "`n"); throw 'stop' }
  Step 'Файлове за пакета' 'ok' "$sizeMB MB (без твоите данни: data\ не влиза)"

  # ---------- 7. build both exe ----------
  $nsi = Join-Path $Root 'packaging\MeshEye.nsi'
  $outs = @()
  foreach ($kind in @('Setup', 'Portable')) {
    $out = Join-Path $Dist "MeshEye-$Version-$kind.exe"
    if (Test-Path $out) { Remove-Item $out -Force }
    $a = @('/V2', "/DVERSION=$Version", "/DSTAGE=$Stage", "/DOUTFILE=$out")
    if ($kind -eq 'Portable') { $a += '/DPORTABLE' }
    $a += $nsi
    $r = Run $mk $a 900 ("компресирам $kind.exe (минута-две)")
    if ($r.Code -eq 0 -and (Test-Path $out)) {
      $mb = [math]::Round((Get-Item $out).Length / 1MB, 1)
      $sha = (Get-FileHash -Algorithm SHA256 -Path $out).Hash
      Step "MeshEye-$Version-$kind.exe" 'ok' "$mb MB · SHA256 $sha"
      $outs += [pscustomobject]@{ Name = (Split-Path $out -Leaf); MB = $mb; Sha = $sha }
    } else { Step "MeshEye-$Version-$kind.exe" 'fail' $r.Out }
  }
  if ($outs.Count) {
    $sums = ($outs | ForEach-Object { "$($_.Sha.ToLower())  $($_.Name)" }) -join "`r`n"
    [System.IO.File]::WriteAllText((Join-Path $Dist "SHA256SUMS-$Version.txt"), $sums + "`r`n", (New-Object System.Text.UTF8Encoding($false)))
    $OutList = '<ul>' + (($outs | ForEach-Object { "<li><b>$($_.Name)</b> — $($_.MB) MB<br><code>$($_.Sha)</code></li>" }) -join '') + '</ul>'
    Change "Създадени: $(($outs | ForEach-Object { $_.Name }) -join ', ') в dist\"
  }
  Remove-Item $Stage -Recurse -Force -ErrorAction SilentlyContinue
  if ($outs.Count -eq 2) { Start-Process explorer.exe $Dist }
} catch {
  if ($_.Exception.Message -ne 'stop') { Step 'Неочаквана грешка' 'fail' ($_.Exception.Message + "`n" + $_.ScriptStackTrace) }
} finally {
  Save-Report
}
