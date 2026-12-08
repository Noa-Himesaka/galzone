#!/usr/bin/env bash
# GalZone 完整构建：原生 stub / 安装器 → 渲染层与主进程 → 免安装目录 → 自写安装包
#
# 依赖：
#   - Node.js 20+ 与 npm 依赖（npm install）
#   - MSYS2 UCRT64 工具链（gcc、windres），用于编译 build/*.c
#     若本机没有 MSYS2，可以跳过第 3 步（build/ 下已带编译好的 exe）
#   - Python 3 + Pillow（仅 _tools 里的辅助脚本需要）
#
# 用法：bash scripts/build_all.sh
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT"

# 允许用环境变量覆盖编译器位置
GCC="${GCC:-}"
WINDRES="${WINDRES:-}"
if [ -z "$GCC" ]; then
  if [ -x /d/msys/ucrt64/bin/gcc.exe ]; then GCC=/d/msys/ucrt64/bin/gcc.exe
  elif command -v gcc >/dev/null 2>&1; then GCC="$(command -v gcc)"
  fi
fi
if [ -z "$WINDRES" ]; then
  if [ -x /d/msys/ucrt64/bin/windres.exe ]; then WINDRES=/d/msys/ucrt64/bin/windres.exe
  elif command -v windres >/dev/null 2>&1; then WINDRES="$(command -v windres)"
  fi
fi

echo "=== 1. typecheck ==="
npx tsc --noEmit -p tsconfig.node.json
npx tsc --noEmit -p tsconfig.web.json

echo "=== 2. electron-vite build ==="
unset ELECTRON_RUN_AS_NODE || true
npx electron-vite build

echo "=== 3. 编译原生 stub / 安装器 / 卸载器 ==="
if [ -n "$GCC" ] && [ -n "$WINDRES" ]; then
  INC="-lole32 -lshell32 -lcomctl32 -lgdi32 -luuid -ladvapi32 -luser32"
  FLAGS="-O2 -municode -static -Wl,--subsystem,windows"
  "$WINDRES" -I build -i build/stub.rc -o build/stub.res.o
  "$WINDRES" -I build -i build/icon.rc -o build/icon.res.o
  "$GCC" $FLAGS -o build/GalZoneStub.exe build/stub.c build/stub.res.o -lole32 -luser32 -lshell32 -ladvapi32
  "$GCC" $FLAGS -o build/setup_base.exe build/installer.c build/icon.res.o $INC
  "$GCC" $FLAGS -o build/Uninstall.exe build/uninstall.c build/icon.res.o -lole32 -lshell32 -luuid -luser32
else
  echo "    未找到 gcc/windres，跳过编译，直接使用 build/ 下已有的 exe"
fi

echo "=== 4. 结束残留进程，清理旧产物 ==="
powershell -NoProfile -Command "Get-Process GalZone,GalZoneCore,electron -ErrorAction SilentlyContinue | Stop-Process -Force" >/dev/null 2>&1 || true
rm -rf release/win-unpacked/GalZoneData

echo "=== 5. electron-builder（目录目标，afterPack 安装 stub）==="
# 本机 %LOCALAPPDATA% 不可写时，把 electron-builder 的各类缓存放进项目内
export ELECTRON_BUILDER_CACHE="${ROOT}/.eb-cache"
export ELECTRON_CACHE="${ROOT}/.electron-cache"
export CSC_IDENTITY_AUTO_DISCOVERY=false
mkdir -p .nsis-tmp
export TMP="${ROOT}/.nsis-tmp"
export TEMP="$TMP"
npx electron-builder --win dir --x64 -c.electronDist="node_modules/electron/dist"

echo "=== 6. 组装安装包 ==="
python scripts/mk_setup.py

echo "=== 产物 ==="
ls -l release/win-unpacked/GalZone.exe release/win-unpacked/GalZoneCore.exe \
      release/win-unpacked/Uninstall.exe release/*-Setup.exe
