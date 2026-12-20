/**
 * 室上速鉴别页的 AI 问答：请求校验、上下文拼接（只按 id 从静态数据取）、每日配额、统一执行函数。
 * 纯逻辑，无外部依赖，方便单测；DeepSeek 调用在 app/api/svt-diff/ask/route.ts。
 */
import type { SvtExample, SvtNode } from "./svt-diff";
import {
  buildRetrievalCorpus,
  createRetriever,
  truncateSnippet,
  type KbSection,
  type RetrievalHit,
  type SvtRetriever,
} from "./svt-diff-retrieval";

export type AskScope = "node" | "example" | "free";
export type AskMessage = { role: "user" | "assistant"; content: string };
export type AskRequest = {
  scope: AskScope;
  nodeId?: string;
  exampleId?: string;
  question: string;
  history?: AskMessage[];
};
export type AskContext = { node?: SvtNode; example?: SvtExample };
export type AskRoleMessage = { role: "system" | "user" | "assistant"; content: string };

export const ASK_DAILY_LIMIT = 20;
export const ASK_MAX_QUESTION = 500;
export const ASK_MAX_HISTORY = 6;
const MAX_HISTORY_CONTENT = 1000;
const SCOPES: AskScope[] = ["node", "example", "free"];

const SYSTEM_PROMPT_BASE =
  "你是心脏电生理教学助手，用简体中文回答，结论先行、分点、尽量不超过 300 字（用户要求展开除外）。" +
  "不编造数字或文献；不评价具体真实患者的诊疗决策。";
const MATERIAL_RULE = "基于下面给出的材料推理，材料没写到的就说材料未提及。";
const RETRIEVAL_RULE =
  "下面还有从本站资料库（例子库、决策节点、Josephson 电生理教材知识库）按问题关键词检索到的相关条目，" +
  "请优先据此回答；引用时注明条目给出的例子编号或教材章节出处。" +
  "检索条目没有覆盖的内容，可补充你的一般知识，但要说明不是来自本站资料；不要编造文献。";
const RETRIEVAL_TOP_K = 6;
const RETRIEVAL_SNIPPET_CHARS = 600;

const retrieverCache = new WeakMap<
  SvtNode[],
  { examples: SvtExample[]; kb: KbSection[]; retriever: SvtRetriever }
>();

function readString(v: unknown): string {
  return typeof v === "string" ? v : "";
}

export function validateAskRequest(
  input: unknown
): { ok: true; value: AskRequest } | { ok: false; error: string } {
  if (!input || typeof input !== "object") return { ok: false, error: "请求格式错误" };
  const o = input as Record<string, unknown>;
  const scope = o.scope;
  if (typeof scope !== "string" || !SCOPES.includes(scope as AskScope)) {
    return { ok: false, error: "不支持的提问范围" };
  }
  const question = readString(o.question).trim();
  if (question.length === 0) return { ok: false, error: "问题不能为空" };
  if (question.length > ASK_MAX_QUESTION) {
    return { ok: false, error: `问题请控制在 ${ASK_MAX_QUESTION} 字以内` };
  }
  const value: AskRequest = { scope: scope as AskScope, question };
  if (scope === "node") {
    const nodeId = readString(o.nodeId).trim();
    if (!nodeId) return { ok: false, error: "缺少节点 id" };
    value.nodeId = nodeId;
  }
  if (scope === "example") {
    const exampleId = readString(o.exampleId).trim();
    if (!exampleId) return { ok: false, error: "缺少例子 id" };
    value.exampleId = exampleId;
  }
  if (Array.isArray(o.history)) {
    const hist: AskMessage[] = [];
    for (const raw of o.history) {
      if (!raw || typeof raw !== "object") continue;
      const m = raw as Record<string, unknown>;
      if ((m.role === "user" || m.role === "assistant") && typeof m.content === "string") {
        hist.push({ role: m.role, content: m.content.slice(0, MAX_HISTORY_CONTENT) });
      }
    }
    const tail = hist.slice(-ASK_MAX_HISTORY);
    if (tail.length > 0) value.history = tail;
  }
  return { ok: true, value };
}

