# -*- coding: utf-8 -*-
"""把抽取出的原文图片转成 webp 放到 public/svt-diff/<id>/。"""
import os
import sys

from PIL import Image

sys.stdout.reconfigure(encoding="utf-8")

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
SRC = r"E:\fk claude\SVT鉴别\pilot"
OUT = os.path.join(ROOT, "public", "svt-diff")
MAX_W = 1400
QUALITY = 80

# (example id, source file name, output figure name)
FIGURES = [
    ("e001", "106_img2_0.jpeg", "fig1.webp"),
    ("e002", "105_img3_0.jpeg", "fig1.webp"),
    ("e003", "161_img2_0.png", "fig1.webp"),
    ("e004", "166_img3_1.jpeg", "fig1.webp"),
    ("e005", "202_img2_0.jpeg", "fig1.webp"),
    ("e006", "10_img2_0.png", "fig1.webp"),
    ("e007", "159_img2_0.png", "fig1.webp"),
    ("e008", "201_img2_0.jpeg", "fig1.webp"),
    ("e009", "200_img6_0.png", "fig1.webp"),
    ("e010", "198_img7_0.png", "fig1.webp"),
]


def main() -> None:
    for ex_id, src_name, out_name in FIGURES:
        src = os.path.join(SRC, src_name)
        dst_dir = os.path.join(OUT, ex_id)
        os.makedirs(dst_dir, exist_ok=True)
        dst = os.path.join(dst_dir, out_name)
        im = Image.open(src)
        if im.mode not in ("RGB", "L"):
            im = im.convert("RGB")
        w, h = im.size
        if w > MAX_W:
            im = im.resize((MAX_W, round(h * MAX_W / w)), Image.LANCZOS)
        im.save(dst, "WEBP", quality=QUALITY, method=6)
        kb = os.path.getsize(dst) / 1024
        print(f"{ex_id} {w}x{h} -> {im.size[0]}x{im.size[1]} {kb:.0f} KB")


if __name__ == "__main__":
    main()
