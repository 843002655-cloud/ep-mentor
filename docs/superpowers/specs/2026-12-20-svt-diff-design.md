# 室上速鉴别互动训练页（SVT Diff）设计文档

- 日期：2026-12-20
- 状态：待批准
- 载体：ep-mentor 新路由 `https://www.yovigo.cn/svt-diff`

## 1. 背景与目的

用户是电生理医生，希望把"室上速鉴别"整理成一张清晰的决策地图，并把个人文献库 `E:\公众号文章` 里收集的 250 篇相关文献**逐篇做成可练习的例子**，做成互动网页公开分享到 yovigo.cn（ep-mentor）。

一句话：**从体表心电图到导管室的鉴别流程图 + 250 道文献病例练习 + 陷阱卡片，同一个数据源的两副面孔。**

## 2. 目标 / 非目标 / 反目标

**目标**
1. 交互式决策地图：体表 ECG 层 → 导管室电生理层。每个节点可点开看 **判据 / 优势 / 局限 / ⚠陷阱（链接到例子）/ 依据**。
2. 例子库：250 篇文献每篇至少 1 个例子 = 原文原图 + 题干 + 问题 + 选项 + 答案 + 解析 + 出处；可按节点/标签筛选。
3. 练习模式：按主题/按节点/随机/错题重练；作答即反馈；错题可跳回对应流程节点。
4. 公开链接可访问（无需登录），手机优先，流程地图在手机上以"一步一步走"模式呈现。
5. 页面内 AI 问答（复用站点现有 DeepSeek 能力）：每个节点、每个例子、以及页面悬浮入口都能向 AI 追问；AI 带着当前节点/例子的上下文回答，答完题可一键"问 AI 为什么"。

**非目标**
- 不做登录、付费、评论、后台数据库；不用 Supabase。
- 不做英文版；不重画原图；不写免责声明（用户明确要求；出处引用仍保留）。
- 不做 AI 自动出题（题目一次性离线生成并校对后作为静态数据）。

**反目标（任何一条出现即算失败）**
- 题目答案/解析与原文不符，或凭空编造数字。
- 把个案特例写成常规路径，误导读者。
- 图片错配（配错图、裁到半张、带大段文字）。
- 手机上流程图不可读、页面加载慢（单页图片总量失控）。

## 3. 约束与前情

- 原图可直接搬运（用户声明文献为公开资料），但每条必须标出处：作者、期刊、年份、Figure 号。
- 技术栈：ep-mentor（Next.js 14.2.35 App Router + TypeScript + Tailwind），pm2，分支 `master`；本地 `E:\fk claude\ep-mentor` 与服务器同在 `ca46616`。
- 部署：`git push` → `ssh yovigo 'cd ~/ep-mentor && bash scripts/deploy-git.sh master'`（服务器上 `npm install` + `next build` + `pm2 restart`）。
- `src/middleware.ts` 只保护 `/admin`，新路由默认公开。
- CSP `img-src 'self' data: blob: https: http:`，站内图片放 `public/` 即可。
- 250 篇候选现状（2026-12-20 扫描）：
  - **清单（唯一权威来源）**：`docs/superpowers/specs/2026-12-20-svt-250-manifest.json`，250 条，字段 `name/path/pages/textchars/kind/imgs`。
  - **筛选规则**：遍历 `E:\公众号文章` 全部 PDF → 排除文件名含 `_dual_`（双语机翻副本）→ 文件名命中"室上速/室上性/心动过速/房速/房扑/预激/旁路/希氏束/拖带/折返/房室结/AVNRT/AVRT/accessory pathway/WPW/His-refractory/entrainment/reentr…"等纳入词 → 文件名命中"室性心动过速/室速/房颤/消融/脉冲场/起搏器/冠脉/术后/药物…"等排除词的剔除 → 按文件名去重 → 恰为 250 条。构建以该 manifest 为准，不重新筛选。
  - 全部有文字层；248 篇含嵌入图片；2 篇无图。
  - 粗分：约 78 篇"这是什么机制？"（EP Rounds / 机制题，天然适合出题）；约 174 篇含病例报告；约 76 篇初筛未见病例（综述/共识/技术/解剖），其中一部分仍需逐篇确认。
  - 近似重复 / 双语版本核对（2026-12-20）：
    - **68 篇**在同目录有 `_dual_` 中英双语副本。按首页 DOI 核对：63 篇 DOI 完全一致，4 篇只差 OCR 带上的出版社 logo 尾巴（`…Societylogo`/`…WILEYlogo`，同一 DOI），1 篇两边无 DOI（按首页题名同篇）。→ **确认是同一篇的重复内容**。只用英文原文（图干净、无译文覆盖），`_dual_` 不进例子。
    - 非 `_dual_` 文件里也有重复：英文原文 + 中文机翻（`_translated_…`，如"房室结动脉"一篇两版）、同一篇中文题名略有差异（如"长 RP 间期心动过速：其机制是什么"共 8 个文件）。按首页 DOI 核对：230 篇有 DOI 中出现 **21 组重复、多出 26 个文件** → 去重后约 **224 篇**；另有 20 篇无 DOI，按首页题名核对。
    - **合并规则**：同一 DOI 或同一首页题名 = 1 例，`source.files` 记全部文件，取图优先取英文原文（不取 `translated`/`_dual_`）。

