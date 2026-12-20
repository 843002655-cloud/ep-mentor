"use client";

import { useEffect, useMemo, useState } from "react";
import {
  filterExamples,
  figureQuestionId,
  type SvtExample,
  type SvtFigure,
  type SvtNode,
} from "@/lib/svt-diff";

export type ExampleLibraryProps = {
  examples: SvtExample[];
  nodes: SvtNode[];
  selectedId: string | null;
  initialNodeFilter?: string | null;
  onSelect: (id: string | null) => void;
  onBack?: () => void;
  onAskAI: (exampleId: string) => void;
  onGoNode: (nodeId: string) => void;
};

const KIND_LABEL: Record<SvtExample["kind"], string> = {
  mechanism: "机制题",
  case: "病例",
  review_point: "要点",
  background: "背景",
};

type AnswerState = { chosen: number | null; revealed: boolean };

type QuizBlockProps = {
  question: string;
  options: string[];
  answerIndex: number;
  explanation: string[];
  takeaway: string;
  state?: AnswerState;
  onChoose: (choice: number) => void;
  onReveal: () => void;
};

function QuizBlock({ question, options, answerIndex, explanation, takeaway, state, onChoose, onReveal }: QuizBlockProps) {
  const answered = Boolean(state && state.chosen !== null);
  const revealed = Boolean(state && (state.revealed || state.chosen !== null));
  const chosen = state ? state.chosen : null;
  const isCorrect = answered && chosen === answerIndex;

  return (
    <div className="rounded-xl border border-[#E8ECF0] dark:border-slate-700 p-3 sm:p-4">
      <p className="text-sm font-semibold text-[#1A2332] dark:text-slate-100 mb-2">{question}</p>
      <div className="space-y-2">
        {options.map((opt, i) => {
          let cls =
            "border-[#E8ECF0] dark:border-slate-700 text-[#3D5166] dark:text-slate-300 hover:border-[#1B4F8A] dark:hover:border-blue-400";
          if (revealed) {
            if (i === answerIndex) cls = "border-emerald-500 bg-emerald-50 dark:bg-emerald-900/20 text-[#1A2332] dark:text-slate-100";
            else if (answered && i === chosen) cls = "border-red-500 bg-red-50 dark:bg-red-900/20 text-[#1A2332] dark:text-slate-100";
            else cls = "border-[#E8ECF0] dark:border-slate-700 text-[#8FA0B4] dark:text-slate-500";
          }
          return (
            <button
              key={i}
              onClick={() => onChoose(i)}
              disabled={revealed}
              className={`w-full text-left text-sm px-3 py-2 rounded-lg border transition-colors ${cls}`}
            >
              <span className="font-medium mr-1.5">{"ABCD"[i]}.</span>
              {opt}
            </button>
          );
        })}
      </div>

      {!revealed && (
        <div className="mt-3">
          <button
            onClick={onReveal}
            className="text-xs px-3 py-1.5 rounded-lg border border-[#C5D3E0] dark:border-slate-600 text-[#3D5166] dark:text-slate-300 hover:border-[#1B4F8A]"
          >
            直接看解析
          </button>
        </div>
      )}

      {revealed && (
        <div className="mt-4 space-y-3">
          <p
            className={`text-sm font-semibold ${
              answered
                ? isCorrect
                  ? "text-emerald-600 dark:text-emerald-400"
                  : "text-red-600 dark:text-red-400"
                : "text-[#1B4F8A] dark:text-blue-300"
            }`}
          >
            {answered
              ? isCorrect
                ? "✓ 回答正确"
                : `✗ 回答错误（正确答案：${"ABCD"[answerIndex]}）`
              : `已查看解析（正确答案：${"ABCD"[answerIndex]}）`}
          </p>
          <ul className="space-y-1.5">
            {explanation.map((t, i) => (
              <li key={i} className="text-sm text-[#3D5166] dark:text-slate-300 leading-relaxed flex gap-2">
                <span className="text-[#8FA0B4] dark:text-slate-500 shrink-0">{i + 1}.</span>
                <span>{t}</span>
              </li>
            ))}
          </ul>
          <div className="rounded-lg bg-[#EBF2FA] dark:bg-slate-800 px-3 py-2 text-sm text-[#1B4F8A] dark:text-blue-300">
            💡 {takeaway}
          </div>
        </div>
      )}
    </div>
  );
}

