#!/usr/bin/env fish
# Miyu {{VERSION}} · Fish 版升级器
# 先完全退出 Firefox，再运行：fish upgrade.fish
# 备份旧 runtime / 校验下载 / 原子换 runtime / 装 xpi / 起中转 / 打印回滚路径

set -g VERSION "{{VERSION}}"
set -g RUNTIME_URL "{{RUNTIME_URL}}"
set -g RUNTIME_SHA "{{RUNTIME_SHA}}"
set -g XPI_URL "{{XPI_URL}}"
set -g XPI_SHA "{{XPI_SHA}}"
set -g ADDON "miyu-sidebar@local"

function fail
    printf '  ✗ %s\n' "$argv" >&2
    exit 1
end

function usage
    echo "用法：fish upgrade.fish [--force] [--no-start] [--keep-backup] [--port=8765] [--home=路径]"
    echo "  --force       Firefox 没关也继续（重启后才生效）"
    echo "  --no-start    换完不启动中转"
    echo "  --keep-backup 保留旧运行时备份（默认也保留，只打印路径）"
    echo "  --port=端口   交给 miyu install 的端口"
end

function sha_of
    set -l line (sha256sum "$argv[1]")
    string sub -l 64 -- "$line"
end

function check_sha
    set -l got (sha_of "$argv[1]")
    if test "$got" != "$argv[2]"
        fail "校验失败：期望 $argv[2]，拿到 $got"
    end
end

function profile_dirs
    set -l home "$argv[1]"
    for root in "$home/.config/mozilla/firefox" "$home/.mozilla/firefox"
        set -l ini "$root/profiles.ini"
        test -f "$ini"; or continue
        for line in (string match -r '^Path=.*' (cat "$ini"))
            set -l p (string trim -- (string sub -s 6 -- "$line"))
            if string match -q '/*' -- "$p"
                echo "$p"
            else
                echo "$root/$p"
            end
        end
    end
end

function rollback
    rm -rf "$RUNTIME"
    if test "$had_old" = 1; and test -d "$backup"
        mv "$backup" "$RUNTIME"
    end
    if test (count $xpi_targets) -gt 0
        for i in (seq (count $xpi_targets))
            set -l b "$xpi_backups[$i]"
            set -l t "$xpi_targets[$i]"
            cp "$b" "$t" 2>/dev/null
        end
    end
end

set -g force 0
set -g no_start 0
set -g keep_backup 0
set -g port 0
set -g home "$HOME"

for arg in $argv
    switch $arg
        case --force
            set -g force 1
        case --no-start
            set -g no_start 1
        case --keep-backup
            set -g keep_backup 1
        case '--port=*'
            set -g port (string sub -s 8 -- "$arg")
        case '--home=*'
            set -g home (string sub -s 8 -- "$arg")
        case -h --help
            usage
            exit 0
        case '*'
            usage
            exit 2
    end
end

for tool in curl tar sha256sum python3 mktemp cat ps date seq
    type -q "$tool"; or fail "缺命令：$tool"
end
if not string match -qr '^[0-9]+$' -- "$port"
    fail "--port 必须是数字"
end
if test -z "$home"
    fail "--home 不能为空"
end

if test "$force" = 0
    set -l procs (ps -eo args= | string trim)
    set -l hits (string match -r '(^|/)(firefox|firefox-bin|firefox-developer-edition|firefox-esr)( |$)' $procs)
    if test (count $hits) -gt 0
        fail "Firefox 还开着。完全退出后再跑；确认退出可看 ps -eo args= | grep firefox。"
    end
end

set -g DATA "$home/.local/share/miyu"
set -g RUNTIME "$DATA/runtime"
set -g CUR "absent"
if test -f "$RUNTIME/miyu/__init__.py"
    set -l line (string match -r '^__version__.*' (cat "$RUNTIME/miyu/__init__.py"))
    if test (count $line) -gt 0
        set -g CUR (string replace -r '^__version__\s*=\s*"([^"]+)".*' '$1' -- $line[1])
    end
