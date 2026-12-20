# -*- coding: utf-8 -*-
"""P1：对 E:\\fk claude\\SVT鉴别\\all\\<pid>\\text.txt 逐篇调用 DeepSeek 生成结构化的例子草案。

用法：
  py -3 scripts/svt-diff/generate_examples.py            # 全量（跳过已有 drafts/<pid>.json）
  py -3 scripts/svt-diff/generate_examples.py --pid p002 # 只跑一篇（调试）
  py -3 scripts/svt-diff/generate_examples.py --limit 3  # 只跑前 3 篇
"""
import argparse
import io
import json
import os
import re
import sys
import time
import urllib.request
from concurrent.futures import ThreadPoolExecutor, as_completed

sys.stdout.reconfigure(encoding="utf-8")

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
ALL_DIR = r"E:\fk claude\SVT鉴别\all"
DRAFTS = os.path.join(ALL_DIR, "drafts")

NODES = [
    ("gate.qrs-width", "第一步：QRS 宽还是窄？"),
    ("gate.wide", "宽 QRS 心动过速：室上速伴差传/预激还是室速？"),
    ("ecg.narrow-irregular", "窄 QRS、不规则"),
    ("ecg.narrow-regular", "窄 QRS、规则"),
    ("ecg.p-wave", "找 P 波：位置与房室关系"),
    ("ecg.short-rp", "短 RP（RP < PR）"),
    ("ecg.long-rp", "长 RP（RP > PR）"),
    ("ecg.av-dissociation", "房室分离 / P 波不清"),
    ("ecg.p-morphology", "P 波形态与电轴"),
    ("lab.entry", "进入导管室：基线检查与诱发"),
    ("lab.baseline", "基线：AH/HV、逆传 VA 特性、诱发方式"),
    ("lab.his-refractory-pvc", "His 不应期室早（His-refractory PVC）"),
    ("lab.vop", "心室超速起搏（VOP）：V-A-V 还是 V-A-A-V"),
    ("lab.vop-vav", "V-A-V 反应：AVNRT 还是 AVRT"),
    ("lab.vop-vaav", "V-A-A-V 反应：房速（先排 pseudo V-A-A-V）"),
    ("lab.para-hisian", "His 旁起搏"),
    ("lab.atrial-extrastimulus", "心房期外刺激 / 心房重置"),
    ("lab.entrainment", "拖带：PPI-TCL、ΔHA、隐匿性拖带"),
    ("dx.avnrt", "诊断：AVNRT"),
    ("dx.avrt", "诊断：AVRT（顺向型）"),
    ("dx.at", "诊断：房性心动过速"),
]
NODE_IDS = {n[0] for n in NODES}
NODE_TEXT = "\n".join(f"- {i}｜{t}" for i, t in NODES)
KINDS = {"mechanism", "case", "review_point", "background"}

SYSTEM_PROMPT = (
    "你是心脏电生理医师兼医学教育出题专家。用户会给你一篇室上速相关文献的全文；"
    "你要把它改写成一道简体中文的单项选择题，并只输出一个合法 JSON 对象（不要 markdown 代码块、不要解释）。"
)


def load_env():
    env = {}
    p = os.path.join(ROOT, ".env.local")
    for line in io.open(p, encoding="utf-8"):
        if "=" in line and not line.strip().startswith("#"):
            k, v = line.strip().split("=", 1)
            env[k.strip()] = v.strip()
    return env


def build_user_prompt(title: str, text: str) -> str:
    return f"""【文献标题（文件名）】{title}

【全文】
{text[:24000]}

【出题要求】
把这篇文献做成一个「例子」，输出 JSON，字段严格如下：
- kind: "mechanism"（原文是 What is the mechanism? 类机制题：问题直接问机制）| "case"（病例报告：改写成诊断/机制/下一步问题）| "review_point"（综述/共识/技术/解剖：就文献核心论断出 1 个要点题）| "background"（与室上速鉴别基本无关，如纯消融技术、器械、外科、解剖）
- title_zh: 简短中文标题（≤32 字）
- citation: 第一页的作者/期刊/年份/卷页（如 "Korkmaz A, et al. J Innov Card Rhythm Manag. 2021;12(1):4376-4380."）；实在没有就写期刊+年份+DOI
- stem: 题干（中文，≤150 字；保留原文关键信息：年龄、主诉、关键间期/起搏方式/现象；不要泄露答案）
- question: 问题（中文，≤40 字）
- options: 4 个中文选项（互不重复；干扰项来自常见误判，不要明显比正确答案长）
- answerIndex: 0–3 的整数，正确选项下标（请随机化位置，不要总是同一位置）
- explanation: 2–5 条中文解析要点（逐条说明为何对/为何错；所有数字必须出自原文，不得编造）
- takeaway: 一句话陷阱/要点（≤40 字）
- nodes: 1–3 个与本例最相关的流程节点 id（只能从下面列表里选）
- traps: 0–2 个英文小写短横线标签（如 "false-negative"、"pseudo-vaav"），可为 []
- figure: 本例题干/解析要引用的原文图号（如 "Figure 1"、"Figure 2"）；原文无图或与题无关则 ""
- background: 若 kind 为 background，写一句为什么与室上速鉴别无关；否则 ""

【流程节点 id 列表】
{NODE_TEXT}

【硬性规则】
1. 答案必须是原文明确支持的结论；原文说什么就用什么，不得按你的偏好改答案。
2. 所有数字（ms、周长、比例）必须出现在原文中。
3. 原文有两个问题时，选最核心、最能代表该文教学价值的一个。
4. 只输出 JSON。"""


