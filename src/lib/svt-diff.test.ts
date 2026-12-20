import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  validateNodes,
  validateExamples,
  examplesByNode,
  filterExamples,
  emptyProgress,
  recordAnswer,
  parseProgress,
  initialPracticeQueue,
  exampleQuestions,
  allQuestions,
  type SvtNode,
  type SvtExample,
} from "./svt-diff";

const node: SvtNode = {
  id: "lab.vop",
  layer: "lab",
  title: "心室超速起搏",
  parents: ["lab.entry"],
  criteria: ["判据"],
  pitfalls: [{ text: "陷阱" }],
  differentials: [{ dx: "易混", how: "区分" }],
  advantages: ["优势"],
  limitations: ["局限"],
  refs: [{ citation: "Josephson 7th ed., Ch.7", note: "依据" }],
};
const root: SvtNode = { ...node, id: "gate.qrs-width", layer: "gate", parents: [], title: "宽还是窄" };
const entry: SvtNode = { ...node, id: "lab.entry", parents: ["gate.qrs-width"], title: "进入导管室" };
const ex: SvtExample = {
  id: "e001",
  kind: "mechanism",
  title_zh: "示例",
  source: { citation: "Author A. Journal. 2025;1:1-2.", files: ["a.pdf"] },
  tags: { nodes: ["lab.vop"], traps: ["false-negative"] },
  figures: [
    {
      key: "fig1",
      label: "Figure 1",
      src: "/svt-diff/e001/fig1.webp",
      caption_zh: "示意图注",
      note_zh: ["解读要点"],
      quiz: {
        question: "图题？",
        options: ["甲", "乙", "丙", "丁"],
        answerIndex: 1,
        explanation: ["图题解析"],
        takeaway: "图题要点",
      },
    },
  ],
  stem: "题干",
  question: "问题？",
  options: ["A", "B", "C", "D"],
  answerIndex: 2,
  explanation: ["解析1"],
  takeaway: "要点",
  reviewed: false,
};

describe("svt-diff validation", () => {
  it("accepts a valid node set and example", () => {
    assert.deepEqual(validateNodes([root, entry, node]), []);
    assert.deepEqual(validateExamples([ex], [root, entry, node]), []);
  });
  it("rejects options not 4 unique non-empty strings, or answerIndex out of range", () => {
    assert.ok(validateExamples([{ ...ex, options: ["A", "B", "C"] }], [root, entry, node]).length > 0);
    assert.ok(validateExamples([{ ...ex, options: ["A", "A", "C", "D"] }], [root, entry, node]).length > 0);
    assert.ok(validateExamples([{ ...ex, options: ["A", "B", "C", ""] }], [root, entry, node]).length > 0);
    assert.ok(validateExamples([{ ...ex, answerIndex: 4 }], [root, entry, node]).length > 0);
  });
  it("rejects duplicate ids, unknown node tags, bad figure src; allows empty figures", () => {
    assert.ok(validateExamples([ex, ex], [root, entry, node]).length > 0);
    assert.ok(validateExamples([{ ...ex, tags: { nodes: ["nope"], traps: [] } }], [root, entry, node]).length > 0);
    assert.ok(validateExamples([{ ...ex, figures: [{ ...ex.figures[0], src: "/img/x.png" }] }], [root, entry, node]).length > 0);
    assert.deepEqual(validateExamples([{ ...ex, figures: [] }], [root, entry, node]), []);
    assert.deepEqual(validateExamples([{ ...ex, kind: "background", figures: [] }], [root, entry, node]), []);
  });
  it("validates per-figure caption/notes/quiz and rejects malformed figures", () => {
    const fig = ex.figures[0];
    const ok2 = { ...ex, figures: [{ ...fig, images: [{ src: "/svt-diff/e001/fig1.webp", w: 100, h: 80 }, { src: "/svt-diff/e001/fig1-2.webp" }] }] };
    assert.deepEqual(validateExamples([ok2], [root, entry, node]), []);
    assert.ok(validateExamples([{ ...ex, figures: [{ ...fig, quiz: undefined }] }], [root, entry, node]).length > 0);
    assert.ok(validateExamples([{ ...ex, figures: [{ ...fig, caption_zh: "" }] }], [root, entry, node]).length > 0);
    assert.ok(validateExamples([{ ...ex, figures: [{ ...fig, note_zh: [] }] }], [root, entry, node]).length > 0);
    assert.ok(validateExamples([{ ...ex, figures: [{ ...fig, quiz: { ...fig.quiz!, options: ["A", "A", "B", "C"] } }] }], [root, entry, node]).length > 0);
    const dup = { ...ex, figures: [fig, { ...fig }] };
    assert.ok(validateExamples([dup], [root, entry, node]).length > 0);
    assert.ok(validateExamples([{ ...ex, figures: [{ ...fig, key: "bad-key" }] }], [root, entry, node]).length > 0);
  });
  it("rejects nodes with unknown parent, duplicate id, or no root", () => {
    assert.ok(validateNodes([{ ...node, parents: ["ghost"] }]).length > 0);
    assert.ok(validateNodes([root, root]).length > 0);
  });
  it("accepts optional howto steps and rejects malformed howto", () => {
    assert.deepEqual(validateNodes([{ ...root, howto: ["步骤一", "步骤二"] }]), []);
    assert.ok(validateNodes([{ ...root, howto: ["ok", ""] }]).length > 0);
    assert.ok(validateNodes([{ ...root, howto: "not-array" as unknown as string[] }]).length > 0);
  });
  it("validates pitfalls, differentials and structured refs", () => {
    const ok = validateNodes([root, entry, node]);
    assert.deepEqual(ok, []);
    assert.ok(validateNodes([{ ...node, pitfalls: [] }]).length > 0);
    assert.ok(validateNodes([{ ...node, pitfalls: [{ text: "" }] }]).length > 0);
    assert.ok(validateNodes([{ ...node, differentials: [{ dx: "x", how: "" }] }]).length > 0);
    assert.ok(validateNodes([{ ...node, refs: [{ citation: "c", note: "" }] }]).length > 0);
    assert.ok(validateNodes([{ ...node, refs: ["old string ref" as unknown as SvtNode["refs"][number]] }]).length > 0);
  });
  it("checks pitfall/ref exampleId exists and ref citation matches the example source when examples are given", () => {
    const n = {
      ...node,
      pitfalls: [{ text: "陷阱", exampleIds: ["e001"] }],
      refs: [{ citation: ex.source.citation, note: "依据", exampleId: "e001" }],
    };
    assert.deepEqual(validateNodes([root, entry, n], [ex]), []);
    assert.ok(validateNodes([root, entry, { ...n, pitfalls: [{ text: "陷阱", exampleIds: ["e999"] }] }], [ex]).length > 0);
    assert.ok(validateNodes([root, entry, { ...n, refs: [{ citation: "wrong", note: "依据", exampleId: "e001" }] }], [ex]).length > 0);
    assert.ok(validateNodes([root, entry, { ...n, refs: [{ citation: "c", note: "n", exampleId: "bad" }] }], [ex]).length > 0);
  });
});

