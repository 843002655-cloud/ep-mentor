"use client";

import { useEffect, useMemo, useState } from "react";
import { filterExamples, type SvtExample, type SvtNode } from "@/lib/svt-diff";

export type ExampleLibraryProps = {
  examples: SvtExample[];
  nodes: SvtNode[];
  selectedId: string | null;
  initialNodeFilter?: string | null;
  onSelect: (id: string | null) => void;
  onBack?: () => void;
  backLabel?: string;
  onAskAI: (exampleId: string) => void;
  onGoNode: (nodeId: string) => void;
};

const KIND_LABEL: Record<SvtExample["kind"], string> = {
  mechanism: "机制题",
  case: "病例",
  review_point: "要点",
  background: "背景",
};

export default function ExampleLibrary({
  examples,
  nodes,
  selectedId,
  initialNodeFilter,
  onSelect,
  onBack,
  backLabel,
  onAskAI,
  onGoNode,
}: ExampleLibraryProps) {
  const [query, setQuery] = useState("");
  const [nodeFilter, setNodeFilter] = useState<string>(initialNodeFilter || "");
  const [showAnswer, setShowAnswer] = useState(false);

  useEffect(() => {
    if (initialNodeFilter !== undefined) setNodeFilter(initialNodeFilter || "");
  }, [initialNodeFilter]);

  useEffect(() => {
    setShowAnswer(false);
  }, [selectedId]);

  const nodeTitle = useMemo(() => {
    const m = new Map<string, string>();
    nodes.forEach((n) => m.set(n.id, n.title));
    return m;
  }, [nodes]);

  const list = useMemo(
    () => filterExamples(examples, { query, nodeId: nodeFilter || null }),
    [examples, query, nodeFilter]
  );

  const selected = selectedId ? examples.find((e) => e.id === selectedId) || null : null;

  if (selected) {
    return (
      <div className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            {onBack ? (
              <button
                onClick={onBack}
                className="text-sm px-3 py-1.5 rounded-lg bg-[#1B4F8A] text-white hover:bg-[#154070]"
              >
                ← 返回上一页{backLabel ? `：${backLabel}` : ""}
              </button>
            ) : (
              <button
                onClick={() => onSelect(null)}
                className="text-sm px-3 py-1.5 rounded-lg border border-[#C5D3E0] dark:border-slate-600 text-[#3D5166] dark:text-slate-300 hover:border-[#1B4F8A] dark:hover:border-blue-400"
              >
                ← 返回列表
              </button>
            )}
          </div>
          <span className="text-xs text-[#8FA0B4] dark:text-slate-500">
            {selected.id} · {KIND_LABEL[selected.kind]}
            {!selected.reviewed && " · 待校对"}
          </span>
        </div>

        <div className="card">
          <h2 className="text-lg font-bold text-[#1A2332] dark:text-slate-100 font-serif mb-4">{selected.title_zh}</h2>

          {selected.figures.map((fig, i) => (
            <figure key={i} className="mb-4">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={fig.src}
                alt={fig.label}
                loading="lazy"
                className="w-full h-auto rounded-lg border border-[#E8ECF0] dark:border-slate-700"
              />
              <figcaption className="mt-1.5 text-xs text-[#6B7F96] dark:text-slate-400">
                <span className="font-medium">{fig.label}</span>
                {fig.caption_zh ? `：${fig.caption_zh}` : ""}
              </figcaption>
            </figure>
          ))}

          <div className="space-y-3">
            <div>
              <p className="text-sm text-[#3D5166] dark:text-slate-300 leading-relaxed">{selected.stem}</p>
            </div>
            <p className="text-sm font-semibold text-[#1A2332] dark:text-slate-100">{selected.question}</p>
            <ol className="space-y-2">
              {selected.options.map((opt, i) => {
                const correct = showAnswer && i === selected.answerIndex;
                return (
                  <li
                    key={i}
                    className={`text-sm rounded-lg px-3 py-2 border ${
                      correct
                        ? "border-emerald-500 bg-emerald-50 dark:bg-emerald-900/20 text-[#1A2332] dark:text-slate-100"
                        : "border-[#E8ECF0] dark:border-slate-700 text-[#3D5166] dark:text-slate-300"
                    }`}
                  >
                    <span className="font-medium mr-1.5">{"ABCD"[i]}.</span>
                    {opt}
                  </li>
                );
              })}
            </ol>

            {!showAnswer ? (
              <div className="flex flex-wrap items-center gap-2">
                <button
                  onClick={() => setShowAnswer(true)}
                  className="text-sm px-4 py-2 rounded-lg bg-[#1B4F8A] text-white hover:bg-[#154070] transition-colors"
                >
                  显示答案
                </button>
                {onBack && (
                  <button
                    onClick={onBack}
                    className="text-sm px-3 py-1.5 rounded-lg border border-[#1B4F8A] text-[#1B4F8A] dark:border-blue-400 dark:text-blue-400 hover:bg-[#EBF2FA] dark:hover:bg-slate-700 transition-colors"
                  >
                    ← 返回上一步：{backLabel || "决策地图"}
                  </button>
                )}
              </div>
            ) : (
              <div className="space-y-3 pt-2">
                <div>
                  <h3 className="text-sm font-semibold text-[#1A2332] dark:text-slate-100 mb-2">解析</h3>
                  <ul className="space-y-1.5">
                    {selected.explanation.map((t, i) => (
                      <li key={i} className="text-sm text-[#3D5166] dark:text-slate-300 leading-relaxed flex gap-2">
                        <span className="text-[#8FA0B4] dark:text-slate-500 shrink-0">{i + 1}.</span>
                        <span>{t}</span>
                      </li>
                    ))}
                  </ul>
                </div>
                <div className="rounded-lg bg-[#EBF2FA] dark:bg-slate-800 px-3 py-2 text-sm text-[#1B4F8A] dark:text-blue-300">
                  💡 {selected.takeaway}
                </div>
                <div className="text-xs text-[#8FA0B4] dark:text-slate-500 space-y-1">
                  <p>出处：{selected.source.citation}</p>
                  {selected.source.doi && <p>DOI：{selected.source.doi}</p>}
                  <p>原文文件：{selected.source.files.join("；")}</p>
                </div>
              </div>
            )}

            <div className="flex flex-wrap gap-2 pt-2">
              <button
                onClick={() => onAskAI(selected.id)}
                className="text-sm px-3 py-1.5 rounded-lg border border-[#1B4F8A] text-[#1B4F8A] dark:border-blue-400 dark:text-blue-400 hover:bg-[#EBF2FA] dark:hover:bg-slate-700"
              >
                🤖 问 AI 为什么
              </button>
              {onBack && (
                <button
                  onClick={onBack}
                  className="text-sm px-3 py-1.5 rounded-lg border border-[#C5D3E0] dark:border-slate-600 text-[#3D5166] dark:text-slate-300 hover:border-[#1B4F8A]"
                >
                  ← 返回上一步：{backLabel || "决策地图"}
                </button>
              )}
              {selected.tags.nodes.map((nid) => (
                <button
                  key={nid}
                  onClick={() => onGoNode(nid)}
                  className="text-xs px-2.5 py-1.5 rounded-full bg-[#EBF2FA] dark:bg-slate-700 text-[#1B4F8A] dark:text-blue-300 hover:bg-[#dbe7f5] dark:hover:bg-slate-600"
                >
                  📍 {nodeTitle.get(nid) || nid}
                </button>
              ))}
            </div>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-col sm:flex-row gap-2">
        <input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="搜索标题 / 题干 / 要点…"
          className="flex-1 px-3 py-2 text-sm bg-white dark:bg-slate-800 border border-[#C5D3E0] dark:border-slate-600 rounded-lg text-[#1A2332] dark:text-slate-100 focus:outline-none focus:border-[#1B4F8A] dark:focus:border-blue-400"
        />
        <select
          value={nodeFilter}
          onChange={(e) => setNodeFilter(e.target.value)}
          className="px-3 py-2 text-sm bg-white dark:bg-slate-800 border border-[#C5D3E0] dark:border-slate-600 rounded-lg text-[#1A2332] dark:text-slate-100"
        >
          <option value="">全部节点</option>
          {nodes.map((n) => (
            <option key={n.id} value={n.id}>
              {n.title}
            </option>
          ))}
        </select>
      </div>

      <p className="text-xs text-[#8FA0B4] dark:text-slate-500">
        共 {list.length} 个例子（全部 {examples.length} 个）
      </p>

      <div className="space-y-3">
        {list.map((e) => (
          <button
            key={e.id}
            onClick={() => onSelect(e.id)}
            className="w-full text-left card hover:border-[#1B4F8A] dark:hover:border-blue-400 transition-colors"
          >
            <div className="flex items-start gap-3">
              {e.figures[0] && (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={e.figures[0].src}
                  alt={e.figures[0].label}
                  loading="lazy"
                  className="w-24 h-20 object-cover rounded-md border border-[#E8ECF0] dark:border-slate-700 shrink-0"
                />
              )}
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-1.5 mb-1">
                  <span className="text-[10px] px-1.5 py-0.5 rounded bg-[#EBF2FA] dark:bg-slate-700 text-[#1B4F8A] dark:text-blue-400">
                    {KIND_LABEL[e.kind]}
                  </span>
                  {!e.reviewed && (
                    <span className="text-[10px] px-1.5 py-0.5 rounded bg-amber-50 dark:bg-amber-900/20 text-amber-700 dark:text-amber-400">
                      待校对
                    </span>
                  )}
                  {e.tags.nodes.slice(0, 2).map((nid) => (
                    <span key={nid} className="text-[10px] px-1.5 py-0.5 rounded bg-[#F2F5F8] dark:bg-slate-800 text-[#6B7F96] dark:text-slate-400">
                      {nodeTitle.get(nid) || nid}
                    </span>
                  ))}
                </div>
                <p className="text-sm font-semibold text-[#1A2332] dark:text-slate-100 leading-snug">{e.title_zh}</p>
                <p className="text-xs text-[#6B7F96] dark:text-slate-400 mt-1 line-clamp-2">{e.takeaway}</p>
              </div>
            </div>
          </button>
        ))}
        {list.length === 0 && (
          <p className="text-sm text-[#6B7F96] dark:text-slate-400 py-6 text-center">没有符合条件的例子</p>
        )}
      </div>
    </div>
  );
}
