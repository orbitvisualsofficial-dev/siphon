# Siphon installer for Windows 10/11 (Windows PowerShell 5.1 or PowerShell 7). No git needed.
#
# Install or update (paste into PowerShell, any folder, Administrator not needed):
#   irm https://raw.githubusercontent.com/orbitvisualsofficial-dev/siphon/main/install-win.ps1 | iex
#
# Options (same download, run with a switch):
#   & ([scriptblock]::Create((irm https://raw.githubusercontent.com/orbitvisualsofficial-dev/siphon/main/install-win.ps1))) -NoDeps
#   & ([scriptblock]::Create((irm https://raw.githubusercontent.com/orbitvisualsofficial-dev/siphon/main/install-win.ps1))) -Uninstall
# From a cloned repo:
#   powershell -ExecutionPolicy Bypass -File .\install-win.ps1 [-NoDeps] [-Uninstall]
#
#   -NoDeps        do not install ffmpeg / yt-dlp / Node.js with winget (only report what is missing)
#   -Uninstall     remove the panel (your settings and logs in %APPDATA%\Siphon are kept)
#   -InstallDir    install somewhere else (for testing; Adobe only loads the default folder)
#   -SkipRegistry  do not touch the PlayerDebugMode registry values (for testing)
#
# What it does: copies the panel to %APPDATA%\Adobe\CEP\extensions\com.siphon.panel and sets
# HKCU\Software\Adobe\CSXS.<9..16>\PlayerDebugMode = 1 so Adobe loads unsigned panels.
# It never uses "exit", so it cannot close the PowerShell window it runs in.
param([switch]$NoDeps, [switch]$Uninstall, [string]$InstallDir, [switch]$SkipRegistry)
& {
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'   # the progress bar makes Invoke-WebRequest very slow on PowerShell 5.1

function Say-Step($n, $total, $text) { Write-Host ''; Write-Host "[$n/$total] $text" -ForegroundColor Cyan }
function Say-Ok($text)   { Write-Host "      OK    $text" -ForegroundColor Green }
function Say-Warn($text) { Write-Host "      NOTE  $text" -ForegroundColor Yellow }
function Say-Info($text) { Write-Host "            $text" }
function Stop-Install($what, [string[]]$fix) {
  Write-Host ''
  Write-Host "SIPHON WAS NOT INSTALLED: $what" -ForegroundColor Red
  foreach ($l in $fix) { Write-Host "  - $l" -ForegroundColor Red }
  Write-Host '  More help: https://github.com/orbitvisualsofficial-dev/siphon/blob/main/INSTALL.md#troubleshooting' -ForegroundColor Red
  throw 'SIPHON_STOP'
}
function Update-SessionPath {
  $m = [Environment]::GetEnvironmentVariable('Path', 'Machine'); $u = [Environment]::GetEnvironmentVariable('Path', 'User')
  $env:Path = (@($m, $u) | Where-Object { $_ }) -join ';'
}
function Find-Tool($name) {
  $c = Get-Command $name -ErrorAction SilentlyContinue | Select-Object -First 1
  if ($c) { return $c.Source }
  $links = Join-Path $env:LOCALAPPDATA "Microsoft\WinGet\Links\$name.exe"
  if (Test-Path $links) { return $links }
  return $null
}

try {
  Write-Host ''
  Write-Host '=== Siphon installer for After Effects / Premiere Pro (Windows) ===' -ForegroundColor White

  # ---- sanity checks that need no network --------------------------------------------------------
  if ($PSVersionTable.PSEdition -eq 'Core' -and -not $IsWindows) {
    Stop-Install 'this is the Windows installer and this computer is not Windows.' @('On a Mac, follow the macOS steps in INSTALL.md (they use Terminal and install-mac.sh).')
  }
  if ($ExecutionContext.SessionState.LanguageMode -ne 'FullLanguage') {
    Stop-Install "PowerShell is locked down on this computer (language mode: $($ExecutionContext.SessionState.LanguageMode))." @(
      'This is usually a work or school computer managed by an IT department.',
      'Ask IT to install Siphon for you, or use the manual install in INSTALL.md.')
  }
  $isAdmin = $false
  try { $isAdmin = ([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator) } catch {}

  $defaultDir = Join-Path $env:APPDATA 'Adobe\CEP\extensions\com.siphon.panel'
  $dst = if ($InstallDir) { $InstallDir } else { $defaultDir }

  # ---- uninstall ---------------------------------------------------------------------------------
  if ($Uninstall) {
    Write-Host ''
    if (Test-Path $dst) {
      try { Remove-Item -LiteralPath $dst -Recurse -Force }
      catch { Stop-Install "could not delete $dst" @('Quit After Effects and Premiere Pro, then run the uninstall again.', "Or delete that folder yourself in File Explorer.") }
      Say-Ok "Removed $dst"
    } else { Say-Ok "Siphon was not installed in $dst (nothing to remove)." }
    Say-Info "Your settings and logs in $(Join-Path $env:APPDATA 'Siphon') were kept. Delete that folder too if you want them gone."
    Say-Info 'ffmpeg, yt-dlp and Node.js were left installed (other programs may use them).'
    Write-Host ''; Write-Host 'DONE. Restart After Effects / Premiere Pro.' -ForegroundColor Green
    return
  }

  $total = 5
  # ---- 1. checks ---------------------------------------------------------------------------------
  Say-Step 1 $total 'Checking this computer'
  Say-Ok "Windows, PowerShell $($PSVersionTable.PSVersion)"
  if ($isAdmin) {
    Say-Warn 'This PowerShell is running as Administrator. That is not needed.'
    Say-Info 'It still works if Windows did not ask you to sign in as a different user.'
    Say-Info "If it did, close this window and use a normal PowerShell, or Siphon lands in the wrong account ($env:USERNAME)."
  }
  $adobe = @(Get-Process -ErrorAction SilentlyContinue | Where-Object { $_.ProcessName -match '^(AfterFX|Adobe Premiere Pro)$' })
  if ($adobe.Count) {
    Say-Warn "$((($adobe | ForEach-Object { if ($_.ProcessName -eq 'AfterFX') { 'After Effects' } else { 'Premiere Pro' } }) | Select-Object -Unique) -join ' and ') is open."
    Say-Info 'Installing anyway. You MUST quit it completely and reopen it afterwards, or it keeps the old version.'
  } else { Say-Ok 'After Effects and Premiere Pro are closed' }

  # ---- 2. get the files --------------------------------------------------------------------------
  Say-Step 2 $total 'Getting the Siphon files'
  $src = $null; $tmp = $null
  if ($PSScriptRoot -and (Test-Path (Join-Path $PSScriptRoot 'CSXS\manifest.xml'))) {
    $src = $PSScriptRoot; Say-Ok "Using the files next to this script: $src"
  } else {
    $tmp = Join-Path $env:TEMP ('siphon-' + [guid]::NewGuid().ToString('N'))
    New-Item -ItemType Directory -Force $tmp | Out-Null
    $zip = Join-Path $tmp 'siphon.zip'
    Say-Info 'Downloading from GitHub (about 10 MB)...'
    try {
      [Net.ServicePointManager]::SecurityProtocol = [Net.ServicePointManager]::SecurityProtocol -bor [Net.SecurityProtocolType]::Tls12
      Invoke-WebRequest 'https://github.com/orbitvisualsofficial-dev/siphon/archive/refs/heads/main.zip' -OutFile $zip -UseBasicParsing
    } catch {
      Stop-Install 'the download from GitHub failed.' @(
        'Check that this computer is online and that https://github.com opens in a browser.',
        'On a work network, a firewall or proxy may block it: try another network or ask IT.',
        "Details: $($_.Exception.Message)")
    }
    try { Expand-Archive -LiteralPath $zip -DestinationPath $tmp -Force }
    catch {
      Stop-Install 'the downloaded file could not be unpacked.' @(
        'Your antivirus may have blocked or removed it. Allow it, then run the command again.',
        "Details: $($_.Exception.Message)")
    }
    $src = Join-Path $tmp 'siphon-main'
    if (-not (Test-Path (Join-Path $src 'CSXS\manifest.xml'))) {
      Stop-Install 'the download is incomplete (CSXS\manifest.xml is missing).' @('Your antivirus may have removed files. Allow them and run the command again.')
    }
    Say-Ok 'Downloaded'
  }

  # ---- 3. copy the panel -------------------------------------------------------------------------
  Say-Step 3 $total 'Installing the panel'
  Say-Info "Folder: $dst"
  $parts = 'CSXS','css','google','helper','js','jsx','index.html'
  try {
    New-Item -ItemType Directory -Force $dst | Out-Null
    # Replace the old copy so files removed from Siphon do not linger. A .debug file you added is kept.
    foreach ($p in $parts) { $t = Join-Path $dst $p; if (Test-Path $t) { Remove-Item -LiteralPath $t -Recurse -Force } }
    foreach ($p in $parts) { Copy-Item -LiteralPath (Join-Path $src $p) -Destination $dst -Recurse -Force }
  } catch {
    Stop-Install "files could not be copied into $dst" @(
      'Quit After Effects and Premiere Pro completely, then run the command again.',
      'If your antivirus showed a warning, allow Siphon and run the command again.',
      "Details: $($_.Exception.Message)")
  }
  foreach ($must in 'CSXS\manifest.xml','index.html','js\main.js','jsx\host.jsx') {
    if (-not (Test-Path (Join-Path $dst $must))) { Stop-Install "$must is missing after copying." @('Your antivirus may have removed it. Allow Siphon, then run the command again.') }
  }
  Say-Ok 'Panel files copied and checked'
  if ($tmp) { Remove-Item -LiteralPath $tmp -Recurse -Force -ErrorAction SilentlyContinue }

  # ---- 4. allow unsigned panels ------------------------------------------------------------------
  Say-Step 4 $total 'Allowing Adobe to load Siphon (PlayerDebugMode)'
  if ($SkipRegistry) { Say-Warn 'Skipped (-SkipRegistry).' }
  else {
    try {
      foreach ($v in 9..16) {
        $k = "HKCU:\Software\Adobe\CSXS.$v"
        if (-not (Test-Path $k)) { New-Item -Path $k -Force | Out-Null }
        New-ItemProperty -Path $k -Name PlayerDebugMode -Value '1' -PropertyType String -Force | Out-Null
      }
    } catch {
      Stop-Install 'the setting that lets Adobe load Siphon could not be saved.' @(
        'This is usually a work computer where IT blocks registry changes. Ask IT to set',
        'HKEY_CURRENT_USER\Software\Adobe\CSXS.12\PlayerDebugMode = 1 (text value), or to install Siphon for you.',
        "Details: $($_.Exception.Message)")
    }
    Say-Ok 'Turned on for CEP 9 to 16 (covers After Effects and Premiere Pro 2019 to 2026)'
  }

  # ---- 5. tools ----------------------------------------------------------------------------------
  Say-Step 5 $total 'Checking the helper tools (ffmpeg, yt-dlp, Node.js)'
  $tools = [ordered]@{
    'ffmpeg' = @{ id = 'Gyan.FFmpeg';        why = 'needed to convert downloads' }
    'yt-dlp' = @{ id = 'yt-dlp.yt-dlp';      why = 'optional: Siphon downloads its own copy' }
    'node'   = @{ id = 'OpenJS.NodeJS.LTS';  why = 'needed for YouTube downloads' }
  }
  $missing = @()
  foreach ($t in $tools.Keys) { $p = Find-Tool $t; if ($p) { Say-Ok "$t  ($p)" } else { $missing += $t } }
  $stillMissing = @()
  if ($missing.Count) {
    $winget = Get-Command winget -ErrorAction SilentlyContinue
    if ($NoDeps) {
      Say-Warn "Not installed: $($missing -join ', ') (skipped because of -NoDeps)."
      $stillMissing = $missing
    } elseif (-not $winget) {
      Say-Warn "Not installed: $($missing -join ', '). winget, the Windows tool that installs them, is missing."
      Say-Info 'Get "App Installer" from the Microsoft Store (it adds winget), then run the Siphon command again.'
      $stillMissing = $missing
    } else {
      foreach ($t in $missing) {
        Say-Info "Installing $t with winget ($($tools[$t].why)). Windows may ask for permission: click Yes."
        try { & winget install -e --id $tools[$t].id --silent --accept-source-agreements --accept-package-agreements | Out-Host } catch {}
      }
      Update-SessionPath
      foreach ($t in $missing) {
        $p = Find-Tool $t
        if ($p) { Say-Ok "$t installed  ($p)" } else { $stillMissing += $t }
      }
    }
    foreach ($t in $stillMissing) {
      Say-Warn "$t is not installed ($($tools[$t].why)). Install it later with:  winget install -e --id $($tools[$t].id)"
    }
  }

  # ---- done --------------------------------------------------------------------------------------
  Write-Host ''
  Write-Host '=====================================================================' -ForegroundColor Green
  Write-Host ' SIPHON IS INSTALLED.' -ForegroundColor Green
  Write-Host '=====================================================================' -ForegroundColor Green
  if ($InstallDir -and $InstallDir -ne $defaultDir) { Say-Warn "Installed to a custom folder ($dst). Adobe only loads panels from $defaultDir." }
  Write-Host ' Next:'
  Write-Host '  1. Quit After Effects and Premiere Pro completely (File > Exit), if they are open.'
  Write-Host '  2. Start After Effects or Premiere Pro again.'
  Write-Host '  3. In the top menu choose  Window > Extensions > Siphon.'
  if ($stillMissing.Count) { Write-Host "  Some tools are missing ($($stillMissing -join ', ')): see the NOTE lines above." -ForegroundColor Yellow }
  Write-Host ' You can close this window now.'
  Write-Host ''
} catch {
  if ($_.Exception.Message -ne 'SIPHON_STOP') {
    Write-Host ''
    Write-Host 'SIPHON WAS NOT INSTALLED: something unexpected went wrong.' -ForegroundColor Red
    Write-Host "  Details: $($_.Exception.Message)" -ForegroundColor Red
    Write-Host '  Please copy everything in this window and send it to the Siphon developer,' -ForegroundColor Red
    Write-Host '  or open an issue: https://github.com/orbitvisualsofficial-dev/siphon/issues' -ForegroundColor Red
  }
  Write-Host ''
}
}