function FigureCard({
  fig,
  exampleId,
  state,
  onChoose,
  onReveal,
  onZoom,
}: {
  fig: SvtFigure;
  exampleId: string;
  state?: AnswerState;
  onChoose: (choice: number) => void;
  onReveal: () => void;
  onZoom: (src: string, alt: string) => void;
}) {
  const images = fig.images && fig.images.length > 0 ? fig.images : [{ src: fig.src }];
  return (
    <section className="rounded-xl border border-[#E8ECF0] dark:border-slate-700 p-3 sm:p-4 mb-4">
      <div className="flex flex-wrap items-center gap-2 mb-3">
        <span className="text-xs font-semibold px-2 py-0.5 rounded-full bg-[#EBF2FA] dark:bg-slate-700 text-[#1B4F8A] dark:text-blue-300">
          {fig.label}
        </span>
        {fig.quiz && (
          <span className="text-[11px] text-[#8FA0B4] dark:text-slate-500">随图 1 题 · 点击图片可放大</span>
        )}
      </div>

      {images.map((im, i) => (
        <figure key={i} className="mb-3">
          <button
            type="button"
            onClick={() => onZoom(im.src, `${fig.label}${images.length > 1 ? `（面板 ${i + 1}）` : ""}`)}
            className="block w-full cursor-zoom-in"
            aria-label="放大图片"
          >
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={im.src}
              alt={fig.label}
              loading="lazy"
              className="w-full h-auto rounded-lg border border-[#E8ECF0] dark:border-slate-700"
            />
          </button>
        </figure>
      ))}

      {fig.caption_zh && (
        <p className="text-sm text-[#2E4257] dark:text-slate-200 leading-relaxed">
          <span className="font-semibold">{fig.label}：</span>
          {fig.caption_zh}
        </p>
      )}
      {fig.note_zh && fig.note_zh.length > 0 && (
        <ul className="mt-2 space-y-1">
          {fig.note_zh.map((t, i) => (
            <li key={i} className="text-xs sm:text-sm text-[#3D5166] dark:text-slate-300 leading-relaxed flex gap-2">
              <span className="text-[#8FA0B4] dark:text-slate-500 shrink-0">·</span>
              <span>{t}</span>
            </li>
          ))}
        </ul>
      )}
      {fig.caption_orig && (
        <details className="mt-2">
          <summary className="text-xs text-[#8FA0B4] dark:text-slate-500 cursor-pointer hover:text-[#1B4F8A]">
            原文图注（英文）
          </summary>
          <p className="mt-1 text-xs text-[#6B7F96] dark:text-slate-400 leading-relaxed">{fig.caption_orig}</p>
        </details>
      )}

      {fig.quiz && (
        <div className="mt-4">
          <QuizBlock
            question={fig.quiz.question}
            options={fig.quiz.options}
            answerIndex={fig.quiz.answerIndex}
            explanation={fig.quiz.explanation}
            takeaway={fig.quiz.takeaway}
            state={state}
            onChoose={onChoose}
            onReveal={onReveal}
          />
        </div>
      )}
      <span className="sr-only">{figureQuestionId(exampleId, fig.key)}</span>
    </section>
  );
}

