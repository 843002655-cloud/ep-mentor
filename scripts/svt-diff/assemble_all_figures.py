# -*- coding: utf-8 -*-
"""把 figures/<pid>/figures.json（抽取）+ figures/drafts/<pid>.json（LLM 内容）
组装成 src/data/svt-diff/examples.json 的新 figures 结构，并把图片转 webp 写入 public/svt-diff/<exid>/。

用法（在仓库根目录）： py -3 scripts/svt-diff/assemble_all_figures.py
可选 --pid p002 只更新某个例子的 figures（其余保留旧值）；--dry 只报告不写盘。
"""
import argparse
import io
import json
import os
import shutil
import sys

from PIL import Image

sys.stdout.reconfigure(encoding="utf-8")

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
BASE = r"E:\fk claude\SVT鉴别"
FIG_DIR = os.path.join(BASE, "figures")
DRAFTS = os.path.join(FIG_DIR, "drafts")
PID_EXID = os.path.join(BASE, "pid_to_exid.json")
EXAMPLES_JSON = os.path.join(ROOT, "src", "data", "svt-diff", "examples.json")
PUBLIC = os.path.join(ROOT, "public", "svt-diff")

MAX_SIDE = 1400
QUALITY = 80


def to_webp(src_path, dst_path):
    im = Image.open(src_path)
    if im.mode in ("RGBA", "LA", "P"):
        bg = Image.new("RGB", im.size, (255, 255, 255))
        im = im.convert("RGBA")
        bg.paste(im, mask=im.split()[-1])
        im = bg
    elif im.mode != "RGB":
        im = im.convert("RGB")
    w, h = im.size
    if max(w, h) > MAX_SIDE:
        scale = MAX_SIDE / max(w, h)
        im = im.resize((max(1, round(w * scale)), max(1, round(h * scale))), Image.LANCZOS)
    os.makedirs(os.path.dirname(dst_path), exist_ok=True)
    im.save(dst_path, "WEBP", quality=QUALITY, method=6)
    return im.size, os.path.getsize(dst_path)


def validate_quiz(q):
    if not isinstance(q, dict):
        return "quiz missing"
    if not isinstance(q.get("question"), str) or not q["question"].strip():
        return "quiz.question missing"
    opts = q.get("options")
    if not (isinstance(opts, list) and len(opts) == 4 and all(isinstance(o, str) and o.strip() for o in opts)):
        return "quiz.options invalid"
    if len({o.strip() for o in opts}) != 4:
        return "quiz.options not distinct"
    ai = q.get("answerIndex")
    if not (isinstance(ai, int) and 0 <= ai <= 3):
        return "quiz.answerIndex invalid"
    ex = q.get("explanation")
    if not (isinstance(ex, list) and len(ex) >= 1 and all(isinstance(x, str) and x.strip() for x in ex)):
        return "quiz.explanation invalid"
    if not isinstance(q.get("takeaway"), str) or not q["takeaway"].strip():
        return "quiz.takeaway missing"
    return None


