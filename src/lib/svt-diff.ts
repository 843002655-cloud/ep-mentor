/**
 * 室上速鉴别互动训练页 — 数据类型、校验与纯函数。
 * 数据：src/data/svt-diff/nodes.json + examples.json（静态、构建时导入）。
 */

export type SvtLayer = "gate" | "ecg" | "lab" | "dx";

export type SvtNodePitfall = {
  text: string;
  /** 可选的关联例子 id（e001–e999），页面上可直接打开 */
  exampleIds?: string[];
};

export type SvtNodeDifferential = {
  /** 易混诊断/情况 */
  dx: string;
  /** 区分要点 */
  how: string;
};

export type SvtNodeRef = {
  /** 完整出处（若 exampleId 存在，须与例子 source.citation 一致） */
  citation: string;
  /** 这条依据支持/说明了什么 */
  note: string;
  /** 该文献若已在例子库中，可直达例子 */
  exampleId?: string;
};

export type SvtNode = {
  id: string;
  layer: SvtLayer;
  title: string;
  parents: string[];
  criteria: string[];
  howto?: string[];
  pitfalls: SvtNodePitfall[];
  differentials: SvtNodeDifferential[];
  advantages: string[];
  limitations: string[];
  refs: SvtNodeRef[];
};

export type SvtExampleKind = "mechanism" | "case" | "review_point" | "background";

export type SvtFigureQuiz = {
  question: string;
  options: string[];
  answerIndex: number;
  explanation: string[];
  takeaway: string;
};

export type SvtFigureImage = { src: string; w?: number; h?: number };

/** 例子里的一张原文图：展示 + 中文图注/解读 + 随图一题 */
export type SvtFigure = {
  key: string; // "fig1"… 同一例子内唯一
  label: string; // "Figure 1" / "Figure S2" / "未标注图"
  src: string; // 第一张图的 webp 路径（列表缩略图/兼容用）
  images?: SvtFigureImage[]; // 多面板时列出全部图；缺省即 [src]
  caption_zh?: string;
  note_zh?: string[];
  caption_orig?: string;
  quiz?: SvtFigureQuiz;
};

export type SvtExample = {
  id: string;
  kind: SvtExampleKind;
  title_zh: string;
  source: { citation: string; doi?: string; files: string[] };
  tags: { nodes: string[]; traps: string[] };
  figures: SvtFigure[];
  stem: string;
  question: string;
  options: string[];
  answerIndex: number;
  explanation: string[];
  takeaway: string;
  reviewed: boolean;
};

export type QuizProgress = {
  answered: Record<string, { chosen: number; correct: boolean }>;
  wrong: string[];
};

const NODE_ID_RE = /^[a-z0-9]+(\.[a-z0-9-]+)*$/;
const EXAMPLE_ID_RE = /^e\d{3}$/;
const LAYERS: SvtLayer[] = ["gate", "ecg", "lab", "dx"];
const KINDS: SvtExampleKind[] = ["mechanism", "case", "review_point", "background"];

function isNonEmptyString(v: unknown): v is string {
  return typeof v === "string" && v.trim().length > 0;
}

function isNonEmptyStringArray(v: unknown): v is string[] {
  return Array.isArray(v) && v.length > 0 && v.every(isNonEmptyString);
}

