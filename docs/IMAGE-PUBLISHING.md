# 可选图片上传接口

本机版保留自动上传客户端，不包含云服务器。未配置服务时，公开 HTTPS 商品图片可直接用于草稿；本地图片只可预览，真实发布会显示具体问题。

兼容图片服务使用 HTTPS 根地址和 64 位十六进制上传令牌：

- `POST /api/images`：Bearer 令牌鉴权，body 为图片字节。返回 `{url, sha256, bytes}`；url 必须在同源 `/published-images/<sha256>.jpg|png|webp`。
- `GET /published-images/<sha256>.<ext>`：公开读取原始字节。客户端会重新下载并核对 SHA-256；响应不能重定向。
- `GET /api/storage`：Bearer 鉴权，返回字节数 `usedBytes`、`maxBytes`、`reserveBytes`、`freeDiskBytes`、`remainingBytes` 和布尔值 `warning`。

上传图片上限 8 MiB。服务应限制配额、磁盘预留和文件格式，配额不足返回错误。客户端在上传失败、公开文件不符或草稿版本变化时保留本地文件。只有成功保存公开地址且没有其他记录引用时才清理本地副本。

公开副本仍可能被 Ozon、历史任务或其他草稿读取，不自动删除。`tests/fixtures/image-host.mjs` 只是内存模拟服务，不能部署用于商品发布。
