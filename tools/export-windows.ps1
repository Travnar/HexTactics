# Exports a Windows build of the game and puts the card, army and map data beside it.
#
#   .\tools\export-windows.ps1 -Godot "C:\path\to\Godot_v4.7.2-stable_mono_win64_console.exe"
#
# Needs the Godot 4.7 .NET editor and its export templates (Editor > Manage Export Templates).
# The build lands in godot/export/windows/ (ignored by git); zip that folder to share it.
param(
    [Parameter(Mandatory = $true)][string]$Godot,
    [string]$Output = (Join-Path $PSScriptRoot "..\godot\export\windows"),
    [switch]$DebugBuild
)

$ErrorActionPreference = "Stop"
$repo = Resolve-Path (Join-Path $PSScriptRoot "..")
$project = Join-Path $repo "godot"

if (-not (Test-Path $Godot)) { throw "Godot not found at $Godot" }
New-Item -ItemType Directory -Force $Output | Out-Null
$Output = (Resolve-Path $Output).Path
$exe = Join-Path $Output "Shackle.exe"

$mode = if ($DebugBuild) { "--export-debug" } else { "--export-release" }
& $Godot --headless --audio-driver Dummy --path $project $mode "Windows Desktop" $exe
if ($LASTEXITCODE -ne 0) { throw "Godot export failed (exit code $LASTEXITCODE)" }
if (-not (Test-Path $exe)) { throw "Godot finished but $exe is missing" }

# The game reads its JSON data from a data folder next to the executable.
$data = Join-Path $Output "data"
if (Test-Path $data) { Remove-Item -Recurse -Force $data }
Copy-Item -Recurse (Join-Path $repo "data") $data

Write-Host "Exported to $Output"
