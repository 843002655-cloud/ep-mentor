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
  type SvtNode,
  type SvtExample,
} from "./svt-diff";

const node: SvtNode = {
  id: "lab.vop",
  layer: "lab",
  title: "心室超速起搏",
  parents: ["lab.entry"],
  criteria: ["判据"],
  advantages: ["优势"],
  limitations: ["局限"],
  refs: ["Josephson 7th ed., Ch.7"],
};
const root: SvtNode = { ...node, id: "gate.qrs-width", layer: "gate", parents: [], title: "宽还是窄" };
const entry: SvtNode = { ...node, id: "lab.entry", parents: ["gate.qrs-width"], title: "进入导管室" };
const ex: SvtExample = {
  id: "e001",
  kind: "mechanism",
  title_zh: "示例",
  source: { citation: "Author A. Journal. 2025;1:1-2.", files: ["a.pdf"] },
  tags: { nodes: ["lab.vop"], traps: ["false-negative"] },
  figures: [{ src: "/svt-diff/e001/fig1.webp", label: "Figure 1" }],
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
  it("rejects duplicate ids, unknown node tags, bad figure src, missing figure for non-background", () => {
    assert.ok(validateExamples([ex, ex], [root, entry, node]).length > 0);
    assert.ok(validateExamples([{ ...ex, tags: { nodes: ["nope"], traps: [] } }], [root, entry, node]).length > 0);
    assert.ok(validateExamples([{ ...ex, figures: [{ src: "/img/x.png", label: "F1" }] }], [root, entry, node]).length > 0);
    assert.ok(validateExamples([{ ...ex, figures: [] }], [root, entry, node]).length > 0);
    assert.deepEqual(validateExamples([{ ...ex, kind: "background", figures: [] }], [root, entry, node]), []);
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
  it("initialPracticeQueue deep-links a single example, else null", () => {
    assert.deepEqual(initialPracticeQueue([ex], "e001"), ["e001"]);
    assert.equal(initialPracticeQueue([ex], "e999"), null);
    assert.equal(initialPracticeQueue([ex], null), null);
    assert.equal(initialPracticeQueue([ex], undefined), null);
  });
});
