# Siphon shortcut helper. Started by the panel (js/hotkeys.js), stops when the panel closes (-OwnerPid) or its stdin ends.
# Only registers shortcuts through the normal Windows RegisterHotKey API, and only while After Effects / Premiere is the foreground app.
# No keyboard hook, no network, no files written outside the temp folder Add-Type uses.
param([int]$OwnerPid = 0, [switch]$AnyApp, [switch]$SelfTest)
$ErrorActionPreference = 'Stop'
$here = Split-Path -Parent $MyInvocation.MyCommand.Path
$src = [IO.File]::ReadAllText((Join-Path $here 'overlay.cs'), [Text.Encoding]::UTF8)
Add-Type -TypeDefinition $src -Language CSharp -ReferencedAssemblies 'System.Windows.Forms', 'System.Drawing', 'System.Web.Extensions'
if ($SelfTest) { exit [SiphonKeys.Host]::SelfTest() }
[SiphonKeys.Host]::Run($OwnerPid, [bool]$AnyApp)
