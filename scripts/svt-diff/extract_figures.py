# -*- coding: utf-8 -*-
"""全图抽取：对 papers.json 的 224 篇原文 PDF，抽取所有 Figure（含补充图 Figure S*）。

输出：E:\\fk claude\\SVT鉴别\\figures\\<pid>\\figures.json + 图片文件（figN_0.png 等）
每篇 figures.json 结构：
{
  "pid": "p002",
  "pdf": "...",
  "pages": 20,
  "figures": [
    {"key": "fig1", "label": "Figure 1", "page": 6,
     "bbox": [45,33,549,373], "source": "raster",
     "images": [{"file": "fig1_0.png", "w": 2100, "h": 1414}],
     "caption_orig": "FIGURE 1 | ...", "orphan": false, "inferred_label": false}
  ],
  "notes": [...]
}

用法（在仓库根目录）：
  py -3 scripts/svt-diff/extract_figures.py            # 全量（已存在 figures.json 则跳过）
  py -3 scripts/svt-diff/extract_figures.py --force    # 全量重抽
  py -3 scripts/svt-diff/extract_figures.py --pid p007 # 只跑一篇
  py -3 scripts/svt-diff/extract_figures.py --limit 5
"""
import argparse
import hashlib
import io
import json
import os
import re
import sys
import time

import fitz

sys.stdout.reconfigure(encoding="utf-8")

BASE = r"E:\fk claude\SVT鉴别"
PAPERS_JSON = os.path.join(BASE, "papers.json")
DEFAULT_OUT = os.path.join(BASE, "figures")

# 图注起始：Figure 1. / FIGURE 1 | / Fig. 1. / Figure S2 / Supplementary Figure 1 / 图 1 / 字母被拆开的 FI G U R E
CAP_START_RE = re.compile(
    r"^\s*(?:(?:Supplementary\s+)?(?:FIGURE|Figure|Fig\.?)|图)\s*(S?)\s*(\d{1,3})(?:[A-Za-z](?![A-Za-z]))?(?=[\s.:：|(\-–—]|[A-Z]|$)",
    re.I,
)
# 图注起始后紧跟小写英文动词的，通常是正文引用句（"Figure 2 shows ..."）
PROSE_AFTER_NUM_RE = re.compile(
    r"^\s*(?:(?:Supplementary\s+)?(?:FIGURE|Figure|Fig\.?)|图)\s*S?\d{1,3}[A-Za-z]?\s*(?:\([^)]{0,40}\))?\s+"
    r"(shows?|illustrat\w*|demonstrat\w*|depicts?|indicates?|suggests?|reveals?|"
    r"summariz\w*|compares?|presents?|describes?|explains?|displays?|is|was|are|were|also)\b",
    re.I,
)
LEGEND_NEXT_RE = re.compile(r"legend\s+on\s+(the\s+)?next\s+page", re.I)
SPACED_FIGURE_RE = re.compile(r"\bF\s*I\s*G\s*U\s*R\s*E\b", re.I)


def normalize_for_detect(txt: str) -> str:
    """把 'FI G U R E' 这类字母间距拆开的写法归一成 FIGURE，仅用于识别。"""
    return SPACED_FIGURE_RE.sub("FIGURE", txt)


def clean_text(s: str) -> str:
    s = re.sub(r"\s+", " ", s or "").strip()
    return s


def norm_label(suffix: str, num: str) -> str:
    s = (suffix or "").upper()
    return f"Figure {s}{int(num)}"


def page_scan_flag(page, infos) -> bool:
    """扫描页/整页底图：整页由细条拼成或一张图覆盖绝大部分页面且有较多文字（OCR 层）。"""
    pr = page.rect
    pa = max(1.0, pr.width * pr.height)
    strips = 0
    strip_area = 0.0
    for im in infos:
        b = im["bbox"]
        w, h = b[2] - b[0], b[3] - b[1]
        if w > pr.width * 0.95 and h < pr.height * 0.08:
            strips += 1
            strip_area += w * h
    if strips >= 3 and strip_area / pa > 0.5:
        return True
    for im in infos:
        b = im["bbox"]
        w, h = b[2] - b[0], b[3] - b[1]
        if w * h / pa > 0.85:
            # 有 OCR 文字层覆盖在图上 → 扫描页
            if len(page.get_text("text").strip()) > 300:
                return True
    return False


