# Developer Edition 安装说明

26.0.7 的 XPI 没有走 AMO 签名，按自用 Developer Edition 交付。安装前先完全退出 Firefox（包括后台窗口），再替换 XPI；带着浏览器替换可能被判定为“已禁用”。

## 安装

1. 退出 Firefox：`pgrep -a firefox` 确认没有残留。
2. 运行 `python3 install-26.0.7.py --xpi-file ./miyu-sidebar-26.0.7.xpi`，或把 XPI 拖进 Firefox 的扩展页。
3. 首次打开侧栏后，到「钥匙」里手动填本机 OpenCode 密码；安装器不会把密码写进扩展。

## 升级

同版本覆盖安装前先退出 Firefox，替换 XPI 后重启；如果侧栏没有刷新，打开 `about:debugging` 重新加载临时扩展，或重启浏览器。

## 未签名提示

Developer Edition 可能显示“扩展未签名”。这是自用包的预期行为，不是安装失败；需要正式签名时应走 AMO，而不是关闭签名校验。
