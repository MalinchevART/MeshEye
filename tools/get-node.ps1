# Downloads portable Node.js 22 LTS (win-x64) into this tools folder. No admin, no installer.
# Used by START-OKOTO.bat / start-windows-native.bat when Node.js is not found.
$ErrorActionPreference = 'Stop'
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
$ProgressPreference = 'SilentlyContinue'
$tools = $PSScriptRoot
$base = 'https://nodejs.org/dist/latest-v22.x/'
try {
    Write-Host ' [1/3] Checking the latest Node.js 22 LTS...'
    $sums = (Invoke-WebRequest -UseBasicParsing -Uri ($base + 'SHASUMS256.txt')).Content
    $line = ($sums -split "`n") | Where-Object { $_ -match 'node-v22\.[0-9.]+-win-x64\.zip$' } | Select-Object -First 1
    if (-not $line) { throw 'win-x64 zip not found in SHASUMS256.txt' }
    $parts = $line.Trim() -split '\s+'
    $sha = $parts[0].ToUpper(); $file = $parts[1]
    $zip = Join-Path $tools $file
    Write-Host " [2/3] Downloading $file (~30 MB)..."
    Invoke-WebRequest -UseBasicParsing -Uri ($base + $file) -OutFile $zip
    $got = (Get-FileHash -Algorithm SHA256 -Path $zip).Hash.ToUpper()
    if ($got -ne $sha) { Remove-Item $zip -Force -ErrorAction SilentlyContinue; throw "SHA256 mismatch ($got)" }
    Write-Host ' [3/3] Unpacking...'
    Expand-Archive -Path $zip -DestinationPath $tools -Force
    Remove-Item $zip -Force -ErrorAction SilentlyContinue
    $dir = Join-Path $tools ($file -replace '\.zip$', '')
    if (-not (Test-Path (Join-Path $dir 'node.exe'))) { throw 'node.exe missing after unpack' }
    Write-Host " OK: $dir"
    exit 0
} catch {
    Write-Host " !!! Could not download Node.js: $($_.Exception.Message)"
    Write-Host '     Install Node 22 LTS from https://nodejs.org and start again.'
    exit 1
}
