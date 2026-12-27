param(
    [string]$OutputDir = "dist",
    [ValidateSet("Chrome", "Firefox")]
    [string]$Browser = "Chrome"
)

$ErrorActionPreference = "Stop"

$root = Split-Path -Parent $MyInvocation.MyCommand.Path
$manifestPath = Join-Path $root "manifest.json"
$manifest = Get-Content -Raw $manifestPath | ConvertFrom-Json
$version = $manifest.version
$name = "whatsapp-web-encrypt-$version"
if ($Browser -eq "Firefox") {
    $name += "-firefox"
}
$staging = Join-Path $root "$OutputDir\staging-$name"
$zipPath = Join-Path $root "$OutputDir\$name.zip"

New-Item -ItemType Directory -Force -Path (Join-Path $root $OutputDir) | Out-Null
if (Test-Path $staging) {
    Remove-Item -LiteralPath $staging -Recurse -Force
}
if (Test-Path $zipPath) {
    Remove-Item -LiteralPath $zipPath -Force
}

New-Item -ItemType Directory -Force -Path $staging | Out-Null

$files = @(
    "manifest.json",
    "content.js",
    "popup.html",
    "popup.css",
    "files.html",
    "files.mjs",
    "file-crypto.mjs",
    "icons"
)

foreach ($file in $files) {
    Copy-Item -LiteralPath (Join-Path $root $file) -Destination (Join-Path $staging $file) -Recurse
}

if ($Browser -eq "Firefox") {
    # Disclose user-initiated encrypted message delivery via WhatsApp Web to AMO.
    $manifest.browser_specific_settings.gecko.data_collection_permissions.required = @("personalCommunications")
    $manifest.browser_specific_settings | Add-Member -NotePropertyName gecko_android -NotePropertyValue @{ strict_min_version = "142.0" }
    $manifest | Add-Member -NotePropertyName incognito -NotePropertyValue "not_allowed"
    $json = $manifest | ConvertTo-Json -Depth 20
    [System.IO.File]::WriteAllText((Join-Path $staging "manifest.json"), $json, [System.Text.UTF8Encoding]::new($false))
}

Compress-Archive -Path (Join-Path $staging "*") -DestinationPath $zipPath -Force
Remove-Item -LiteralPath $staging -Recurse -Force

Write-Host "Created $zipPath"
