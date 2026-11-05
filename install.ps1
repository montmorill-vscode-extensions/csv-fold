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

# VSCode records extension locations in extensions.json. When the old version
# folder is removed while VSCode is running, that entry goes stale and VSCode
# fails to read package.json on the next start, so keep the entry in sync.
$manifest = Join-Path $extRoot 'extensions.json'
if (Test-Path $manifest) {
	$entries = @(Get-Content $manifest -Raw -Encoding UTF8 | ConvertFrom-Json)
	$relative = "$id-$($pkg.version)"
	$path = '/' + ($dest -replace '\\', '/')
	$external = 'file:///' + ($path.Substring(1) -replace ':', '%3A')
	$found = $false
	foreach ($entry in $entries) {
		if ($entry.identifier.id -ne $id) { continue }
		$old = $entry.relativeLocation
		$entry.version = $pkg.version
		$entry.relativeLocation = $relative
		$entry.location.fsPath = $entry.location.fsPath.Replace($old, $relative)
		$entry.location.path = $entry.location.path.Replace($old, $relative)
		$entry.location.external = $entry.location.external.Replace($old, $relative)
		$found = $true
	}
	if (-not $found) {
		$entries += [pscustomobject]@{
			identifier = [pscustomobject]@{ id = $id }
			version = $pkg.version
			location = [pscustomobject]@{
				'$mid' = 1
				fsPath = $dest
				'_sep' = 1
				external = $external
				path = $path
				scheme = 'file'
			}
			relativeLocation = $relative
		}
	}
	$json = $entries | ConvertTo-Json -Depth 10
	if (-not $json.TrimStart().StartsWith('[')) { $json = "[$json]" }
	[System.IO.File]::WriteAllText($manifest, $json, (New-Object System.Text.UTF8Encoding($false)))
	Write-Host "Updated $manifest"
}

Write-Host "Installed to $dest"
Write-Host 'Restart VSCode completely to load it.'
