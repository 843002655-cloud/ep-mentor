# -*- coding: utf-8 -*-
"""P1：把 250 篇 manifest 去重成唯一文献清单 papers.json。

规则：
- 首页 DOI 相同（清理 OCR 尾巴 Societylogo/WILEYlogo 等）→ 同一篇；
- 无 DOI 的按首页文本相似度聚类比较？这里用文件名相似度（difflib）在无 DOI 组内合并 >=0.86；
- 优先取英文原文（非 _translated_ / 非 _dual_）作为 primary；
- 标记 already_pilot（P0 已做的 10 篇 manifest 下标）。
"""
import io
import json
import os
import re
import sys
import difflib

import fitz

sys.stdout.reconfigure(encoding="utf-8")

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
MANIFEST = os.path.join(ROOT, "docs", "superpowers", "specs", "2026-12-20-svt-250-manifest.json")
OUT_DIR = r"E:\fk claude\SVT鉴别"
PILOT_IDX = {106, 105, 161, 166, 202, 10, 159, 201, 200, 198}


def clean_doi(raw: str) -> str:
    d = raw.strip().rstrip(".,;)")
    d = re.sub(r"(?i)(societylogo|wileylogo|wiley|logo).*$", "", d)
    return d[:120].lower()


def get_doi(path: str):
    try:
        doc = fitz.open(path)
        for pno in range(min(2, len(doc))):
            m = re.search(r"10\.\d{4,9}/[^\s\"'<>]+", doc[pno].get_text())
            if m:
                return clean_doi(m.group(0))
    except Exception:
        pass
    return None


def main() -> None:
    os.makedirs(OUT_DIR, exist_ok=True)
    manifest = json.load(io.open(MANIFEST, encoding="utf-8"))
    items = []
    for idx, it in enumerate(manifest):
        doi = get_doi(it["path"])
        items.append({
            "idx": idx,
            "name": it["name"],
            "path": it["path"],
            "doi": doi,
            "pages": it.get("pages"),
            "imgs": it.get("imgs"),
            "pilot": idx in PILOT_IDX,
            "_norm": re.sub(r"[\s\-—–_，,。.：:；;？?！!“”\"'（）()\[\]【】·]", "", re.sub(r"\.pdf$", "", it["name"], flags=re.I)),
        })

    papers = []
    by_doi = {}
    for it in items:
        d = it["doi"]
        if d and d in by_doi:
            by_doi[d]["files"].append(it)
            by_doi[d]["pilot"] = by_doi[d]["pilot"] or it["pilot"]
        else:
            p = {"doi": d, "files": [it], "pilot": it["pilot"]}
            papers.append(p)
            if d:
                by_doi[d] = p

    # 无 DOI 的：在无 DOI 组内做文件名相似聚类（>=0.86）
    nodoi = [p for p in papers if not p["doi"]]
    merged = set()
    for i in range(len(nodoi)):
        if i in merged:
            continue
        for j in range(i + 1, len(nodoi)):
            if j in merged:
                continue
            r = difflib.SequenceMatcher(None, nodoi[i]["files"][0]["_norm"], nodoi[j]["files"][0]["_norm"]).ratio()
            if r >= 0.86:
                nodoi[i]["files"].extend(nodoi[j]["files"])
                nodoi[i]["pilot"] = nodoi[i]["pilot"] or nodoi[j]["pilot"]
                merged.add(j)
    papers = [p for k, p in enumerate(papers) if not (not p["doi"] and p in [nodoi[m] for m in merged])]

    # 排序：按组内最小 manifest idx
    papers.sort(key=lambda p: min(f["idx"] for f in p["files"]))
    out = []
    for n, p in enumerate(papers, 1):
        files = p["files"]
        # primary 选：非 translated、非双语的第一个
        def rank(f):
            nm = f["name"].lower()
            return (("translated" in nm), ("转录" in nm), f["idx"])
        files_sorted = sorted(files, key=rank)
        primary = files_sorted[0]
        out.append({
            "pid": f"p{n:03d}",
            "doi": p["doi"],
            "pilot": p["pilot"],
            "primary_idx": primary["idx"],
            "primary_name": primary["name"],
            "primary_path": primary["path"],
            "file_idxs": [f["idx"] for f in files],
            "file_names": [f["name"] for f in files],
        })

    with io.open(os.path.join(OUT_DIR, "papers.json"), "w", encoding="utf-8", newline="\n") as f:
        json.dump(out, f, ensure_ascii=False, indent=1)

    n_files = sum(len(p["file_idxs"]) for p in out)
    n_pilot = sum(1 for p in out if p["pilot"])
    print(f"manifest 250 -> unique papers: {len(out)} (files covered {n_files}), pilot papers: {n_pilot}, to build: {len(out) - n_pilot}")
    for p in out[:5]:
        print(p["pid"], p["pilot"], len(p["file_idxs"]), p["primary_name"][:50])


if __name__ == "__main__":
    main()
