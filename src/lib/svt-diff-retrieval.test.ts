import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  buildRetrievalCorpus,
  createRetriever,
  tokenize,
  truncateSnippet,
  type KbSection,
} from "./svt-diff-retrieval";
import type { SvtExample, SvtNode } from "./svt-diff";
import nodesJson from "../data/svt-diff/nodes.json";
import examplesJson from "../data/svt-diff/examples.json";
import kbJson from "../data/svt-diff/kb.json";

const nodes = nodesJson as unknown as SvtNode[];
const examples = examplesJson as unknown as SvtExample[];
const kb = kbJson as unknown as KbSection[];

describe("svt-diff retrieval tokenizer", () => {
  it("splits CJK into bigrams and keeps ASCII/hyphenated terms", () => {
    const toks = tokenize("V-A-A-V 反应：PPI-TCL 125 ms，His 旁起搏");
    assert.ok(toks.includes("vaav"));
    assert.ok(toks.includes("ppitcl"));
    assert.ok(toks.includes("ppi"));
    assert.ok(toks.includes("tcl"));
    assert.ok(toks.includes("125"));
    assert.ok(toks.includes("his"));
    assert.ok(toks.includes("旁起"));
    assert.ok(toks.includes("起搏"));
  });
  it("drops common stopwords and normalizes delta sign", () => {
    const toks = tokenize("什么 怎么 ΔHA");
    assert.ok(!toks.includes("什么"));
    assert.ok(!toks.includes("怎么"));
    assert.ok(toks.includes("dha"));
  });
  it("truncateSnippet clips long text and keeps short text intact", () => {
    assert.equal(truncateSnippet("短文本。", 50), "短文本。");
    const long = "第一句话内容。" + "后续内容".repeat(200);
    const cut = truncateSnippet(long, 100);
    assert.ok(cut.length <= 101);
    assert.ok(cut.endsWith("。") || cut.endsWith("…"));
  });
});

describe("svt-diff retrieval corpus + search (real data)", () => {
  const docs = buildRetrievalCorpus(nodes, examples, kb);
  const retriever = createRetriever(docs);

  it("corpus has 21 node docs, 224 example docs and Josephson kb sections", () => {
    assert.equal(docs.filter((d) => d.kind === "node").length, 21);
    assert.equal(docs.filter((d) => d.kind === "example").length, 224);
    assert.ok(docs.filter((d) => d.kind === "kb").length >= 100);
  });
  it("example docs carry their source citation", () => {
    const e017 = docs.find((d) => d.id === "example:e017");
    assert.ok(e017);
    assert.ok(e017.text.includes("Am J Cardiol. 1996;77(12):1129-1132"));
  });
  it("finds His para-Hisian content for a Chinese question", () => {
    const hits = retriever.search("His 旁起搏 QRS 不变窄 但 SA 缩短 是什么机制", { topK: 5 });
    const ids = hits.map((h) => h.doc.id);
    assert.ok(ids.includes("node:lab.para-hisian") || ids.includes("example:e001"), ids.join(","));
  });
  it("finds long-RP PPI-TCL 125 ms evidence", () => {
    const hits = retriever.search("长 RP 心动过速 拖带 PPI-TCL 125 ms 鉴别", { topK: 8 });
    const ids = hits.map((h) => h.doc.id);
    assert.ok(ids.includes("example:e071") || ids.includes("example:e060") || ids.includes("node:lab.entrainment"), ids.join(","));
  });
  it("finds Josephson kb sections for an English term", () => {
    const hits = retriever.search("para-Hisian pacing capture", { topK: 8 });
    assert.ok(hits.some((h) => h.doc.kind === "kb"), hits.map((h) => h.doc.id).join(","));
  });
  it("respects excludeIds and kinds filters", () => {
    const q = "V-A-V 反应 AVNRT 还是 AVRT";
    const all = retriever.search(q, { topK: 5 });
    assert.ok(all.length > 0);
    const withoutSelf = retriever.search(q, { topK: 5, excludeIds: [all[0].doc.id] });
    assert.ok(withoutSelf.every((h) => h.doc.id !== all[0].doc.id));
    const onlyKb = retriever.search(q, { topK: 5, kinds: ["kb"] });
    assert.ok(onlyKb.every((h) => h.doc.kind === "kb"));
  });
  it("returns [] for empty or stopword-only queries", () => {
    assert.deepEqual(retriever.search(""), []);
    assert.deepEqual(retriever.search("什么是这个"), []);
  });
});
