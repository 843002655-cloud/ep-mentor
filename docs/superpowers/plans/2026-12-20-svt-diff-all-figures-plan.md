# 计划：例子库「全图展示 + 说明 + 出题」（svt-diff）

日期：2026-12-20　状态：待确认（未开工）

## 1. 现状与问题

- `examples.json` 现在 224 个例子：212 个有图、12 个无图（5 篇无内嵌图 + 7 个 background），**每个例子恰好 1 张图**（`figures` 数组永远只有 1 项）。
- 事实核查（对 224 篇原文 PDF 的探测）：
  - 203 篇能识别到 `Figure/Fig.` 图注块，共 **874 个图注块**（去重后估计约 750–850 张真正的 Figure）；189 篇有 ≥2 张图。
  - 已抽出的内嵌位图 1154 张（去重后 1070 张）。当前只取「图号提示页上面积最大的那一张」，所以病例的各步 ECG/腔内图/操作图大多被丢掉了。
  - 个别 PDF 的图是矢量图或图注块样式不规整（如 `p007` 有 3 个图注但 0 张内嵌位图），需要整页渲染裁剪兜底。

## 2. 目标

每个例子 = 一篇文献 = 一个完整「小病例」：

1. **展示**：该文献 PDF 里的所有 Figure（正文 Figure；PDF 内若含 Figure S* 也顺带），按 Figure 编号顺序展示，可点开看大图。
2. **说明**：每张图给中文图注（`caption_zh`，忠实原图注）+ 2–4 条解读要点（`note_zh`：这张图在教什么、看哪里、数值/标注含义）。
3. **出题**：每张图配 1 道四选一（问题、4 选项、答案下标、解析、一句话要点），出题只基于原文图注/全文，不改写事实、不编数字。
4. 原有的例子级「综合题」（stem/question/options/…）保留，作为该病例的总结题；无图的 background 例子维持现状。

## 3. 数据模型（草案）

```ts
type SvtFigureQuiz = {
  question: string;
  options: string[];      // 4 个，互不相同
  answerIndex: number;    // 0–3
  explanation: string[];  // 2–5 条
  takeaway: string;
};

type SvtFigure = {
  key: string;            // "fig1"… 稳定，用于进度存储
  src: string;            // /svt-diff/e001/fig1.webp
  label: string;          // "Figure 1" / "Figure S2"
  caption_orig?: string;  // 原文图注（英文），折叠显示
  caption_zh?: string;    // 中文图注
  note_zh?: string[];     // 解读要点
  quiz?: SvtFigureQuiz;   // 每图一题（无图/低价值图可无）
};
```

`SvtExample.figures: SvtFigure[]` 替换现有 `{src,label,caption_zh}[]`；新增字段全部可选，旧数据可平滑迁移。`reviewed` 仍按例子（后续可细到图）。

## 4. 管线

### 4.1 图片抽取（新脚本 `scripts/svt-diff/extract_figures.py`，PyMuPDF）