## 4. 方案选择（已定）

| 方案 | 说明 | 结论 |
|---|---|---|
| **A. ep-mentor 新路由 + 静态 JSON + public 图片** | `/svt-diff` 一个 App Router 路由，数据静态导入，图片 `public/svt-diff/` | **选定**。域名、样式、部署链路现成；不依赖 DB/登录 |
| B. 独立静态页 | 另配 nginx location 或新 next 站点 | 多一套路由/证书/构建，无收益 |
| C. 塞进 Supabase 病例/quiz 系统 | 复用 cases/quiz 表与登录 | 重、依赖登录与 DB、样式与数据结构都不匹配 |

## 5. 页面与信息架构

顶部：标题「室上速鉴别 · 从心电图到导管室」+ 三个 Tab：**决策地图 / 例子库 / 练习**。

### 5.1 决策地图（交互流程图）

手机：逐步向导（每次显示当前节点 → 分支按钮 → 下一节点；顶部面包屑可回退）。
PC：同一状态机，可选显示整棵树的缩略总览。

主流程骨架（内容以 Josephson 7th ch07/ch08 + 2019 ESC SVT 指南为准，用户文献库作为"陷阱/特例"挂载）：

```
Gate 0：QRS 宽还是窄？(宽 QRS → 前门模块：室上速伴差传 / 预激 vs VT)
窄 QRS
 ├─ 不规则 → 房颤 / 房扑变比 / 多源房速 / 房速伴文氏 / 房室分离判断（体表层面为主）
 └─ 规则
     ├─ 体表 ECG 层
     │   ├─ 找 P 波：可见？房室关系？房室分离？
     │   ├─ 短 RP（RP<PR，RP<~70–90ms）：典型 AVNRT / 顺向 AVRT（短 RP 房速少见）
     │   ├─ 长 RP（RP>PR）：AT / 非典型 AVNRT / PJRT / 慢旁路 AVRT
     │   ├─ P 波形态与电轴（房速起源、AVNRT pseudo-r'/pseudo-S）
     │   └─ 终止/诱发方式、腺苷/迷走反应（辅助）
     └─ 导管室 EP 层
         ├─ 基线：AH/HV、逆传 VA 传导特性、能否诱发（程序刺激 ± 异丙肾）
         ├─ 心动过速中：His 不应期 PVC（单向判断/局限）
         ├─ 心室超速起搏 VOP：V-A-V / V-A-A-V（含 pseudo V-A-A-V 陷阱）
         ├─ ΔHA、SA-VA、起搏后回复间期
         ├─ His 旁起搏（基线判逆传路径）
         ├─ 心房期外刺激/重置（AT vs AVNRT），心房拖带
         ├─ 心房超速/心室拖带：PPI-TCL、隐匿性拖带（大折返房速/房扑）
         └─ 最终诊断：AVNRT（典型/非典型）、AVRT（顺向/逆向/PJRT）、
             局灶房速、大折返房速（房扑）、交界区心动过速、双房室结、窦房结折返
```

