"use client";

import { Suspense, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import AppLayout from "@/components/AppLayout";
import { usePageTitle } from "@/lib/hooks/usePageTitle";
import FlowMap from "@/components/svt-diff/FlowMap";
import ExampleLibrary from "@/components/svt-diff/ExampleLibrary";
import QuizRunner from "@/components/svt-diff/QuizRunner";
import AiAskPanel, { type AskTarget } from "@/components/svt-diff/AiAskPanel";
import nodesJson from "@/data/svt-diff/nodes.json";
import examplesJson from "@/data/svt-diff/examples.json";
import type { SvtNode, SvtExample } from "@/lib/svt-diff";

const nodes = nodesJson as unknown as SvtNode[];
const examples = examplesJson as unknown as SvtExample[];

type Tab = "map" | "examples" | "practice";

const TABS: { id: Tab; label: string }[] = [
  { id: "map", label: "① 决策地图" },
  { id: "examples", label: "② 例子库" },
  { id: "practice", label: "③ 练习" },
];

function Inner() {
  usePageTitle("室上速鉴别");
  const router = useRouter();
  const sp = useSearchParams();

  const initialTab = (sp.get("tab") as Tab) || "map";
  const [tab, setTab] = useState<Tab>(TABS.some((t) => t.id === initialTab) ? initialTab : "map");
  const [nodeId, setNodeId] = useState(sp.get("node") || nodes[0].id);
  const [exId, setExId] = useState<string | null>(sp.get("ex"));
  const [exampleNodeFilter, setExampleNodeFilter] = useState<string | null>(null);
  const [exampleOrigin, setExampleOrigin] = useState<{ nodeId: string } | null>(null);
  const [askTarget, setAskTarget] = useState<AskTarget | null>(null);

  const syncUrl = (next: { tab: Tab; node?: string; ex?: string | null }) => {
    const params = new URLSearchParams();
    params.set("tab", next.tab);
    if (next.tab === "map" && (next.node || nodeId)) params.set("node", next.node || nodeId);
    if (next.tab === "examples" && next.ex) params.set("ex", next.ex);
    router.replace(`/svt-diff?${params.toString()}`, { scroll: false });
  };

  const switchTab = (t: Tab) => {
    const keepEx = t === "examples" ? exId : null;
    if (t !== "examples") {
      setExId(null);
      setExampleOrigin(null);
    }
    setTab(t);
    syncUrl({ tab: t, node: nodeId, ex: keepEx });
  };

  const goNode = (id: string) => {
    setNodeId(id);
    setExId(null);
    setTab("map");
    syncUrl({ tab: "map", node: id, ex: null });
  };

  const openExamplesForNode = (id: string) => {
    setExampleNodeFilter(id);
    setExId(null);
    setTab("examples");
    syncUrl({ tab: "examples", node: nodeId, ex: null });
  };

  const selectExample = (id: string | null) => {
    setExampleOrigin(null);
    setExId(id);
    syncUrl({ tab: "examples", node: nodeId, ex: id });
  };

  const openExample = (id: string) => {
    setExampleNodeFilter(null);
    setExampleOrigin({ nodeId });
    setExId(id);
    setTab("examples");
    syncUrl({ tab: "examples", node: nodeId, ex: id });
  };

  const backToOriginNode = () => {
    if (!exampleOrigin) return;
    const targetNode = exampleOrigin.nodeId;
    setExampleOrigin(null);
    setExId(null);
    setNodeId(targetNode);
    setTab("map");
    syncUrl({ tab: "map", node: targetNode, ex: null });
  };

  const askNode = (id: string) => {
    const n = nodes.find((x) => x.id === id);
    setAskTarget({ scope: "node", nodeId: id, title: n?.title || id });
  };

  const askExample = (id: string) => {
    const e = examples.find((x) => x.id === id);
    setAskTarget({ scope: "example", exampleId: id, title: e?.title_zh || id });
  };

  return (
    <AppLayout>
      <div className="max-w-5xl mx-auto px-4 sm:px-6 py-6">
        <h1 className="text-2xl sm:text-3xl font-bold font-serif text-[#1A2332] dark:text-slate-100 mb-1">
          室上速鉴别 · 从心电图到导管室
        </h1>
        <p className="text-sm text-[#6B7F96] dark:text-slate-400 mb-4">
          一步一步走：体表心电图线索 → 导管室起搏 maneuver → 最终诊断；可随时问 AI
        </p>

        <div className="flex gap-2 overflow-x-auto mb-5 pb-1">
          {TABS.map((t) => (
            <button
              key={t.id}
              onClick={() => switchTab(t.id)}
              className={`text-sm px-3 sm:px-4 py-2 rounded-lg whitespace-nowrap transition-colors ${
                tab === t.id
                  ? "bg-[#1B4F8A] text-white"
                  : "bg-white dark:bg-slate-800 border border-[#C5D3E0] dark:border-slate-600 text-[#3D5166] dark:text-slate-300 hover:border-[#1B4F8A] dark:hover:border-blue-400"
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        {tab === "map" && (
          <FlowMap
            nodes={nodes}
            examples={examples}
            currentId={nodeId}
            onNavigate={(id) => {
              setNodeId(id);
              syncUrl({ tab: "map", node: id, ex: exId });
            }}
            onOpenExamples={openExamplesForNode}
            onOpenExample={openExample}
            onAskAI={askNode}
          />
        )}

        {tab === "examples" && (
          <ExampleLibrary
            examples={examples}
            nodes={nodes}
            selectedId={exId}
            initialNodeFilter={exampleNodeFilter}
            onSelect={selectExample}
            onBack={exampleOrigin ? backToOriginNode : undefined}
            backLabel={
              exampleOrigin
                ? `决策地图 · ${nodes.find((n) => n.id === exampleOrigin.nodeId)?.title || exampleOrigin.nodeId}`
                : undefined
            }
            onAskAI={askExample}
            onGoNode={goNode}
          />
        )}

        {tab === "practice" && (
          <QuizRunner
            examples={examples}
            nodes={nodes}
            initialExampleId={exId}
            onAskAI={askExample}
            onGoNode={goNode}
          />
        )}
      </div>

      <AiAskPanel
        target={askTarget}
        onOpenFree={() => setAskTarget({ scope: "free", title: "AI 助手（自由提问）" })}
        onClose={() => setAskTarget(null)}
      />
    </AppLayout>
  );
}

export default function Page() {
  return (
    <Suspense fallback={null}>
      <Inner />
    </Suspense>
  );
}
