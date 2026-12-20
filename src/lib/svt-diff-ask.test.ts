import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  validateAskRequest,
  resolveAskContext,
  buildAskMessages,
  createDailyQuota,
  runAsk,
  retrieveForAsk,
} from "./svt-diff-ask";
import type { SvtExample, SvtNode } from "./svt-diff";

const node: SvtNode = {
  id: "lab.vop",
  layer: "lab",
  title: "心室超速起搏",
  parents: ["lab.entry"],
  criteria: ["V-A-V 提示 AVNRT/AVRT"],
  pitfalls: [{ text: "别把 pseudo V-A-A-V 当真" }],
  differentials: [{ dx: "房速", how: "V-A-A-V" }],
  advantages: ["a"],
  limitations: ["l"],
  refs: [{ citation: "Josephson 7th ed., Ch.7", note: "定义出处" }],
};
const ex: SvtExample = {
  id: "e001",
  kind: "mechanism",
  title_zh: "His 旁起搏的假性旁路反应",
  source: { citation: "Author A. J Test Electrophysiol. 2025;1:1-2.", files: ["a.pdf"] },
  tags: { nodes: ["lab.vop"], traps: [] },
  figures: [
    {
      key: "fig1",
      label: "F1",
      src: "/svt-diff/e001/fig1.webp",
      caption_zh: "示例图注",
      note_zh: ["示例解读"],
      quiz: {
        question: "图题？",
        options: ["A", "B", "C", "D"],
        answerIndex: 0,
        explanation: ["图题解析"],
        takeaway: "图题要点",
      },
    },
  ],
  stem: "题干内容 His 旁起搏 QRS 不变窄但 SA 缩短",
  question: "机制？",
  options: ["A", "B", "C", "D"],
  answerIndex: 1,
  explanation: ["解析内容 假性旁路反应"],
  takeaway: "要点",
  reviewed: false,
};

