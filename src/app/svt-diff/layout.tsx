import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "室上速鉴别 · 从心电图到导管室",
  description:
    "互动决策地图 + 文献病例练习 + AI 问答：从体表心电图到导管室电生理检查的室上速鉴别。",
  openGraph: {
    title: "室上速鉴别 · 从心电图到导管室",
    description: "互动决策地图 + 文献病例练习 + AI 问答",
    url: "/svt-diff",
  },
};

export default function Layout({ children }: { children: React.ReactNode }) {
  return <>{children}</>;
}