def collect_captions(page):
    """返回该页的图注候选：[{bbox, text, size, label}]（自动合并紧挨着的续行块）"""
    d = page.get_text("dict")
    blocks = []
    for b in d.get("blocks", []):
        if b.get("type") != 0:
            continue
        lines = b.get("lines", [])
        if not lines:
            continue
        raw = "".join(s["text"] for l in lines for s in l["spans"])
        txt = clean_text(raw)
        if not txt:
            continue
        size = lines[0]["spans"][0]["size"] if lines[0]["spans"] else 0
        blocks.append({"bbox": [float(x) for x in b["bbox"]], "text": txt, "size": size})
    blocks.sort(key=lambda x: (x["bbox"][1], x["bbox"][0]))

    out = []
    consumed = set()
    for i, b in enumerate(blocks):
        if i in consumed:
            continue
        det = normalize_for_detect(b["text"])
        m = CAP_START_RE.match(det)
        if not m:
            continue
        if PROSE_AFTER_NUM_RE.match(det) and not re.match(
            r"^\s*(?:(?:Supplementary\s+)?(?:FIGURE|Figure|Fig\.?)|图)\s*S?\d{1,3}[A-Za-z]?\s*[.:：|]\s*", det
        ):
            continue
        # 合并紧邻同字号的续行块（图注跨块排版，如 J Arrhythm）
        text_parts = [b["text"]]
        bbox = list(b["bbox"])
        last = b
        for j in range(i + 1, min(len(blocks), i + 10)):
            if j in consumed:
                break
            nb = blocks[j]
            gap = nb["bbox"][1] - last["bbox"][3]
            if gap > 14 or abs(nb["size"] - b["size"]) > 0.6:
                break
            if bbox_overlap_x(bbox, nb["bbox"]) < 0.5:
                break
            if CAP_START_RE.match(normalize_for_detect(nb["text"])):
                break
            if len(nb["text"]) > 800 or nb["bbox"][3] - nb["bbox"][1] > 75:
                break
            consumed.add(j)
            text_parts.append(nb["text"])
            bbox[1] = min(bbox[1], nb["bbox"][1])
            bbox[2] = max(bbox[2], nb["bbox"][2])
            bbox[3] = max(bbox[3], nb["bbox"][3])
            last = nb
        out.append(
            {
                "bbox": bbox,
                "text": clean_text(" ".join(text_parts)),
                "size": b["size"],
                "label": norm_label(m.group(1), m.group(2)),
            }
        )
    return out


def bbox_overlap_x(a, b):
    lo = max(a[0], b[0])
    hi = min(a[2], b[2])
    return max(0.0, hi - lo) / max(1.0, min(a[2] - a[0], b[2] - b[0]))


def save_image(doc, page, im, out_dir, base_name):
    """把 get_image_info 的一项落盘为 base_name.<ext>，返回 (filename, w, h, md5) 或 None。"""
    px_w, px_h = int(im.get("width", 0)), int(im.get("height", 0))
    xref = int(im.get("xref", 0) or 0)
    if xref > 0:
        try:
            info = doc.extract_image(xref)
            data = info["image"]
            ext = (info.get("ext") or "png").lower()
            if ext == "jpeg":
                ext = "jpg"
            if ext in ("png", "jpg", "webp"):
                fn = f"{base_name}.{ext}"
                with open(os.path.join(out_dir, fn), "wb") as f:
                    f.write(data)
                return fn, int(info.get("width") or px_w), int(info.get("height") or px_h), hashlib.md5(data).hexdigest()
            # 其他格式（如 jpx）用 pixmap 转 png
            pix = fitz.Pixmap(doc, xref)
            if pix.n - pix.alpha >= 4:
                pix = fitz.Pixmap(fitz.csRGB, pix)
            fn = f"{base_name}.png"
            pix.save(os.path.join(out_dir, fn))
            raw = open(os.path.join(out_dir, fn), "rb").read()
            return fn, pix.width, pix.height, hashlib.md5(raw).hexdigest()
        except Exception:
            pass
    # 兜底：渲染 bbox 区域
    b = fitz.Rect(im["bbox"]) & page.rect
    if b.width < 20 or b.height < 20:
        return None
    zoom = min(4.0, max(2.0, 1400.0 / max(1.0, b.width)))
    pix = page.get_pixmap(clip=b, matrix=fitz.Matrix(zoom, zoom))
    fn = f"{base_name}.png"
    pix.save(os.path.join(out_dir, fn))
    raw = open(os.path.join(out_dir, fn), "rb").read()
    return fn, pix.width, pix.height, hashlib.md5(raw).hexdigest()


