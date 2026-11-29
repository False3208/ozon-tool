. "$PSScriptRoot/scripts/env.ps1"
if (Test-Path package-lock.json) { npm.cmd ci } else { npm.cmd install }
if ($LASTEXITCODE -ne 0) { throw '依赖安装失败' }
npm.cmd --prefix packages/pricing-workbench ci --ignore-scripts
if ($LASTEXITCODE -ne 0) { throw '定价器依赖安装失败' }
npm.cmd --prefix packages/pricing-workbench run typecheck
if ($LASTEXITCODE -ne 0) { throw '定价器类型检查失败' }
npm.cmd run typecheck
if ($LASTEXITCODE -ne 0) { throw '类型检查失败' }
Push-Location apps/extension
try {
  if (Test-Path package-lock.json) { npm.cmd ci } else { npm.cmd install }
  if ($LASTEXITCODE -ne 0) { throw '扩展依赖安装失败' }
  npm.cmd run typecheck
  if ($LASTEXITCODE -ne 0) { throw '扩展类型检查失败' }
  npm.cmd run build
  if ($LASTEXITCODE -ne 0) { throw '扩展构建失败' }
} finally { Pop-Location }

node scripts/package-extension.mjs
if ($LASTEXITCODE -ne 0) { throw '扩展打包失败' }
npm.cmd run build
if ($LASTEXITCODE -ne 0) { throw '构建失败' }
npm.cmd test
if ($LASTEXITCODE -ne 0) { throw '测试失败' }
