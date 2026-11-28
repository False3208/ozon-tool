# 第三方资源

此项目使用 Vue、Element Plus、Vite、WXT 等依赖。具体固定版本见主应用、扩展和定价器的 package-lock.json，各依赖的许可证保留于 node_modules 相应目录。分发时应保留依赖所要求的版权和许可声明。

- WXT：https://github.com/wxt-dev/wxt ，MIT；独立扩展通过其发布包构建。
- Vue：https://github.com/vuejs/core ，MIT。
- Element Plus：https://github.com/element-plus/element-plus ，MIT。
- Vite：https://github.com/vitejs/vite ，MIT。
- Vue Vben Admin：https://github.com/vbenjs/vue-vben-admin ，MIT；本地源码仅作后台组织和技术栈参考，未复制完整演示项目。
- Playwright：https://github.com/microsoft/playwright ，Apache-2.0；用于浏览器流程验收。
- sharp：https://github.com/lovell/sharp ，Apache-2.0，固定 0.34.5，用于本机图片格式和尺寸处理；分发时保留 sharp 及其平台二进制依赖内的许可证和第三方声明。
- Crawlee 与 EasySpider 目前不是业务运行依赖，也未把 EasySpider AGPL 源码并入本项目。

## WXT MIT notice

Copyright (c) 2023 Aaron

Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated documentation files (the "Software"), to deal in the Software without restriction, including without limitation the rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, and to permit persons to whom the Software is furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.
## 嵌入式定价器

`packages/pricing-workbench` 保留原 `NOTICE.md`、`THIRD-PARTY-LICENSES` 与 SheetJS CE 0.20.3 分发包。React、Radix、Lucide、Tailwind、Sonner、SheetJS 等依赖适用各自许可证。集成入口见该目录 README。
