import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { validateNodes, validateExamples, type SvtNode, type SvtExample } from "./svt-diff";
import nodesJson from "../data/svt-diff/nodes.json";
import examplesJson from "../data/svt-diff/examples.json";
import fs from "node:fs";
import path from "node:path";

const nodes = nodesJson as unknown as SvtNode[];
const examples = examplesJson as unknown as SvtExample[];

const NODE_IDS = [
  "gate.qrs-width",
  "gate.wide",
  "ecg.narrow-irregular",
  "ecg.narrow-regular",
  "ecg.p-wave",
  "ecg.short-rp",
  "ecg.long-rp",
  "ecg.av-dissociation",
  "ecg.p-morphology",
  "lab.entry",
  "lab.baseline",
  "lab.his-refractory-pvc",
  "lab.vop",
  "lab.vop-vav",
  "lab.vop-vaav",
  "lab.para-hisian",
  "lab.atrial-extrastimulus",
  "lab.entrainment",
  "dx.avnrt",
  "dx.avrt",
  "dx.at",
];

describe("svt-diff data", () => {
  it("nodes.json passes validation and has the 21 expected ids in order", () => {
    assert.deepEqual(validateNodes(nodes, examples), []);
    assert.deepEqual(nodes.map((n) => n.id), NODE_IDS);
  });
  it("every node has pitfalls, differentials and refs with notes; no leftover P0 placeholders", () => {
    for (const n of nodes) {
      assert.ok(n.pitfalls.length >= 3, `${n.id} needs >=3 pitfalls`);
      assert.ok(n.differentials.length >= 2, `${n.id} needs >=2 differentials`);
      assert.ok(n.refs.length >= 3, `${n.id} needs >=3 refs`);
      const blob = JSON.stringify(n);
      assert.ok(!/P0|暂不展开|简版/.test(blob), `${n.id} still contains placeholder text`);
    }
  });
  it("examples.json passes validation", () => {
    assert.deepEqual(validateExamples(examples, nodes), []);
  });
  it("has sequential example ids e001..e224", () => {
    assert.equal(examples.length, 224);
    const expected = Array.from({ length: 224 }, (_, i) => `e${String(i + 1).padStart(3, "0")}`);
    assert.deepEqual(
      examples.map((e) => e.id),
      expected
    );
  });
  it("every figure file exists under public/", () => {
    for (const e of examples) {
      for (const f of e.figures) {
        assert.ok(fs.existsSync(path.join(process.cwd(), "public", f.src)), `missing ${f.src}`);
        for (const im of f.images || []) {
          assert.ok(fs.existsSync(path.join(process.cwd(), "public", im.src)), `missing ${im.src}`);
        }
      }
    }
  });
  it("multi-figure coverage: most examples carry >=2 figures and every figure has caption, notes and a quiz", () => {
    const withFigs = examples.filter((e) => e.figures.length > 0);
    const totalFigs = examples.reduce((a, e) => a + e.figures.length, 0);
    assert.ok(withFigs.length >= 200, `only ${withFigs.length} examples with figures`);
    assert.ok(totalFigs >= 800, `only ${totalFigs} figures total`);
    const multi = examples.filter((e) => e.figures.length >= 2).length;
    assert.ok(multi >= 150, `only ${multi} examples with >=2 figures`);
    for (const e of examples) {
      for (const f of e.figures) {
        assert.ok(f.caption_zh && f.caption_zh.length > 0, `${e.id}/${f.key} caption`);
        assert.ok(f.note_zh && f.note_zh.length > 0, `${e.id}/${f.key} notes`);
        assert.ok(f.quiz && f.quiz.options.length === 4, `${e.id}/${f.key} quiz`);
        assert.ok(f.images && f.images.length >= 1, `${e.id}/${f.key} images`);
      }
    }
  });
});
