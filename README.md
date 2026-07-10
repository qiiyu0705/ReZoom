# 璃朱 ReZoom

蛋白质序列可视化浏览器，专为化学生物学研究者设计。支持多序列比对、UniProt 自动获取、特征注释浏览、pLDDT 置信度曲线、PDB 结构映射、BLAST分析、理化性质保守性分析、分子克隆工具、AI Agent 自主操作和出版级导出。

[![License: MIT](https://img.shields.io/badge/License-MIT-green.svg)](LICENSE)
[![Language: Vanilla JS / HTML](https://img.shields.io/badge/Language-Vanilla%20JS%20%2F%20HTML-blue.svg)](index.html)
[![Platform: Browser](https://img.shields.io/badge/Platform-Browser-ff69b4.svg)](build/ReZoom.html)
[![i18n: 中文 / EN](https://img.shields.io/badge/i18n-中文%20%2F%20EN-orange.svg)](README_EN.md)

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
| `反向翻译` | 计算 DNA 序列 |
| `导出报告` | 生成完整分析报告 |

- 支持**多步骤工作流**：`"加载 O00469 和 Q02809，对齐，然后隐藏 200-600 位"`。
- AI 共可调用 **26 个工具**（详见下方『🤖 AI Agent 架构』），覆盖加载、比对、着色、分析、克隆、折叠、导出等 —— **欢迎多用、多测试 AI 对齐，并把实测体验反馈给我们！**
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
- **对齐模式**：由 BioMSA 自动完成（支持全/局部比对与「重置对齐」）；不再提供手动插入/删除 gap 的编辑模式，区域微调请改用「区域折叠」功能

### 分子克隆
1. 创建工作序列 → 添加替换/缺失/标签
2. 反向翻译 → 密码子高亮 → DNA 导出
3. 扩展标签：His6/FLAG/GST/MBP/StrepII/SUMO 等
4. **标签内联显示**：工作序列的 N 端 / 内部 / C 端标签在对齐视图中作为新列内联呈现，便于直观核对插入位点
5. **缺失 / 截断标记模式**：以删除线标记残基并保留原位（位置闭合），仅当反向翻译勾选「应用缺失/截断」时才真正移除残基

### 导出
| 功能 | 格式 | 说明 |
|------|------|------|
| 出版级 PNG | `.png` | 白底 + 图例 + 可调 DPI（1×–6×），支持紧凑模式和元素开关（pLDDT/PDB/特征/热力图/迷你地图） |
| 交互式快照 | `.json` | 完整状态保存/恢复，支持拖入 |
| 完整分析报告 | `.html` | 序列/特征/比对/AI 对话全包含 |
| 对齐 FASTA | `.fasta` | 含 gap 的多序列 FASTA |

### 中英文切换
- 工具栏「中/EN」按钮，所有 UI 同步切换
- 偏好自动保存至 localStorage
- 切换语言时，已打开的对话框会即时重渲染为新语言，且用户输入与勾选状态均保留（输入型对话框通过 `data-i18n` 静态刷新，避免覆盖表单内容）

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
用户输入 → Agent 循环 (max 5 轮)
  ├─ 构建消息（system prompt + 画布状态 + 历史）
  ├─ API 调用（Function Calling）
  ├─ 执行 1~N 个工具 → 结果注入 → 继续
  └─ 合成摘要 → 回复用户
```

### 26 个可调用工具

| 类别 | 工具 | 说明 |
|------|------|------|
| 数据获取 | `fetchUniProt` | 加载序列+特征 |
| | `togglePLDDT` / `togglePDB` | 结构数据 |
| | `runBlast` | UniProt 同源搜索 |
| 对齐 | `autoAlign` / `localAlign` / `resetAlignment` | 全/局部比对 |
| 着色 | `toggleAAColoring` / `toggleConservationColoring` | |
| | `toggleConservationMode` | 一致度/AMAS |
| 分析 | `showDiffTable` / `showAlignmentReport` | |
| | `showFeatureStats` / `showSimilarityMatrix` | |
| | `searchPubMed` | PubMed 文献搜索 |
| 克隆 | `createWorkingSeq` / `reverseTranslate` | |
| | `insertTag` / `replaceResidue` / `deleteRegion` | |
| 折叠 | `hideRegion` / `showRegion` | 区域隐藏/展开 |
| 视图 | `toggleTheme` / `exportPNG` | |
| | `toggleLanguage` | 中英文切换 |
| 调试 | `exportAgentLog` | 调用日志 |

---

## 🐛 已知问题

- `file://` 协议下浏览器不支持 `crypto.subtle`（不影响核心功能）。
- **PDB 二级结构映射**：依赖 SIFTS API 将 PDB 残基映射到 UniProt 坐标；API 不可用时会降级，二级结构显示可能不准确。
- **隐藏区域与全局对齐 / pLDDT 互动**：多序列各自隐藏不同区间后重对齐，相交区间可能留空白；属显示层压缩的设计局限，非崩溃。

---

## 🔒 安全

本工具会读取本地文件、从 UniProt 下载 JSON、加载快照（`.json`）并支持自然语言 AI 操作。为防止恶意/被篡改文件或构造的特征注入脚本（**存储型 XSS**），采取纵深防御：

1. **入口拦截**：加载快照、解析 UniProt 特征、手动添加特征（表单与文件）时，扫描特征文本字段（`type` / `description` / `featureId` / `ligand` / `evidences` 等）是否含脚本载荷（`<script`、`<svg onload>`、`on\w+=` 事件处理器、`javascript:` / `data:` / `vbscript:` 等）。命中则拒绝导入并提示。
2. **渲染转义**：所有特征信息插入页面 HTML 前均经 `escapeHtml` 转义，确保即使绕过拦截也不会执行。

> 入口拦截只针对**明确危险**的脚本载荷，**不会误伤**真实生物注释中的 `<`、`>`、`&`（如 `R>K`、`pH<7`、`A&B`）。

⚠️ **AI API Key 以明文存储于浏览器 `localStorage`**。请勿在公共/共享设备上配置（「设置」界面已对此给出警告）。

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

- **导出 PNG 叠加特征名称**：出版级 PNG 目前以颜色块 / 短线标记特征，下一步将在图上叠加特征名（Domain 名、Disulfide、标签等文字标注）。
- **开放自定义无义标签**：完善反向翻译透传与氨基酸位置跳过，开放 ATGC 无义标签自定义。
- **导出 PNG「应用缺失/截断」真正闭合**：当前勾选「应用缺失/截断」仅做标记、未做位置闭合压缩；计划实现残基移除后的位置闭合，使导出序列连续。
- **AI 预设工作流**：面向流程较长的特定任务（如突变分析），提供一段精心打磨的提示词模板，让 AI Agent 更高效地自主完成多步操作。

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
├── index.html                   ← 开发模式，加载 16 个 JS 模块（样式内联于 `<style>`）
├── lib/
│   └── biomsa.js                ← BioMSA 渐进式对齐库（© 2021 Paul Pillot, MIT；文件头含完整许可声明）
├── modules/
│   ├── i18n.js                  ← 国际化引擎（400+ 翻译键）
│   ├── constants.js             ← 常量、特征类型、AA 着色、密码子表
│   ├── misc.js                  ← 全局变量、hiddenRanges、escapeHtml、looksLikeXss/featureHasXss（XSS 防护）、computeGlobalEmptyRanges
│   ├── undo.js                  ← 撤销/重做
│   ├── features.js              ← 特征选择逻辑
│   ├── features-ui.js           ← 框选添加特征 UI
│   ├── clone.js                 ← 分子克隆、工作序列、反向翻译、DNA 导出
│   ├── fetch.js                 ← 数据获取（UniProt/PDB/SIFTS/Blast）、文件拖入、列表渲染
│   ├── alignment.js             ← 对齐 FASTA 导出
│   ├── export.js                ← 导出功能
│   ├── biomsa-align.js          ← BioMSA 适配器
│   ├── viewer.js                ← ProteinViewer 主类（渲染引擎 + 特征管理 + Smith-Waterman）
│   ├── agent-tools.js           ← 工具注册表（26 个工具）
│   ├── agent-executor.js        ← 工具解析器 + 执行器
│   ├── agent-engine.js          ← Agent 循环核心
│   └── ai-assistant.js          ← AI 上下文、system prompt
├── build/
│   └── ReZoom.html   ← 单文件发布版（约 607KB / 11368 行）
├── rebuild.py                   ← 构建脚本（支持 lib/*.js）
└── README.md
```

### 加载顺序（⚠️ 关键）

```
lib/biomsa.js → i18n.js → constants.js → misc.js → undo.js → features.js →
features-ui.js → clone.js → fetch.js → alignment.js →
export.js → biomsa-align.js → viewer.js →
agent-tools.js → agent-executor.js → agent-engine.js → ai-assistant.js
```

---

## 🧪 开发与测试

### 构建单文件

```bash
# 从模块构建单文件
python3 rebuild.py
```

### 回归测试

项目提供两个 **jsdom 无头回归脚本**（无需浏览器，加载 `build/ReZoom.html` 后自动跑断言）：

| 脚本 | 覆盖 |
|------|------|
| `regress_manual.js` | 手动比对模式移除后的核心回归：双序列自动比对、undo/redo/reset/export |
| `regress_securityfix.js` | 安全修复回归（共 35 项断言）：XSS 入口拦 + 渲染转义、拖拽快照导入、alignmentState 白名单、removeWorkingSeq 残留清理、撤销快照 `features:undefined` 守卫 |
| `regress_modal_container.js` | 弹窗容器残留回归（共 11 项断言）：API-Key 对话框关闭后容器状态正确复位，避免误开旧对话框 |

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
