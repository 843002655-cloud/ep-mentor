/**
 * 室上速鉴别页的站内资料检索（纯关键词 BM25，无外部依赖、无向量模型）。
 * 素材：21 个决策节点 + 224 个文献例子 + Josephson 7e 知识库章节（src/data/svt-diff/kb.json）。
 * 运行在服务器（/api/svt-diff/ask）里，不依赖任何客户端电脑。
 */
import type { SvtExample, SvtNode } from "./svt-diff";

export type KbSection = {
  id: string;
  source: string;
  section: string;
  text: string;
};

export type RetrievalDoc = {
  /** 全局唯一 id，如 node:lab.vop / example:e002 / kb:ch07-s2 */
  id: string;
  kind: "node" | "example" | "kb";
  /** 原始 id：节点 id / 例子 id / 知识库小节 id */
  refId: string;
  title: string;
  /** 出处标签：节点 id / 例子文献出处 / 书名 + 小节 */
  source: string;
  text: string;
};

export type RetrievalHit = { doc: RetrievalDoc; score: number };

const CJK_RE = /[一-鿿]+/g;
const ASCII_RE = /[a-z0-9]+(?:[-–_/:][a-z0-9]+)*/g;

const CJK_STOPWORDS = new Set([
  "什么", "怎么", "如何", "为何", "为什", "这个", "那个", "一个", "一种", "可以", "能够",
  "是不", "不是", "有没", "没有", "哪些", "哪个", "请问", "一下", "的是", "我们", "你们",
  "他们", "患者", "时候", "需要", "是否", "以及", "还是", "或者", "因为", "所以", "但是",
  "如果", "就是", "这些", "那些", "这样", "那样", "怎样", "多少", "几个", "分别", "的话",
  "关于", "对于", "通过", "进行", "出现", "引起", "导致", "可能", "应该", "哪项", "下列",
  "正确", "错误", "描述", "说法", "关于", "主要", "机制", "特点", "表现", "以下", "哪一",
  "选项", "问题", "原因", "情况", "时候", "一下", "这种", "那种", "其机", "的机",
  "么是", "是这", "这是", "是谁", "有哪", "有什",
]);

const EN_STOPWORDS = new Set([
  "the", "and", "for", "with", "that", "this", "from", "are", "was", "were", "has", "have",
  "had", "not", "but", "what", "how", "why", "when", "which", "who", "you", "your", "can",
  "does", "did", "is", "in", "on", "of", "to", "an", "at", "by", "or", "be", "as", "it",
  "its", "than", "then", "there", "their", "they", "them", "we", "our", "us", "he", "she",
  /* 注意：不要把 his 当停用词——His 束是核心术语 */ "if", "into", "about", "after", "before", "during", "over", "under", "also",
  "more", "most", "some", "any", "no", "do", "done", "being", "been", "will", "would",
  "should", "could", "may", "might", "must", "such", "so", "up", "out", "only", "both",
]);

/** 中文/英文同义扩展：提问用词与资料用词不一致时补召回 */
const SYNONYM_GROUPS: string[][] = [
  ["房早", "房性期前收缩", "房性早搏", "心房期外刺激", "premature atrial"],
  ["室早", "室性期前收缩", "室性早搏", "pvc", "vpd"],
  ["旁路", "旁道", "accessory pathway"],
  ["拖带", "entrainment"],
  ["房速", "房性心动过速", "atrial tachycardia"],
  ["房扑", "心房扑动", "atrial flutter"],
  ["房颤", "心房颤动", "atrial fibrillation"],
  ["希氏束", "his"],
  ["房室结折返", "avnrt"],
  ["房室折返", "avrt"],
  ["pjrt", "持续性交界区", "持续性交界性"],
  ["递减传导", "decremental"],
  ["隐匿性旁路", "concealed"],
];

export function buildRetrievalCorpus(
  nodes: SvtNode[],
  examples: SvtExample[],
  kb: KbSection[] = []
): RetrievalDoc[] {
  const docs: RetrievalDoc[] = [];
  for (const n of nodes) {
    const parts: string[] = [n.title, "判据：", ...n.criteria];
    if (n.howto && n.howto.length > 0) parts.push("怎么做：", ...n.howto);
    if (n.pitfalls && n.pitfalls.length > 0) parts.push("易错陷阱：", ...n.pitfalls.map((p) => p.text));
    if (n.differentials && n.differentials.length > 0)
      parts.push("鉴别诊断：", ...n.differentials.map((d) => `vs ${d.dx}：${d.how}`));
    parts.push("优势：", ...n.advantages);
    parts.push("局限：", ...n.limitations);
    if (n.refs && n.refs.length > 0)
      parts.push("依据：", ...n.refs.map((r) => `${r.citation} —— ${r.note}`));
    docs.push({
      id: `node:${n.id}`,
      kind: "node",
      refId: n.id,
      title: n.title,
      source: `节点 ${n.id}`,
      text: parts.join("\n"),
    });
  }
  for (const e of examples) {
    const parts: string[] = [
      e.title_zh,
      `要点：${e.takeaway}`,
      `问题：${e.question}`,
      ...(e.explanation || []),
      ...(e.figures || []).flatMap((f) => [
        `${f.label}：${f.caption_zh || ""}`,
        ...(f.note_zh || []),
        ...(f.quiz ? [`随图题：${f.quiz.question} ${f.quiz.options.join(" / ")} 答案：${f.quiz.options[f.quiz.answerIndex]} ${f.quiz.takeaway}`] : []),
      ]),
      `文献出处：${e.source.citation}`,
    ];
    docs.push({
      id: `example:${e.id}`,
      kind: "example",
      refId: e.id,
      title: e.title_zh,
      source: e.source.citation,
      text: parts.join("\n"),
    });
  }
  for (const k of kb) {
    docs.push({
      id: `kb:${k.id}`,
      kind: "kb",
      refId: k.id,
      title: `${k.section}（${k.source}）`,
      source: `${k.source} · ${k.section}`,
      text: `${k.section}\n${k.text}`,
    });
  }
  return docs;
}

