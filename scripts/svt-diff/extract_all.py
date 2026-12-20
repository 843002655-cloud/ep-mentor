# -*- coding: utf-8 -*-
"""P1：为 papers.json 中非 pilot 的每篇文献抽取全文 + 内嵌图 + 分页文本到 E:\\fk claude\\SVT鉴别\\all\\<pid>\\。"""
import io
import json
import os
import sys

import fitz

sys.stdout.reconfigure(encoding="utf-8")

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
OUT = r"E:\fk claude\SVT鉴别\all"


def main() -> None:
    papers = json.load(io.open(r"E:\fk claude\SVT鉴别\papers.json", encoding="utf-8"))
    todo = [p for p in papers if not p["pilot"]]
    done = skip = 0
    noimg = []
    for n, p in enumerate(todo, 1):
        d = os.path.join(OUT, p["pid"])
        txt_path = os.path.join(d, "text.txt")
        if os.path.exists(txt_path):
            skip += 1
            continue
        os.makedirs(d, exist_ok=True)
        try:
            doc = fitz.open(p["primary_path"])
        except Exception as e:
            print("ERR open", p["pid"], repr(e))
            continue
        pages = []
        for pno in range(len(doc)):
            page = doc[pno]
            t = page.get_text()
            imgs = []
            k = 0
            for im in page.get_images(full=True):
                xref, w, h = im[0], im[2], im[3]
                if w < 300 or h < 120:
                    continue
                info = doc.extract_image(xref)
                fn = f"img_p{pno + 1}_{k}.{info['ext']}"
                with open(os.path.join(d, fn), "wb") as f:
                    f.write(info["image"])
                imgs.append({"file": fn, "w": w, "h": h})
                k += 1
            pages.append({"page": pno + 1, "text": t, "images": imgs})
        text = "\n".join(f"===== page {pg['page']} =====\n{pg['text']}" for pg in pages)
        with io.open(txt_path, "w", encoding="utf-8", newline="\n") as f:
            f.write(text)
        with io.open(os.path.join(d, "pages.json"), "w", encoding="utf-8", newline="\n") as f:
            json.dump(pages, f, ensure_ascii=False)
        if not any(pg["images"] for pg in pages):
            noimg.append(p["pid"])
        done += 1
        if n % 25 == 0:
            print(f"progress {n}/{len(todo)} done={done} skip={skip}")
    print(f"done={done} skip={skip} total={len(todo)} noimg={len(noimg)}")
    if noimg:
        print("no-image pids:", " ".join(noimg))


if __name__ == "__main__":
    main()
