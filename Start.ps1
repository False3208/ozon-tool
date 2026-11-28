param([switch]$Dev)
. "$PSScriptRoot/scripts/env.ps1"
if (!(Test-Path node_modules)) { throw '请先运行 Setup.ps1 安装锁定版本的依赖。' }
if ($Dev) { npm.cmd run dev } else {
  if (!(Test-Path dist/web/index.html)) { throw '请先运行 Setup.ps1 或 npm run build。' }
  node apps/server/main.mjs
}
if ($LASTEXITCODE -ne 0) { throw "启动失败：$LASTEXITCODE" }
