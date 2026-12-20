# -*- coding: utf-8 -*-
"""为抽取出的每张图生成：中文图注 caption_zh、解读 note_zh、随图选择题 quiz。

输入：E:\\fk claude\\SVT鉴别\\figures\\<pid>\\figures.json + 原文 PDF（取全文/所在页文本）
输出：E:\\fk claude\\SVT鉴别\\figures\\drafts\\<pid>.json

用法（在仓库根目录）：
  py -3 scripts/svt-diff/generate_figure_content.py                 # 全量（跳过已有 drafts）
  py -3 scripts/svt-diff/generate_figure_content.py --pid p002      # 单篇
  py -3 scripts/svt-diff/generate_figure_content.py --pids p002,p004,p007
  py -3 scripts/svt-diff/generate_figure_content.py --limit 3
  py -3 scripts/svt-diff/generate_figure_content.py --force         # 重生成已有草稿
"""
import argparse
import hashlib
import io
import json
import os
import random
import re
import sys
import time
import urllib.request
from concurrent.futures import ThreadPoolExecutor, as_completed

import fitz

sys.stdout.reconfigure(encoding="utf-8")

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
BASE = r"E:\fk claude\SVT鉴别"
FIG_DIR = os.path.join(BASE, "figures")
DRAFTS = os.path.join(FIG_DIR, "drafts")
PAPERS_JSON = os.path.join(BASE, "papers.json")
PID_EXID = os.path.join(BASE, "pid_to_exid.json")
EXAMPLES_JSON = os.path.join(ROOT, "src", "data", "svt-diff", "examples.json")

CHUNK_SIZE = 8
MAX_TEXT_CHARS = 22000
MAX_PAGE_CHARS = 700

KIND_LABEL = {
    "mechanism": "机制题（What is the mechanism?）",
    "case": "病例报告",
    "review_point": "综述/要点",
    "background": "背景（与室上速鉴别无关）",
}

SYSTEM_PROMPT = (
    "你是心脏电生理医师兼医学教育专家。用户会给你一篇室上速相关文献的全文，以及从中抽出的若干张图；"
    "你要为每一张图写中文图注、解读，并围绕这张图出 1 道四选一选择题。"
    "只输出一个合法 JSON 对象（不要 markdown 代码块、不要任何多余文字）。"
)


def load_env():
    env = {}
    p = os.path.join(ROOT, ".env.local")
    for line in io.open(p, encoding="utf-8"):
        if "=" in line and not line.strip().startswith("#"):
            k, v = line.strip().split("=", 1)
            env[k.strip()] = v.strip()
    return env


def call_llm(env, messages, temperature=0.25, max_tokens=8000):
    base = (env.get("DEEPSEEK_BASE_URL") or "https://api.deepseek.com").rstrip("/")
    model = env.get("DEEPSEEK_MODEL") or "deepseek-chat"
    key = env.get("DEEPSEEK_API_KEY", "")
    body = json.dumps(
        {
            "model": model,
            "messages": messages,
            "temperature": temperature,
            "max_tokens": max_tokens,
            "response_format": {"type": "json_object"},
        }
    ).encode("utf-8")
    req = urllib.request.Request(
        base + "/chat/completions",
        data=body,
        headers={"Content-Type": "application/json", "Authorization": "Bearer " + key},
    )
    with urllib.request.urlopen(req, timeout=300) as r:
        data = json.loads(r.read().decode("utf-8"))
    return data["choices"][0]["message"]["content"]


