"use client";

import { useEffect, useMemo, useState } from "react";
import {
  emptyProgress,
  initialPracticeQueue,
  parseProgress,
  recordAnswer,
  type QuizProgress,
  type SvtExample,
  type SvtNode,
} from "@/lib/svt-diff";

const STORAGE_KEY = "svtdiff.progress.v1";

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

export default function QuizRunner({ examples, nodes, initialExampleId, onAskAI, onGoNode }: QuizRunnerProps) {
  const [progress, setProgress] = useState<QuizProgress>(emptyProgress);
  const [loaded, setLoaded] = useState(false);
  const deepLinkQueue = initialPracticeQueue(examples, initialExampleId);
  const [queue, setQueue] = useState<string[]>(deepLinkQueue || []);
  const [idx, setIdx] = useState(0);
  const [selected, setSelected] = useState<number | null>(null);
  const [mode, setMode] = useState<Mode | null>(deepLinkQueue ? "sequential" : null);

  useEffect(() => {
    let raw: string | null = null;
    try {
      raw = localStorage.getItem(STORAGE_KEY);
    } catch {
      raw = null;
    }
    setProgress(parseProgress(raw));
    setLoaded(true);
  }, []);

  const persist = (p: QuizProgress) => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify({ version: 1, ...p }));
    } catch {
      // 隐私模式等写不进去时忽略
    }
  };

  const nodeTitle = useMemo(() => {
    const m = new Map<string, string>();
    nodes.forEach((n) => m.set(n.id, n.title));
    return m;
  }, [nodes]);

  const pool = useMemo(() => examples.filter((e) => e.kind !== "background"), [examples]);

  const wrongExamples = useMemo(
    () => progress.wrong.map((id) => pool.find((e) => e.id === id)).filter((e): e is SvtExample => !!e),
    [progress.wrong, pool]
  );

  const start = (m: Mode) => {
    let ids: string[];
    if (m === "wrong") ids = wrongExamples.map((e) => e.id);
    else if (m === "random") ids = shuffle(pool).slice(0, Math.min(10, pool.length)).map((e) => e.id);
    else ids = pool.map((e) => e.id);
    if (ids.length === 0) return;
    setMode(m);
    setQueue(ids);
    setIdx(0);
    setSelected(null);
  };

  const restart = () => {
    setMode(null);
    setQueue([]);
    setIdx(0);
    setSelected(null);
  };

  const answer = (choice: number, ex: SvtExample) => {
    if (selected !== null) return;
    setSelected(choice);
    const next = recordAnswer(progress, ex.id, choice, ex.answerIndex);
    setProgress(next);
    persist(next);
  };

  const next = () => {
    setSelected(null);
    setIdx((i) => i + 1);
  };

  // ── 开始页 ──
  if (!mode) {
    return (
      <div className="space-y-4">
        <div className="card">
          <h2 className="text-lg font-bold text-[#1A2332] dark:text-slate-100 font-serif mb-3">选择练习模式</h2>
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
              disabled={wrongExamples.length === 0}
              className="text-sm px-4 py-2 rounded-lg border border-[#C5D3E0] dark:border-slate-600 text-[#3D5166] dark:text-slate-300 hover:border-[#1B4F8A] disabled:opacity-40 disabled:cursor-not-allowed"
            >
              错题重练（{loaded ? wrongExamples.length : 0} 题）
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
  const current = currentId ? examples.find((e) => e.id === currentId) : undefined;
  if (!current) {
    const total = queue.length;
    const correct = queue.filter((id) => progress.answered[id]?.correct).length;
    return (
      <div className="card space-y-4">
        <h2 className="text-lg font-bold text-[#1A2332] dark:text-slate-100 font-serif">
          练习完成：答对 {correct} / {total}
        </h2>
        <p className="text-sm text-[#3D5166] dark:text-slate-300">当前错题 {wrongExamples.length} 题</p>
        <div className="flex flex-wrap gap-2">
          {wrongExamples.length > 0 && (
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

  const answered = selected !== null;
  const isCorrect = selected === current.answerIndex;

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between text-xs text-[#6B7F96] dark:text-slate-400">
        <span>第 {idx + 1} / {queue.length} 题</span>
        <button onClick={restart} className="hover:text-[#1B4F8A] dark:hover:text-blue-400">
          退出练习
        </button>
      </div>

      <div className="card">
        <h2 className="text-base sm:text-lg font-bold text-[#1A2332] dark:text-slate-100 font-serif mb-3">{current.title_zh}</h2>

        {current.figures.map((fig, i) => (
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

        <p className="text-sm text-[#3D5166] dark:text-slate-300 leading-relaxed mb-3">{current.stem}</p>
        <p className="text-sm font-semibold text-[#1A2332] dark:text-slate-100 mb-2">{current.question}</p>

        <div className="space-y-2">
          {current.options.map((opt, i) => {
            let cls = "border-[#E8ECF0] dark:border-slate-700 text-[#3D5166] dark:text-slate-300 hover:border-[#1B4F8A] dark:hover:border-blue-400";
            if (answered) {
              if (i === current.answerIndex) cls = "border-emerald-500 bg-emerald-50 dark:bg-emerald-900/20 text-[#1A2332] dark:text-slate-100";
              else if (i === selected) cls = "border-red-500 bg-red-50 dark:bg-red-900/20 text-[#1A2332] dark:text-slate-100";
              else cls = "border-[#E8ECF0] dark:border-slate-700 text-[#8FA0B4] dark:text-slate-500";
            }
            return (
              <button
                key={i}
                onClick={() => answer(i, current)}
                disabled={answered}
                className={`w-full text-left text-sm px-3 py-2 rounded-lg border transition-colors ${cls}`}
              >
                <span className="font-medium mr-1.5">{"ABCD"[i]}.</span>
                {opt}
              </button>
            );
          })}
        </div>

        {answered && (
          <div className="mt-4 space-y-3">
            <p className={`text-sm font-semibold ${isCorrect ? "text-emerald-600 dark:text-emerald-400" : "text-red-600 dark:text-red-400"}`}>
              {isCorrect ? "✓ 回答正确" : `✗ 回答错误（正确答案：${"ABCD"[current.answerIndex]}）`}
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
            <p className="text-xs text-[#8FA0B4] dark:text-slate-500">出处：{current.source.citation}</p>

            <div className="flex flex-wrap gap-2 pt-1">
              <button
                onClick={() => onAskAI(current.id)}
                className="text-sm px-3 py-1.5 rounded-lg border border-[#1B4F8A] text-[#1B4F8A] dark:border-blue-400 dark:text-blue-400 hover:bg-[#EBF2FA] dark:hover:bg-slate-700"
              >
                🤖 问 AI 为什么
              </button>
              {current.tags.nodes[0] && (
                <button
                  onClick={() => onGoNode(current.tags.nodes[0])}
                  className="text-sm px-3 py-1.5 rounded-lg border border-[#C5D3E0] dark:border-slate-600 text-[#3D5166] dark:text-slate-300 hover:border-[#1B4F8A]"
                >
                  📍 去流程图：{nodeTitle.get(current.tags.nodes[0]) || current.tags.nodes[0]}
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