export function resolveAskContext(
  req: AskRequest,
  nodes: SvtNode[],
  examples: SvtExample[]
): { ok: true; ctx: AskContext } | { ok: false; error: string } {
  if (req.scope === "free") return { ok: true, ctx: {} };
  if (req.scope === "node") {
    const node = nodes.find((n) => n.id === req.nodeId);
    if (!node) return { ok: false, error: "未知的节点或例子" };
    return { ok: true, ctx: { node } };
  }
  const example = examples.find((e) => e.id === req.exampleId);
  if (!example) return { ok: false, error: "未知的节点或例子" };
  return { ok: true, ctx: { example } };
}

function describeNode(n: SvtNode): string {
  const bullets = (arr: string[]) => arr.map((s) => `- ${s}`).join("\n");
  return [
    "【当前节点】" + n.title,
    "判据：\n" + bullets(n.criteria),
    ...(n.howto && n.howto.length > 0 ? ["怎么做：\n" + bullets(n.howto)] : []),
    "易错陷阱：\n" + n.pitfalls.map((p) => `- ${p.text}`).join("\n"),
    "鉴别诊断：\n" + n.differentials.map((d) => `- 易混：${d.dx}；区分要点：${d.how}`).join("\n"),
    "优势：\n" + bullets(n.advantages),
    "局限：\n" + bullets(n.limitations),
    "依据：\n" + n.refs.map((r) => `- ${r.citation} —— ${r.note}`).join("\n"),
  ].join("\n");
}

function describeExample(e: SvtExample): string {
  const opts = e.options.map((o, i) => `${"ABCD"[i]}. ${o}`).join("\n");
  return [
    "【当前例子上文】" + e.title_zh,
    "文献出处：" + e.source.citation + (e.source.doi ? `（doi:${e.source.doi}）` : ""),
    "题干：" + e.stem,
    "问题：" + e.question,
    "选项：\n" + opts,
    "正确答案：" + "ABCD"[e.answerIndex] + ". " + e.options[e.answerIndex],
    "解析：\n" + e.explanation.map((s) => `- ${s}`).join("\n"),
    "一句话要点：" + e.takeaway,
    ...(e.figures && e.figures.length > 0
      ? [
          "文献图片：",
          ...e.figures.map((f) => {
            const lines = [`- ${f.label}｜中文图注：${f.caption_zh || ""}`];
            if (f.note_zh && f.note_zh.length > 0) lines.push(`  解读：${f.note_zh.join("；")}`);
            if (f.quiz) {
              lines.push(
                `  随图题：${f.quiz.question}｜答案：${"ABCD"[f.quiz.answerIndex]}. ${f.quiz.options[f.quiz.answerIndex]}｜要点：${f.quiz.takeaway}`
              );
            }
            return lines.join("\n");
          }),
        ]
      : []),
  ].join("\n");
}

export function getSvtRetriever(
  nodes: SvtNode[],
  examples: SvtExample[],
  kb: KbSection[] = []
): SvtRetriever {
  const cached = retrieverCache.get(nodes);
  if (cached && cached.examples === examples && cached.kb === kb) return cached.retriever;
  const retriever = createRetriever(buildRetrievalCorpus(nodes, examples, kb));
  retrieverCache.set(nodes, { examples, kb, retriever });
  return retriever;
}

function buildRetrievalQuery(req: AskRequest, ctx: AskContext): string {
  if (ctx.node) return `${ctx.node.title} ${req.question}`;
  if (ctx.example) return `${ctx.example.title_zh} ${req.question}`;
  const lastUser = [...(req.history || [])].reverse().find((h) => h.role === "user");
  return lastUser ? `${lastUser.content} ${req.question}` : req.question;
}

