# Installs Siphon into the per-user CEP extensions folder and enables unsigned panels (PlayerDebugMode).
$src = Split-Path -Parent $PSScriptRoot
$dst = Join-Path $env:APPDATA 'Adobe\CEP\extensions\com.siphon.panel'
New-Item -ItemType Directory -Force $dst | Out-Null
foreach ($d in 'CSXS','css','google','helper','js','jsx') { Copy-Item (Join-Path $src $d) $dst -Recurse -Force }
Copy-Item (Join-Path $src 'index.html') $dst -Force
foreach ($v in 9..12) { $k = "HKCU:\Software\Adobe\CSXS.$v"; New-Item -Path $k -Force | Out-Null; New-ItemProperty -Path $k -Name PlayerDebugMode -Value '1' -PropertyType String -Force | Out-Null }
Write-Host "Siphon installed to $dst. Restart After Effects / Premiere Pro, then Window > Extensions > Siphon."