def build_user_prompt(title, kind, text, figs_batch):
    fig_blocks = []
    for f in figs_batch:
        cap = (f.get("caption_orig") or "").strip()
        cap = cap[:1500] if cap else "（未提取到原图注）"
        page_txt = (f.get("_page_text") or "").strip().replace("\n", " ")[:MAX_PAGE_CHARS]
        fig_blocks.append(
            f"""- key: {f['key']}
  label: {f['label']}
  所在页: 第 {f['page']} 页（source={f['source']}）
  原图注（英文原文）: {cap}
  所在页正文摘录: {page_txt}"""
        )
    figs_str = "\n".join(fig_blocks)
    return f"""【文献标题（文件名）】{title}
【文献类型（现有例子）】{KIND_LABEL.get(kind, kind)}

【文献全文】
{text[:MAX_TEXT_CHARS]}

【需要处理的图（共 {len(figs_batch)} 张，必须逐一输出且 key 完全一致）】
{figs_str}

【任务】
对上面列出的每一张图输出：
- caption_zh: 中文图注（≤120 字）。忠实于原图注（原图注是英文时翻译+整理）；原图注缺失时，根据全文和所在页正文推断，并以「（原图注未提取，据正文推断）」开头。
- note_zh: 2–4 条中文解读要点（每条 ≤80 字）：这张图在展示什么、要看哪里、关键标注/波形/数值/测量值及意义。数字必须来自原文图注或全文，不得编造。
- quiz: 围绕**这张图**的 1 道中文四选一选择题（看图/读图才能答）：
  - question: ≤80 字，可以引用图号但不泄露答案
  - options: 4 个互不相同的选项，长度接近
  - answerIndex: 0–3 的整数（请在图中各题间尽量分散）
  - explanation: 2–4 条解析，说明正确项依据（引用原文数字）与主要干扰项为何错
  - takeaway: 一句话要点（≤40 字）
  - 每张 keep=true 的图都必须有 quiz，不得为 null。若图是视觉摘要/流程图/示意图，可出「图意理解」题（考其核心信息、所示结构或流程）；若原图注/正文信息确实不足以支撑任何确定答案的题，可仍基于图中直接可见的内容出题，并在解析中说明依据来自图注/正文。
- keep: true/false。只对纯粹的非医学图片（期刊 logo、作者照片、封面缩略图、二维码、纯版式装饰、与全文无关的重复图）写 false，并写 skip_reason；其余一律 true。
- 若图注提到多个面板 (A)(B)(C)，可以在题里综合问整张图，也可问其中最关键的面板。

【硬性规则】
1. 答案必须是原文明确支持的；原文说什么就用什么，不得按偏好改答案。
2. 所有数字（ms、周长、比例、导联等）必须出现在原文中，不得编造。
3. 同一篇内不同图的题目角度尽量错开。
4. 每张图都必须出现在输出 figures 数组里，key 必须与上面完全一致，不得增删。
5. 只输出 JSON，结构严格为：
{{"figures": [{{"key": "fig1", "keep": true, "caption_zh": "...", "note_zh": ["...", "..."], "quiz": {{"question": "...", "options": ["A", "B", "C", "D"], "answerIndex": 0, "explanation": ["..."], "takeaway": "..."}} }}]}}
（keep=false 的条目：{{"key": "fig1", "keep": false, "skip_reason": "..."}}）"""


def validate_fig_entry(e, is_last_allowed_none=True):
    errs = []
    if not isinstance(e, dict):
        return ["not an object"]
    if not isinstance(e.get("keep"), bool):
        errs.append("keep must be bool")
    if e.get("keep") is False:
        return errs
    if not isinstance(e.get("caption_zh"), str) or not e["caption_zh"].strip():
        errs.append("caption_zh missing")
    notes = e.get("note_zh")
    if not (isinstance(notes, list) and 1 <= len(notes) <= 5 and all(isinstance(x, str) and x.strip() for x in notes)):
        errs.append("note_zh must be 1-5 non-empty strings")
    q = e.get("quiz")
    if q is None:
        return errs + ["quiz required (must not be null)"]
    if not isinstance(q, dict):
        return errs + ["quiz must be object"]
    for k in ("question", "takeaway"):
        if not isinstance(q.get(k), str) or not q[k].strip():
            errs.append(f"quiz.{k} missing")
    opts = q.get("options")
    if not (isinstance(opts, list) and len(opts) == 4 and all(isinstance(o, str) and o.strip() for o in opts)):
        errs.append("quiz.options must be 4 non-empty strings")
    elif len({o.strip() for o in opts}) != 4:
        errs.append("quiz.options not distinct")
    ai = q.get("answerIndex")
    if not (isinstance(ai, int) and 0 <= ai <= 3):
        errs.append("quiz.answerIndex must be int 0-3")
    ex = q.get("explanation")
    if not (isinstance(ex, list) and 1 <= len(ex) <= 6 and all(isinstance(x, str) and x.strip() for x in ex)):
        errs.append("quiz.explanation must be 1-6 non-empty strings")
    return errs


def validate_chunk(obj, expected_keys):
    errs = []
    if not isinstance(obj, dict) or not isinstance(obj.get("figures"), list):
        return ["missing figures array"]
    got = {}
    for e in obj["figures"]:
        if not isinstance(e, dict) or not isinstance(e.get("key"), str):
            errs.append("figure entry missing key")
            continue
        if e["key"] in got:
            errs.append(f"duplicate key {e['key']}")
        got[e["key"]] = e
    for k in expected_keys:
        if k not in got:
            errs.append(f"missing key {k}")
        else:
            for x in validate_fig_entry(got[k]):
                errs.append(f"{k}: {x}")
    for k in got:
        if k not in expected_keys:
            errs.append(f"unknown key {k}")
    return errs


