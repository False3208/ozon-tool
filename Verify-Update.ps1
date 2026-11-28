. "$PSScriptRoot/scripts/env.ps1"
if (Test-Path -LiteralPath 'data/server.lock') {
  $taskLock = Get-Content -LiteralPath 'data/server.lock' -Raw | ConvertFrom-Json
  if (Get-Process -Id $taskLock.pid -ErrorAction SilentlyContinue) { throw '请先关闭正在运行的工作台，再执行升级检查。' }
}
node scripts/backup.mjs
if ($LASTEXITCODE -ne 0) { throw '备份失败，升级已停止。' }
& "$PSScriptRoot/Setup.ps1"
if ($LASTEXITCODE -ne 0) { throw '升级检查失败，请保留备份并修复。' }
Write-Host '升级检查通过。请运行 Start.ps1，并先用演示店铺验证。'
