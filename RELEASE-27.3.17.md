# Miyu 27.3.17

优化本地热路径性能：HTML 正文提取、页面候选读取、命令行解析、工具目录生成、内核调用收口与视觉 WebGL 纹理复用。原则是只在 CPU 上做确定性加速，不把 DOM/协议/判断网络硬塞 GPU，也不保留没有稳定收益的补丁。

## 改动

- `src/services/net.fetch/impl/html.js`：`cleanText` 从五条正则链改为单遍状态机；标签扫描改 `charCodeAt`，自闭合检测改尾部扫描，移除闲置实体表。
- `src/services/browser.page/impl/read.js`：可见文字遍历改模块级递归；无空白时跳过规范化正则；`labelOf` 先判原始属性，`label[for]` 只查可关联控件，父链替代 `closest`；`isShown` 单次读缓存，有 `checkVisibility` 时不再取 `defaultView`。
- `src/services/browser.page/impl/dom-index.js`：限量读取不构建 `keep` 集合；指纹复用已算出的控件 `kind`；`quoted` 提升到模块级。
- `src/lib/control/dialect.js`：普通一行命令不再用 `JSON.parse` 抛异常探路，只在首字符可能是 JSON 时直达解析；嵌入 JSON 兜底不变。
- `src/lib/tools/registry.js`：常驻工具目录和候选说明行改为模块加载时一次格式化。
- `src/core/kernel/invoke.js`：同步调用收口改为模块函数，不再每次调用新建闭包；`host` 调用跳过权限包装。
- `src/services/screen.vision/impl/gpu.js`：WebGL 纹理与采样参数按上下文复用，纹理绑定合并；去除冗余 `gl.finish()`；纹理创建失败直接回退 Canvas2D。

## 实测

Node v22.23.4 微基准，4 轮交替顺序 A/B 中位数（不是 Firefox + HD610 真机数据）：

| 场景 | 旧版 | 新版 | 变化 |
|---|---:|---:|---:|
| HTML 提取 900 行 | 1617.9µs | 1197.5µs | -26.0% |
| 页面 compact 读 1400 行 | 2070.3µs | 1734.3µs | -16.2% |
| 工具目录 `catalogDoc` | 9.3µs | 2.0µs | -78.4% |
| `host.facade` 200 万次调用 | 1,422,620 ops/s | 1,594,968 ops/s | +12.1% |
| 命令行 `candidates` | 4.595µs/次 | 0.476µs/次 | 约 9.7 倍 |

未改路径对照：`waitText` +0.6%、`sharedTurn` +0.5%（测量底噪约 1%）。

## 验证

`npm test` 28/28 脚本通过；`tools/gates.mjs` 39 组全过；`tools/contracts.mjs` 13/13；`npm run build` 成功。HTML/文本清理差分测试与 GPU mock 验证见 `EVIDENCE-27.3.17.md`。

未验证：真实 Firefox + HD610 端到端帧时间与网页动作验收；`release:check` 缺少下载地址环境变量，未完成。