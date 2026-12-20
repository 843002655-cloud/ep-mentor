/**
 * 室上速鉴别页的 AI 问答：请求校验、上下文拼接（只按 id 从静态数据取）、每日配额、统一执行函数。
 * 纯逻辑，无外部依赖，方便单测；DeepSeek 调用在 app/api/svt-diff/ask/route.ts。
 */
import type { SvtExample, SvtNode } from "./svt-diff";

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
    "题干：" + e.stem,
    "问题：" + e.question,
    "选项：\n" + opts,
    "正确答案：" + "ABCD"[e.answerIndex] + ". " + e.options[e.answerIndex],
    "解析：\n" + e.explanation.map((s) => `- ${s}`).join("\n"),
    "一句话要点：" + e.takeaway,
  ].join("\n");
}

export function buildAskMessages(req: AskRequest, ctx: AskContext): AskRoleMessage[] {
  const hasContext = Boolean(ctx.node || ctx.example);
  const parts = [hasContext ? `${SYSTEM_PROMPT_BASE}${MATERIAL_RULE}` : SYSTEM_PROMPT_BASE];
  if (ctx.node) parts.push(describeNode(ctx.node));
  if (ctx.example) parts.push(describeExample(ctx.example));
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
  deps: { ask: (messages: AskRoleMessage[]) => Promise<string> }
): Promise<
  { status: 200; answer: string } | { status: 400 | 503; error: string }
> {
  const v = validateAskRequest(req);
  if (!v.ok) return { status: 400, error: v.error };
  const r = resolveAskContext(v.value, nodes, examples);
  if (!r.ok) return { status: 400, error: r.error };
  const messages = buildAskMessages(v.value, r.ctx);
  try {
    const answer = (await deps.ask(messages)).trim();
    if (!answer) return { status: 503, error: "AI 暂不可用，请稍后再试" };
    return { status: 200, answer };
  } catch {
    return { status: 503, error: "AI 暂不可用，请稍后再试" };
  }
}
