"use client";

import { useEffect, useRef, useState } from "react";
import type { AskScope } from "@/lib/svt-diff-ask";

export type AskTarget = { scope: AskScope; nodeId?: string; exampleId?: string; title: string };

type AiAskPanelProps = {
  target: AskTarget | null;
  onOpenFree: () => void;
  onClose: () => void;
};

type UIMessage = { role: "user" | "assistant"; content: string; error?: boolean };

const SUGGESTIONS: Record<AskScope, string[]> = {
  node: ["用一句话解释这个节点", "这个 maneuver 的假阳性和假阴性有哪些？", "临床上什么时候可以跳过这一步？"],
  example: ["为什么正确答案是这个？", "其他选项错在哪里？", "这题的陷阱怎么一句话记住？"],
  free: ["AVNRT 和 AVRT 最短 VA 怎么区分？", "什么是 pseudo V-A-A-V？", "His 旁起搏什么时候会骗人？"],
};

export default function AiAskPanel({ target, onOpenFree, onClose }: AiAskPanelProps) {
  const [messages, setMessages] = useState<UIMessage[]>([]);
  const [input, setInput] = useState("");
  const [loading, setLoading] = useState(false);
  const listRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setMessages([]);
    setInput("");
    setLoading(false);
  }, [target]);

  useEffect(() => {
    if (listRef.current) listRef.current.scrollTop = listRef.current.scrollHeight;
  }, [messages, loading]);

  const send = async (text: string) => {
    const question = text.trim();
    if (!question || loading || !target) return;
    const history = messages
      .filter((m) => !m.error)
      .slice(-6)
      .map((m) => ({ role: m.role, content: m.content }));
    const nextMessages: UIMessage[] = [...messages, { role: "user", content: question }];
    setMessages(nextMessages);
    setInput("");
    setLoading(true);
    try {
      const res = await fetch("/api/svt-diff/ask", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          scope: target.scope,
          nodeId: target.nodeId,
          exampleId: target.exampleId,
          question,
          history,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.answer) {
        setMessages([...nextMessages, { role: "assistant", content: data.answer }]);
      } else {
        setMessages([...nextMessages, { role: "assistant", content: data.error || "AI 暂不可用，请稍后再试", error: true }]);
      }
    } catch {
      setMessages([...nextMessages, { role: "assistant", content: "网络异常，请稍后再试", error: true }]);
    } finally {
      setLoading(false);
    }
  };

  if (!target) {
    return (
      <button
        onClick={onOpenFree}
        aria-label="打开 AI 助手"
        className="fixed bottom-20 right-4 md:bottom-6 md:right-6 z-40 rounded-full bg-[#1B4F8A] text-white text-sm font-medium px-4 py-2.5 shadow-lg hover:bg-[#154070] transition-colors"
      >
        🤖 AI 助手
      </button>
    );
  }

  return (
    <div className="fixed inset-x-0 bottom-16 md:inset-x-auto md:bottom-6 md:right-6 z-40 px-3 md:px-0">
      <div className="mx-auto md:mx-0 w-full md:w-96 max-w-md bg-white dark:bg-slate-900 border border-[#C5D3E0] dark:border-slate-700 rounded-2xl shadow-2xl flex flex-col max-h-[70vh]">
        <div className="flex items-center justify-between gap-2 px-4 py-2.5 border-b border-[#E8ECF0] dark:border-slate-700">
          <div className="min-w-0">
            <p className="text-sm font-semibold text-[#1A2332] dark:text-slate-100 truncate">🤖 AI 助手</p>
            <p className="text-[11px] text-[#6B7F96] dark:text-slate-400 truncate">上下文：{target.title}</p>
          </div>
          <button
            onClick={onClose}
            aria-label="关闭 AI 助手"
            className="text-[#6B7F96] dark:text-slate-400 hover:text-[#1A2332] dark:hover:text-slate-100 px-2 py-1"
          >
            ✕
          </button>
        </div>

        <div ref={listRef} className="flex-1 overflow-y-auto px-4 py-3 space-y-2 min-h-[120px]">
          {messages.length === 0 && (
            <div className="space-y-2">
              <p className="text-xs text-[#6B7F96] dark:text-slate-400">可以这样问：</p>
              <div className="flex flex-wrap gap-1.5">
                {SUGGESTIONS[target.scope].map((s) => (
                  <button
                    key={s}
                    onClick={() => send(s)}
                    className="text-xs px-2 py-1 rounded-full border border-[#C5D3E0] dark:border-slate-600 text-[#3D5166] dark:text-slate-300 hover:border-[#1B4F8A] dark:hover:border-blue-400"
                  >
                    {s}
                  </button>
                ))}
              </div>
            </div>
          )}
          {messages.map((m, i) => (
            <div key={i} className={`flex ${m.role === "user" ? "justify-end" : "justify-start"}`}>
              <div
                className={`text-sm leading-relaxed whitespace-pre-wrap rounded-xl px-3 py-2 max-w-[85%] ${
                  m.role === "user"
                    ? "bg-[#1B4F8A] text-white"
                    : m.error
                      ? "bg-amber-50 dark:bg-amber-900/20 text-amber-800 dark:text-amber-300 border border-amber-200 dark:border-amber-800"
                      : "bg-[#F2F5F8] dark:bg-slate-800 text-[#1A2332] dark:text-slate-100"
                }`}
              >
                {m.content}
              </div>
            </div>
          ))}
          {loading && (
            <div className="flex justify-start">
              <div className="text-sm text-[#6B7F96] dark:text-slate-400 px-3 py-2">思考中…</div>
            </div>
          )}
        </div>

        <div className="p-3 border-t border-[#E8ECF0] dark:border-slate-700 flex gap-2">
          <input
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                send(input);
              }
            }}
            maxLength={500}
            placeholder="问点什么…"
            className="flex-1 text-sm px-3 py-2 bg-white dark:bg-slate-800 border border-[#C5D3E0] dark:border-slate-600 rounded-lg text-[#1A2332] dark:text-slate-100 focus:outline-none focus:border-[#1B4F8A] dark:focus:border-blue-400"
          />
          <button
            onClick={() => send(input)}
            disabled={loading || !input.trim()}
            className="text-sm px-3 py-2 rounded-lg bg-[#1B4F8A] text-white hover:bg-[#154070] disabled:opacity-40 disabled:cursor-not-allowed"
          >
            {loading ? "思考中…" : "发送"}
          </button>
        </div>
      </div>
    </div>
  );
}