def validate(obj, expect_id: str | None = None):
    errs = []
    if not isinstance(obj, dict):
        return ["not an object"]
    if obj.get("kind") not in KINDS:
        errs.append("bad kind")
    for k in ("title_zh", "citation", "stem", "question", "takeaway"):
        if not isinstance(obj.get(k), str) or not obj[k].strip():
            errs.append(f"missing {k}")
    opts = obj.get("options")
    if not (isinstance(opts, list) and len(opts) == 4 and all(isinstance(o, str) and o.strip() for o in opts)):
        errs.append("options must be 4 non-empty strings")
    elif len({o.strip() for o in opts}) != 4:
        errs.append("options not distinct")
    ai = obj.get("answerIndex")
    if not (isinstance(ai, int) and 0 <= ai <= 3):
        errs.append("bad answerIndex")
    expl = obj.get("explanation")
    if not (isinstance(expl, list) and len(expl) >= 1 and all(isinstance(x, str) and x.strip() for x in expl)):
        errs.append("bad explanation")
    nodes = obj.get("nodes")
    if not (isinstance(nodes, list) and len(nodes) >= 1 and all(n in NODE_IDS for n in nodes)):
        errs.append("bad nodes")
    if not isinstance(obj.get("traps", []), list):
        errs.append("bad traps")
    return errs


def call_llm(env, messages, temperature=0.25):
    base = (env.get("DEEPSEEK_BASE_URL") or "https://api.deepseek.com").rstrip("/")
    model = env.get("DEEPSEEK_MODEL") or "deepseek-chat"
    key = env.get("DEEPSEEK_API_KEY", "")
    body = json.dumps({
        "model": model,
        "messages": messages,
        "temperature": temperature,
        "max_tokens": 1800,
        "response_format": {"type": "json_object"},
    }).encode("utf-8")
    req = urllib.request.Request(base + "/chat/completions", data=body,
                                 headers={"Content-Type": "application/json", "Authorization": "Bearer " + key})
    with urllib.request.urlopen(req, timeout=180) as r:
        data = json.loads(r.read().decode("utf-8"))
    return data["choices"][0]["message"]["content"]


def process(pid: str, env) -> str:
    draft_path = os.path.join(DRAFTS, f"{pid}.json")
    if os.path.exists(draft_path):
        return f"{pid}: skip(exists)"
    tpath = os.path.join(ALL_DIR, pid, "text.txt")
    if not os.path.exists(tpath):
        return f"{pid}: no text"
    text = io.open(tpath, encoding="utf-8").read()
    title = ""
    papers = json.load(io.open(r"E:\fk claude\SVT鉴别\papers.json", encoding="utf-8"))
    for p in papers:
        if p["pid"] == pid:
            title = p["primary_name"]
            break
    messages = [
        {"role": "system", "content": SYSTEM_PROMPT},
        {"role": "user", "content": build_user_prompt(title, text)},
    ]
    last_err = None
    for attempt in range(3):
        try:
            content = call_llm(env, messages)
            m = re.search(r"\{.*\}", content, flags=re.S)
            obj = json.loads(m.group(0) if m else content)
            errs = validate(obj)
            if not errs:
                obj["_pid"] = pid
                obj["_title_file"] = title
                with io.open(draft_path, "w", encoding="utf-8", newline="\n") as f:
                    json.dump(obj, f, ensure_ascii=False, indent=1)
                return f"{pid}: ok ({obj['kind']})"
            last_err = "; ".join(errs)
            messages.append({"role": "assistant", "content": content})
            messages.append({"role": "user", "content": f"校验失败：{last_err}。请修正后重新只输出 JSON。"})
        except Exception as e:
            last_err = repr(e)
            time.sleep(2 * (attempt + 1))
    return f"{pid}: FAIL ({last_err})"


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--pid", default=None)
    ap.add_argument("--limit", type=int, default=0)
    ap.add_argument("--workers", type=int, default=6)
    args = ap.parse_args()
    os.makedirs(DRAFTS, exist_ok=True)
    env = load_env()
    papers = json.load(io.open(r"E:\fk claude\SVT鉴别\papers.json", encoding="utf-8"))
    todo = [p["pid"] for p in papers if not p["pilot"]]
    if args.pid:
        todo = [args.pid]
    if args.limit:
        todo = todo[:args.limit]
    todo = [p for p in todo if not os.path.exists(os.path.join(DRAFTS, f"{p}.json"))]
    print(f"to generate: {len(todo)}")
    ok = fail = 0
    t0 = time.time()
    with ThreadPoolExecutor(max_workers=args.workers) as ex:
        futs = {ex.submit(process, pid, env): pid for pid in todo}
        for i, fut in enumerate(as_completed(futs), 1):
            msg = fut.result()
            print(f"[{i}/{len(todo)}] {msg}", flush=True)
            if ": ok" in msg:
                ok += 1
            elif "skip" not in msg:
                fail += 1
    print(f"finished ok={ok} fail={fail} elapsed={int(time.time()-t0)}s")


if __name__ == "__main__":
    main()
