# 拾货 · Shelf Workbench

Windows 本机电商工作台：从 1688 采集商品，整理 Ozon 草稿、定价与图片，确认后发布并核对库存。界面在浏览器打开，数据保存在自己的电脑；无需部署网站、注册账号或购买服务器。

## 保留的功能

- Edge / Chrome 采集扩展：商品属性、颜色、规格图片、采购价与包装信息。
- 商品资料库、草稿编辑、批量回收、标准库与款式合并。
- 按各规格采购价、费用和目标利润率计算售价；CNY / RUB 币种核对。
- 可配置模型的文案整理与图片俄语翻译；Windows OCR 配合本机兼容接口。
- Ozon 类目与属性匹配、确认发布、任务回执、仓库库存和可售状态核对。
- 备份恢复、草稿版本锁、不可变任务快照和演练模式。

已移除公网协作、账号系统、云部署、服务器安装与旧分发脚本。每台电脑独立保存资料。

## 安装与启动

需要 **Windows 10/11、Node.js 24 或更高版本**，采集需要 Edge 或 Chrome。下载源码并解压到非系统盘，例如 `E:\shelf-workbench`，在项目目录打开 PowerShell：

```powershell
powershell -ExecutionPolicy Bypass -File .\Setup.ps1
powershell -ExecutionPolicy Bypass -File .\Start.ps1
```

打开 **http://127.0.0.1:4780**。以后可直接双击 `启动工作台.cmd`；按 Ctrl+C 停止服务。应用仅监听本机，不需要放开防火墙端口。

安装会下载锁定依赖、运行检查并构建界面和扩展。升级前使用 `Verify-Update.ps1`，完整说明见 [升级与备份](docs/UPGRADING.md)。

## 第一次使用

1. 先在首页“载入示例，体验流程”，确认演练功能正常。
2. 在 Edge 的 `edge://extensions` 开启开发人员模式，加载 `apps/extension/.output/chrome-mv3`。
3. 在工作台“设置与维护”复制本机地址和配对码到扩展；自行登录 1688，再采集商品。
4. 资料库生成草稿，在设置中填写自己的模型服务，在店铺管理填写自己的 Ozon 凭据。
5. 核对规格、价格、图片与资料授权后发布；商品导入完成后单独确认仓库库存，并查询平台可售状态。

采集可能受页面结构、登录或验证影响；导入成功不代表已上架销售。所有真实提交都需要界面确认，测试不会替用户发布。

## 模型和图片

模型、模型权重和 API Key 不随源码分发。译图使用 Windows OCR 与本机模型接口；安装中文 OCR 语言包并在设置页配置兼容的模型地址。

如使用 `http://127.0.0.1:18080/v1`、模型名 `gemma-local`，可将自己的启动脚本放在 `local-model/Start-LocalLLM.ps1`，或在启动前设置 `WORKSPACE_MODEL_START_SCRIPT` 指向该脚本。脚本需支持 `-NoBrowser`。不配置自动启动脚本时，可自行启动模型再使用。

本地译图可以整理、预览和保存。通过 Ozon API 发布图片仍需平台能读取的公开 HTTPS 地址；可继续使用采集到的公开图片，或配置自己的兼容图片上传服务。**仓库不包含云图片服务或部署脚本，也不附带免费图床**。上传验证成功并保存后，只清理没有其他记录引用的本地副本，详见 [图片服务接口](docs/IMAGE-PUBLISHING.md)。

## 开发

```powershell
. .\scripts\env.ps1
npm.cmd run typecheck
npm.cmd test
npm.cmd run build
npm.cmd run extension:check
npm.cmd run extension:build
```

浏览器验收另需安装测试浏览器：`npx.cmd playwright install chromium`，然后运行 `npm.cmd run test:browser`。开发界面：`Start.ps1 -Dev`，端口 4781。

| 目录 | 用途 |
| --- | --- |
| `apps/web` | Vue 本机界面 |
| `apps/server` | 本机 HTTP 服务、SQLite、凭据与任务 |
| `apps/extension` | WXT 采集扩展 |
| `packages/core` | 校验、定价适配、标准与状态判断 |
| `packages/sources` / `packages/platforms` | 来源商品和平台适配 |
| `packages/pricing-workbench` | 嵌入式定价器及公开费率目录 |
| `tests` / `scripts` | 测试、启动、构建、备份工具 |

`data`、`media`、`backups`、模型、日志和密钥均不进入 Git。公开目录数据是程序附带的参考资料，费率时效应自行核对。

架构约定见 [ARCHITECTURE.md](docs/ARCHITECTURE.md)，验证范围见 [VALIDATION.md](docs/VALIDATION.md)。第三方授权保留于 [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md) 和定价器许可目录。本仓库暂未为原创部分另行指定开源许可证；公开源码不替代许可证授权。
