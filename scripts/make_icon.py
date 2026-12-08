#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""从设计源图 ico.png 生成圆角应用图标。

产物：
  build/icon.png       主图（圆角，保持源图分辨率，不放大以免糊）
  build/icon-256.png   256 预览图
  build/icon.ico       多尺寸 ICO（16/24/32/48/64/128/256，BMP 条目，全版本兼容）
  resources/icon.png   运行时窗口图标副本（打包后随 extraResources 分发）

圆角策略：每个尺寸单独按比例生成蒙版（radius = 22.5% 边长），
而不是先做一张再整体缩放，这样 16px 小图角的过渡也不会糊。
"""
from __future__ import annotations

import os
import struct
import sys

from PIL import Image, ImageDraw

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
BUILD = os.path.join(ROOT, "build")
RES = os.path.join(ROOT, "resources")

# 设计源图候选：优先项目根 ico.png（设计稿，不入库），
# 其次 build/icon-source.png（若把源图纳入版本管理则放这里），
# 最后退回 build/icon.png（用现状重做圆角也不会失败）。
SRC_CANDIDATES = [
    os.path.join(ROOT, "ico.png"),
    os.path.join(BUILD, "icon-source.png"),
    os.path.join(BUILD, "icon.png"),
]

RADIUS_RATIO = 0.225      # 圆角半径 / 边长
SS = 4                    # 蒙版超采样倍数
ICO_SIZES = [16, 24, 32, 48, 64, 128, 256]


def rounded_rgba(src: Image.Image, size: int) -> Image.Image:
    """把 src 缩放到 size 并套上圆角蒙版（4x 超采样抗锯齿）。"""
    base = src.convert("RGBA")
    if base.size != (size, size):
        base = base.resize((size, size), Image.LANCZOS)

    big = size * SS
    mask = Image.new("L", (big, big), 0)
    d = ImageDraw.Draw(mask)
    r = int(round(size * RADIUS_RATIO * SS))
    d.rounded_rectangle((0, 0, big - 1, big - 1), radius=r, fill=255)
    mask = mask.resize((size, size), Image.LANCZOS)

    out = base.copy()
    out.putalpha(mask)
    return out


def ico_bmp_entry(img: Image.Image) -> bytes:
    """单帧 ICO 条目（32bpp BGRA + AND 蒙版）。"""
    w, h = img.size
    px = img.load()
    xor = bytearray()
    # BMP 自下而上
    for y in range(h - 1, -1, -1):
        for x in range(w):
            r, g, b, a = px[x, y]
            xor += bytes((b, g, r, a))
    and_mask = bytearray()
    row_bytes = ((w + 31) // 32) * 4
    for y in range(h - 1, -1, -1):
        bits = bytearray(row_bytes)
        for x in range(w):
            if px[x, y][3] == 0:
                bits[x >> 3] |= 0x80 >> (x & 7)
        and_mask += bits

    header = struct.pack(
        "<IiiHHIIiiII",
        40,          # biSize
        w,           # biWidth
        h * 2,       # biHeight（XOR + AND）
        1,           # biPlanes
        32,          # biBitCount
        0,           # biCompression = BI_RGB
        len(xor) + len(and_mask),
        0, 0, 0, 0,
    )
    return header + bytes(xor) + bytes(and_mask)


def write_ico(path: str, frames: list[Image.Image]) -> None:
    entries, blobs = [], []
    offset = 6 + 16 * len(frames)
    for img in frames:
        blob = ico_bmp_entry(img)
        w, h = img.size
        entries.append(struct.pack("<BBBBHHII", w % 256, h % 256, 0, 0, 1, 32, len(blob), offset))
        blobs.append(blob)
        offset += len(blob)
    with open(path, "wb") as f:
        f.write(struct.pack("<HHH", 0, 1, len(frames)))
        for e in entries:
            f.write(e)
        for b in blobs:
            f.write(b)


def main() -> int:
    src_path = next((p for p in SRC_CANDIDATES if os.path.isfile(p)), None)
    if not src_path:
        raise SystemExit("找不到图标源图，候选：" + " / ".join(SRC_CANDIDATES))
    src = Image.open(src_path).convert("RGBA")
    print(f"[icon] 源图 {src_path}")
    w, h = src.size
    if w != h:
        side = min(w, h)
        left, top = (w - side) // 2, (h - side) // 2
        src = src.crop((left, top, left + side, top + side))
        print(f"[icon] 源图非正方形，居中裁切为 {side}x{side}")

    os.makedirs(BUILD, exist_ok=True)
    os.makedirs(RES, exist_ok=True)

    master_side = src.size[0]
    master = rounded_rgba(src, master_side)
    master.save(os.path.join(BUILD, "icon.png"))
    master.save(os.path.join(RES, "icon.png"))
    print(f"[icon] build/icon.png + resources/icon.png  {master_side}x{master_side}")

    rounded_rgba(src, 256).save(os.path.join(BUILD, "icon-256.png"))
    print("[icon] build/icon-256.png  256x256")

    frames = [rounded_rgba(src, s) for s in ICO_SIZES]
    write_ico(os.path.join(BUILD, "icon.ico"), frames)
    size = os.path.getsize(os.path.join(BUILD, "icon.ico"))
    print(f"[icon] build/icon.ico  {len(ICO_SIZES)} 帧 {ICO_SIZES}  {size} B")
    return 0


if __name__ == "__main__":
    sys.exit(main())
