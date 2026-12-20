import { NextRequest, NextResponse } from "next/server";
import type { ChatCompletionMessageParam } from "openai/resources";
import nodesJson from "@/data/svt-diff/nodes.json";
import examplesJson from "@/data/svt-diff/examples.json";
import kbJson from "@/data/svt-diff/kb.json";
import type { SvtNode, SvtExample } from "@/lib/svt-diff";
import type { KbSection } from "@/lib/svt-diff-retrieval";
import { validateAskRequest, createDailyQuota, runAsk, ASK_DAILY_LIMIT } from "@/lib/svt-diff-ask";
import { checkRateLimit } from "@/lib/rate-limit";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const nodes = nodesJson as unknown as SvtNode[];
const examples = examplesJson as unknown as SvtExample[];
const kb = kbJson as unknown as KbSection[];
const quota = createDailyQuota(ASK_DAILY_LIMIT);

function getIp(request: NextRequest): string {
  const xff = request.headers.get("x-forwarded-for");
  const first = xff ? xff.split(",")[0].trim() : "";
  return first || request.headers.get("x-real-ip") || "unknown";
}

export async function POST(request: NextRequest) {
  const ip = getIp(request);
  if (!checkRateLimit(`svtdiff:${ip}`).allowed) {
    return NextResponse.json({ error: "请求太频繁，请稍后再试" }, { status: 429 });
  }

  const body = await request.json().catch(() => null);
  const v = validateAskRequest(body);
  if (!v.ok) {
    return NextResponse.json({ error: v.error }, { status: 400 });
  }

  const q = quota.consume(ip);
  if (!q.allowed) {
    return NextResponse.json({ error: "今日 AI 次数已用完，明天再来" }, { status: 429 });
  }

  if (!process.env.DEEPSEEK_API_KEY) {
    return NextResponse.json({ error: "AI 暂不可用，请稍后再试" }, { status: 503 });
  }

  const result = await runAsk(v.value, nodes, examples, {
    ask: async (messages) => {
      const { deepseek, DEEPSEEK_MODEL } = await import("@/lib/deepseek");
      const r = await deepseek.chat.completions.create({
        model: DEEPSEEK_MODEL,
        messages: messages as ChatCompletionMessageParam[],
        max_tokens: 700,
        temperature: 0.3,
      });
      return r.choices[0]?.message?.content || "";
    },
    kb,
  });

  if (result.status === 200) {
    return NextResponse.json({ answer: result.answer });
  }
  return NextResponse.json({ error: result.error }, { status: result.status });
}