export function validateNodes(nodes: SvtNode[], examples?: SvtExample[]): string[] {
  const errors: string[] = [];
  if (!Array.isArray(nodes)) return ["nodes must be an array"];
  const ids = new Set<string>();
  const exampleById = new Map<string, SvtExample>(
    Array.isArray(examples) ? examples.map((e) => [e.id, e]) : []
  );
  const checkExampleRef = (tag: string, exampleId: unknown, citation?: string) => {
    if (!isNonEmptyString(exampleId) || !EXAMPLE_ID_RE.test(exampleId)) {
      errors.push(`${tag}: invalid exampleId`);
      return;
    }
    if (!examples) return;
    const ex = exampleById.get(exampleId);
    if (!ex) {
      errors.push(`${tag}: unknown exampleId ${exampleId}`);
      return;
    }
    if (citation !== undefined && citation !== ex.source.citation) {
      errors.push(`${tag}: citation does not match ${exampleId} source.citation`);
    }
  };
  nodes.forEach((n, i) => {
    const tag = `node[${i}] ${n && typeof n === "object" ? n.id ?? "?" : "?"}`;
    if (!n || typeof n !== "object") {
      errors.push(`${tag}: not an object`);
      return;
    }
    if (!isNonEmptyString(n.id) || !NODE_ID_RE.test(n.id)) {
      errors.push(`${tag}: invalid id`);
    } else if (ids.has(n.id)) {
      errors.push(`${tag}: duplicate id`);
    } else {
      ids.add(n.id);
    }
    if (!LAYERS.includes(n.layer)) errors.push(`${tag}: invalid layer`);
    if (!isNonEmptyString(n.title)) errors.push(`${tag}: title required`);
    if (!Array.isArray(n.parents) || !n.parents.every((p) => typeof p === "string")) {
      errors.push(`${tag}: parents must be string[]`);
    }
    if (!isNonEmptyStringArray(n.criteria)) errors.push(`${tag}: criteria required`);
    if (n.howto !== undefined && !isNonEmptyStringArray(n.howto)) errors.push(`${tag}: howto must be non-empty string[]`);
    if (!Array.isArray(n.pitfalls) || n.pitfalls.length === 0) {
      errors.push(`${tag}: pitfalls required`);
    } else {
      n.pitfalls.forEach((p, k) => {
        const ptag = `${tag} pitfalls[${k}]`;
        if (!p || typeof p !== "object" || !isNonEmptyString(p.text)) {
          errors.push(`${ptag}: text required`);
        }
        if (p && p.exampleIds !== undefined) {
          if (!Array.isArray(p.exampleIds)) errors.push(`${ptag}: exampleIds must be array`);
          else p.exampleIds.forEach((eid) => checkExampleRef(ptag, eid));
        }
      });
    }
    if (!Array.isArray(n.differentials) || n.differentials.length === 0) {
      errors.push(`${tag}: differentials required`);
    } else {
      n.differentials.forEach((d, k) => {
        if (!d || typeof d !== "object" || !isNonEmptyString(d.dx) || !isNonEmptyString(d.how)) {
          errors.push(`${tag} differentials[${k}]: dx and how required`);
        }
      });
    }
    if (!isNonEmptyStringArray(n.advantages)) errors.push(`${tag}: advantages required`);
    if (!isNonEmptyStringArray(n.limitations)) errors.push(`${tag}: limitations required`);
    if (!Array.isArray(n.refs) || n.refs.length === 0) {
      errors.push(`${tag}: refs required`);
    } else {
      n.refs.forEach((r, k) => {
        const rtag = `${tag} refs[${k}]`;
        if (!r || typeof r !== "object" || !isNonEmptyString(r.citation) || !isNonEmptyString(r.note)) {
          errors.push(`${rtag}: citation and note required`);
          return;
        }
        if (r.exampleId !== undefined) checkExampleRef(rtag, r.exampleId, r.citation);
      });
    }
  });
  for (const n of nodes) {
    if (n && Array.isArray(n.parents)) {
      for (const p of n.parents) {
        if (!ids.has(p)) errors.push(`node ${n.id}: unknown parent ${p}`);
      }
    }
  }
  const hasRoot = nodes.some(
    (n) => n && n.layer === "gate" && Array.isArray(n.parents) && n.parents.length === 0
  );
  if (!hasRoot) errors.push("at least one root gate node (layer=gate, parents=[]) is required");
  return errors;
}