export default function ExampleLibrary({
  examples,
  nodes,
  selectedId,
  initialNodeFilter,
  onSelect,
  onBack,
  onAskAI,
  onGoNode,
}: ExampleLibraryProps) {
  const [query, setQuery] = useState("");
  const [nodeFilter, setNodeFilter] = useState<string>(initialNodeFilter || "");
  const [states, setStates] = useState<Record<string, AnswerState>>({});
  const [lightbox, setLightbox] = useState<{ src: string; alt: string } | null>(null);

  useEffect(() => {
    if (initialNodeFilter !== undefined) setNodeFilter(initialNodeFilter || "");
  }, [initialNodeFilter]);

  useEffect(() => {
    setStates({});
    setLightbox(null);
  }, [selectedId]);

  useEffect(() => {
    if (!lightbox) return;
    const onKey = (ev: KeyboardEvent) => {
      if (ev.key === "Escape") setLightbox(null);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [lightbox]);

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

  const choose = (qid: string, choice: number) => {
    setStates((prev) => {
      if (prev[qid]) return prev;
      return { ...prev, [qid]: { chosen: choice, revealed: true } };
    });
  };
  const reveal = (qid: string) => {
    setStates((prev) => {
      if (prev[qid]) return prev;
      return { ...prev, [qid]: { chosen: null, revealed: true } };
    });
  };

  if (selected) {
    const figureCount = selected.figures.length;
    const questionCount = selected.figures.filter((f) => f.quiz).length + 1;
    return (
      <div className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            {onBack ? (
              <button
                onClick={onBack}
                className="text-sm px-3 py-1.5 rounded-lg bg-[#1B4F8A] text-white hover:bg-[#154070]"
              >
                ← 返回上一步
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
          <h2 className="text-lg font-bold text-[#1A2332] dark:text-slate-100 font-serif mb-3">{selected.title_zh}</h2>
          <div className="rounded-xl bg-[#F4F8FC] dark:bg-slate-800 border border-[#D6E4F0] dark:border-slate-700 p-3 mb-4">
            <p className="text-sm text-[#2E4257] dark:text-slate-200 leading-relaxed">{selected.stem}</p>
          </div>

          {figureCount > 0 && (
            <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
              <h3 className="text-sm font-semibold text-[#1A2332] dark:text-slate-100">
                📄 原文图（共 {figureCount} 张）· 说明 + 随图题
              </h3>
              <span className="text-xs text-[#8FA0B4] dark:text-slate-500">本例子共 {questionCount} 题</span>
            </div>
          )}

          {selected.figures.map((fig) => {
            const qid = figureQuestionId(selected.id, fig.key);
            return (
              <FigureCard
                key={fig.key}
                fig={fig}
                exampleId={selected.id}
                state={states[qid]}
                onChoose={(c) => choose(qid, c)}
                onReveal={() => reveal(qid)}
                onZoom={(src, alt) => setLightbox({ src, alt })}
              />
            );
          })}

          <section className="rounded-xl border border-[#D6E4F0] dark:border-slate-700 p-3 sm:p-4">
            <div className="flex items-center gap-2 mb-3">
              <span className="text-xs font-semibold px-2 py-0.5 rounded-full bg-[#1B4F8A] text-white">
                {figureCount > 0 ? "综合题" : "选择题"}
              </span>
            </div>
            <QuizBlock
              question={selected.question}
              options={selected.options}
              answerIndex={selected.answerIndex}
              explanation={selected.explanation}
              takeaway={selected.takeaway}
              state={states[selected.id]}
              onChoose={(c) => choose(selected.id, c)}
              onReveal={() => reveal(selected.id)}
            />
          </section>

          <div className="mt-4 text-xs text-[#8FA0B4] dark:text-slate-500 space-y-1">
            <p>出处：{selected.source.citation}</p>
            {selected.source.doi && <p>DOI：{selected.source.doi}</p>}
            <p>原文文件：{selected.source.files.join("；")}</p>
          </div>

          <div className="flex flex-wrap gap-2 pt-3">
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
                ← 返回上一步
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

        {lightbox && (
          <div
            className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-3 cursor-zoom-out"
            onClick={() => setLightbox(null)}
            role="dialog"
            aria-label="图片放大"
          >
            <div className="max-w-full max-h-full">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={lightbox.src}
                alt={lightbox.alt}
                className="max-h-[92vh] max-w-[96vw] w-auto h-auto rounded-md shadow-2xl bg-white"
              />
              <p className="text-center text-xs text-white/80 mt-2">{lightbox.alt} · 点击任意处关闭</p>
            </div>
          </div>
        )}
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
        共 {list.length} 个例子（全部 {examples.length} 个；每个例子的全部原文图逐张展示、配说明与随图题）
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
                  {e.figures.length > 0 && (
                    <span className="text-[10px] px-1.5 py-0.5 rounded bg-[#F2F5F8] dark:bg-slate-800 text-[#6B7F96] dark:text-slate-400">
                      {e.figures.length} 图 · {e.figures.filter((f) => f.quiz).length + 1} 题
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
