"use client";

import { examplesByNode, type SvtExample, type SvtNode } from "@/lib/svt-diff";

export type FlowMapProps = {
  nodes: SvtNode[];
  examples: SvtExample[];
  currentId: string;
  onNavigate: (nodeId: string) => void;
  onOpenExamples: (nodeId: string) => void;
  onOpenExample: (exampleId: string) => void;
  onAskAI: (nodeId: string) => void;
};

const LAYER_LABEL: Record<SvtNode["layer"], string> = {
  gate: "前门",
  ecg: "体表 ECG",
  lab: "导管室",
  dx: "诊断",
};

function Section({ title, items, icon }: { title: string; items: string[]; icon: string }) {
  return (
    <div>
      <h3 className="text-sm font-semibold text-[#1A2332] dark:text-slate-100 mb-2">
        {icon} {title}
      </h3>
      <ul className="space-y-1.5">
        {items.map((t, i) => (
          <li key={i} className="text-sm text-[#3D5166] dark:text-slate-300 leading-relaxed flex gap-2">
            <span className="text-[#8FA0B4] dark:text-slate-500 shrink-0">·</span>
            <span>{t}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

export default function FlowMap({ nodes, examples, currentId, onNavigate, onOpenExamples, onOpenExample, onAskAI }: FlowMapProps) {
  const current = nodes.find((n) => n.id === currentId) || nodes[0];
  if (!current) return null;

  // 面包屑：沿 parents[0] 回溯到根
  const chain: SvtNode[] = [];
  const seen = new Set<string>();
  let cur: SvtNode | undefined = current;
  while (cur && !seen.has(cur.id)) {
    seen.add(cur.id);
    chain.unshift(cur);
    const parentId: string | undefined = cur.parents[0];
    cur = parentId ? nodes.find((n) => n.id === parentId) : undefined;
  }

  const children = nodes.filter((n) => n.parents.includes(current.id));
  const exs = examplesByNode(examples, current.id);

  return (
    <div className="space-y-4">
      {/* 面包屑 */}
      <div className="flex flex-wrap items-center gap-1.5 text-xs">
        {chain.map((n, i) => (
          <span key={n.id} className="flex items-center gap-1.5">
            {i > 0 && <span className="text-[#8FA0B4] dark:text-slate-500">›</span>}
            <button
              onClick={() => onNavigate(n.id)}
              className={`px-2 py-1 rounded-md transition-colors ${
                n.id === current.id
                  ? "bg-[#1B4F8A] text-white"
                  : "bg-white dark:bg-slate-800 border border-[#C5D3E0] dark:border-slate-600 text-[#3D5166] dark:text-slate-300 hover:border-[#1B4F8A] dark:hover:border-blue-400"
              }`}
            >
              {n.title}
            </button>
          </span>
        ))}
      </div>

      {/* 当前节点 */}
      <div className="card">
        <div className="flex flex-wrap items-center gap-2 mb-3">
          <span className="text-xs px-2 py-0.5 rounded-full bg-[#EBF2FA] dark:bg-slate-700 text-[#1B4F8A] dark:text-blue-400">
            {LAYER_LABEL[current.layer]}
          </span>
          <h2 className="text-lg sm:text-xl font-bold text-[#1A2332] dark:text-slate-100 font-serif">{current.title}</h2>
        </div>

        {current.howto && current.howto.length > 0 && (
          <div className="mb-5 rounded-xl bg-[#F4F8FC] dark:bg-slate-800 border border-[#D6E4F0] dark:border-slate-700 p-4">
            <h3 className="text-sm font-semibold text-[#1B4F8A] dark:text-blue-300 mb-2">🛠 怎么做（操作步骤）</h3>
            <ol className="space-y-1.5">
              {current.howto.map((t, i) => (
                <li key={i} className="text-sm text-[#1A2332] dark:text-slate-200 leading-relaxed flex gap-2">
                  <span className="shrink-0 font-semibold text-[#1B4F8A] dark:text-blue-300">{i + 1}.</span>
                  <span>{t}</span>
                </li>
              ))}
            </ol>
          </div>
        )}

        <div className="grid md:grid-cols-2 gap-5">
          <Section title={current.howto && current.howto.length > 0 ? "判读标准 / 要点" : "判据 / 操作"} items={current.criteria} icon="🧭" />
          <div className="space-y-5">
            <Section title="优势" items={current.advantages} icon="✅" />
            <Section title="局限 / 失败条件" items={current.limitations} icon="⚠️" />
          </div>
        </div>

        <div className="mt-5 pt-4 border-t border-[#E8ECF0] dark:border-slate-700">
          <h3 className="text-sm font-semibold text-[#1A2332] dark:text-slate-100 mb-2">📚 依据</h3>
          <ul className="space-y-1">
            {current.refs.map((r, i) => (
              <li key={i} className="text-xs text-[#6B7F96] dark:text-slate-400">{r}</li>
            ))}
          </ul>
        </div>

        <div className="mt-4 flex flex-wrap gap-2">
          <button
            onClick={() => onAskAI(current.id)}
            className="text-sm px-3 py-1.5 rounded-lg border border-[#1B4F8A] text-[#1B4F8A] dark:border-blue-400 dark:text-blue-400 hover:bg-[#EBF2FA] dark:hover:bg-slate-700 transition-colors"
          >
            🤖 问 AI：这个节点没懂
          </button>
          {exs.length > 0 && (
            <button
              onClick={() => onOpenExamples(current.id)}
              className="text-sm px-3 py-1.5 rounded-lg bg-[#1B4F8A] text-white hover:bg-[#154070] transition-colors"
            >
              关联例子（{exs.length}）
            </button>
          )}
        </div>
      </div>

      {/* 关联例子 */}
      {exs.length > 0 && (
        <div className="card">
          <h3 className="text-sm font-semibold text-[#1A2332] dark:text-slate-100 mb-3">📌 这个节点的陷阱例子</h3>
          <div className="space-y-2">
            {exs.slice(0, 5).map((e) => (
              <button
                key={e.id}
                onClick={() => onOpenExample(e.id)}
                className="w-full text-left text-sm px-3 py-2 rounded-lg border border-[#E8ECF0] dark:border-slate-700 hover:border-[#1B4F8A] dark:hover:border-blue-400 text-[#3D5166] dark:text-slate-300 transition-colors"
              >
                {e.title_zh}
              </button>
            ))}
          </div>
        </div>
      )}

      {/* 下一步分支 */}
      {children.length > 0 && (
        <div className="card">
          <h3 className="text-sm font-semibold text-[#1A2332] dark:text-slate-100 mb-3">下一步</h3>
          <div className="flex flex-wrap gap-2">
            {children.map((c) => (
              <button
                key={c.id}
                onClick={() => onNavigate(c.id)}
                className="text-sm px-3 py-2 rounded-lg border border-[#C5D3E0] dark:border-slate-600 text-[#3D5166] dark:text-slate-300 hover:border-[#1B4F8A] hover:text-[#1B4F8A] dark:hover:border-blue-400 dark:hover:text-blue-400 transition-colors"
              >
                {c.title} →
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
