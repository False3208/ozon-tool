# 嵌入式定价器

工作台通过 `local/workspace.vite.config.mjs` 构建此 React 子应用，并通过 `local/runtime.mjs` 复用台账与计算接口。启动入口统一为根目录的 `Start.ps1`。

保留原定价公式、公开目录、测试和第三方许可证；移除重复的独立 HTTP/Vite 启动入口。`vendor/xlsx-0.20.3.tgz` 是锁定依赖包，不能按缓存删除。

类型检查：`npm run typecheck`。公式测试：`npm test`。集成构建：`npm run build:workspace`。
