"use client";

import { Suspense, useEffect, useState } from "react";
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
  const [askTarget, setAskTarget] = useState<AskTarget | null>(null);

  // 从决策地图节点点进例子时把来源节点写进 URL（?from=nodeId），这样刷新/重载后仍能"返回节点"
  const fromParam = sp.get("from");
  const backNodeId = fromParam && nodes.some((n) => n.id === fromParam) ? fromParam : null;
  const filterParam = sp.get("filter");

  // 浏览器前进/后退（popstate）时 URL 变了但组件状态还在——把状态同步回 URL
  useEffect(() => {
    const t = sp.get("tab");
    if (t === "map" || t === "examples" || t === "practice") {
      setTab(t);
      const n = sp.get("node");
      if (n && nodes.some((x) => x.id === n)) setNodeId(n);
      setExId(sp.get("ex"));
      setExampleNodeFilter(sp.get("filter"));
    }
  }, [sp]);

  const syncUrl = (next: {
    tab: Tab;
    node?: string;
    ex?: string | null;
    from?: string | null;
    filter?: string | null;
    push?: boolean;
  }) => {
    const params = new URLSearchParams();
    params.set("tab", next.tab);
    if (next.tab === "map" && (next.node || nodeId)) params.set("node", next.node || nodeId);
    if (next.tab === "examples" && next.filter) params.set("filter", next.filter);
    if (next.tab === "examples" && next.ex) params.set("ex", next.ex);
    if (next.tab === "examples" && next.ex && next.from) params.set("from", next.from);
    const url = `/svt-diff?${params.toString()}`;
    if (next.push) router.push(url, { scroll: false });
    else router.replace(url, { scroll: false });
  };

  const switchTab = (t: Tab) => {
    const keepEx = t === "examples" ? exId : null;
    if (t !== "examples") setExId(null);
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
    syncUrl({ tab: "examples", node: nodeId, ex: null, filter: id });
  };

  const selectExample = (id: string | null) => {
    setExId(id);
    syncUrl({ tab: "examples", node: nodeId, ex: id });
  };

  const openExample = (id: string) => {
    setExampleNodeFilter(null);
    setExId(id);
    setTab("examples");
    syncUrl({ tab: "examples", node: nodeId, ex: id, from: nodeId, push: true });
  };

  const backToOriginNode = (targetNode: string) => {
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
            initialNodeFilter={exampleNodeFilter || filterParam}
            onSelect={selectExample}
            onBack={backNodeId ? () => backToOriginNode(backNodeId) : undefined}
            backLabel={
              backNodeId
                ? `决策地图 · ${nodes.find((n) => n.id === backNodeId)?.title || backNodeId}`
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