export function validateExamples(examples: SvtExample[], nodes: SvtNode[]): string[] {
  const errors: string[] = [];
  if (!Array.isArray(examples)) return ["examples must be an array"];
  const nodeIds = new Set(Array.isArray(nodes) ? nodes.map((n) => n?.id) : []);
  const ids = new Set<string>();
  examples.forEach((e, i) => {
    const tag = `example[${i}] ${e && typeof e === "object" ? e.id ?? "?" : "?"}`;
    if (!e || typeof e !== "object") {
      errors.push(`${tag}: not an object`);
      return;
    }
    if (!isNonEmptyString(e.id) || !EXAMPLE_ID_RE.test(e.id)) {
      errors.push(`${tag}: invalid id`);
    } else if (ids.has(e.id)) {
      errors.push(`${tag}: duplicate id`);
    } else {
      ids.add(e.id);
    }
    if (!KINDS.includes(e.kind)) errors.push(`${tag}: invalid kind`);
    if (!isNonEmptyString(e.title_zh)) errors.push(`${tag}: title_zh required`);
    if (!e.source || typeof e.source !== "object" || !isNonEmptyString(e.source.citation)) {
      errors.push(`${tag}: source.citation required`);
    }
    if (!e.source || !isNonEmptyStringArray(e.source.files)) {
      errors.push(`${tag}: source.files required`);
    }
    if (typeof e.reviewed !== "boolean") errors.push(`${tag}: reviewed must be boolean`);

    const isBg = e.kind === "background";
    if (!e.tags || !Array.isArray(e.tags.nodes) || !Array.isArray(e.tags.traps)) {
      errors.push(`${tag}: tags.nodes/tags.traps must be arrays`);
    } else {
      if (!isBg && e.tags.nodes.length === 0) errors.push(`${tag}: tags.nodes required`);
      for (const nid of e.tags.nodes) {
        if (!nodeIds.has(nid)) errors.push(`${tag}: unknown node tag ${nid}`);
      }
    }

    if (!Array.isArray(e.figures)) {
      errors.push(`${tag}: figures must be an array`);
    } else {
      // 允许 figures 为空（少数文献没有图 / background 例子），但非空时每张图都要完整
      const figKeys = new Set<string>();
      e.figures.forEach((f, k) => {
        const ftag = `${tag}: figure[${k}]`;
        if (!f || typeof f !== "object") {
          errors.push(`${ftag} not an object`);
          return;
        }
        if (!isNonEmptyString(f.key) || !/^fig\d+$/.test(f.key)) errors.push(`${ftag} invalid key`);
        else if (figKeys.has(f.key)) errors.push(`${ftag} duplicate key ${f.key}`);
        else figKeys.add(f.key);
        if (!isNonEmptyString(f.src) || !f.src.startsWith("/svt-diff/")) errors.push(`${ftag} src must start with /svt-diff/`);
        if (!isNonEmptyString(f.label)) errors.push(`${ftag} label required`);
        if (f.images !== undefined) {
          if (!Array.isArray(f.images) || f.images.length === 0) errors.push(`${ftag} images must be non-empty array`);
          else
            f.images.forEach((im, j) => {
              if (!im || !isNonEmptyString(im.src) || !im.src.startsWith("/svt-diff/")) {
                errors.push(`${ftag} images[${j}] src must start with /svt-diff/`);
              }
            });
        }
        if (!isNonEmptyString(f.caption_zh)) errors.push(`${ftag} caption_zh required`);
        if (!isNonEmptyStringArray(f.note_zh)) errors.push(`${ftag} note_zh required`);
        const q = f.quiz;
        if (!q || typeof q !== "object") {
          errors.push(`${ftag} quiz required`);
        } else {
          if (!isNonEmptyString(q.question)) errors.push(`${ftag} quiz.question required`);
          if (!Array.isArray(q.options) || q.options.length !== 4) {
            errors.push(`${ftag} quiz.options must have exactly 4 items`);
          } else {
            const trimmed = q.options.map((o) => (typeof o === "string" ? o.trim() : ""));
            if (trimmed.some((o) => o.length === 0)) errors.push(`${ftag} quiz.options must be non-empty`);
            if (new Set(trimmed).size !== trimmed.length) errors.push(`${ftag} quiz.options must be distinct`);
          }
          if (!Number.isInteger(q.answerIndex) || q.answerIndex < 0 || q.answerIndex > 3) {
            errors.push(`${ftag} quiz.answerIndex must be integer 0-3`);
          }
          if (!isNonEmptyStringArray(q.explanation)) errors.push(`${ftag} quiz.explanation required`);
          if (!isNonEmptyString(q.takeaway)) errors.push(`${ftag} quiz.takeaway required`);
        }
      });
    }

    if (!isNonEmptyString(e.stem)) errors.push(`${tag}: stem required`);
    if (!isNonEmptyString(e.question)) errors.push(`${tag}: question required`);
    if (!Array.isArray(e.options) || e.options.length !== 4) {
      errors.push(`${tag}: options must have exactly 4 items`);
    } else {
      const trimmed = e.options.map((o) => (typeof o === "string" ? o.trim() : ""));
      if (trimmed.some((o) => o.length === 0)) errors.push(`${tag}: options must be non-empty`);
      if (new Set(trimmed).size !== trimmed.length) errors.push(`${tag}: options must be distinct`);
    }
    if (!Number.isInteger(e.answerIndex) || e.answerIndex < 0 || e.answerIndex > 3) {
      errors.push(`${tag}: answerIndex must be integer 0-3`);
    }
    if (!isNonEmptyStringArray(e.explanation)) errors.push(`${tag}: explanation required`);
    if (!isNonEmptyString(e.takeaway)) errors.push(`${tag}: takeaway required`);
  });
  return errors;
}

