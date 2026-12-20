#!/usr/bin/env node
/**
 * 把本地 Josephson 电生理知识库（skill markdown：chapters + cheatsheet + patterns + glossary）
 * 转成可部署进仓库的 `src/data/svt-diff/kb.json`，供网站服务端关键词检索使用。
 *
 * 用法：node scripts/svt-diff/build_kb.mjs [知识库目录]
 * 默认目录：C:/Users/ziyou/.agents/skills/josephson-clinical-ep
 */
import fs from "node:fs";
import path from "node:path";

const DEFAULT_SRC = "C:/Users/ziyou/.agents/skills/josephson-clinical-ep";
const srcDir = process.argv[2] || DEFAULT_SRC;
const outFile = path.resolve(process.cwd(), "src/data/svt-diff/kb.json");

const FILES = [
  "chapters/ch01-general-principles-techniques.md",
  "chapters/ch02-sinus-node-function.md",
  "chapters/ch03-atrioventricular-conduction.md",
  "chapters/ch04-intraventricular-conduction-disturbances.md",
  "chapters/ch05-miscellaneous-av-conduction-phenomena.md",
  "chapters/ch06-ectopic-rhythms-premature-depolarizations.md",
  "chapters/ch07-supraventricular-tachycardias.md",
  "chapters/ch08-preexcitation-syndromes.md",
  "chapters/ch09-atrial-flutter-fibrillation.md",
  "chapters/ch10-recurrent-ventricular-tachycardia.md",
  "chapters/ch11-catheter-surgical-ablation.md",
  "cheatsheet.md",
  "patterns.md",
  "glossary.md",
];

function splitSections(md) {
  const lines = md.replace(/\r\n/g, "\n").split("\n");
  let title = "";
  let fileId = "";
  const sections = [];
  let cur = null;
  for (const line of lines) {
    if (/^# /.test(line) && !title) {
      title = line.slice(2).trim();
      continue;
    }
    const m = /^## (.+)$/.exec(line);
    if (m) {
      if (cur) sections.push(cur);
      cur = { heading: m[1].trim(), lines: [] };
    } else if (cur) {
      cur.lines.push(line);
    }
  }
  if (cur) sections.push(cur);
  return { title, fileId, sections };
}

const kb = [];
for (const rel of FILES) {
  const full = path.join(srcDir, rel);
  if (!fs.existsSync(full)) {
    console.error(`skip (missing): ${rel}`);
    continue;
  }
  const md = fs.readFileSync(full, "utf8");
  const base = path.basename(rel, ".md");
  const idBase = base === "cheatsheet" ? "cheatsheet" : base === "patterns" ? "patterns" : base === "glossary" ? "glossary" : base.split("-")[0];
  const { title, sections } = splitSections(md);
  const source = `Josephson 7th ed. — ${title || base}`;
  const list = sections.length > 0 ? sections : [{ heading: title || base, lines: [] }];
  list.forEach((s, i) => {
    const text = s.lines.join("\n").trim();
    if (!text) return;
    kb.push({
      id: `${idBase}-s${i + 1}`,
      source,
      section: s.heading,
      text,
    });
  });
}

fs.writeFileSync(outFile, JSON.stringify(kb, null, 1) + "\n", "utf8");
console.log(`wrote ${kb.length} sections to ${outFile}`);