function pushCjkTokens(run: string, out: string[]): void {
  if (run.length === 1) {
    if (!CJK_STOPWORDS.has(run)) out.push(run);
    return;
  }
  for (let i = 0; i + 1 < run.length; i++) {
    const bg = run.slice(i, i + 2);
    if (!CJK_STOPWORDS.has(bg)) out.push(bg);
  }
}

export function tokenize(text: string): string[] {
  const out: string[] = [];
  if (!text) return out;
  const norm = text.toLowerCase().replace(/[Δδ]/g, "d");
  // ASCII/数字词（含 V-A-V、PPI-TCL、2:1 这类连字符/冒号复合词）
  const asciiMatches = norm.match(ASCII_RE) || [];
  for (const raw of asciiMatches) {
    const compact = raw.replace(/[-–_/:]/g, "");
    if (compact.length >= 2 && !EN_STOPWORDS.has(compact)) out.push(compact);
    if (compact !== raw) {
      for (const part of raw.split(/[-–_/:]/)) {
        if (part.length >= 2 && !EN_STOPWORDS.has(part)) out.push(part);
      }
    }
  }
  // 中文按二元词切分
  const cjkMatches = norm.match(CJK_RE) || [];
  for (const run of cjkMatches) {
    pushCjkTokens(run, out);
  }
  return out;
}

function expandQuery(queryLower: string): string {
  const extra: string[] = [];
  for (const group of SYNONYM_GROUPS) {
    if (group.some((term) => queryLower.includes(term))) extra.push(...group);
  }
  return extra.length > 0 ? `${queryLower} ${extra.join(" ")}` : queryLower;
}

export type SearchOptions = {
  topK?: number;
  /** 需要排除的 doc.id（如当前节点/当前例子本身） */
  excludeIds?: string[];
  kinds?: RetrievalDoc["kind"][];
};

export type SvtRetriever = {
  docs: RetrievalDoc[];
  search(query: string, opts?: SearchOptions): RetrievalHit[];
};

const BM25_K1 = 1.2;
const BM25_B = 0.75;

export function createRetriever(docs: RetrievalDoc[]): SvtRetriever {
  const tfs: Map<string, number>[] = [];
  const lens: number[] = [];
  const df = new Map<string, number>();
  for (const doc of docs) {
    const toks = tokenize(doc.text);
    const tf = new Map<string, number>();
    for (const t of toks) tf.set(t, (tf.get(t) || 0) + 1);
    tfs.push(tf);
    lens.push(toks.length);
    for (const t of Array.from(tf.keys())) df.set(t, (df.get(t) || 0) + 1);
  }
  const nDocs = docs.length;
  const avgdl = lens.reduce((a, b) => a + b, 0) / Math.max(1, nDocs);

  return {
    docs,
    search(query: string, opts: SearchOptions = {}) {
      const topK = opts.topK ?? 6;
      const exclude = new Set(opts.excludeIds || []);
      const kinds = opts.kinds ? new Set(opts.kinds) : null;
      const qTokens = Array.from(new Set(tokenize(expandQuery((query || "").toLowerCase()))));
      if (qTokens.length === 0 || nDocs === 0) return [];

      const hits: RetrievalHit[] = [];
      docs.forEach((doc, i) => {
        if (exclude.has(doc.id)) return;
        if (kinds && !kinds.has(doc.kind)) return;
        const tf = tfs[i];
        const dl = lens[i];
        let score = 0;
        for (const t of qTokens) {
          const f = tf.get(t);
          if (!f) continue;
          const dfi = df.get(t) || 0;
          const idf = Math.log(1 + (nDocs - dfi + 0.5) / (dfi + 0.5));
          score += idf * ((f * (BM25_K1 + 1)) / (f + BM25_K1 * (1 - BM25_B + (BM25_B * dl) / Math.max(1, avgdl))));
        }
        if (score > 0) hits.push({ doc, score });
      });
      hits.sort((a, b) => b.score - a.score || a.doc.id.localeCompare(b.doc.id));
      return hits.slice(0, topK);
    },
  };
}

/** 摘要截断：尽量在句读处断开，避免把一条资料整段塞进上下文 */
export function truncateSnippet(text: string, maxChars = 600): string {
  const clean = text.replace(/\s*\n\s*/g, " ").trim();
  if (clean.length <= maxChars) return clean;
  const cut = clean.slice(0, maxChars);
  const lastStop = Math.max(cut.lastIndexOf("。"), cut.lastIndexOf(". "), cut.lastIndexOf("；"), cut.lastIndexOf(";"));
  if (lastStop >= maxChars * 0.6) return cut.slice(0, lastStop + 1);
  return cut + "…";
}