**节点详情卡**（点节点展开）：
- 判据（含数值/标准，写来源）
- 优势
- 局限 / 失败条件（如"His 不应期 PVC 必须确认真正落在 His 不应期"）
- ⚠ 陷阱：链接到例子库里相关的陷阱例子（按 `node_tags`）
- 依据：Josephson 7th 章节 / ESC 2019 指南页码

另有"**手段对照表**"子视图：每个 maneuver 一行（操作 / 判读标准 / 优势 / 局限 / 常见假阳假阴），由节点数据自动汇总。

> 原则：一个 maneuver 不单独定生死；V-A-V 要排 pseudo，AVNRT vs AVRT 要组合 ΔHA、最短 VA、His 不应期 PVC、His 旁起搏等。主干文字由 Josephson/指南整理，用户审。

### 5.2 例子库（250 例）

- 卡片列表：缩略图、标题、一句话要点、标签（节点、陷阱类型）、出处；支持搜索与按节点/类型筛选。
- 详情：原图（可点大图）+ 出处 → 题干 → 问题 → 选项 → 展开答案与解析（按要点列表）。
- 每例固定字段见 §7。

### 5.3 练习

- 模式：按主题/节点练；随机 20 题；错题重练。
- 流程：出示图 + 题干 + 问题 → 选 1 个选项 → 立即反馈（对/错、解析、出处）→ 下一题。
- 答错时给"回流程地图看对应节点"链接。
- 进度/错题存 `localStorage`（key 前缀 `svtdiff.`），无需登录。
- 深链：`/svt-diff?tab=practice&ex=e001` 直达某例；`?tab=map&node=lab.vop`。

### 5.4 AI 问答（复用 ep-mentor 现有 DeepSeek 链路）

- **入口**：
  - 节点详情卡底部：「问 AI：这个节点/这个 maneuver 还没懂」→ 带该节点上下文发问；
  - 例子详情 / 练习反馈后：「问 AI 为什么」→ 带该例的题干、选项、答案、解析、原文出处上下文；
  - 页面右下悬浮「AI 助手」：不带上下文的自由提问（"室上速鉴别"范围内）。
- **接口**：新增 `POST /api/svt-diff/ask`（App Router route），复用 `src/lib/deepseek.ts`（`deepseek` 客户端 + `DEEPSEEK_MODEL`）和站点现有配额/限流（匿名按 IP 每日 20 次，与 `/api/chat` 的 `ANON_LIMIT` 一致；是登录用户走站点现有 plan 额度也行——v1 统一按匿名 IP 配额即可）。
- **请求体**：`{ scope: "node" | "example" | "free", nodeId?: string, exampleId?: string, question: string, history?: {role,content}[] }`。
- **服务端上下文拼接（防提示注入）**：服务端只按 id 从 `nodes.json` / `examples.json` 取对应内容注入 system prompt，**不接受客户端直接传入上下文文本**；`free` 模式只给系统级角色设定。
- **system prompt 要点**：电生理教学助手；简体中文；结论先行、分点简短（≤300 字，除非用户要求展开）；基于给出的判据/解析推理，不编造数字，不确定就说"教材/指南中未明确"；不评价具体真实患者的诊疗决策。
- **输出**：SSE 流式（与 `/api/chat` 一致）或简单 JSON 非流式；v1 允许先非流式（简单稳），前端显示"思考中…"。
- **兜底**：无 `DEEPSEEK_API_KEY` 或上游报错 → 友好提示"AI 暂不可用"，不影响看题/做题；配额用尽提示"今日次数已用完，明天再来"。
- 不需登录；不把对话写库（仅本地组件状态）；CSP `connect-src` 已允许 `'self'`，无前端直连外部 API。


## 6. 内容管线：250 篇 → 250 个例子

