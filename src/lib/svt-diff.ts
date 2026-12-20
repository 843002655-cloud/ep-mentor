/**
 * 室上速鉴别互动训练页 — 数据类型、校验与纯函数。
 * 数据：src/data/svt-diff/nodes.json + examples.json（静态、构建时导入）。
 */

export type SvtLayer = "gate" | "ecg" | "lab" | "dx";

export type SvtNode = {
  id: string;
  layer: SvtLayer;
  title: string;
  parents: string[];
  criteria: string[];
  howto?: string[];
  advantages: string[];
  limitations: string[];
  refs: string[];
};

export type SvtExampleKind = "mechanism" | "case" | "review_point" | "background";

export type SvtExample = {
  id: string;
  kind: SvtExampleKind;
  title_zh: string;
  source: { citation: string; doi?: string; files: string[] };
  tags: { nodes: string[]; traps: string[] };
  figures: { src: string; label: string; caption_zh?: string }[];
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

export function validateNodes(nodes: SvtNode[]): string[] {
  const errors: string[] = [];
  if (!Array.isArray(nodes)) return ["nodes must be an array"];
  const ids = new Set<string>();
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
    if (!isNonEmptyStringArray(n.advantages)) errors.push(`${tag}: advantages required`);
    if (!isNonEmptyStringArray(n.limitations)) errors.push(`${tag}: limitations required`);
    if (!isNonEmptyStringArray(n.refs)) errors.push(`${tag}: refs required`);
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
      if (!isBg && e.figures.length === 0) errors.push(`${tag}: at least one figure required`);
      e.figures.forEach((f, k) => {
        if (!f || typeof f !== "object" || !isNonEmptyString(f.src) || !f.src.startsWith("/svt-diff/")) {
          errors.push(`${tag}: figure[${k}] src must start with /svt-diff/`);
        }
        if (!f || !isNonEmptyString(f.label)) errors.push(`${tag}: figure[${k}] label required`);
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

export function initialPracticeQueue(
  examples: SvtExample[],
  initialExampleId?: string | null
): string[] | null {
  if (!initialExampleId) return null;
  return examples.some((e) => e.id === initialExampleId) ? [initialExampleId] : null;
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
      d.version !== 1 ||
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
