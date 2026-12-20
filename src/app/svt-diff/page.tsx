"use client";

import { Suspense, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import AppLayout from "@/components/AppLayout";
import { usePageTitle } from "@/lib/hooks/usePageTitle";
import FlowMap from "@/components/svt-diff/FlowMap";
import nodesJson from "@/data/svt-diff/nodes.json";
import examplesJson from "@/data/svt-diff/examples.json";
import type { SvtNode, SvtExample } from "@/lib/svt-diff";

const nodes = nodesJson as SvtNode[];
const examples = examplesJson as SvtExample[];

function Inner() {
  usePageTitle("室上速鉴别");
  const router = useRouter();
  const sp = useSearchParams();
  const [nodeId, setNodeId] = useState(sp.get("node") || nodes[0].id);

  const go = (id: string) => {
    setNodeId(id);
    router.replace(`/svt-diff?tab=map&node=${id}`, { scroll: false });
  };

  return (
    <AppLayout>
      <div className="max-w-5xl mx-auto px-4 sm:px-6 py-6">
        <h1 className="text-2xl sm:text-3xl font-bold font-serif text-[#1A2332] dark:text-slate-100 mb-1">
          室上速鉴别 · 从心电图到导管室
        </h1>
        <p className="text-sm text-[#6B7F96] dark:text-slate-400 mb-4">
          一步一步走：体表心电图线索 → 导管室起搏 maneuver → 最终诊断
        </p>
        <FlowMap
          nodes={nodes}
          examples={examples}
          currentId={nodeId}
          onNavigate={go}
          onOpenExamples={(id) => go(id)}
          onAskAI={(id) => go(id)}
        />
      </div>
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