- 输入：`papers.json` 的 224 条 `primary_path`（含 pilot 10 篇），对每篇输出到 `E:\fk claude\SVT鉴别\figures\<pid>\`：
  - `figures.json`：每张图 `{key, label, page, bbox, file, w, h, caption_orig, panels?, source:"raster"|"render"}`
  - 图片文件：webp/png
- 做法：
  1. 用 `page.get_text("blocks")` 找图注块：行首 `Figure/Fig./FIGURE + 编号 + . : |` 且排除正文里的引用句（如「Figure 2 shows…」）；同一页/跨页续注合并（如 `FIGURE 4 | Legend on next page.` → 下一页）。
  2. 用 `page.get_image_info()` 拿内嵌位图 bbox；按「图片在图注上方/下方距离最近 + 同页」配对；同一图注的多个位图合并为一张 Figure（保留整图；不拆面板），小图标/logo（面积阈值）丢弃，按 md5 去重。
  3. 兜底：有图注但无位图（矢量图）→ 用 `page.get_pixmap(clip=区域)` 渲染该页图注附近的图区；实在找不到区域的渲染整页。
  4. 未配对到图注的较大位图：单独列为 `label:"原文图（未标注）"`，由 LLM 步骤判断是否保留。
- 先跑一遍出一份「体检报告」：每篇图数、无图注图数、重复图、低分辨率图、渲染兜底图数，供人工抽查。

### 4.2 逐图内容生成（新脚本 `scripts/svt-diff/generate_figure_content.py`，DeepSeek）

- 每篇 1 次调用（json_object，约 224 次，6 线程，预计 10–20 分钟；DeepSeek 费用估计几十元内）。
- 输入：文献全文（截断 ~20–24k 字）+ 该篇抽到的图列表（label、page、caption_orig）+ 现有例子要点（可选作锚）。
- 输出：每图 `{key, keep: bool, caption_zh, note_zh[2–4], quiz:{question, options[4], answerIndex, explanation[2–5], takeaway}, skip_reason?}`。
- 规则：
  - 图注/内容必须来自原文；数字必须原文出现；不编造；
  - `keep=false` 用于 logo、作者头像、纯装饰、无法出教学题的非医学图片（写原因）；
  - 每图题目必须依赖该图（看图才能答，或至少与该图内容直接相关），干扰项来自常见误判；
  - 选项长度接近、答案位置打散（沿用现有 seeded 打乱或 LLM 随机）；
  - 原文图注缺失时允许基于图旁正文推断，但要在 `note_zh` 标明「原图注未提取」。
- 校验器：字段/4 选项/answerIndex/非空；key 必须对得上抽取列表；不合法重试 2 次并记录失败。

### 4.3 组装与资源（改 `assemble_examples.py`）

- 把保留的图转 webp（最大宽 1200–1400、quality ~78）到 `public/svt-diff/<exid>/figN.webp`。
- 合并内容写回 `examples.json`（新 schema）；`figures` 为空则维持无图例子。
- 输出统计：图总数、平均图数/例、无题图数、失败篇数。

## 5. 页面与交互

- **例子库详情**（`ExampleLibrary.tsx`）：
  - 标题/出处/节点标签下方先展示病例背景（现有 `stem`）。
  - 逐张图卡片：`Figure N` 标签 → 图（**点击放大**，顺带补上 deferred minor）→ 中文图注 + 解读要点（`caption_orig` 折叠）→ 随图选择题（选项点选后显示对错、解析、要点）。
  - 全部图之后放原有「综合题」。
  - 节点跳转来时的「← 返回上一步」逻辑不变。
- **练习**（`QuizRunner.tsx`）：
  - 题库从「224 个例子各 1 题」扩展为「每图 1 题 + 每例综合题」，共约 1000 题；图题在练习页显示对应图片。
  - 进度存储 `svtdiff.progress.v2`：键为 `e001`（综合题）与 `e001#fig2`（图题）；读取到 v1 时迁移（v1 的 `e001` 直接沿用为综合题键）；错题列表同样支持新键。
  - 顺序/随机/错题模式、跳过 background 等逻辑保持。
- **AI 问答上下文**（`svt-diff-ask.ts`）：例子范围把各图的 `caption_zh`、`note_zh` 与 quiz 解析一并放入上下文；检索语料（`svt-diff-retrieval.ts`）把每张图作为一条 doc（标题含 Figure 编号），自由提问也能检索到图的内容。
- **校验**：`validateExamples` 更新 figures 校验（key 合法、src 前缀、quiz 结构）；data test 增加图数和字段完整度检查；figures 文件存在性测试沿用。
- **图片量**：~800 张 webp，按现有平均 ~90KB 估 **~70MB** 进 `public/svt-diff/`（GitHub 仓库会变大；推送时配合已有 bundle 流程）。如嫌大，可再降质量/宽度到 ~50MB。

## 6. 分期与验收

1. **P0 抽取**：写 `extract_figures.py`，全量 224 篇跑一遍 → 体检报告（图数分布、无图注、失败篇、抽查 5 篇缩略图）。
2. **P1 试点 10 篇**（挑 5 篇多图病例 + 5 篇综述/机制）：跑内容生成 → 抽 2–3 个例子给你看（图+说明+题）→ 调 prompt/阈值。
3. **P2 全量生成**：224 篇逐图内容 → 校验 → 组装 → 人工抽检（按 keep 比例、失败清单）。
4. **P3 前端**：数据模型、例子库详情、练习进度 v2、AI 上下文/检索、测试。
5. **P4 验收与上线**：`npm test`、`tsc`、`next build`、本地浏览器实查 → 部署 yovigo → 线上抽查（e001/多图例/background 例）。

## 7. 待你拍板

1. **题量形态**：推荐「每图 1 题 + 原综合题保留」（约 1000 题）；还是「只保留每图题，原综合题取消」？
2. **图片范围**：正文 Figure 全要；PDF 内的 Figure S* 顺带抽取（推荐）还是不要？
3. **展示方式**：图 + 中文说明直接展示，题作为随图自测（推荐，作答后出解析）；还是先图+题、答完才显示说明？
4. **图多的大综述**（如 21 张图的 ADR 综述）：全部展示+出题，还是设上限（如最多 12 张）？推荐全部。
