# -*- coding: utf-8 -*-
"""P0 试点：抽取 10 篇室上速鉴别文献的文本、内嵌图、整页渲染图。

用法（在仓库根目录）： py -3 scripts/svt-diff/extract_pilot.py
输入： docs/superpowers/specs/2026-12-20-svt-250-manifest.json
输出： E:\\fk claude\\SVT鉴别\\pilot\\{idx}.txt / {idx}_p{n}.png / {idx}_img{p}_{k}.{ext}
"""
import json
import os
import sys

import fitz

sys.stdout.reconfigure(encoding="utf-8")

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
MANIFEST = os.path.join(ROOT, "docs", "superpowers", "specs", "2026-12-20-svt-250-manifest.json")
OUT_DIR = r"E:\fk claude\SVT鉴别\pilot"

# example id 序号 -> manifest 下标
PILOT = [(1, 106), (2, 105), (3, 161), (4, 166), (5, 202),
         (6, 10), (7, 159), (8, 201), (9, 200), (10, 198)]


def main() -> None:
    os.makedirs(OUT_DIR, exist_ok=True)
    with open(MANIFEST, encoding="utf-8") as f:
        manifest = json.load(f)

    rows = []
    for ex_no, idx in PILOT:
        item = manifest[idx]
        doc = fitz.open(item["path"])
        texts = []
        kept = 0
        for pno in range(len(doc)):
            page = doc[pno]
            texts.append(f"===== page {pno + 1} =====\n{page.get_text()}")
            k = 0
            for im in page.get_images(full=True):
                xref, w, h = im[0], im[2], im[3]
                if w < 300 or h < 120:
                    continue
                info = doc.extract_image(xref)
                out = os.path.join(OUT_DIR, f"{idx}_img{pno + 1}_{k}.{info['ext']}")
                with open(out, "wb") as fimg:
                    fimg.write(info["image"])
                print(f"{idx} p{pno + 1} xref={xref} {w}x{h} {info['ext']} -> {os.path.basename(out)}")
                k += 1
                kept += 1
            pix = page.get_pixmap(matrix=fitz.Matrix(2, 2))
            pix.save(os.path.join(OUT_DIR, f"{idx}_p{pno + 1}.png"))
        txt = "\n".join(texts)
        with open(os.path.join(OUT_DIR, f"{idx}.txt"), "w", encoding="utf-8", newline="\n") as ftxt:
            ftxt.write(txt)
        rows.append((ex_no, idx, len(doc), len(txt.strip()), kept))

    print("\n=== summary ===")
    for ex_no, idx, pages, chars, kept in rows:
        print(f"e{ex_no:03d} idx={idx} pages={pages} textchars={chars} kept_imgs={kept} | {manifest[idx]['name'][:60]}")


if __name__ == "__main__":
    main()
