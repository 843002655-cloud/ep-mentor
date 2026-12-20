"use client";

import { useEffect, useMemo, useState } from "react";
import {
  allQuestions,
  emptyProgress,
  initialPracticeQueue,
  parseProgress,
  recordAnswer,
  type QuizProgress,
  type SvtExample,
  type SvtFigure,
  type SvtNode,
  type SvtQuestion,
} from "@/lib/svt-diff";

const STORAGE_KEY = "svtdiff.progress.v2";
const LEGACY_KEY = "svtdiff.progress.v1";

export type QuizRunnerProps = {
  examples: SvtExample[];
  nodes: SvtNode[];
  initialExampleId?: string | null;
  onAskAI: (exampleId: string) => void;
  onGoNode: (nodeId: string) => void;
};

type Mode = "sequential" | "random" | "wrong";

function shuffle<T>(arr: T[]): T[] {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

function FigureImages({ fig }: { fig: SvtFigure }) {
  const images = fig.images && fig.images.length > 0 ? fig.images : [{ src: fig.src }];
  return (
    <figure className="mb-3">
      {images.map((im, i) => (
        <div key={i} className="mb-2">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={im.src}
            alt={`${fig.label}${images.length > 1 ? ` 面板 ${i + 1}` : ""}`}
            loading="lazy"
            className="w-full h-auto rounded-lg border border-[#E8ECF0] dark:border-slate-700"
          />
        </div>
      ))}
      <figcaption className="mt-1 text-xs font-semibold text-[#1B4F8A] dark:text-blue-300">
        {fig.label}
        {images.length > 1 ? `（共 ${images.length} 张面板图）` : ""}
      </figcaption>
    </figure>
  );
}

function FigureNotes({ fig }: { fig: SvtFigure }) {
  return (
    <div className="rounded-lg bg-[#F4F8FC] dark:bg-slate-800 border border-[#D6E4F0] dark:border-slate-700 p-3 mb-3">
      <p className="text-xs text-[#2E4257] dark:text-slate-200 leading-relaxed">
        <span className="font-semibold">{fig.label}：</span>
        {fig.caption_zh}
      </p>
      {fig.note_zh && fig.note_zh.length > 0 && (
        <ul className="mt-1.5 space-y-1">
          {fig.note_zh.map((t, i) => (
            <li key={i} className="text-xs text-[#3D5166] dark:text-slate-300 leading-relaxed flex gap-2">
              <span className="text-[#8FA0B4] dark:text-slate-500 shrink-0">·</span>
              <span>{t}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export default function QuizRunner({ examples, nodes, initialExampleId, onAskAI, onGoNode }: QuizRunnerProps) {
  const [progress, setProgress] = useState<QuizProgress>(emptyProgress);
  const [loaded, setLoaded] = useState(false);
  const deepLinkQueue = initialPracticeQueue(examples, initialExampleId);
  const [queue, setQueue] = useState<string[]>(deepLinkQueue || []);
  const [idx, setIdx] = useState(0);
  const [selected, setSelected] = useState<number | null>(null);
  const [revealed, setRevealed] = useState(false);
  const [mode, setMode] = useState<Mode | null>(deepLinkQueue ? "sequential" : null);

  useEffect(() => {
    let raw: string | null = null;
    try {
      raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) raw = localStorage.getItem(LEGACY_KEY);
    } catch {
      raw = null;
    }
    setProgress(parseProgress(raw));
    setLoaded(true);
  }, []);

  const persist = (p: QuizProgress) => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify({ version: 2, ...p }));
    } catch {
      // 隐私模式等写不进去时忽略
    }
  };

  const nodeTitle = useMemo(() => {
    const m = new Map<string, string>();
    nodes.forEach((n) => m.set(n.id, n.title));
    return m;
  }, [nodes]);

  const pool = useMemo(() => allQuestions(examples), [examples]);
  const poolById = useMemo(() => {
    const m = new Map<string, SvtQuestion>();
    pool.forEach((q) => m.set(q.id, q));
    return m;
  }, [pool]);
  const exampleById = useMemo(() => {
    const m = new Map<string, SvtExample>();
    examples.forEach((e) => m.set(e.id, e));
    return m;
  }, [examples]);

  const wrongQuestions = useMemo(
    () => progress.wrong.map((id) => poolById.get(id)).filter((q): q is SvtQuestion => !!q),
    [progress.wrong, poolById]
  );

  const start = (m: Mode) => {
    let ids: string[];
    if (m === "wrong") ids = wrongQuestions.map((q) => q.id);
    else if (m === "random") ids = shuffle(pool).slice(0, Math.min(10, pool.length)).map((q) => q.id);
    else ids = pool.map((q) => q.id);
    if (ids.length === 0) return;
    setMode(m);
    setQueue(ids);
    setIdx(0);
    setSelected(null);
    setRevealed(false);
  };

  const restart = () => {
    setMode(null);
    setQueue([]);
    setIdx(0);
    setSelected(null);
    setRevealed(false);
  };

  const answer = (choice: number, q: SvtQuestion) => {
    if (selected !== null || revealed) return;
    setSelected(choice);
    setRevealed(true);
    const next = recordAnswer(progress, q.id, choice, q.answerIndex);
    setProgress(next);
    persist(next);
  };

  const next = () => {
    setSelected(null);
    setRevealed(false);
    setIdx((i) => i + 1);
  };

  // ── 开始页 ──
  if (!mode) {
    const totalFigures = examples.reduce((a, e) => a + (e.kind === "background" ? 0 : e.figures.length), 0);
    return (
      <div className="space-y-4">
        <div className="card">
          <h2 className="text-lg font-bold text-[#1A2332] dark:text-slate-100 font-serif mb-3">选择练习模式</h2>
          <p className="text-xs text-[#6B7F96] dark:text-slate-400 mb-3">
            题库：随图题 {pool.length - examples.filter((e) => e.kind !== "background").length} 题 + 综合题{" "}
            {examples.filter((e) => e.kind !== "background").length} 题（来自 {totalFigures} 张原文图）
          </p>
          <div className="flex flex-wrap gap-2">
            <button
              onClick={() => start("sequential")}
              className="text-sm px-4 py-2 rounded-lg bg-[#1B4F8A] text-white hover:bg-[#154070]"
            >
              顺序练习（全部 {pool.length} 题）
            </button>
            <button
              onClick={() => start("random")}
              className="text-sm px-4 py-2 rounded-lg border border-[#1B4F8A] text-[#1B4F8A] dark:border-blue-400 dark:text-blue-400 hover:bg-[#EBF2FA] dark:hover:bg-slate-700"
            >
              随机 {Math.min(10, pool.length)} 题
            </button>
            <button
              onClick={() => start("wrong")}
              disabled={wrongQuestions.length === 0}
              className="text-sm px-4 py-2 rounded-lg border border-[#C5D3E0] dark:border-slate-600 text-[#3D5166] dark:text-slate-300 hover:border-[#1B4F8A] disabled:opacity-40 disabled:cursor-not-allowed"
            >
              错题重练（{loaded ? wrongQuestions.length : 0} 题）
            </button>
          </div>
          {loaded && Object.keys(progress.answered).length > 0 && (
            <p className="text-xs text-[#8FA0B4] dark:text-slate-500 mt-3">
              已答 {Object.keys(progress.answered).length} 题，其中答对{" "}
              {Object.values(progress.answered).filter((a) => a.correct).length} 题
            </p>
          )}
        </div>
      </div>
    );
  }

  // ── 结束页 ──
  const currentId = queue[idx];
  const current = currentId ? poolById.get(currentId) : undefined;
  if (!current) {
    const total = queue.length;
    const correct = queue.filter((id) => progress.answered[id]?.correct).length;
    return (
      <div className="card space-y-4">
        <h2 className="text-lg font-bold text-[#1A2332] dark:text-slate-100 font-serif">
          练习完成：答对 {correct} / {total}
        </h2>
        <p className="text-sm text-[#3D5166] dark:text-slate-300">当前错题 {wrongQuestions.length} 题</p>
        <div className="flex flex-wrap gap-2">
          {wrongQuestions.length > 0 && (
            <button onClick={() => start("wrong")} className="text-sm px-4 py-2 rounded-lg bg-[#1B4F8A] text-white hover:bg-[#154070]">
              重练错题
            </button>
          )}
          <button
            onClick={restart}
            className="text-sm px-4 py-2 rounded-lg border border-[#C5D3E0] dark:border-slate-600 text-[#3D5166] dark:text-slate-300 hover:border-[#1B4F8A]"
          >
            重新开始
          </button>
        </div>
      </div>
    );
  }

  const ex = exampleById.get(current.exampleId);
  const fig = current.kind === "figure" && current.figureKey ? ex?.figures.find((f) => f.key === current.figureKey) : undefined;
  const shown = revealed || selected !== null;
  const isCorrect = selected !== null && selected === current.answerIndex;

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between text-xs text-[#6B7F96] dark:text-slate-400">
        <span>
          第 {idx + 1} / {queue.length} 题
        </span>
        <button onClick={restart} className="hover:text-[#1B4F8A] dark:hover:text-blue-400">
          退出练习
        </button>
      </div>

      <div className="card">
        <div className="flex flex-wrap items-center gap-2 mb-2">
          <span className="text-xs px-2 py-0.5 rounded-full bg-[#EBF2FA] dark:bg-slate-700 text-[#1B4F8A] dark:text-blue-300">
            {current.kind === "figure" ? `随图题 · ${current.figureLabel || ""}` : "综合题"}
          </span>
          <span className="text-xs text-[#8FA0B4] dark:text-slate-500">
            {ex?.id} · {ex?.title_zh}
          </span>
        </div>

        {ex && (
          <p className="text-xs sm:text-sm text-[#6B7F96] dark:text-slate-400 leading-relaxed mb-3 whitespace-pre-line">
            {ex.stem}
          </p>
        )}

        {current.kind === "figure" && fig && (
          <div>
            <FigureImages fig={fig} />
            {shown && <FigureNotes fig={fig} />}
          </div>
        )}

        {current.kind === "summary" && ex && ex.figures.length > 0 && (
          <div className="mb-3">
            {ex.figures.map((f) => (
              <FigureImages key={f.key} fig={f} />
            ))}
            {shown && (
              <details open className="mb-3">
                <summary className="text-xs font-semibold text-[#1B4F8A] dark:text-blue-300 cursor-pointer mb-2">
                  全部图注与解读（{ex.figures.length} 张）
                </summary>
                {ex.figures.map((f) => (
                  <FigureNotes key={f.key} fig={f} />
                ))}
              </details>
            )}
          </div>
        )}

        <p className="text-sm font-semibold text-[#1A2332] dark:text-slate-100 mb-2">{current.prompt}</p>

        <div className="space-y-2">
          {current.options.map((opt, i) => {
            let cls =
              "border-[#E8ECF0] dark:border-slate-700 text-[#3D5166] dark:text-slate-300 hover:border-[#1B4F8A] dark:hover:border-blue-400";
            if (shown) {
              if (i === current.answerIndex) cls = "border-emerald-500 bg-emerald-50 dark:bg-emerald-900/20 text-[#1A2332] dark:text-slate-100";
              else if (i === selected) cls = "border-red-500 bg-red-50 dark:bg-red-900/20 text-[#1A2332] dark:text-slate-100";
              else cls = "border-[#E8ECF0] dark:border-slate-700 text-[#8FA0B4] dark:text-slate-500";
            }
            return (
              <button
                key={i}
                onClick={() => answer(i, current)}
                disabled={shown}
                className={`w-full text-left text-sm px-3 py-2 rounded-lg border transition-colors ${cls}`}
              >
                <span className="font-medium mr-1.5">{"ABCD"[i]}.</span>
                {opt}
              </button>
            );
          })}
        </div>

        {!shown && (
          <div className="mt-3">
            <button
              onClick={() => setRevealed(true)}
              className="text-xs px-3 py-1.5 rounded-lg border border-[#C5D3E0] dark:border-slate-600 text-[#3D5166] dark:text-slate-300 hover:border-[#1B4F8A]"
            >
              直接看解析
            </button>
          </div>
        )}

        {shown && (
          <div className="mt-4 space-y-3">
            <p
              className={`text-sm font-semibold ${
                selected !== null
                  ? isCorrect
                    ? "text-emerald-600 dark:text-emerald-400"
                    : "text-red-600 dark:text-red-400"
                  : "text-[#1B4F8A] dark:text-blue-300"
              }`}
            >
              {selected !== null
                ? isCorrect
                  ? "✓ 回答正确"
                  : `✗ 回答错误（正确答案：${"ABCD"[current.answerIndex]}）`
                : `已查看解析（正确答案：${"ABCD"[current.answerIndex]}）`}
            </p>
            <ul className="space-y-1.5">
              {current.explanation.map((t, i) => (
                <li key={i} className="text-sm text-[#3D5166] dark:text-slate-300 leading-relaxed flex gap-2">
                  <span className="text-[#8FA0B4] dark:text-slate-500 shrink-0">{i + 1}.</span>
                  <span>{t}</span>
                </li>
              ))}
            </ul>
            <div className="rounded-lg bg-[#EBF2FA] dark:bg-slate-800 px-3 py-2 text-sm text-[#1B4F8A] dark:text-blue-300">
              💡 {current.takeaway}
            </div>
            {ex && <p className="text-xs text-[#8FA0B4] dark:text-slate-500">出处：{ex.source.citation}</p>}

            <div className="flex flex-wrap gap-2 pt-1">
              <button
                onClick={() => onAskAI(current.exampleId)}
                className="text-sm px-3 py-1.5 rounded-lg border border-[#1B4F8A] text-[#1B4F8A] dark:border-blue-400 dark:text-blue-400 hover:bg-[#EBF2FA] dark:hover:bg-slate-700"
              >
                🤖 问 AI 为什么
              </button>
              {ex?.tags.nodes[0] && (
                <button
                  onClick={() => onGoNode(ex.tags.nodes[0])}
                  className="text-sm px-3 py-1.5 rounded-lg border border-[#C5D3E0] dark:border-slate-600 text-[#3D5166] dark:text-slate-300 hover:border-[#1B4F8A]"
                >
                  📍 去流程图：{nodeTitle.get(ex.tags.nodes[0]) || ex.tags.nodes[0]}
                </button>
              )}
              <button
                onClick={next}
                className="text-sm px-4 py-2 rounded-lg bg-[#1B4F8A] text-white hover:bg-[#154070]"
              >
                {idx + 1 >= queue.length ? "查看结果" : "下一题"}
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
