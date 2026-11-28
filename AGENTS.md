# 开发约定

此版本只支持 Windows 本机运行。先阅读 README 和 docs/ARCHITECTURE.md。

- Product、Draft、Job 保持独立；保留 revision 锁、人工确认和任务快照。
- 迁移追加版本，不改写历史迁移，不覆盖 data/media/backups。
- 安装、构建、测试前加载 scripts/env.ps1，缓存放项目目录。
- 修改后运行对应类型检查、核心测试和构建；UI/流程变化运行 scripts/browser-smoke.mjs。
- 模拟测试不能视为 Ozon 真实联调成功。不上传个人数据、密钥、模型权重或构建缓存。
- 新依赖保留适用许可证。主应用、扩展和定价器的 lockfile 一起维护。