def build_example_figures(pid, exid, only_dry=False):
    """返回 (figures, stats, errors)"""
    fj = os.path.join(FIG_DIR, pid, "figures.json")
    dj = os.path.join(DRAFTS, f"{pid}.json")
    stats = {"figs": 0, "imgs": 0, "skipped_keep": 0, "skipped_no_quiz": 0, "skipped_invalid": 0, "skipped_missing": 0}
    errors = []
    if not os.path.exists(fj):
        return [], stats, [f"{pid}: no figures.json"]
    if not os.path.exists(dj):
        return [], stats, [f"{pid}: no draft"]
    ext = json.load(io.open(fj, encoding="utf-8"))
    draft = json.load(io.open(dj, encoding="utf-8"))
    ext_by_key = {f["key"]: f for f in ext.get("figures", [])}
    out_dir = os.path.join(PUBLIC, exid)
    tmp_dir = out_dir + "_tmp"
    if not only_dry:
        if os.path.isdir(tmp_dir):
            shutil.rmtree(tmp_dir)
        os.makedirs(tmp_dir, exist_ok=True)
    figures = []
    for d in draft.get("figures", []):
        key = d.get("key")
        ef = ext_by_key.get(key)
        if ef is None:
            stats["skipped_missing"] += 1
            errors.append(f"{exid}/{key}: no extracted figure")
            continue
        if d.get("keep") is False:
            stats["skipped_keep"] += 1
            continue
        if d.get("failed"):
            stats["skipped_invalid"] += 1
            errors.append(f"{exid}/{key}: LLM failed")
            continue
        cap = (d.get("caption_zh") or "").strip()
        notes = [x.strip() for x in (d.get("note_zh") or []) if isinstance(x, str) and x.strip()]
        qerr = validate_quiz(d.get("quiz"))
        if not cap or not notes or qerr:
            stats["skipped_invalid"] += 1
            errors.append(f"{exid}/{key}: invalid ({'caption' if not cap else ''}{'notes' if not notes else ''}{qerr or ''})")
            continue
        q = {
            "question": d["quiz"]["question"].strip(),
            "options": [o.strip() for o in d["quiz"]["options"]],
            "answerIndex": int(d["quiz"]["answerIndex"]),
            "explanation": [x.strip() for x in d["quiz"]["explanation"]],
            "takeaway": d["quiz"]["takeaway"].strip(),
        }
        images_out = []
        for i, src_meta in enumerate(ef.get("images", [])):
            src_file = os.path.join(FIG_DIR, pid, src_meta["file"])
            if not os.path.exists(src_file):
                errors.append(f"{exid}/{key}: missing image file {src_meta['file']}")
                continue
            fn = f"{key}.webp" if i == 0 else f"{key}-{i + 1}.webp"
            dst = os.path.join(tmp_dir, fn) if not only_dry else os.path.join(tmp_dir, fn)
            if only_dry:
                images_out.append({"src": f"/svt-diff/{exid}/{fn}", "w": src_meta.get("w", 0), "h": src_meta.get("h", 0)})
            else:
                (w, h), _size = to_webp(src_file, dst)
                images_out.append({"src": f"/svt-diff/{exid}/{fn}", "w": w, "h": h})
        if not images_out:
            errors.append(f"{exid}/{key}: no images")
            continue
        fig = {
            "key": key,
            "label": (d.get("label") or ef.get("label") or "未标注图").strip(),
            "src": images_out[0]["src"],
            "images": images_out,
            "caption_zh": cap,
            "note_zh": notes,
            "caption_orig": (ef.get("caption_orig") or "").strip()[:1800],
            "quiz": q,
        }
        figures.append(fig)
        stats["figs"] += 1
        stats["imgs"] += len(images_out)
    if not only_dry:
        if os.path.isdir(out_dir):
            shutil.rmtree(out_dir)
        if os.path.isdir(tmp_dir):
            os.rename(tmp_dir, out_dir)
        else:
            os.makedirs(out_dir, exist_ok=True)
    return figures, stats, errors


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--pid", default=None)
    ap.add_argument("--dry", action="store_true")
    args = ap.parse_args()

    pid_to_exid = json.load(io.open(PID_EXID, encoding="utf-8"))
    exid_to_pid = {v: k for k, v in pid_to_exid.items()}
    examples = json.load(io.open(EXAMPLES_JSON, encoding="utf-8"))
    total = {"figs": 0, "imgs": 0, "skipped_keep": 0, "skipped_no_quiz": 0, "skipped_invalid": 0, "skipped_missing": 0}
    all_errors = []
    touched = 0
    for ex in examples:
        if args.pid and exid_to_pid.get(ex["id"]) != args.pid:
            continue
        exid = ex["id"]
        pid = exid_to_pid.get(exid)
        if not pid:
            continue
        if ex.get("kind") == "background" and not os.path.exists(os.path.join(DRAFTS, f"{pid}.json")):
            ex["figures"] = []
            continue
        figures, stats, errors = build_example_figures(pid, exid, only_dry=args.dry)
        for k in total:
            total[k] += stats[k]
        all_errors.extend(errors)
        if not args.pid or True:
            ex["figures"] = figures
        touched += 1

    if not args.dry:
        with io.open(EXAMPLES_JSON, "w", encoding="utf-8", newline="\n") as f:
            json.dump(examples, f, ensure_ascii=False, indent=2)
            f.write("\n")
    report = {"total": total, "errors": all_errors, "examples": touched}
    with io.open(os.path.join(FIG_DIR, "assemble_report.json"), "w", encoding="utf-8", newline="\n") as f:
        json.dump(report, f, ensure_ascii=False, indent=1)
    print(json.dumps({"total": total, "errors": len(all_errors), "examples": touched}, ensure_ascii=False))
    for e in all_errors[:40]:
        print("  ERR", e)


if __name__ == "__main__":
    main()