/** 按问题检索站内资料（节点/例子/Josephson 知识库），排除当前对象本身 */
export function retrieveForAsk(
  req: AskRequest,
  ctx: AskContext,
  nodes: SvtNode[],
  examples: SvtExample[],
  kb: KbSection[] = []
): RetrievalHit[] {
  const excludeIds: string[] = [];
  if (ctx.node) excludeIds.push(`node:${ctx.node.id}`);
  if (ctx.example) excludeIds.push(`example:${ctx.example.id}`);
  try {
    return getSvtRetriever(nodes, examples, kb).search(buildRetrievalQuery(req, ctx), {
      topK: RETRIEVAL_TOP_K,
      excludeIds,
    });
  } catch {
    return [];
  }
}

export function formatRetrievedHits(hits: RetrievalHit[], maxChars = RETRIEVAL_SNIPPET_CHARS): string {
  const lines = hits.map(({ doc }) => {
    let header: string;
    if (doc.kind === "example") header = `[例子 ${doc.refId}｜${doc.title}｜出处：${doc.source}]`;
    else if (doc.kind === "node") header = `[节点 ${doc.refId}｜${doc.title}]`;
    else header = `[Josephson 7e 知识库｜${doc.source}]`;
    return `${header}\n${truncateSnippet(doc.text, maxChars)}`;
  });
  return "【站内资料检索结果（按相关度排序）】\n" + lines.join("\n\n");
}

export function buildAskMessages(
  req: AskRequest,
  ctx: AskContext,
  hits: RetrievalHit[] = []
): AskRoleMessage[] {
  const hasContext = Boolean(ctx.node || ctx.example);
  const parts = [hasContext ? `${SYSTEM_PROMPT_BASE}${MATERIAL_RULE}` : SYSTEM_PROMPT_BASE];
  if (hits.length > 0) parts.push(RETRIEVAL_RULE);
  if (ctx.node) parts.push(describeNode(ctx.node));
  if (ctx.example) parts.push(describeExample(ctx.example));
  if (hits.length > 0) parts.push(formatRetrievedHits(hits));
  const messages: AskRoleMessage[] = [{ role: "system", content: parts.join("\n\n") }];
  for (const h of req.history || []) messages.push({ role: h.role, content: h.content });
  messages.push({ role: "user", content: req.question });
  return messages;
}

export function createDailyQuota(
  limit: number,
  now: () => number = Date.now
): { consume(ip: string): { allowed: boolean; remaining: number } } {
  const log = new Map<string, { date: string; count: number }>();
  return {
    consume(ip: string) {
      const date = new Date(now()).toISOString().slice(0, 10);
      const entry = log.get(ip);
      const count = entry && entry.date === date ? entry.count : 0;
      if (count >= limit) return { allowed: false, remaining: 0 };
      const next = count + 1;
      log.set(ip, { date, count: next });
      return { allowed: true, remaining: limit - next };
    },
  };
}

export async function runAsk(
  req: unknown,
  nodes: SvtNode[],
  examples: SvtExample[],
  deps: { ask: (messages: AskRoleMessage[]) => Promise<string>; kb?: KbSection[] }
): Promise<
  { status: 200; answer: string } | { status: 400 | 503; error: string }
> {
  const v = validateAskRequest(req);
  if (!v.ok) return { status: 400, error: v.error };
  const r = resolveAskContext(v.value, nodes, examples);
  if (!r.ok) return { status: 400, error: r.error };
  const hits = retrieveForAsk(v.value, r.ctx, nodes, examples, deps.kb || []);
  const messages = buildAskMessages(v.value, r.ctx, hits);
  try {
    const answer = (await deps.ask(messages)).trim();
    if (!answer) return { status: 503, error: "AI 暂不可用，请稍后再试" };
    return { status: 200, answer };
  } catch {
    return { status: 503, error: "AI 暂不可用，请稍后再试" };
  }
}