def render_caption_region(page, cap_bbox, other_cap_bboxes):
    """没有位图（矢量图/扫描页）时：在图注上方/下方找空白图区，裁剪渲染。"""
    pr = page.rect
    cb = fitz.Rect(cap_bbox) & pr
    span_w = cb.x1 - cb.x0
    if span_w > pr.width * 0.6:
        cx0, cx1 = max(0.0, 12.0), min(pr.width, pr.width - 12.0)
    else:
        cx0 = max(0.0, cb.x0 - 20.0)
        cx1 = min(pr.width, cb.x1 + 20.0)
    # 收集页面文字块（排除当前图注块；其它图注块与正文/表格作为边界；贴近图注的小标签忽略）
    blocks = []
    for b in page.get_text("blocks"):
        if b[6] != 0:
            continue
        bb = fitz.Rect(b[:4])
        txt = clean_text(b[4])
        if not txt:
            continue
        if any(abs(bb.y0 - o[1]) < 4 and abs(bb.x0 - o[0]) < 8 for o in other_cap_bboxes):
            is_other_cap = True
        else:
            is_other_cap = False
        if abs(bb.y0 - cb.y0) < 4 and abs(bb.x0 - cb.x0) < 8:
            continue
        if bb.x1 <= cx0 or bb.x0 >= cx1:
            continue
        near_cap = (0 <= cb.y0 - bb.y1 <= 150) or (0 <= bb.y0 - cb.y1 <= 150)
        tiny = ((bb.height < 40 and len(txt) < 120) or (near_cap and bb.height < 45)) and not is_other_cap
        blocks.append((bb, txt, tiny, is_other_cap))

    def find_region(direction):
        if direction == "above":
            # 图注上方最近的（非小标签）文字块底边 = 图区上界
            limit = 10.0
            for bb, txt, tiny, is_other_cap in blocks:
                if bb.y1 <= cb.y0 + 2:
                    if tiny and (cb.y0 - bb.y1) <= 150 and not is_other_cap:
                        continue
                    limit = max(limit, bb.y1)
            top = max(10.0, limit + 3.0)
            bottom = cb.y0 - 2.0
        else:
            # 图注下方最近文字块顶边 = 图区下界
            limit = pr.height - 10.0
            for bb, txt, tiny, is_other_cap in blocks:
                if bb.y0 >= cb.y1 - 2:
                    if tiny and (bb.y0 - cb.y1) <= 150 and not is_other_cap:
                        continue
                    limit = min(limit, bb.y0)
            top = cb.y1 + 2.0
            bottom = min(pr.height - 10.0, limit - 3.0)
        return fitz.Rect(cx0, top, cx1, bottom)

    region = find_region("above")
    if region.height < 70:
        r2 = find_region("below")
        if r2.height > region.height:
            region = r2
    if region.height < 70:
        region = fitz.Rect(10, 10, pr.width - 10, cb.y0 - 2)
    if region.height < 40 or region.width < 60:
        region = pr
    zoom = 2.0 if max(region.width, region.height) < 500 else 1.6
    pix = page.get_pixmap(clip=region, matrix=fitz.Matrix(zoom, zoom))
    return pix, region


