#!/usr/bin/env python3
"""组装最终安装包：setup_base.exe + payload.7z + 7za.exe + trailer。

本机 makensis 无法处理 >35MB 的压缩数据块，因此安装包由原生 Win32
安装器负责解压：安装器读取自身尾部的 trailer 表定位附加数据。
"""
import os
import struct
import subprocess
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
if not os.path.isfile(os.path.join(ROOT, "build", "setup_base.exe")):
    raise SystemExit("缺少 build/setup_base.exe：请先运行 bash scripts/build_all.sh 编译原生安装器")
BASE = os.path.join(ROOT, "build", "setup_base.exe")
UNINST = os.path.join(ROOT, "build", "Uninstall.exe")
SEVENZA = os.path.join(ROOT, "node_modules", "7zip-bin", "win", "x64", "7za.exe")
PAYLOAD = os.path.join(ROOT, "release", "payload.7z")
OUT = os.path.join(ROOT, "release", "GalZone-1.0.0-Setup.exe")
SRC = os.path.join(ROOT, "release", "win-unpacked")
MAGIC = b"GZSETUP1"

# 运行过打包版后会在 win-unpacked 里留下 Chromium 用户数据和日志，
# 这些属于用户机器上的运行时产物，绝不能进安装包。
RUNTIME_JUNK = ("GalZoneData", "Debug.log", "galzone.sqlite", "galzone.sqlite-wal",
                "galzone.sqlite-shm")


def scrub_runtime_output() -> None:
    import shutil

    for name in RUNTIME_JUNK:
        target = os.path.join(SRC, name)
        if os.path.isdir(target):
            shutil.rmtree(target)
            print("payload scrub dir :", name)
        elif os.path.isfile(target):
            os.remove(target)
            print("payload scrub file:", name)


# 随安装包一起分发到安装目录 tools\ 下的诊断/修复脚本。
# 它们解决的是「覆盖安装后图标不刷新」这类只能在本机复现的问题：
# 用户不用回来找开发者，自己能验证和修复。
INSTALL_TOOLS = {
    "refresh_icon_cache.bat": os.path.join(ROOT, "scripts", "refresh_icon_cache.bat"),
    "verify_icon.ps1": os.path.join(ROOT, "scripts", "verify_icon.ps1"),
    # verify_icon.ps1 需要一份设计稿图标做基准，随包带上便于用户自查
    "icon.ico": os.path.join(ROOT, "build", "icon.ico"),
}
TOOLS_SUBDIR = "tools"


def stage_install_tools() -> None:
    """把诊断工具摆进 payload 源目录，压缩完再撤掉（win-unpacked 保持干净）。"""
    import shutil

    dst = os.path.join(SRC, TOOLS_SUBDIR)
    if os.path.isdir(dst):
        shutil.rmtree(dst)
    os.makedirs(dst, exist_ok=True)
    for name, src in INSTALL_TOOLS.items():
        if not os.path.isfile(src):
            raise SystemExit("缺少随包工具：%s" % src)
        shutil.copyfile(src, os.path.join(dst, name))
        print("payload tool      : %s/%s" % (TOOLS_SUBDIR, name))


def unstage_install_tools() -> None:
    import shutil

    dst = os.path.join(SRC, TOOLS_SUBDIR)
    if os.path.isdir(dst):
        shutil.rmtree(dst)


def build_payload() -> None:
    import shutil

    scrub_runtime_output()

    dst = os.path.join(SRC, "Uninstall.exe")
    shutil.copyfile(UNINST, dst)
    print("payload source updated:", dst)

    stage_install_tools()

    if os.path.isfile(PAYLOAD):
        os.remove(PAYLOAD)
    cmd = [
        SEVENZA, "a", "-t7z", "-mx=5", "-m0=lzma2", "-md=32m",
        PAYLOAD, os.path.join(SRC, "*"), "-y",
    ]
    res = subprocess.run(cmd, capture_output=True, text=True)
    unstage_install_tools()
    if res.returncode != 0:
        print(res.stdout[-2000:], res.stderr[-2000:])
        raise SystemExit("7za failed")
    print("payload:", os.path.getsize(PAYLOAD))


def assemble() -> None:
    base_size = os.path.getsize(BASE)
    payload_size = os.path.getsize(PAYLOAD)
    helper_size = os.path.getsize(SEVENZA)

    with open(OUT, "wb") as out:
        with open(BASE, "rb") as f:
            out.write(f.read())
        payload_off = base_size
        with open(PAYLOAD, "rb") as f:
            out.write(f.read())
        helper_off = payload_off + payload_size
        with open(SEVENZA, "rb") as f:
            out.write(f.read())
        trailer = MAGIC + struct.pack("<QQQQI", payload_off, payload_size,
                                      helper_off, helper_size, 0)
        assert len(trailer) == 44, len(trailer)
        out.write(trailer)

    print("setup:", OUT, os.path.getsize(OUT), "bytes")
    print("  base   ", base_size)
    print("  payload", payload_size)
    print("  helper ", helper_size)


if __name__ == "__main__":
    if "--reuse-payload" not in sys.argv:
        build_payload()
    assemble()
