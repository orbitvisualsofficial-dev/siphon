# Siphon installer for Windows (PowerShell 5.1+). No git needed.
#   irm https://raw.githubusercontent.com/orbitvisualsofficial-dev/siphon/main/install-win.ps1 | iex
# Or, from a cloned repo:  powershell -ExecutionPolicy Bypass -File install-win.ps1 [-Deps]
# Copies the panel to %APPDATA%\Adobe\CEP\extensions\com.siphon.panel and sets PlayerDebugMode (unsigned panels).
param([switch]$Deps)
& {
$ErrorActionPreference = 'Stop'
$dst = Join-Path $env:APPDATA 'Adobe\CEP\extensions\com.siphon.panel'
$src = $null
if ($PSScriptRoot -and (Test-Path (Join-Path $PSScriptRoot 'CSXS\manifest.xml'))) { $src = $PSScriptRoot }
else {
  $tmp = Join-Path $env:TEMP ('siphon-' + [guid]::NewGuid().ToString('N'))
  New-Item -ItemType Directory -Force $tmp | Out-Null
  $zip = Join-Path $tmp 'siphon.zip'
  Write-Host 'Downloading Siphon...'
  [Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
  Invoke-WebRequest 'https://github.com/orbitvisualsofficial-dev/siphon/archive/refs/heads/main.zip' -OutFile $zip -UseBasicParsing
  Expand-Archive $zip $tmp -Force
  $src = Join-Path $tmp 'siphon-main'
}
New-Item -ItemType Directory -Force $dst | Out-Null
foreach ($d in 'CSXS','css','google','helper','js','jsx') { Copy-Item (Join-Path $src $d) $dst -Recurse -Force }
Copy-Item (Join-Path $src 'index.html') $dst -Force
foreach ($v in 9..12) { $k = "HKCU:\Software\Adobe\CSXS.$v"; New-Item -Path $k -Force | Out-Null; New-ItemProperty -Path $k -Name PlayerDebugMode -Value '1' -PropertyType String -Force | Out-Null }
Write-Host "Siphon installed to $dst"
$missing = @(); foreach ($t in 'yt-dlp','ffmpeg') { if (-not (Get-Command $t -ErrorAction SilentlyContinue)) { $missing += $t } }
if ($missing.Count) {
  if (-not $Deps) { Write-Host "Missing: $($missing -join ', '). Re-run with -Deps, or: winget install yt-dlp.yt-dlp Gyan.FFmpeg" }
  elseif (Get-Command winget -ErrorAction SilentlyContinue) {
    if ($missing -contains 'yt-dlp') { winget install -e --id yt-dlp.yt-dlp --accept-source-agreements --accept-package-agreements }
    if ($missing -contains 'ffmpeg') { winget install -e --id Gyan.FFmpeg --accept-source-agreements --accept-package-agreements }
  } else { Write-Host 'winget not found: install yt-dlp and ffmpeg manually.' }
}
Write-Host 'Now fully restart After Effects / Premiere Pro, then open Window > Extensions > Siphon.'
}