def process_paper(p, out_root):
    pid = p["pid"]
    out_dir = os.path.join(out_root, pid)
    os.makedirs(out_dir, exist_ok=True)
    doc = fitz.open(p["primary_path"])
    notes = []

    # 1) 全文档收集图注候选与位图候选
    cap_candidates = []  # per page
    img_candidates = []  # per page
    page_areas = []
    for pno in range(len(doc)):
        page = doc[pno]
        infos = page.get_image_info(xrefs=True)
        scan = page_scan_flag(page, infos)
        caps = collect_captions(page)
        cap_candidates.append(caps)
        page_areas.append(page.rect.width * page.rect.height)
        imgs = []
        thin = []
        if not scan:
            for im in infos:
                b = im["bbox"]
                x0, y0, x1, y1 = max(0.0, b[0]), max(0.0, b[1]), min(page.rect.width, b[2]), min(page.rect.height, b[3])
                w, h = x1 - x0, y1 - y0
                if w < 60 or h < 40 or w * h < 3000:
                    # 很薄的图块可能是「大图被切成多条」的切片，收集起来后面合并
                    if w >= 60 and 4 <= h < 40:
                        thin.append([x0, y0, x1, y1])
                    continue
                # 页眉/页脚小图（贴边且很窄）
                if y1 < 45 and h < 60:
                    continue
                imgs.append(
                    {
                        "bbox": [x0, y0, x1, y1],
                        "width": int(im.get("width", 0)),
                        "height": int(im.get("height", 0)),
                        "xref": int(im.get("xref", 0) or 0),
                        "page": pno + 1,
                        "scan": scan,
                    }
                )
            # 合并纵向堆叠的薄切片为一张合成图（渲染 bbox 区域）
            thin.sort(key=lambda t: (t[0], t[1]))
            clusters = []
            for t in thin:
                placed = False
                for c in clusters:
                    ox = max(0.0, min(c[2], t[2]) - max(c[0], t[0])) / max(1.0, min(c[2] - c[0], t[2] - t[0]))
                    if ox >= 0.6 and (c[3] - 30) <= t[1] <= (c[3] + 30):
                        c[1] = min(c[1], t[1])
                        c[2] = max(c[2], t[2])
                        c[3] = max(c[3], t[3])
                        c[4] += 1
                        placed = True
                        break
                if not placed:
                    clusters.append([t[0], t[1], t[2], t[3], 1])
            for c in clusters:
                if c[4] >= 3 and (c[3] - c[1]) >= 80:
                    imgs.append(
                        {
                            "bbox": [c[0], c[1], c[2], c[3]],
                            "width": 0,
                            "height": 0,
                            "xref": 0,
                            "page": pno + 1,
                            "scan": scan,
                            "composite": True,
                        }
                    )
        img_candidates.append(imgs)
        if scan:
            notes.append(f"page {pno + 1}: scan/background page detected (images ignored; captions rendered)")

    # 2) 图注按 label 合并（如 "FIGURE 4 | Legend on next page." 与下一页同号图注）
    captions_by_label = {}
    caption_order = []
    for pno, caps in enumerate(cap_candidates):
        for c in caps:
            lab = c["label"]
            c = dict(c)
            c["page"] = pno + 1
            if lab not in captions_by_label:
                captions_by_label[lab] = {"label": lab, "items": [], "pages": []}
                caption_order.append(lab)
            captions_by_label[lab]["items"].append(c)
            captions_by_label[lab]["pages"].append(pno + 1)
    for lab, g in captions_by_label.items():
        texts = [it["text"] for it in g["items"]]
        non_legend = [t for t in texts if not LEGEND_NEXT_RE.search(t)]
        main = max(non_legend or texts, key=len)
        g["caption"] = main
        g["first_page"] = g["items"][0]["page"]

    # 3) 图片 <-> 同页图注 几何配对（图注可在图下方/上方，或双栏并排时在侧边）
    def pair_gap(bbox, cb):
        if bbox_overlap_x(bbox, cb) >= 0.25:
            if cb[3] <= bbox[1]:  # caption above image
                return bbox[1] - cb[3] + 35.0
            if bbox[3] <= cb[1]:  # caption below image
                return cb[1] - bbox[3]
            return 0.0  # overlap
        # 并排：垂直范围重叠、水平距离不远
        yov = min(bbox[3], cb[3]) - max(bbox[1], cb[1])
        minh = min(bbox[3] - bbox[1], cb[3] - cb[1])
        if minh > 0 and yov >= 0.35 * minh:
            xgap = max(0.0, max(cb[0] - bbox[2], bbox[0] - cb[2]))
            if xgap <= 140:
                return xgap + 15.0
        # 角部相邻：垂直/水平间隙都不大（如通栏图注左对齐在图下方）
        dx = max(0.0, max(cb[0] - bbox[2], bbox[0] - cb[2]))
        dy = max(0.0, max(cb[1] - bbox[3], bbox[1] - cb[3]))
        if dx <= 80 and dy <= 80:
            return dx + dy + 25.0
        return None

    def nearest_caption(page_no, bbox):
        best = None
        for c in cap_candidates[page_no - 1]:
            gap = pair_gap(bbox, c["bbox"])
            if gap is None or gap > 260:
                continue
            if best is None or gap < best[0]:
                best = (gap, c)
        return best[1] if best else None

    def orphan_ok(o):
        bb = o["bbox"]
        w, h = bb[2] - bb[0], bb[3] - bb[1]
        if min(w, h) < 50 or w * h < 5000:
            return False
        aspect = max(w, h) / max(1.0, min(w, h))
        if aspect > 5:
            return False
        if o["page"] == 1:
            # 首页的无图注图多为期刊 logo/封面缩略图；只保留占据版面较大的图（图形摘要等）
            if w * h / max(1.0, page_areas[0]) < 0.2 or aspect > 3:
                return False
        return True

    assigned = []  # {label, page, bbox, im}
    orphans = []
    for pno, imgs in enumerate(img_candidates):
        for im in imgs:
            c = nearest_caption(pno + 1, im["bbox"])
            if c:
                assigned.append({"label": c["label"], "page": pno + 1, "bbox": im["bbox"], "im": im})
            else:
                o = {"label": "", "page": pno + 1, "bbox": im["bbox"], "im": im, "orphan": True}
                if orphan_ok(o):
                    orphans.append(o)
                else:
                    notes.append(f"page {pno + 1}: dropped non-figure image bbox={[round(x) for x in im['bbox']]}")

    # 3b) 孤儿图：挂到文档流中最近的前一个图注（同页或前 1–2 页）
    all_cap_pos = []
    for lab in caption_order:
        for it in captions_by_label[lab]["items"]:
            all_cap_pos.append((it["page"], it["bbox"][1], lab))
    all_cap_pos.sort()
    for o in orphans:
        prev = [x for x in all_cap_pos if x[0] < o["page"] or (x[0] == o["page"] and x[1] <= o["bbox"][1] + 5)]
        if prev and o["page"] - prev[-1][0] <= 2:
            o["label"] = prev[-1][2]
            o["inferred_label"] = True
            assigned.append(o)
            notes.append(f"page {o['page']}: orphan image attached to {o['label']} (inferred)")
        else:
            assigned.append(o)

    # 4) 按 label 分组生成 figure 条目
    groups = {}
    for a in assigned:
        key = a["label"] or f"__orphan_p{a['page']}_{len(groups)}"
        g = groups.setdefault(key, {"label": a["label"], "images": [], "orphan": False, "inferred_label": False})
        g["images"].append(a)
        if a.get("inferred_label"):
            g["inferred_label"] = True
        if not a["label"]:
            g["orphan"] = True

    # 5) 没有位图的图注（矢量图/扫描页）→ 渲染裁剪
    for lab in caption_order:
        g = captions_by_label[lab]
        if lab in groups and groups[lab]["images"]:
            continue
        # 只在图注所在页尝试一次（取该 label 第一个图注所在页）
        it = g["items"][0]
        page = doc[it["page"] - 1]
        other_caps = [c["bbox"] for c in cap_candidates[it["page"] - 1]]
        pix, region = render_caption_region(page, it["bbox"], other_caps)
        fn = f"__pending_{lab.replace(' ', '_')}.png"
        # 占位，等下面统一按顺序命名
        groups.setdefault(lab, {"label": lab, "images": [], "orphan": False, "inferred_label": False})
        groups[lab]["render"] = {"page": it["page"], "bbox": [float(x) for x in region], "fn": fn, "w": pix.width, "h": pix.height}
        pix.save(os.path.join(out_dir, fn))
        notes.append(f"page {it['page']}: {lab} rendered from page region (no raster image)")

    # 6) 排序并落盘、生成 key（按图注位置排序，渲染兜底与孤儿图也随图注）
    def sort_key(item):
        lab, g = item
        cap = captions_by_label.get(lab)
        if cap and cap["items"]:
            it0 = cap["items"][0]
            return (it0["page"], it0["bbox"][1], it0["bbox"][0])
        if g["images"]:
            a = g["images"][0]
            return (a["page"], a["bbox"][1], a["bbox"][0])
        r = g.get("render")
        if r:
            return (r["page"], r["bbox"][1], r["bbox"][0])
        return (999, 999, 999)

    ordered = sorted(groups.items(), key=sort_key)
    figures = []
    seen_md5 = set()
    seq = 0
    for lab, g in ordered:
        images_out = []
        source = "raster" if g["images"] else "render"
        page_no = None
        bbox = None
        if g["images"]:
            g["images"].sort(key=lambda a: (a["page"], a["bbox"][1], a["bbox"][0]))
            # 将第一张图作为 figN_0 命名；同 label 多面板继续 figN_1...
            pre_key = f"fig{seq + 1}"
            for k, a in enumerate(g["images"]):
                page = doc[a["page"] - 1]
                res = save_image(doc, page, a["im"], out_dir, f"{pre_key}_{k}")
                if not res:
                    continue
                fn, w, h, md5 = res
                images_out.append({"file": fn, "w": w, "h": h, "_page": a["page"], "_bbox": a["bbox"], "_md5": md5})
            page_no = g["images"][0]["page"]
            bbox = g["images"][0]["bbox"]
        else:
            r = g["render"]
            page_no = r["page"]
            bbox = r["bbox"]
            images_out.append({"file": r["fn"], "w": r.get("w", 0), "h": r.get("h", 0), "_page": r["page"], "_bbox": r["bbox"]})

        if not images_out:
            continue
        seq += 1
        # 统一重命名 + 去重
        final_images = []
        for k, im in enumerate(images_out):
            src = os.path.join(out_dir, im["file"])
            if not os.path.exists(src):
                continue
            if im.get("_md5") and im["_md5"] in seen_md5:
                os.remove(src)
                continue
            if im.get("_md5"):
                seen_md5.add(im["_md5"])
            ext = os.path.splitext(im["file"])[1]
            dst_name = f"fig{seq}_{k}{ext}"
            dst = os.path.join(out_dir, dst_name)
            if os.path.abspath(src) != os.path.abspath(dst):
                os.replace(src, dst)
            final_images.append({"file": dst_name, "w": im.get("w", 0), "h": im.get("h", 0)})
        if not final_images:
            seq -= 1
            continue
        label = g["label"] or "未标注图"
        caption_orig = captions_by_label.get(g["label"], {}).get("caption", "") if g["label"] else ""
        figures.append(
            {
                "key": f"fig{seq}",
                "label": label,
                "page": page_no,
                "bbox": [round(float(x), 1) for x in (bbox or [0, 0, 0, 0])],
                "source": source,
                "images": final_images,
                "caption_orig": caption_orig,
                "orphan": bool(g.get("orphan")),
                "inferred_label": bool(g.get("inferred_label")),
            }
        )

    # 清理残留 __pending / .tmp 文件（已重命名的会消失；未用到的占位删除）
    for fn in os.listdir(out_dir):
        if fn.startswith("__pending_") or ".tmp" in fn:
            try:
                os.remove(os.path.join(out_dir, fn))
            except OSError:
                pass

    payload = {"pid": pid, "pdf": p["primary_path"], "pages": len(doc), "figures": figures, "notes": notes}
    with io.open(os.path.join(out_dir, "figures.json"), "w", encoding="utf-8", newline="\n") as f:
        json.dump(payload, f, ensure_ascii=False, indent=1)
    doc.close()
    return payload


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--pid", default=None)
    ap.add_argument("--limit", type=int, default=0)
    ap.add_argument("--force", action="store_true")
    ap.add_argument("--out", default=DEFAULT_OUT)
    args = ap.parse_args()

    papers = json.load(io.open(PAPERS_JSON, encoding="utf-8"))
    if args.pid:
        papers = [p for p in papers if p["pid"] == args.pid]
    if args.limit:
        papers = papers[: args.limit]
    os.makedirs(args.out, exist_ok=True)
    t0 = time.time()
    todo = []
    for p in papers:
        fj = os.path.join(args.out, p["pid"], "figures.json")
        if os.path.exists(fj) and not args.force:
            continue
        todo.append(p)
    print(f"to extract: {len(todo)} / {len(papers)}")
    done = 0
    for p in todo:
        try:
            payload = process_paper(p, args.out)
            done += 1
            n = len(payload["figures"])
            n_img = sum(len(f["images"]) for f in payload["figures"])
            print(f"[{done}/{len(todo)}] {p['pid']} figs={n} imgs={n_img} pages={payload['pages']} notes={len(payload['notes'])}")
        except Exception as e:
            print(f"[ERR] {p['pid']}: {e!r}")
    print(f"done={done} elapsed={int(time.time() - t0)}s")


if __name__ == "__main__":
    main()
