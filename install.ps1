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
$relative = "$id-$($pkg.version)"
$path = '/' + ($dest -replace '\\', '/')
$external = 'file:///' + ($path.Substring(1) -replace ':', '%3A')
$newLocation = [pscustomobject]@{
	'$mid' = 1
	fsPath = $dest
	'_sep' = 1
	external = $external
	path = $path
	scheme = 'file'
}
$newEntry = [pscustomobject]@{
	identifier = [pscustomobject]@{ id = $id }
	version = $pkg.version
	location = $newLocation
	relativeLocation = $relative
}

if (Test-Path $manifest) {
	$raw = Get-Content $manifest -Raw -Encoding UTF8
	$entries = if ([string]::IsNullOrWhiteSpace($raw)) { @() } else { @($raw | ConvertFrom-Json) }
	$found = $false
	foreach ($entry in $entries) {
		if ($null -eq $entry -or $null -eq $entry.identifier -or $entry.identifier.id -ne $id) { continue }
		$old = $entry.relativeLocation
		$oldVersion = $entry.version
		if ($null -eq $entry.location) {
			$entry | Add-Member -NotePropertyName location -NotePropertyValue $newLocation
		} else {
			# VSCode 的记录不一定带全 fsPath / path / external，只更新实际存在的字段。
			foreach ($property in @('fsPath', 'path', 'external')) {
				$value = $entry.location.$property
				if ($null -eq $value) { continue }
				if ($null -ne $old) {
					$entry.location.$property = $value.Replace($old, $relative)
				} elseif ($null -ne $oldVersion) {
					$entry.location.$property = $value.Replace("$id-$oldVersion", $relative)
				}
			}
		}
		$entry.version = $pkg.version
		$entry.relativeLocation = $relative
		$found = $true
	}
	if (-not $found) {
		$entries += $newEntry
	}
} else {
	$entries = @($newEntry)
}

$json = $entries | ConvertTo-Json -Depth 10
if (-not $json.TrimStart().StartsWith('[')) { $json = "[$json]" }
[System.IO.File]::WriteAllText($manifest, $json, (New-Object System.Text.UTF8Encoding($false)))
Write-Host "Updated $manifest"

Write-Host "Installed to $dest"
Write-Host 'Restart VSCode completely to load it.'
