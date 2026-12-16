#!/usr/bin/env fish
# Miyu {{VERSION}} · Fish 版安装器
# 先完全退出 Firefox，再运行：fish install.fish

set -g VERSION "{{VERSION}}"
set -g RUNTIME_URL "{{RUNTIME_URL}}"
set -g RUNTIME_SHA "{{RUNTIME_SHA}}"
set -g XPI_URL "{{XPI_URL}}"
set -g XPI_SHA "{{XPI_SHA}}"

function fail
    echo "  ✗ $argv" >&2
    exit 1
end

if type -q pgrep
    if pgrep -x firefox >/dev/null 2>&1
        fail "Firefox 还开着。先完全退出 Firefox（含后台进程）再跑。"
    end
end

set -g tmp (mktemp -d)
set -g runtime_tar "$tmp/runtime.tar.gz"
set -g xpi_file "$tmp/miyu.xpi"
set -g runtime "$HOME/.local/share/miyu/runtime"

echo "Miyu $VERSION · Fish 安装器"

echo "  · 下载运行时…"
curl -fL --retry 3 --connect-timeout 20 -o "$runtime_tar" "$RUNTIME_URL"; or fail "运行时下载失败"
printf '%s  %s\n' "$RUNTIME_SHA" "$runtime_tar" | sha256sum -c - >/dev/null; or fail "运行时校验失败"

echo "  · 解包运行时…"
rm -rf "$runtime"
mkdir -p "$runtime"
tar -xzf "$runtime_tar" -C "$runtime"; or fail "运行时解包失败"

echo "  · 下载 xpi…"
curl -fL --retry 3 --connect-timeout 20 -o "$xpi_file" "$XPI_URL"; or fail "xpi 下载失败"
printf '%s  %s\n' "$XPI_SHA" "$xpi_file" | sha256sum -c - >/dev/null; or fail "xpi 校验失败"

echo "  · 安装扩展…"
env PYTHONPATH="$runtime" python3 -m miyu install --xpi-file "$xpi_file" --home "$HOME"; or fail "miyu install 失败"

rm -rf "$tmp"
echo ""
echo "装完了。"
echo "  1) 完全退出 Firefox（含后台进程），再启动"
echo "  2) Alt+M 打开侧栏，先把模型勾好"
echo "  3) 输入坞左下角就是「识屏」"
