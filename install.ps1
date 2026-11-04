# Install or update this extension in the VSCode extensions directory.
$ErrorActionPreference = 'Stop'

$src = $PSScriptRoot
$pkg = Get-Content (Join-Path $src 'package.json') -Raw -Encoding UTF8 | ConvertFrom-Json
$id = "$($pkg.publisher).$($pkg.name)"
$extRoot = Join-Path $env:USERPROFILE '.vscode\extensions'

# Remove older versions of the same extension.
Get-ChildItem -Path $extRoot -Directory -Filter "$id-*" -ErrorAction SilentlyContinue |
	Remove-Item -Recurse -Force

$dest = Join-Path $extRoot "$id-$($pkg.version)"
New-Item -ItemType Directory -Force $dest | Out-Null
Copy-Item -Path (Join-Path $src '*') -Destination $dest
Remove-Item (Join-Path $dest 'install.ps1') -ErrorAction SilentlyContinue

Write-Host "Installed to $dest"
Write-Host 'Restart VSCode completely to load it.'