describe("svt-diff ask", () => {
  it("validates request shape and length limits", () => {
    assert.equal(validateAskRequest({ scope: "free", question: "你好" }).ok, true);
    assert.equal(validateAskRequest({ scope: "bogus", question: "x" }).ok, false);
    assert.equal(validateAskRequest({ scope: "free", question: "" }).ok, false);
    assert.equal(validateAskRequest({ scope: "free", question: "x".repeat(501) }).ok, false);
    assert.equal(validateAskRequest(null).ok, false);
  });
  it("resolves context by id and rejects unknown ids", () => {
    const r1 = resolveAskContext({ scope: "node", nodeId: "lab.vop", question: "q" }, [node], [ex]);
    assert.equal(r1.ok, true);
    assert.equal(resolveAskContext({ scope: "node", nodeId: "ghost", question: "q" }, [node], [ex]).ok, false);
    assert.equal(resolveAskContext({ scope: "example", exampleId: "e999", question: "q" }, [node], [ex]).ok, false);
    assert.equal(resolveAskContext({ scope: "example", exampleId: "e001", question: "q" }, [node], [ex]).ok, true);
  });
  it("builds messages containing node/example context and history", () => {
    const req = {
      scope: "example" as const,
      exampleId: "e001",
      question: "为什么不是旁路？",
      history: [{ role: "user" as const, content: "上一个问题" }],
    };
    const ctx = resolveAskContext(req, [node], [ex]);
    assert.equal(ctx.ok, true);
    const msgs = buildAskMessages(req, ctx.ok ? ctx.ctx : {});
    assert.equal(msgs[0].role, "system");
    assert.ok(msgs[0].content.includes("题干内容"));
    assert.ok(msgs.some((m) => m.role === "user" && m.content.includes("为什么不是旁路")));
    assert.ok(msgs.some((m) => m.content === "上一个问题"));
  });
  it("includes pitfalls, differentials and refs notes in node context", () => {
    const ctx = resolveAskContext({ scope: "node", nodeId: "lab.vop", question: "q" }, [node], [ex]);
    assert.equal(ctx.ok, true);
    const msgs = buildAskMessages({ scope: "node", nodeId: "lab.vop", question: "q" }, ctx.ok ? ctx.ctx : {});
    const sys = msgs[0].content;
    assert.ok(sys.includes("易错陷阱"));
    assert.ok(sys.includes("别把 pseudo V-A-A-V 当真"));
    assert.ok(sys.includes("鉴别诊断"));
    assert.ok(sys.includes("房速"));
    assert.ok(sys.includes("定义出处"));
  });
  it("example context includes the example's source citation", () => {
    const req = { scope: "example" as const, exampleId: "e001", question: "机制？" };
    const ctx = resolveAskContext(req, [node], [ex]);
    assert.equal(ctx.ok, true);
    const msgs = buildAskMessages(req, ctx.ok ? ctx.ctx : {});
    assert.ok(msgs[0].content.includes("文献出处：Author A. J Test Electrophysiol. 2025;1:1-2."));
  });
  it("free-scope system prompt does not assume attached material", () => {
    const msgs = buildAskMessages({ scope: "free", question: "q" }, {});
    assert.ok(!msgs[0].content.includes("材料未提及"));
    assert.ok(!msgs[0].content.includes("下面给出的材料"));
  });
  it("retrieves related site material for free-scope questions and injects it into the system context", async () => {
    assert.equal(retrieveForAsk({ scope: "free", question: "q" }, {}, [node], [ex]).length, 0);
    let captured: { role: string; content: string }[] = [];
    const r = await runAsk(
      { scope: "free", question: "His 旁起搏 QRS 不变窄 SA 缩短 假性旁路反应 机制" },
      [node],
      [ex],
      {
        ask: async (messages) => {
          captured = messages;
          return "答案";
        },
      }
    );
    assert.equal(r.status, 200);
    const sys = captured[0].content;
    assert.ok(sys.includes("站内资料检索结果"));
    assert.ok(sys.includes("例子 e001"));
    assert.ok(sys.includes("Author A. J Test Electrophysiol."));
    assert.ok(sys.includes("优先据此回答"));
  });
  it("does not include the current node itself among retrieval hits", () => {
    const hits = retrieveForAsk({ scope: "node", nodeId: "lab.vop", question: "V-A-V 反应" }, { node }, [node], [ex]);
    assert.ok(hits.every((h) => h.doc.id !== "node:lab.vop"));
  });
  it("daily quota accumulates per ip and resets next day", () => {
    let t = Date.UTC(2026, 11, 20, 1, 0, 0);
    const q = createDailyQuota(2, () => t);
    assert.deepEqual(q.consume("1.1.1.1"), { allowed: true, remaining: 1 });
    assert.deepEqual(q.consume("1.1.1.1"), { allowed: true, remaining: 0 });
    assert.deepEqual(q.consume("1.1.1.1"), { allowed: false, remaining: 0 });
    assert.equal(q.consume("2.2.2.2").allowed, true);
    t += 24 * 3600 * 1000;
    assert.equal(q.consume("1.1.1.1").allowed, true);
  });
  it("runAsk returns 400 on bad input/unknown id, 200 on success, 503 on upstream error or empty", async () => {
    const ask = async () => "答案文本";
    assert.equal((await runAsk({ scope: "node", nodeId: "ghost", question: "q" }, [node], [ex], { ask })).status, 400);
    const ok = await runAsk({ scope: "free", question: "q" }, [node], [ex], { ask });
    assert.deepEqual(ok, { status: 200, answer: "答案文本" });
    const bad = await runAsk({ scope: "free", question: "q" }, [node], [ex], { ask: async () => { throw new Error("boom"); } });
    assert.equal(bad.status, 503);
    const empty = await runAsk({ scope: "free", question: "q" }, [node], [ex], { ask: async () => "   " });
    assert.equal(empty.status, 503);
  });
});