end
echo "Miyu 升级器 · 当前 $CUR → $VERSION"
if test "$CUR" = "$VERSION"
    echo "已经是 $VERSION，不重复覆盖。要修复就删 runtime 再跑。"
    exit 0
end

set -g tmp (mktemp -d)
if test -z "$tmp"
    fail "mktemp 失败"
end
set -g runtime_tar "$tmp/runtime.tar.gz"
set -g xpi_file "$tmp/miyu.xpi"
set -g new_runtime "$tmp/runtime"
set -g xpi_targets
set -g xpi_backups
set -g had_old 0
set -g backup ""

echo "  · 下载运行时…"
curl -fL --retry 3 --connect-timeout 20 --max-time 300 -o "$runtime_tar" "$RUNTIME_URL"; or fail "运行时下载失败"
check_sha "$runtime_tar" "$RUNTIME_SHA"

echo "  · 解包运行时…"
tar -tzf "$runtime_tar" > "$tmp/list"
if test $status -ne 0
    fail "运行时不是有效 tar.gz"
end
set -l entries (cat "$tmp/list")
for p in $entries
    if string match -q '/*' -- "$p"; or string match -qr '(^|/)\.\.(/|$)' -- "$p"
        fail "压缩包越界：$p"
    end
end
mkdir -p "$new_runtime"; or fail "建临时目录失败"
tar -xzf "$runtime_tar" -C "$new_runtime"; or fail "运行时解包失败"

echo "  · 下载 xpi…"
curl -fL --retry 3 --connect-timeout 20 --max-time 300 -o "$xpi_file" "$XPI_URL"; or fail "xpi 下载失败"
check_sha "$xpi_file" "$XPI_SHA"

echo "  · 备份旧扩展…"
set -l n 0
for prof in (profile_dirs "$home")
    set -l f "$prof/extensions/$ADDON.xpi"
    if test -f "$f"
        set n (math $n + 1)
        cp "$f" "$tmp/xpi-$n.bak"; or fail "备份扩展失败：$f"
        set -a xpi_targets "$f"
        set -a xpi_backups "$tmp/xpi-$n.bak"
    end
end

echo "  · 停旧中转…"
if test -f "$DATA/daemon.pid"
    set -l pid (string trim -- (cat "$DATA/daemon.pid"))
    if string match -qr '^[0-9]+$' -- "$pid"
        kill -TERM "$pid" 2>/dev/null
        sleep 0.2
        kill -KILL "$pid" 2>/dev/null
    end
end

echo "  · 备份并落新运行时…"
if test -d "$RUNTIME"
    set -g had_old 1
    set -g backup "$DATA/runtime.bak-"(date +%Y%m%d-%H%M%S)
    mv "$RUNTIME" "$backup"; or fail "旧 runtime 备份失败"
    echo "    旧 runtime：$backup"
end
mkdir -p "$RUNTIME"; or fail "建 runtime 目录失败"
cp -a "$new_runtime/." "$RUNTIME"
if test $status -ne 0
    rollback
    fail "新运行时落位失败，已回滚"
end

echo "  · 安装扩展…"
set -gx MIYU_HOME "$home"
if test -n "$PYTHONPATH"
    set -gx PYTHONPATH "$RUNTIME:$PYTHONPATH"
else
    set -gx PYTHONPATH "$RUNTIME"
end
set -l portargs
if test "$port" -gt 0
    set portargs --port "$port"
end
python3 -m miyu install --xpi-file "$xpi_file" --force $portargs
if test $status -ne 0
    rollback
    fail "miyu install 失败，已回滚 runtime 与扩展"
end

echo "  · 收尾中转…"
if test "$no_start" = 1
    python3 -m miyu daemon stop
else
    python3 -m miyu daemon start
end

rm -rf "$tmp"
echo ""
echo "升级完成：$CUR → $VERSION"
echo "  · 运行时 $RUNTIME"
if test -n "$backup"
    echo "  · 旧运行时 $backup"
    if test "$keep_backup" = 0
        echo "  · 确认稳定后再删旧备份"
    end
end
echo "  · 下一步：完全退出 Firefox 再开，Alt+M；miyu-sidebar doctor 体检"