工作目录：`E:\fk claude\SVT鉴别\`（清单、脚本、抽取中间产物）；成品数据进 ep-mentor 仓库。

1. **清单与去重**：以 manifest 的 250 行为输入。标题相似簇逐簇核对首页题名/DOI：确为同一篇 → 合并成 1 个例子（`source.files` 记多个文件）；不是同一篇 → 各留各的。产物 `papers.json`（id、文件名列表、路径、页数、图数、初判类型、去重依据）。最终"篇数"= 去重后唯一文献数（约 224–230），清单文件数与篇数的对应关系写进 `papers.json`。
2. **文本抽取**：PyMuPDF 抽全文 text + 每页文本块（判断图注位置）。
3. **结构化初稿（LLM 批处理）**：每篇输入正文（必要时含图注），按固定 JSON 输出：
   - 类型：`mechanism`（原文就是"机制是什么"题）/ `case`（病例报告→改写成 1 个问题）/ `review_point`（综述/技术/共识→就核心论断出"要点题"）/ `background`（与室上速鉴别无关，如消融功率、POTS：只做背景卡，不出题）
   - 题干（中文，≤180 字，保留原病例关键信息）
   - 问题（4 选 1；机制/诊断/下一步 maneuver/判读）
   - 解析（2–4 条要点；必须能在原文找到依据）
   - 一句话要点 `takeaway`
   - 标签：`node_tags`（流程图节点 id）、`trap_tags`（如 假阴性 / 假阳性 / 起搏前提未满足 / 机制误判）
   - 出处：作者、期刊、年份、卷页、DOI
   - 规则：不得编造原文没有的数字；原文有明确答案的必须以其为准；选项干扰项要来自常见误判。
4. **图抽取**：
   - 优先取 PDF 内嵌位图（含图注对应页）；矢量图/多面板图用页面区域渲染裁剪。
   - 每例选 1–2 张与问题直接相关的图；逐张目视/AI 质检：清晰、完整、不含大段无关正文、与图注匹配。
   - 统一转 webp（宽 ≤1400px，q≈80），路径 `public/svt-diff/<id>/fig1.webp`。
   - 总量目标 ≤ 40 MB。
5. **自动校验 + 人工审核**：
   - 自动：4 选项且恰 1 个正确；解析非空；图片存在；题干/问题非空；选项不重复；出处在原文可找到。
   - 我逐例抽查答案与解析对齐原文（机制题 100% 核对；病例/要点题 100% 核对答案句在原文出现）。
   - **审核流程（不卡上线）**：全量生成后即上线；未审例 `reviewed: false`，页面显示"待校对"小标；练习默认全量出题（含待校对）。用户在页面上看到问题直接告诉我（或给一份修改清单），我改 JSON 并翻 `reviewed: true` 重新部署。`reviewed` 由我按用户反馈修改，不设页内开关。
6. **分批**：先 10 例试点走通 → 用户看效果 → 全量 250 例批跑 → 审核。

## 7. 数据结构

```ts
type Example = {
  id: string;                 // "e001"… 按 250 清单顺序
  kind: "mechanism" | "case" | "review_point" | "background";
  title_zh: string;           // 例标题（可用文献题名中译）
  source: {
    citation: string;         // "Bhargav A, et al. Pacing Clin Electrophysiol. 2025;48:722-724."
    doi?: string;
    files: string[];          // 原始 PDF 文件名（去重合并时可有多个；追溯用）
  };
  tags: { nodes: string[]; traps: string[] };
  figures: { src: string; label: string; caption_zh?: string }[];
  stem: string;               // 病例/场景
  question: string;
  options: string[];          // 4 项
  answerIndex: number;
  explanation: string[];      // 要点列表
  takeaway: string;
  reviewed: boolean;
};