describe("svt-diff helpers", () => {
  it("examplesByNode filters by tag", () => {
    assert.equal(examplesByNode([ex], "lab.vop").length, 1);
    assert.equal(examplesByNode([ex], "lab.entry").length, 0);
  });
  it("filterExamples matches title/stem/takeaway text and nodeId", () => {
    assert.equal(filterExamples([ex], { query: "示例" }).length, 1);
    assert.equal(filterExamples([ex], { query: "no-such" }).length, 0);
    assert.equal(filterExamples([ex], { nodeId: "lab.vop" }).length, 1);
    assert.equal(filterExamples([ex], { nodeId: "lab.entry" }).length, 0);
  });
  it("recordAnswer is immutable and maintains wrong list", () => {
    const p0 = emptyProgress();
    const p1 = recordAnswer(p0, "e001", 0, 2);
    assert.equal(p0.answered.e001, undefined);
    assert.equal(p1.answered.e001.correct, false);
    assert.deepEqual(p1.wrong, ["e001"]);
    const p2 = recordAnswer(p1, "e001", 2, 2);
    assert.equal(p2.answered.e001.correct, true);
    assert.deepEqual(p2.wrong, []);
  });
  it("parseProgress tolerates missing/corrupt/old data", () => {
    assert.deepEqual(parseProgress(null), emptyProgress());
    assert.deepEqual(parseProgress("{not json"), emptyProgress());
    assert.deepEqual(parseProgress(JSON.stringify({ answered: {} })), emptyProgress());
    const ok = parseProgress(JSON.stringify({ version: 1, answered: { e001: { chosen: 1, correct: true } }, wrong: [] }));
    assert.equal(ok.answered.e001.chosen, 1);
  });
  it("initialPracticeQueue deep-links all questions of an example, else null", () => {
    assert.deepEqual(initialPracticeQueue([ex], "e001"), ["e001#fig1", "e001"]);
    assert.equal(initialPracticeQueue([ex], "e999"), null);
    assert.equal(initialPracticeQueue([ex], null), null);
    assert.equal(initialPracticeQueue([ex], undefined), null);
  });
  it("exampleQuestions builds figure questions then the summary question; allQuestions skips background", () => {
    const qs = exampleQuestions(ex);
    assert.deepEqual(qs.map((q) => q.id), ["e001#fig1", "e001"]);
    assert.equal(qs[0].kind, "figure");
    assert.equal(qs[0].prompt, "图题？");
    assert.equal(qs[0].answerIndex, 1);
    assert.equal(qs[1].kind, "summary");
    assert.equal(qs[1].prompt, "问题？");
    const bg: SvtExample = { ...ex, id: "e002", kind: "background", figures: [] };
    assert.equal(allQuestions([ex, bg]).length, 2);
    assert.equal(allQuestions([ex, bg], true).length, 3);
  });
  it("parseProgress accepts v2 keyed by question ids", () => {
    const v2 = parseProgress(
      JSON.stringify({
        version: 2,
        answered: { "e001#fig1": { chosen: 1, correct: true }, e001: { chosen: 0, correct: false } },
        wrong: ["e001"],
      })
    );
    assert.equal(v2.answered["e001#fig1"].correct, true);
    assert.deepEqual(v2.wrong, ["e001"]);
  });
});
