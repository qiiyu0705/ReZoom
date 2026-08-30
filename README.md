# 璃朱 ReZoom（v1.1）

蛋白质序列可视化浏览器，专为化学生物学研究者设计。支持多序列比对、UniProt 自动获取、特征注释浏览、pLDDT 置信度曲线、PDB 结构映射、BLAST 分析、理化性质保守性分析、分子克隆工具、AI Agent 自主操作与**可溯源分析**，以及出版级导出。

> **v1.1 与 v1.0 的主要区别**：AI Agent 从 26 个工具升级到 **38 个**（新增 6 个只读 Query 工具，强制 AI「先查后答」）；新增**计划模式 / 思考模式**、**上下文瘦身**、**工具调用透明化**与**工具消息全面双语化**；并构建了**验证闭环**（让 AI 的每条结论都能追溯到一次真实数据读取，见下方『🤖 AI Agent 架构』）。**「无义标签（ATGC 自定义）」功能在本版本暂时剥离**，开发中。

[![License: MIT](https://img.shields.io/badge/License-MIT-green.svg)](LICENSE)
[![Language: JavaScript](https://img.shields.io/badge/Language-JavaScript-blue.svg)](index.html)
[![Platform: Browser](https://img.shields.io/badge/Platform-Browser-ff69b4.svg)](build/ReZoom.html)
[![i18n: 中文 / English](https://img.shields.io/badge/i18n-中文%20%2F%20English-orange.svg)](README_EN.md)

## 📸 截图

![璃朱 ReZoom 主界面](docs/screenshot.png)

> 主界面截图：打开单文件版 `build/ReZoom.html` 后的初始状态。导入数据后即可查看序列、特征与比对。

---

## 📦 快速开始

下载单文件版 [`build/ReZoom.html`](build/ReZoom.html)，**双击用浏览器打开即可** —— 无需服务器、无需安装、可离线使用。

### 🤖 用 AI 快速上手（推荐）

右侧 AI 面板支持用**自然语言**直接操作画布，例如（仅为部分示例）：

| 说 "帮我…" | 它会自动 |
|------------|---------|
| `加载 O00469` | 搜索 UniProt 并加载序列 |
| `对齐所有序列` | BioMSA 渐进式多序列比对 |
| `开启氨基酸着色` | AA 化学性质着色 |
| `显示 pLDDT` | AlphaFold 置信度曲线 |
| `隐藏 200 到 600 位` | 折叠指定区间 |
| `H666 在比对里是第几列` | 调只读工具查真实对齐列号 |
| `反向翻译` | 计算 DNA 序列 |
| `导出报告` | 生成完整分析报告 |

- 支持**多步骤工作流**：`"加载 O00469 和 Q02809，对齐，然后隐藏 200-600 位"`。
- AI 共可调用 **38 个工具**（32 个动作类 + 6 个只读 Query 类，详见下方『🤖 AI Agent 架构』），覆盖加载、比对、着色、分析、克隆（含引物设计 / 理化性质）、折叠、导出等 —— **欢迎多用、多测试 AI 对齐，并把实测体验反馈给我们！**
- 首次使用需先在「设置 ▸ AI 助手配置」填入 API Key。

### 加载数据

**方式一：搜索 UniProt Accession（推荐）**
1. 在侧边栏搜索框输入 Accession 号（如 `Q02809`），回车
2. 自动下载 FASTA 序列 + UniProt JSON 特征
3. 支持批量输入：`Q02809, O00469, O60568`

**方式二：拖放本地文件**
1. 拖放 FASTA（`.fasta`/`.fa`）和 UniProt JSON 特征文件（`.json`）到画布区域
2. 也可点击侧边栏回形针图标 📎 选择文件

---

## 🎯 功能总览

### 可视化
| 功能 | 说明 |
|------|------|
| 多序列轨道 | 无限画布，缩放/平移/迷你地图 |
| 区域特征 | 色条显示（Domain, Chain, Disulfide 等） |
| 点位特征 | 三角形/菱形标记（Active site, Glycosylation 等） |
| 桥接特征 | 两点间弧线（Disulfide bond） |
| 氨基酸着色 | 按化学性质分类 |
| 保守性着色 | 一致度/AMAS 理化性质 |
| 比对热力图 | 滑动窗口平滑显示 |
| 框选序列 | Shift+拖拽，底部工具栏操作 |
| **区域折叠** | 隐藏无关区间，保留对齐列位置 |

### 全局对齐
- **BioMSA** 渐进式多序列对齐（纯 JS / MIT 协议，© 2021 Paul Pillot，[npm: biomsa](https://www.npmjs.com/package/biomsa) / 24KB）
  - 树引导渐近式 + profile-profile 比对策略
  - BLOSUM62 替换矩阵 + 对角线启发式加速
  - BAliBASE R1-5 评测 **SP=0.7212**（386 例；Sum-of-Pairs 越高越好，低于 MAFFT 的 **0.8518**；作为纯前端 JS 引擎已属合理表现，且随 AI / 参数调优仍有提升空间，欢迎多用 AI 对齐并反馈实测）
- 回退：Needleman-Wunsch + 仿射 gap 惩罚 + 特征锚点加权
- **MAFFT 高质量比对（可选增强，需联网）**：对齐下拉菜单「🌐 MAFFT 高质量比对」调用 EBI 在线 MAFFT（Job Dispatcher REST）对画布全部序列执行高质量比对，BAliBASE R1-5 **SP=0.8518**（vs 内置 0.7212），适合大蛋白 / 远缘序列；服务不可达时明确报错并建议回退 `autoAlign`。Agent 工具 `runMafft` 与 UI 入口同路径。
- **对齐模式**：由 BioMSA 自动完成（支持全/局部比对与「重置对齐」）；不再提供手动插入/删除 gap 的编辑模式，区域微调请改用「区域折叠」功能

### 分子克隆
1. 创建工作序列 → 添加替换/缺失/标签
2. 反向翻译 → 密码子高亮 → DNA 导出
3. 扩展标签：His6/FLAG/GST/MBP/StrepII/SUMO 等
4. **标签内联显示**：工作序列的 N 端 / 内部 / C 端标签在对齐视图中作为新列内联呈现，便于直观核对插入位点
5. **缺失 / 截断标记模式**：以删除线标记残基并保留原位（位置闭合），仅当反向翻译勾选「应用缺失/截断」时才真正移除残基
6. **设计引物**：克隆面板「🧬 设计引物」区块——`amplify` 模式按氨基酸区间生成正/反向引物对；`mutagenesis` 模式自动检测工作序列突变位点生成 QuikChange 风格重叠引物。Tm 用 **SantaLucia nearest-neighbor 热力学模型**（非 Wallace 估算），GC% 40–60 / 3′ GC clamp / 发夹-二聚体启发式质检
7. **理化性质**：克隆面板「⚖️ 理化性质」区块——分子量 / 理论 pI / ε280 / GRAVY 确定性计算（本地纯函数、零网络），与 ExPASy ProtParam 全值匹配校准（pI 9.36/6.33、MW 16238.65/43653.18 等）；纯氨基酸值，不含 PTM/糖基化修正
8. **删除标签**：克隆面板「删除标签」/ Agent 工具 `removeTag` 均可移除已插入标签或自定义序列，序列与后续坐标自动回退

> 注：v1.1 **暂不支持**「无义标签（ATGC 自定义）」——该功能在本版本剥离，目前为开发中状态。其余克隆标签（His6/FLAG 等）不受影响。

### 导出
| 功能 | 格式 | 说明 |
|------|------|------|
| 出版级 PNG | `.png` | 白底 + 图例 + 可调倍率（1×–6×），支持紧凑模式和元素开关（pLDDT/PDB/特征/热力图/迷你地图）；导出范围可选「整条序列（连续）」或「当前视图」 |
| 交互式快照 | `.json` | 完整状态保存/恢复，支持拖入 |
| 完整分析报告 | `.html` | 序列/特征/比对/AI 对话全包含 |
| 对齐 FASTA | `.fasta` | 含 gap 的多序列 FASTA |

### 中英文切换
- 工具栏「中/EN」按钮，所有 UI 同步切换
- 偏好自动保存至 localStorage
- 切换语言时，已打开的对话框会即时重渲染为新语言，且用户输入与勾选状态均保留（输入型对话框通过 `data-i18n` 静态刷新，避免覆盖表单内容）
- **AI 执行过程中禁止中途切换语言**，避免同一轮回答中英混杂

### 深色/浅色主题
- 深色：背景 `#0b0d13` + 青绿 `#00d4aa`
- 浅色：背景 `#f5f6fa` + 深蓝 `#1a5bbf`

---

## ⌨️ 键盘与鼠标操作

| 操作 | 效果 |
|------|------|
| 滚轮 | 水平左右平移 |
| Ctrl+滚轮 | 缩放 |
| 鼠标拖拽 | 平移视图 |
| Shift+拖拽 | 框选区域 |
| 点击框选区域 | 底部操作栏（复制/局部比对/添加特征/隐藏） |
| 点击 ⋯ | 底部操作栏（展开隐藏区域） |
| Ctrl+Z / Ctrl+Shift+Z | 撤销/重做 |

---

## 🤖 AI Agent 架构

### 工作流程

```
用户输入 → Agent 循环 (max N 轮，默认 10)
  ├─ 构建消息（system prompt + 画布状态 + 历史）
  ├─ API 调用（Function Calling）
  ├─ 执行 1~N 个工具 → 结果注入 → 继续
  └─ 合成摘要 → 回复用户
```

### 38 个可调用工具

**只读 Query 工具（6 个，全部本地、不联网）**

| 工具 | 说明 | 联网 |
|------|------|------|
| `getCanvasState` | 画布精简状态快照（蛋白数 / 对齐状态 / 特征数 / 选区 / 工作序列 / 隐藏区间） | 否 |
| `getResidueContext` | 单点残基身份 / 化学分组 / 特征 / 跨家族同列对应 | 否 |
| `getFeaturesInRange` | 区间内全部特征 | 否 |
| `getConservationScore` | 逐列保守性（参考 identity% / 众数 / 各蛋白残基 / AMAS 分数 0-1），≤200 列 | 否 |
| `getSequenceWindow` | 序列窗口（可选 flank），≤500 残基 | 否 |
| `computeProteinProps` | 理化性质确定性计算（MW / 理论 pI / ε280 / GRAVY），工作序列优先，可指定区间；本地纯函数、零网络 | 否 |

**动作类工具（32 个，修改画布）**

| 类别 | 工具 | 说明 |
|------|------|------|
| 数据获取 | `fetchUniProt` | 加载序列+特征 |
| | `togglePLDDT` / `togglePDB` | 结构数据 |
| | `runBlast` | UniProt 同源搜索 |
| | `searchPubMed` | PubMed 文献搜索（默认 esummary 元数据；可升到 efetch 取摘要） |
| 对齐 | `autoAlign` / `localAlign` / `resetAlignment` | 全/局部比对 |
| | `runMafft` | EBI 在线 MAFFT 高质量比对（需联网） |
| 着色 | `toggleAAColoring` / `toggleConservationColoring` | |
| | `toggleConservationMode` | 一致度/AMAS |
| 分析 | `showDiffTable` / `showAlignmentReport` | |
| | `showFeatureStats` / `showSimilarityMatrix` | |
| 克隆 | `createWorkingSeq` / `reverseTranslate` | |
| | `insertTag` / `replaceResidue` / `deleteRegion` | |
| | `designPrimer` | 引物设计（amplify / mutagenesis，NN 热力学 Tm） |
| | `removeTag` | 移除已插入标签/自定义序列，坐标自动回退 |
| 折叠 | `hideRegion` / `showRegion` | 区域隐藏/展开 |
| 视图 | `toggleTheme` / `exportPNG` | |
| | `toggleLanguage` | 中英文切换 |
| 调试 | `exportAgentLog` | 调用日志 |
| 数据编辑 | `addCustomFeature` / `addCustomLabel` / `removeProtein` | |

> **联网依赖**：仅 `fetchUniProt` / `runBlast` / `searchPubMed` / `runMafft` 四个动作类工具需要联网（端点分别为 `rest.uniprot.org`、`ebi.ac.uk` + `rest.uniprot.org`、`eutils.ncbi.nlm.nih.gov`、`ebi.ac.uk`）。其余全部为本地操作，双击 `build/ReZoom.html` 即可离线使用。

#### `searchPubMed`：两级检索粒度

PubMed 检索走 NCBI E-utilities，分两档，**默认轻量、按需加深**——既省请求额度，又保证需要时能读到论文实际内容：

| `detail` | 走的接口 | 返回内容 | 何时用 |
|---|---|---|---|
| `summary`（**默认**） | `esearch` + `esummary` | 标题 / 作者 / 期刊 / 年份 / DOI（**不含摘要**） | 只需"有哪些文献"、列参考列表、做引用核查 |
| `full` | 上述 + `efetch`（`retmode=xml`） | 再加每篇的**摘要**（结构化摘要的 BACKGROUND/METHODS 等分段也保留） | 需要"这篇讲了什么"、核心结论、实验方法 |

升级由 AI 自主判断：**当你问到论文的具体内容（结论、方法、发现），或明确要求看细节时，它会自己设 `detail="full"` 去 `efetch` 抓摘要，无需你逐条提醒**；你也可以在对话里直接说"把摘要调出来"来触发。`efetch` 万一失败，工具会降级为仅返回元数据并在返回信息里说明，不会让整次检索失败。

### 验证闭环：为什么可以信任 AI 的结论

用 LLM 做科研分析，最大的风险不是"答错"，而是**答得像真的**——语气笃定、格式漂亮、数字是编的。ReZoom 不靠"提示词请模型别瞎编"来解决这件事：**验证由 executor 层在代码层面强制注入，与 LLM 是否遵循 prompt 指令无关。**

#### 代码层强制执行（不依赖 LLM 配合）

| 机制 | 实施层 | 防止什么 |
|------|--------|---------|
| **stateDiff 强制注入** | `agent-executor.js` 在每次工具调用前后各抓一次画布快照，diff 后**直接挂到返回值里**（line 124-136）——LLM 无法跳过、无法伪造 | 模型以为自己执行了但什么都没发生；模型对效果产生幻觉 |
| **执行失败自动回滚 Undo** | `agent-executor.js` 检测工具抛出异常且 undo 栈确实被推进后，自动调用 `undo()` 回退（line 139-145）——即使 LLM 不处理错误，状态也不会汚染 | 半个操作失败留下残废状态 |
| **连续相同调用自动终止** | `agent-engine.js` 对两轮连续完全相同的工具调用签名立即中断循环（line 217-224 / 263-270）——不依赖 LLM 自己"意识"到死循环 | LLM 陷入重复调同一工具的死循环 |
| **plan 门控**（`auto` 档） | `auto` 模式下，Agent 首轮只出计划文本、**不能调工具**；随后自动继续执行——门在代码层，不在 prompt | LLM 在复杂/不可逆任务中未展示计划就直接动手 |

#### Prompt 层引导（补充分工）

- **「先查后答」规则**：6 个只读 Query 工具全部标注 `[READ-ONLY]`；system prompt 写死——保守性、跨家族残基对应、区间特征、理化性质等分析问题**必须先调 Query 工具取数**。
- **身份核对（VERIFY）规则**：加载蛋白后按**名称 / 物种 / 长度三要素**核对用户请求（任一不符即判定 accession 错误，禁止把加载蛋白的数据当请求蛋白报告）；**家族相似名严格区分后缀**（THBS1/THBS2、COL1A1/COL4A1 等，禁止把加载的蛋白改名报告）；无效/未识别 accession 明说、禁止编造；**用户断言的功能/疾病/文献结论先检索验证**、查不到标 `[未核实]`。
- **上下文瘦身（反向接地）**：逐残基比对映射数组已从 prompt 中移除（省约 78% token）。模型手上根本没有那份数据——想答只能真去查。序列超过 3000 aa 时，序列本体也不再内联。
- **工具调用透明化**：每次调用就地渲染为折叠块，**按发生位置穿插在正文之间**。点开可见完整 JSON——参数、返回值、`stateDiff`。青色左��条 = Query（只读），琥珀色 = Action（改画布）。
- **自检提示**：prompt 引导 LLM 在动作操作后调用 `getCanvasState` 核对——但即使 LLM 不做这一步，`stateDiff` 已经挂在返回值里了。
- **撤销权归用户**：AI 面板有 `↩ 撤销`，与主界面**共用同一个撤销栈**。`undo` **故意不做成 Agent 工具**——撤销权只在你手上，LLM 不能自作主张回滚你的操作。

> **关键设计原则**："LLM 能做什么"由工具注册表决定；"LLM 不能拒绝什么"由 executor 层强制注入决定；"LLM 不能撒谎说做了"由 stateDiff 的事实记录决定。三个层级各自独立、互不依赖。

这套闭环由回归测试锁住，其中直接相关者：

| 测试 | 锁住什么 |
|------|---------|
| `regress_plod_golden` | 真实 PLOD1/2/3 序列跑出的精确结论：H666 → 第 686 列、逐列保守性 100%。答案变了就红 |
| `regress_context_slim` | 瘦身无损——从 prompt 拿走的信息，经工具仍能一字不差取回 |
| `regress_tool_transparency` | 调用日志必须带参数、返回值与 `stateDiff`——不是"prompt 要求"，是输出格式的硬断言 |
| `regress_render_order` | 工具块按调用位置穿插，不许堆到顶部 |
| `regress_phase3` | 撤销与全局栈共享；`undo` 不得出现在工具注册表里 |
| `regress_agent_query` | 6 个 Query 工具参数校验、返回格式、边界行为——强制取数链路完整 |
| `regress_grounding` | 自检闸门——Agent 声称的残基坐标必须落在实际区间内，参考序列直接返原值 |
| `regress_plan_confirm` | 计划模式两档（off/auto，旧值 confirm 回落 auto）+ 思考模式降级——plan 门控在代码层 |

### AI 设置项

在「设置 → API 密钥配置」里：

| 项 | 说明 |
|----|------|
| API Key / 接口地址 / 模型 | 兼容 OpenAI Chat Completions 协议的任意端点 |
| 退出时清除密钥 | 勾选后密钥只存内存，不落 localStorage（公共电脑用） |
| **计划模式** | `off`（默认，直接执行）/ `auto`（先展示计划、自动继续执行）；`auto` 兼顾透明与心流，适合复杂/多步任务 |
| **思考模式** | 默认开启；请求体自动带 `thinking` 参数，端点不支持时自动降级重试，不打断新手 |
| **Agent 最大轮次** | 5 / 10 / 15，默认 10。单次回答中最多连续调用工具的轮数；坏值自动回落 10 |

---

## 🐛 已知问题

- `file://` 协议下浏览器不支持 `crypto.subtle`（不影响核心功能）。
- **PDB 二级结构映射**：依赖 SIFTS API 将 PDB 残基映射到 UniProt 坐标；API 不可用时会降级，二级结构显示可能不准确。
- **隐藏区域与全局对齐 / pLDDT 互动**：多序列各自隐藏不同区间后重对齐，相交区间可能留空白；属显示层压缩的设计局限，非崩溃。
- **无义标签（ATGC 自定义）**：v1.1 已剥离，特征下拉的「🧬 无义标签」选项不生成；若尝试选择会提示「已在 v1.1 中剥离（开发中）」。

---

## 🔒 安全

本工具会读取本地文件、从 UniProt 下载 JSON、加载快照（`.json`）并支持自然语言 AI 操作。为防止恶意/被篡改文件或构造的特征注入脚本（**存储型 XSS**），并采取纵深防御：

1. **入口拦截**：加载快照、解析 UniProt 特征、手动添加特征（表单与文件）时，扫描特征文本字段（`type` / `description` / `featureId` / `ligand` / `evidences` 等）是否含脚本载荷（`<script`、`<svg onload>`、`on\w+=` 事件处理器、`javascript:` / `data:` / `vbscript:` 等）。命中则拒绝导入并提示。
2. **渲染转义**：所有特征信息插入页面 HTML 前均经 `escapeHtml` 转义，确保即使绕过拦截也不会执行。
3. **快照序列化白名单**：导出快照会完整序列化 `_mods` / `_baseFeatures` 并做类型/坐标白名单校验 + `modHasXss()` 脚本扫描 + 旧模型迁移，导入侧同样校验，防止构造数据触发脚本或丢失编辑。

> 入口拦截只针对**明确危险**的脚本载荷，**不会误伤**真实生物注释中的 `<`、`>`、`&`（如 `R>K`、`pH<7`、`A&B`）。

⚠️ **AI API Key 以明文存储于浏览器 `localStorage`**（除非勾选「退出时清除密钥」）。请勿在公共/共享设备上配置（「设置」界面已对此给出警告）。

---

## ⚠️ 免责声明 / Disclaimer

⚠️ 本工具仅用于**科研与教学目的**，**不可用于临床诊断、医疗决策或任何健康相关的判断**。所有多序列比对、特征注释、结构映射与 AI 生成的结果仅供参考；使用前请结合原始文献与实验数据自行核实。

---

## 💬 反馈 / Bug 报告

本项目仍在 **持续开发中** —— 欢迎任何使用反馈、Bug 报告或功能建议，每一条都会帮助工具变得更好！

- **应用内反馈入口**：点击右上角「设置 ▸ 反馈 / 建议」，会自动打开反馈页面。
- **GitHub Issues（推荐）**：在仓库提交 Issue 报告 Bug 或建议功能（反馈入口已指向 `https://github.com/qiiyu0705/ReZoom/issues/new`）。

---

## 🚧 未来计划 / Roadmap

本项目仍在 **持续开发中**，以下方向已在规划 / 进行中 —— 欢迎在 Issue 中投票或补充你最想要的功能：

- **无义标签（ATGC 自定义）**：该功能在 v1.1 中暂时剥离，目前为开发中状态。
- **完整版密码子优化**：现有 `host='ecoli'` 按 E. coli 密码子偏好表选码（基础版）；规划 GC 平衡 / mRNA 二级结构优化。

---

## 📚 如何引用 / Citation

如果本工具对你的研究有帮助，欢迎在论文中引用：

```bibtex
@software{He2026ReZoom,
  author    = {He, Qiyu and He, Qizhen},
  title     = {璃朱 ReZoom: Protein Sequence Visualization Browser},
  year      = {2026},
  publisher = {GitHub},
  url       = {https://github.com/qiiyu0705/ReZoom},
  note      = {MIT License}
}
```

---

## 🔧 技术架构

### 文件结构

```
ProteinVisualizer_OpenSource/
├── index.html                   ← 开发模式，加载 26 个 JS 文件（1 个 lib + 25 个 modules；样式内联于 `<style>`）
├── lib/
│   └── biomsa.js                ← BioMSA 渐进式对齐库（© 2021 Paul Pillot, MIT；文件头含完整许可声明）
├── modules/
│   ├── i18n.js                  ← 国际化引擎（400+ 翻译键）+ 全局 L() 双语辅助
│   ├── constants.js             ← 常量、特征类型、AA 着色、密码子表
│   ├── misc.js                  ← 全局变量、hiddenRanges、escapeHtml、looksLikeXss/featureHasXss/modHasXss（XSS 防护）、computeGlobalEmptyRanges
│   ├── undo.js                  ← 撤销/重做
│   ├── features.js              ← 特征选择逻辑
│   ├── features-ui.js           ← 框选添加特征 UI
│   ├── clone.js                 ← 分子克隆、工作序列、反向翻译（gap-based）、DNA 导出
│   ├── fetch.js                 ← 数据获取（UniProt/PDB/SIFTS/Blast）、文件拖入、列表渲染
│   ├── alignment.js             ← 对齐 FASTA 导出
│   ├── export.js                ← 导出功能 + 快照序列化与白名单校验
│   ├── biomsa-align.js          ← BioMSA 适配器
│   ├── mafft-align.js           ← EBI MAFFT REST 封装（在线高质量比对）
│   ├── primer.js                ← 最近邻 Tm / 引物质检 + 生化纯函数
│   ├── biochem.js               ← 理化性质计算函数（MW / pI / ε280 / GRAVY）
│   ├── viewer.js                ← ProteinViewer 主类（渲染引擎 + 特征管理 + Smith-Waterman + 闭合压缩）
│   ├── viewer-features.js       ← 特征交互（含双语化消息）
│   ├── viewer-alignment.js      ← 对齐相关视图
│   ├── viewer-export.js         ← 出版级 PNG 导出（整条/视口范围）
│   ├── viewer-ui.js             ← 工具栏 / 统计面板 / 交互
│   ├── viewer-init.js           ← 初始化入口
│   ├── agent-tools.js           ← 工具注册表（38 个工具）+ L() 双语化 message
│   ├── agent-executor.js        ← 工具解析器 + 执行器（夹 stateDiff）
│   ├── agent-engine.js          ← Agent 循环核心（计划/思考模式、降级重试、reasoning 收集）
│   ├── ai-assistant.js          ← AI 上下文、system prompt（验证闭环规则）
│   └── ai-workflows.js          ← 预设工作流（overview / mutation）
├── build/
│   └── ReZoom.html   ← 单文件发布版（约 823 KB / 14753 行）
├── rebuild.py                   ← 构建脚本（支持 lib/*.js；INCLUDE_NONSENSE 开关控制无义标签是否编入）
├── tests/                      ← 13 套 jsdom 回归（403 断言全绿）
├── benchmark/                  ← BALiBASE 评测脚本（自有代码，数据需从官方获取）
├── sample_data/                ← 手工试用 FASTA / 特征 JSON（含边界用例）
├── test_data/                  ← UniProt 标准序列（P11532、Q5VST9 等）
├── test_fixtures/              ← XSS / 特殊 accession 等安全用例
└── README.md
```

### 加载顺序（⚠️ 关键）

```
lib/biomsa.js → i18n.js → constants.js → misc.js → undo.js → features.js →
features-ui.js → clone.js → fetch.js → alignment.js → export.js →
biomsa-align.js → mafft-align.js → primer.js → biochem.js → viewer.js →
viewer-features.js → viewer-alignment.js → viewer-export.js →
viewer-ui.js → viewer-init.js →
agent-tools.js → agent-executor.js → agent-engine.js → ai-assistant.js → ai-workflows.js
```

---

## 🧪 开发与测试

### 构建单文件

```bash
# 从模块构建单文件（INCLUDE_NONSENSE=False 时不编入无义标签模块）
python3 rebuild.py
```

### 回归测试

项目提供 **19 套 jsdom 无头回归脚本**（无需浏览器，加载 `build/ReZoom.html` 后自动跑断言），共 **484 条断言全部通过、0 失败**：

| 脚本 | 覆盖 |
|------|------|
| `regress_manual.js` | 手动比对模式移除后的核心回归：双序列自动比对、undo/redo/reset/export |
| `regress_securityfix.js` | 安全修复回归：XSS 入口拦截 + 渲染转义、拖拽快照导入、alignmentState 白名单、快照 `_mods` 序列化校验 |
| `regress_modal_container.js` | 弹窗容器残留回归：API-Key 对话框关闭后容器状态正确复位 |
| `regress_agent_query.js` | 6 个只读 Query 工具的参数/返回/边界 |
| `regress_tool_transparency.js` | 工具调用块必须带参数、返回值与 `stateDiff`，且落在气泡内部 |
| `regress_render_order.js` | 工具块按调用位置穿插，长签名不撑破气泡 |
| `regress_context_slim.js` | 上下文瘦身确实发生且无损（PLOD 精确结论仍可经工具取回） |
| `regress_phase3.js` | 撤销入口/轮次上限设置化、`undo` 不在工具注册表 |
| `regress_plod_golden.js` | 真实 PLOD1/2/3 序列精确结论（H666→列 686、逐列 100% 保守性） |
| `regress_grounding.js` | 引用锚点 / 自检闸门（区间声明核对、参考序列直接返回） |
| `regress_plan_confirm.js` | 计划模式两档 + 思考模式降级 + 语言跟随原始提问 |
| `regress_tool_i18n.js` | 工具 message 全面双语化、AI 执行中禁止切换语言 |
| `regress_export_closure.js` | 导出「应用缺失/截断」真正闭合 + 整条/视口范围解耦 |
| `regress_ws_export.js` | 工作序列 JSON 导出为 UniProt 特征形式；自定义颜色/替换标注导出导入往返；恶意 color 防护；**快照导入**（pretty 美化格式与压缩格式均须成功） |
| `regress_toggle_set.js` | 开关类工具幂等 set 语义（`enable:true` 恒开 / `enable:false` 恒关 / 无参仍 toggle） |
| `regress_primer.js` | 引物设计单测：NN 热力学 Tm、GC%、长度–Tm 单调性等 |
| `regress_async_toggle.js` | 开关工具返回 Promise（P3）+ 前置标注 + 统一 schema |
| `regress_agent_error_path.js` | Agent 错误路径：401 鉴权 / 429 限流给出清晰错误，且不泄漏 `getReader` 等内部字样 |
| `regress_agent_two_round.js` | 多轮请求：thinking 回传被拒（400）与第二轮正常流式（200），请求次数正确 |

运行（首次需本地安装 `jsdom` 测试依赖）：

```bash
cd ProteinVisualizer_OpenSource
npm install jsdom     # 仅首次：安装无头测试依赖
node tests/regress_securityfix.js
```

全部输出 `PASS` 且退出码为 `0` 即通过。运行期出现的 `WINDOW ERROR: viewer.markDirty` 等是无头环境噪声，不影响断言结果。

### 示例数据 (`sample_data/`)

`sample_data/` 收录一批手工试用的 FASTA / 特征 JSON，覆盖正常与边界用例，可直接拖入应用试用：

| 文件 | 说明 |
|------|------|
| `standard.fasta` / `standard_2.fasta` | 标准正常序列 |
| `multi_sequence.fasta` | 多条序列（一次载入多个条目） |
| `large_10mb.fasta` | 大文件压力测试（约 10 MB） |
| `invalid_aa.fasta` | 含非法氨基酸字符（鲁棒性测试） |
| `empty.fasta` | 空文件 |
| `blank_lines.fasta` | 含空行 |
| `encoding_error.fasta` | 编码错误 |
| `missing_header.fasta` | 缺失 FASTA 头行 |
| `L*.fasta` / `Z-LH2b.fasta` | 样本蛋白序列 |
| `L*_ActiveSite.json` / `L*_PTM.json` / `ZLH1_ActiveSite_*.json` | 对应活性位点 / PTM 注释，含两个特意构造的错误样例：`_no_seqnum`（缺序列号）、`_wrong_pos`（位置越界） |

> 另有 `test_data/`（P11532、Q5VST9 等 UniProt 标准序列）与 `test_fixtures/`（XSS、特殊 accession 等安全用例）随仓库提供。

---

## 👥 作者 / Authors

- **He Qiyu** —— 工具的设计与主要开发。
- **He Qizhen** —— 共同作者，协助大量 bug 测试与功能验证，本项目的稳定性离不开他反复的试用与反馈。

## 🙏 致谢 / Acknowledgements

- 感谢 **He Qizhen** 在测试与验证阶段的大量投入，使工具趋于稳定可靠。

---

## 📄 许可证

本项目以 **MIT License** 发布。

- 项目主许可：[`LICENSE`](LICENSE)（Copyright © 2026 He Qiyu, He Qizhen, The University of Hong Kong）
- 第三方依赖许可（BioMSA 等）：[`THIRD-PARTY-NOTICES.md`](THIRD-PARTY-NOTICES.md)

⚠️ 比对引擎 **BioMSA** 为 Paul Pillot 所有的 MIT 许可第三方库（npm: `biomsa`，打包于 `lib/biomsa.js`），其版权与许可声明见 `THIRD-PARTY-NOTICES.md`，随本项目一并分发。
⚠️ **BALiBASE** 为第三方学术基准数据集，受独立使用条款约束，**不随本仓库再分发**；评测脚本 `benchmark/` 为本项目自有代码，已随仓库公开，数据请从官方获取后本地放置以复现结果。