type MapNode = {
  id: string;                 // "ecg.short-rp" / "lab.vop" ...
  layer: "gate" | "ecg" | "lab" | "dx";
  title: string;
  parents: string[];
  criteria: string[];         // 判据
  advantages: string[];
  limitations: string[];      // 局限 + 失败条件
  refs: string[];             // 见下方"引用规范"
  examples?: string[];        // 由 Example.tags.nodes 反查，无需重复存
};
```

**引用规范（防编造）**：
- Josephson 只引到 **版次 + 章 + 节/标题**（如 `Josephson 7th ed., Ch.7 Supraventricular Tachycardias`），本项目手头的 `josephson-clinical-ep` skill 是摘要版、没有页码，**不写页码**。
- 指南引 `2019 ESC Guidelines for the management of patients with supraventricular tachycardia (Brugada J, et al. Eur Heart J. 2020;41(5):655-720)` + 推荐/章节编号；写节点前须核对原文（能取到指南全文时以原文为准，取不到就只写指南名/章节这种可核实的信息，不编页码）。

文件位置（ep-mentor 仓库）：
- `src/data/svt-diff/nodes.json`
- `src/data/svt-diff/examples.json`（或分片 `examples/e001.json`…）
- `public/svt-diff/e001/fig1.webp`
- `src/app/svt-diff/page.tsx` + `src/components/svt-diff/*`
- 导航入口：`src/app/tools/page.tsx` 或 Navbar 增加「SVT 鉴别」；页面 metadata + OG；`sitemap.ts` 加入 `/svt-diff`。

## 8. 实现与部署

- 纯前端静态数据；一个 client 页面 + 子组件（FlowMap / ExampleList / QuizRunner / AiAskPanel），样式沿用站点浅/深色体系。
- AI 问答：`src/app/api/svt-diff/ask/route.ts`（复用 `@/lib/deepseek`；服务端按 id 查数据拼上下文；匿名 IP 配额沿用 `api/chat` 的 20 次/天 逻辑，存储沿用现有 `rate-limit`/Supabase 或内存计数，按站点现有做法）。
- 练习状态 `localStorage`；URL searchParams 控制 tab/节点/例子。
- 部署：本地 commit + push（GitHub `843002655-cloud/ep-mentor`）→ ssh yovigo 执行 `deploy-git.sh master` → curl 验证 `/svt-diff` 200。
- 注意服务端现有 CSP `Cache-Control: public, max-age=3600, must-revalidate`，JSON/图片更新后最多 1 小时缓存生效（可接受）。

## 9. 分阶段

| 阶段 | 内容 | 交付 |
|---|---|---|
| P0 试点 | 主干节点 JSON（含判据/优势/局限）+ 10 个例子（优先"机制是什么"）+ 三 Tab 页面 + AI 问答入口 `/api/svt-diff/ask` | 上线看效果 |
| P1 全量 | 250 篇批跑结构化 + 抽图质检 + 自动校验 → examples.json + 图片 | 250 例全部可练 |
| P2 打磨 | 手段对照表、错题本、搜索、分享 OG 卡、手机端细节 | 完善 |

## 10. 验收标准

- `/svt-diff` 无需登录可访问，手机宽度 375px 下三 Tab 可用、无横向溢出。
- 决策地图可从 Gate 0 一路走到最终诊断；每个 lab 节点都有判据/优势/局限/关联例子。
- manifest 的 250 个文件全部有归属（去重合并的记在同一例的 `source.files` 里），去重后每篇文献都有对应条目（病例/机制/要点/背景四类之一）；非背景类有原图 + 题干 + 4 选项 + 答案 + 解析 + 出处。
- 抽查 20 例：答案、解析、出处、配图与原文一致。
- 练习模式作答反馈正常，错题重练与进度在刷新后保留。
- AI 问答：节点/例子里的「问 AI」能带着上下文得到中文回答；无 key 或超配额时有友好提示且不影响做题。

## 11. 我替你定的默认项（可改）

1. 250 个文件**全收**；`_dual_` 双语副本确认为重复不单独成例；同一篇的中文异名/机翻重复经首页 DOI 核对后合并为 1 例（`source.files` 记多文件，篇数约 224）；约 15–25 篇与鉴别无关的（消融技术、解剖、POTS 等）降级为"背景卡"不出题。
2. 路由 `/svt-diff`，不登录，进度存本地；不加入付费/会员限制。
3. 主干文本依据 Josephson 7th + ESC 2019 SVT 指南，文献库只做陷阱/例子；P0 先 10 例试点再全量。
4. 审核不卡上线：全量生成即上线，未审例带"待校对"标；用户反馈后我改 JSON 并置 `reviewed: true`。
5. 引用只写可核实的版次/章/节 + 指南编号，不写页码、不编造。
