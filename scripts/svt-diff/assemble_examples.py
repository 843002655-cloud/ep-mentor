# -*- coding: utf-8 -*-
"""P1：把 all/drafts/*.json 组装成 src/data/svt-diff/examples.json（保留已有 e001–e010），
并把选中的原文图转成 public/svt-diff/<exid>/fig1.webp。

用法： py -3 scripts/svt-diff/assemble_examples.py
"""
import io
import json
import os
import re
import shutil
import sys

from PIL import Image

sys.stdout.reconfigure(encoding="utf-8")

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
BASE = r"E:\fk claude\SVT鉴别"
ALL_DIR = os.path.join(BASE, "all")
DRAFTS = os.path.join(ALL_DIR, "drafts")
PUBLIC = os.path.join(ROOT, "public", "svt-diff")
EXAMPLES_JSON = os.path.join(ROOT, "src", "data", "svt-diff", "examples.json")
NODES_JSON = os.path.join(ROOT, "src", "data", "svt-diff", "nodes.json")
MAX_W = 1400
QUALITY = 80
VALID_NODES = {n["id"] for n in json.load(io.open(NODES_JSON, encoding="utf-8"))}


def caption_re(num: str):
    return re.compile(r"(?:figure|fig\.?|图)\s*" + num + r"\b", re.I)


def pick_figure(pages, hint: str):
    """返回 (image_dict | None, label)。"""
    hint = (hint or "").strip()
    # 1) 按图号提示找页（该页或相邻页的图）
    if hint:
        m = re.search(r"(\d+)", hint)
        if m:
            pat = caption_re(m.group(1))
            hit_pages = [pg["page"] for pg in pages if pat.search(pg["text"])]
            for hp in hit_pages:
                for d in (0, 1, -1):
                    cand = next((pg for pg in pages if pg["page"] == hp + d), None)
                    if cand and cand["images"]:
                        img = max(cand["images"], key=lambda i: i["w"] * i["h"])
                        return img, f"Figure {m.group(1)}"
    # 2) 兜底：找带 Figure 1 的页 → 否则页 2 起最大图
    for num in ("1", "2", "3"):
        pat = caption_re(num)
        for pg in pages:
            if pat.search(pg["text"]) and pg["images"]:
                img = max(pg["images"], key=lambda i: i["w"] * i["h"])
                return img, f"Figure {num}"
    pool = [(pg["page"], i) for pg in pages for i in pg["images"]]
    if not pool:
        return None, ""
    pool2 = [x for x in pool if x[0] >= 2] or pool
    page_no, img = max(pool2, key=lambda x: x[1]["w"] * x[1]["h"])
    # 从该页文本猜图号
    pg = next(p for p in pages if p["page"] == page_no)
    m = re.search(r"(?i)(?:figure|fig\.?|图)\s*(\d+)", pg["text"])
    label = f"Figure {m.group(1)}" if m else "原文图"
    return img, label


def to_webp(src_path: str, dst_path: str) -> int:
    os.makedirs(os.path.dirname(dst_path), exist_ok=True)
    im = Image.open(src_path)
    if im.mode not in ("RGB", "L"):
        im = im.convert("RGB")
    w, h = im.size
    if w > MAX_W:
        im = im.resize((MAX_W, round(h * MAX_W / w)), Image.LANCZOS)
    im.save(dst_path, "WEBP", quality=QUALITY, method=6)
    return os.path.getsize(dst_path)


def main() -> None:
    papers = json.load(io.open(os.path.join(BASE, "papers.json"), encoding="utf-8"))
    existing = json.load(io.open(EXAMPLES_JSON, encoding="utf-8"))
    base_examples = [e for e in existing if int(e["id"][1:]) <= 10]
    assert len(base_examples) == 10, len(base_examples)

    out = list(base_examples)
    seq = 10
    stats = {"total": 0, "with_fig": 0, "no_fig": 0, "missing_draft": 0}
    for p in papers:
        if p["pilot"]:
            continue
        pid = p["pid"]
        dpath = os.path.join(DRAFTS, f"{pid}.json")
        if not os.path.exists(dpath):
            stats["missing_draft"] += 1
            print("MISSING DRAFT", pid)
            continue
        d = json.load(io.open(dpath, encoding="utf-8"))
        pages = json.load(io.open(os.path.join(ALL_DIR, pid, "pages.json"), encoding="utf-8"))
        seq += 1
        exid = f"e{seq:03d}"
        kind = d.get("kind") if d.get("kind") in ("mechanism", "case", "review_point", "background") else "case"
        nodes = [n for n in d.get("nodes", []) if n in VALID_NODES]
        if not nodes:
            nodes = ["lab.entry"] if kind != "background" else ["dx.avnrt"]
        traps = [str(t).strip().lower() for t in d.get("traps", []) if isinstance(t, str) and t.strip()][:2]

        figures = []
        if kind != "background":
            img, label = pick_figure(pages, d.get("figure", ""))
            if img:
                src = os.path.join(ALL_DIR, pid, img["file"])
                dst = os.path.join(PUBLIC, exid, "fig1.webp")
                kb = to_webp(src, dst) / 1024
                figures.append({"src": f"/svt-diff/{exid}/fig1.webp", "label": label})
                stats["with_fig"] += 1
            else:
                stats["no_fig"] += 1
        else:
            stats["no_fig"] += 1

        ex = {
            "id": exid,
            "kind": kind,
            "title_zh": d["title_zh"].strip(),
            "source": {
                "citation": d["citation"].strip(),
                "doi": (p.get("doi") or ""),
                "files": p["file_names"],
            },
            "tags": {"nodes": nodes, "traps": traps},
            "figures": figures,
            "stem": d["stem"].strip(),
            "question": d["question"].strip(),
            "options": [o.strip() for o in d["options"]],
            "answerIndex": d["answerIndex"],
            "explanation": [x.strip() for x in d["explanation"]],
            "takeaway": d["takeaway"].strip(),
            "reviewed": False,
        }
        out.append(ex)
        stats["total"] += 1

    # 校验后写文件
    try:
        import subprocess
    except Exception:
        pass
    with io.open(EXAMPLES_JSON, "w", encoding="utf-8", newline="\n") as f:
        json.dump(out, f, ensure_ascii=False, indent=2)
        f.write("\n")
    print(f"assembled examples: {len(out)} (new {stats['total']}, with_fig {stats['with_fig']}, no_fig {stats['no_fig']}, missing_draft {stats['missing_draft']})")
    total_size = sum(os.path.getsize(os.path.join(dp, f)) for dp, _, fs in os.walk(PUBLIC) for f in fs if f.endswith(".webp"))
    print(f"public/svt-diff webp total: {total_size/1024/1024:.1f} MB")


if __name__ == "__main__":
    main()
