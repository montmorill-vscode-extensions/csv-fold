# 把本目录安装/更新到 VSCode 扩展目录。执行后需重启 VSCode。
$ErrorActionPreference = 'Stop'

$src = $PSScriptRoot
$pkg = Get-Content (Join-Path $src 'package.json') -Raw | ConvertFrom-Json
$id = "$($pkg.publisher).$($pkg.name)"
$extRoot = Join-Path $env:USERPROFILE '.vscode\extensions'

# 清掉同名扩展的旧版本
Get-ChildItem -Path $extRoot -Directory -Filter "$id-*" -ErrorAction SilentlyContinue |
	Remove-Item -Recurse -Force

$dest = Join-Path $extRoot "$id-$($pkg.version)"
New-Item -ItemType Directory -Force $dest | Out-Null
Copy-Item -Path (Join-Path $src '*') -Destination $dest
Remove-Item (Join-Path $dest 'install.ps1') -ErrorAction SilentlyContinue

Write-Host "已安装到 $dest"
Write-Host '请完全退出并重启 VSCode。'
