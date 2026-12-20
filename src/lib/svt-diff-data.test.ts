import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { validateNodes, validateExamples } from "./svt-diff";
import nodes from "../data/svt-diff/nodes.json";
import examples from "../data/svt-diff/examples.json";
import fs from "node:fs";
import path from "node:path";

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
    assert.deepEqual(validateNodes(nodes as any), []);
    assert.deepEqual((nodes as any).map((n: any) => n.id), NODE_IDS);
  });
  it("examples.json passes validation", () => {
    assert.deepEqual(validateExamples(examples as any, nodes as any), []);
  });
  it("has exactly 10 examples e001..e010", () => {
    assert.deepEqual(
      (examples as any).map((e: any) => e.id),
      ["e001", "e002", "e003", "e004", "e005", "e006", "e007", "e008", "e009", "e010"]
    );
  });
  it("every figure file exists under public/", () => {
    for (const e of examples as any[]) {
      for (const f of e.figures) {
        assert.ok(fs.existsSync(path.join(process.cwd(), "public", f.src)), `missing ${f.src}`);
      }
    }
  });
});