export function examplesByNode(examples: SvtExample[], nodeId: string): SvtExample[] {
  return examples.filter((e) => e.tags?.nodes?.includes(nodeId));
}

export function filterExamples(
  examples: SvtExample[],
  f: { query?: string; nodeId?: string | null; kind?: SvtExampleKind | null }
): SvtExample[] {
  const q = (f.query || "").trim().toLowerCase();
  return examples.filter((e) => {
    if (f.nodeId && !e.tags.nodes.includes(f.nodeId)) return false;
    if (f.kind && e.kind !== f.kind) return false;
    if (q) {
      const hay = `${e.title_zh}\n${e.stem}\n${e.takeaway}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });
}

export type SvtQuestionKind = "figure" | "summary";

/** 练习题：每个例子 = 若干「随图题」+ 1 道「综合题」 */
export type SvtQuestion = {
  id: string; // 图题 "e001#fig2"；综合题 "e001"
  exampleId: string;
  kind: SvtQuestionKind;
  figureKey?: string;
  figureLabel?: string;
  prompt: string;
  options: string[];
  answerIndex: number;
  explanation: string[];
  takeaway: string;
};

export function figureQuestionId(exampleId: string, figureKey: string): string {
  return `${exampleId}#${figureKey}`;
}

export function exampleQuestions(e: SvtExample): SvtQuestion[] {
  const out: SvtQuestion[] = [];
  for (const f of e.figures || []) {
    if (!f.quiz) continue;
    out.push({
      id: figureQuestionId(e.id, f.key),
      exampleId: e.id,
      kind: "figure",
      figureKey: f.key,
      figureLabel: f.label,
      prompt: f.quiz.question,
      options: f.quiz.options,
      answerIndex: f.quiz.answerIndex,
      explanation: f.quiz.explanation,
      takeaway: f.quiz.takeaway,
    });
  }
  out.push({
    id: e.id,
    exampleId: e.id,
    kind: "summary",
    prompt: e.question,
    options: e.options,
    answerIndex: e.answerIndex,
    explanation: e.explanation,
    takeaway: e.takeaway,
  });
  return out;
}

/** 练习题库：默认跳过 background 例子；顺序为例子顺序（每例：先各图题、后综合题） */
export function allQuestions(examples: SvtExample[], includeBackground = false): SvtQuestion[] {
  return examples.filter((e) => includeBackground || e.kind !== "background").flatMap(exampleQuestions);
}

export function initialPracticeQueue(
  examples: SvtExample[],
  initialExampleId?: string | null
): string[] | null {
  if (!initialExampleId) return null;
  const ex = examples.find((e) => e.id === initialExampleId);
  if (!ex) return null;
  return exampleQuestions(ex).map((q) => q.id);
}

export function emptyProgress(): QuizProgress {
  return { answered: {}, wrong: [] };
}

export function recordAnswer(
  p: QuizProgress,
  exampleId: string,
  chosen: number,
  answerIndex: number
): QuizProgress {
  const correct = chosen === answerIndex;
  const answered = { ...p.answered, [exampleId]: { chosen, correct } };
  const wrongSet = new Set(p.wrong);
  if (correct) wrongSet.delete(exampleId);
  else wrongSet.add(exampleId);
  return { answered, wrong: Array.from(wrongSet) };
}

export function parseProgress(raw: string | null): QuizProgress {
  if (!raw) return emptyProgress();
  try {
    const d = JSON.parse(raw);
    if (
      !d ||
      typeof d !== "object" ||
      (d.version !== 1 && d.version !== 2) ||
      typeof d.answered !== "object" ||
      d.answered === null ||
      Array.isArray(d.answered) ||
      !Array.isArray(d.wrong)
    ) {
      return emptyProgress();
    }
    const answered: QuizProgress["answered"] = {};
    for (const [k, v] of Object.entries(d.answered)) {
      if (
        v &&
        typeof v === "object" &&
        typeof (v as { chosen?: unknown }).chosen === "number" &&
        typeof (v as { correct?: unknown }).correct === "boolean"
      ) {
        answered[k] = {
          chosen: (v as { chosen: number }).chosen,
          correct: (v as { correct: boolean }).correct,
        };
      }
    }
    const wrong = d.wrong.filter((x: unknown): x is string => typeof x === "string");
    return { answered, wrong };
  } catch {
    return emptyProgress();
  }
}
