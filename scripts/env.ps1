$ErrorActionPreference = 'Stop'
$workspaceRoot = Split-Path $PSScriptRoot -Parent
foreach ($folder in @('.cache/npm', 'tmp', 'data', 'media', 'logs', 'backups')) {
  New-Item -ItemType Directory -Path (Join-Path $workspaceRoot $folder) -Force | Out-Null
}
$env:npm_config_cache = Join-Path $workspaceRoot '.cache/npm'
$env:TEMP = Join-Path $workspaceRoot 'tmp'
$env:TMP = $env:TEMP
$env:PLAYWRIGHT_BROWSERS_PATH = Join-Path $workspaceRoot '.cache/ms-playwright'
$env:CRAWLEE_STORAGE_DIR = Join-Path $workspaceRoot 'data/crawlee'
Set-Location $workspaceRoot