def shuffle_quiz(pid, key, quiz):
    if not isinstance(quiz, dict) or not isinstance(quiz.get("options"), list) or len(quiz["options"]) != 4:
        return quiz
    ai = quiz.get("answerIndex")
    if not (isinstance(ai, int) and 0 <= ai <= 3):
        return quiz
    seed = hashlib.md5(f"{pid}:{key}".encode("utf-8")).hexdigest()
    rnd = random.Random(int(seed[:12], 16))
    order = [0, 1, 2, 3]
    rnd.shuffle(order)
    new_opts = [quiz["options"][i] for i in order]
    front = {k: v for k, v in quiz.items() if k not in ("options", "answerIndex")}
    front["options"] = new_opts
    front["answerIndex"] = order.index(ai)
    return front


def process_paper(pid, env, papers_by_pid, ex_by_pid, force=False):
    draft_path = os.path.join(DRAFTS, f"{pid}.json")
    if os.path.exists(draft_path) and not force:
        return f"{pid}: skip(exists)"
    fj = os.path.join(FIG_DIR, pid, "figures.json")
    if not os.path.exists(fj):
        return f"{pid}: no figures.json"
    pj = json.load(io.open(fj, encoding="utf-8"))
    figs = pj.get("figures", [])
    paper = papers_by_pid[pid]
    ex = ex_by_pid.get(pid) or {}
    if not figs:
        payload = {"pid": pid, "exid": ex.get("id"), "title_zh": ex.get("title_zh", ""), "figures": []}
        with io.open(draft_path, "w", encoding="utf-8", newline="\n") as f:
            json.dump(payload, f, ensure_ascii=False, indent=1)
        return f"{pid}: no figures -> empty draft"
    if ex.get("kind") == "background":
        payload = {"pid": pid, "exid": ex.get("id"), "title_zh": ex.get("title_zh", ""), "skipped": "background", "figures": []}
        with io.open(draft_path, "w", encoding="utf-8", newline="\n") as f:
            json.dump(payload, f, ensure_ascii=False, indent=1)
        return f"{pid}: background skipped"

    doc = fitz.open(paper["primary_path"])
    page_texts = [doc[i].get_text() for i in range(len(doc))]
    full_text = "\n".join(f"===== page {i + 1} =====\n{t}" for i, t in enumerate(page_texts))
    for f in figs:
        pno = int(f.get("page") or 1)
        f["_page_text"] = page_texts[pno - 1] if 1 <= pno <= len(page_texts) else ""

    title = paper.get("primary_name") or ex.get("title_zh", pid)
    kind = ex.get("kind", "case")
    results = {}
    errors_all = []

    for ci in range(0, len(figs), CHUNK_SIZE):
        batch = figs[ci : ci + CHUNK_SIZE]
        keys = [f["key"] for f in batch]
        messages = [
            {"role": "system", "content": SYSTEM_PROMPT},
            {"role": "user", "content": build_user_prompt(title, kind, full_text, batch)},
        ]
        last_err = None
        ok = False
        for attempt in range(3):
            try:
                content = call_llm(env, messages)
                m = re.search(r"\{.*\}", content, flags=re.S)
                obj = json.loads(m.group(0) if m else content)
                errs = validate_chunk(obj, keys)
                if not errs:
                    for e in obj["figures"]:
                        if e.get("keep") is False:
                            results[e["key"]] = e
                        else:
                            e["quiz"] = shuffle_quiz(pid, e["key"], e.get("quiz"))
                            results[e["key"]] = e
                    ok = True
                    break
                last_err = "; ".join(errs[:12])
                messages.append({"role": "assistant", "content": content})
                messages.append(
                    {
                        "role": "user",
                        "content": f"校验失败：{last_err}。请修正后重新输出完整 JSON（所有 key 都要在）。",
                    }
                )
            except Exception as e:
                last_err = repr(e)
                time.sleep(2 * (attempt + 1))
        if not ok and last_err and "missing key" in last_err:
            # 逐图补跑缺失的 key
            missing = [k for k in keys if k not in results]
            if missing:
                missing_figs = [f for f in batch if f["key"] in missing]
                messages = [
                    {"role": "system", "content": SYSTEM_PROMPT},
                    {"role": "user", "content": build_user_prompt(title, kind, full_text, missing_figs)},
                ]
                try:
                    content = call_llm(env, messages)
                    m = re.search(r"\{.*\}", content, flags=re.S)
                    obj = json.loads(m.group(0) if m else content)
                    for e in obj.get("figures", []):
                        if e.get("key") in missing:
                            e["quiz"] = shuffle_quiz(pid, e["key"], e.get("quiz"))
                            results[e["key"]] = e
                    errs2 = []
                    for k in missing:
                        if k not in results:
                            errs2.append(f"still missing {k}")
                    if not errs2:
                        ok = True
                except Exception as e:
                    last_err = repr(e)
        if not ok:
            errors_all.append(f"chunk {ci // CHUNK_SIZE + 1}: {last_err}")

    ordered = []
    for f in figs:
        e = results.get(f["key"])
        if not e:
            e = {"key": f["key"], "keep": True, "failed": True, "caption_zh": "", "note_zh": [], "quiz": None}
        ordered.append(
            {
                "key": f["key"],
                "label": f["label"],
                "keep": e.get("keep", True),
                "caption_zh": e.get("caption_zh", ""),
                "note_zh": e.get("note_zh", []),
                "quiz": e.get("quiz"),
                **({"skip_reason": e.get("skip_reason", "")} if e.get("keep") is False else {}),
                **({"why_no_quiz": e.get("why_no_quiz", "")} if e.get("quiz") is None else {}),
                **({"failed": True} if e.get("failed") else {}),
            }
        )
    payload = {
        "pid": pid,
        "exid": ex.get("id"),
        "title_zh": ex.get("title_zh", ""),
        "source_title": title,
        "kind": kind,
        "figures": ordered,
        "errors": errors_all,
    }
    with io.open(draft_path, "w", encoding="utf-8", newline="\n") as f:
        json.dump(payload, f, ensure_ascii=False, indent=1)
    n_keep = sum(1 for x in ordered if x.get("keep"))
    n_quiz = sum(1 for x in ordered if x.get("quiz"))
    return f"{pid}: figs={len(ordered)} keep={n_keep} quiz={n_quiz} errors={len(errors_all)}"


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--pid", default=None)
    ap.add_argument("--pids", default=None, help="逗号分隔")
    ap.add_argument("--limit", type=int, default=0)
    ap.add_argument("--workers", type=int, default=4)
    ap.add_argument("--force", action="store_true")
    args = ap.parse_args()
    os.makedirs(DRAFTS, exist_ok=True)
    env = load_env()
    papers = json.load(io.open(PAPERS_JSON, encoding="utf-8"))
    papers_by_pid = {p["pid"]: p for p in papers}
    exs = json.load(io.open(EXAMPLES_JSON, encoding="utf-8"))
    exs = exs if isinstance(exs, list) else exs.get("examples", [])
    pid_to_exid = json.load(io.open(PID_EXID, encoding="utf-8"))
    ex_by_pid = {}
    by_exid = {e["id"]: e for e in exs}
    for pid, exid in pid_to_exid.items():
        if exid in by_exid:
            ex_by_pid[pid] = by_exid[exid]

    if args.pid:
        todo = [args.pid]
    elif args.pids:
        todo = [x.strip() for x in args.pids.split(",") if x.strip()]
    else:
        todo = [p["pid"] for p in papers]
    if args.limit:
        todo = todo[: args.limit]
    todo = [pid for pid in todo if args.force or not os.path.exists(os.path.join(DRAFTS, f"{pid}.json"))]
    print(f"to generate: {len(todo)}")
    t0 = time.time()
    ok = fail = 0
    with ThreadPoolExecutor(max_workers=args.workers) as ex:
        futs = {ex.submit(process_paper, pid, env, papers_by_pid, ex_by_pid, args.force): pid for pid in todo}
        for i, fut in enumerate(as_completed(futs), 1):
            try:
                msg = fut.result()
            except Exception as e:
                msg = f"EXC {e!r}"
            print(f"[{i}/{len(todo)}] {msg}", flush=True)
            if ": skip" in msg or "no figures" in msg or "background" in msg:
                ok += 1
            elif "errors=0" in msg:
                ok += 1
            else:
                fail += 1
    print(f"finished ok={ok} need_attention={fail} elapsed={int(time.time() - t0)}s")


if __name__ == "__main__":
    main()
