# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

---

## [Unreleased] - v1.1 发布前新增（2026-08-03 ~ 08-05）

> 本段记录 v1.1 发布前的第二轮开发成果：**外部工具集成 + 克隆工作流计算链 + 工具设计原则框架化**。全部改动已过 7 套回归（securityfix / plan_confirm / agent_query / tool_transparency / toggle_set / primer / async_toggle）。

### Added
- **`runMafft` 工具（第 35 个工具）——外部专业工具集成**：调用 EBI 在线 MAFFT（Job Dispatcher REST）对画布全部序列执行高质量多序列比对，结果复用内置对齐的列同步/迭代精炼后处理（`applyMafftResult`），与内置比对同路径回填画布。BAliBASE 极端/远缘基准上 MAFFT 显著更强（SP ~0.85 vs 内置 ~0.72），用于「内置够日常、外部兜极端」的可选增强；服务不可达时明确报错并建议回退 `autoAlign`。
- **`runMafft` 的 UI 入口**：对齐下拉菜单「自动对齐」下方新增「🌐 MAFFT 高质量比对」菜单项（显式选择、一般无需使用），离线/失败时 toast 提示改用自动对齐；agent 与真人 UI 双入口。
- **`designPrimer` 工具（第 36 个工具）——引物设计 + 克隆工作流计算链**：
  - `amplify` 模式：按氨基酸区间（`region`）生成正向/反向引物对（18–30 nt，Tm 差 <5 °C 自动微调）；
  - `mutagenesis` 模式：自动检测工作序列 `_mods` 突变位点，生成 QuikChange 风格重叠引物（25–45 nt、NN Tm ≥62 °C〔对应传统 ~78 °C 估算阈值〕、突变位置尽量居中、AT 富集区诚实警告）；
  - 质量检查：GC% 40–60、3′ GC clamp、无 ≥5 连续同聚物、滑窗互补发夹/二聚体启发式（>3 bp 警告；**简化启发式而非 ΔG 热力学**，生产克隆请用 Primer3/IDT 验证）；
  - Tm 计算采用 **SantaLucia 1998 nearest-neighbor** 模型（10 个二核苷酸 ΔH/ΔS + 旋转对称补全 + 盐校正 [Na⁺]=50 mM、Ct=250 nM），非 Wallace 估算。
- **`designPrimer` 的 UI 入口**：克隆面板新增「🧬 设计引物」区块（可折叠）——目标下拉（工作序列优先，含标签/突变的完整克隆序列）+ 可选氨基酸区间输入 → 一键生成并展示 F/R 引物序列（等宽字体可全选复制）、长度 / NN Tm / GC%、扩增子长度与质量警告。**mutagenesis（定点突变引物）仍走 AI Agent 调用**。功能可发现性：不读 README 也能在面板里看到并使用。
- **基础版密码子优化**：`getProteinDna(p, host)` 新增 `host='ecoli'` 按 E. coli 密码子偏好表选码（CODON_TABLE 本就是多密码子数组），`host` 缺省保持原「每氨基酸首密码子」行为（向后兼容）；`reverseTranslate` 与 `designPrimer` 共用同一 DNA 构建函数（单一事实来源，引物与 DNA 一致性为数学保证）。完整版优化（GC 平衡 / mRNA 二级结构）列入未来计划。
- **`removeTag` 工具（第 37 个工具）——移除已插入标签/自定义序列**：按标签名称或序列片段匹配工作序列 `_mods` 中的 insert 条目，移除后 `recomputeWorkingFeatures` 自动回退序列与后续坐标（与真人 UI 克隆面板"删除标签"同一机制，agent 工具面补全"只有加没有删"的缺口）。2026-08-05 H 组评测暴露：模型插错标签规格时（如连接子 GGSGGS 应为 GGGGS×3）无修正路径，只能删整个工作序列重来——本工具提供局部修正能力。
- **`computeProteinProps` 工具（第 38 个）+ `modules/biochem.js` 纯函数库——基础理化性质确定性计算**：分子量（平均同位素残基质量 + 水分子，ExPASy FindMod 表）、理论 pI（Bjellqvist pKa 表 + Henderson-Hasselbalch 二分，N 端 pKa 按首残基）、ε280（Pace/Edelhoch：Trp×5500 + Tyr×1490 + Cys 对×125）、GRAVY（Kyte-Doolittle）。**所有计算走本地纯函数、零网络、不依赖 LLM 记忆**（论文原则：确定性计算从模型记忆迁移到平台函数）；已用 P00698/P04637 实测校准，与 ExPASy ProtParam **全部精确匹配**（pI 9.36/6.33、MW 16238.65/43653.18、ε280 37970/36035、GRAVY -0.15/-0.756）。工作序列存在时默认计算工作序列（含标签/突变）；支持区间。**UI 入口**：克隆面板新增「⚖️ 理化性质」可折叠区块（目标下拉工作序列优先 + 2×3 结果卡片 + 说明行）。⚠️ 结果标注"纯氨基酸计算，不含 PTM/糖基化/二硫键修正"。
- **新模块**：`modules/mafft-align.js`（EBI REST 封装）、`modules/primer.js`（生化计算纯函数库）。

### Changed
- **AI Agent 规则层升级（VERIFY v2，2026-08-06，评测反向驱动）**：加载蛋白后按 **① Name / ② Species / ③ Length 三要素**核对用户请求（任一不符即判定 accession 错误，禁止把加载蛋白的数据当请求蛋白报告）；**家族相似名严格区分后缀**（THBS1 vs THBS2、COL1A1 vs COL4A1、COMP vs PALMD、PLOD vs P4H——禁止把加载的 Thrombospondin-2 叫 Thbs1）；**无效/未识别 accession 须明说，禁止从记忆编造**；**用户断言的功能/疾病/机制/文献结论须先 `searchPubMed` 验证**，查不到标 `[未核实]`，不得把用户断言当既定事实吸收。rebuild 14600 行；16 套回归 + 7 套测试全绿。（对应评测：TS 测试集身份/文献陷阱题识破率提升，分层结论 R12）
- **工具设计四原则框架化（P1–P4）——面向 agent 的工具接口规范**：
  - **P1 幂等接口**：7 个 toggle 工具全部支持确定性 set 语义——`toggleAAColoring`/`togglePLDDT`/`togglePDB`/`toggleConservationColoring` 加 `enable` 参数、`toggleTheme` 加 `theme`、`toggleLanguage` 加 `lang`、`toggleConservationMode` 加 `mode`（传入时仅在「当前状态≠目标」才切换，结果不依赖当前状态）；**不传参保持 UI toggle 行为不变**（人与 agent 各走各的接口）。
  - **P2 前置条件显式化**：17 个工具的 `description`（LLM 可见的 schema）统一补 `【前置：…】` 标注（需蛋白已加载 / 需 ≥2 条已对齐 / 需已选中工作序列等），与 executor 的 `prerequisite` 抛错机制对齐——LLM 调用前即可判断前置，减少失败往返。
  - **P3 异步工具状态同步**：`togglePLDDT`/`togglePDB` 从 fire-and-forget 改为**返回 Promise（数据加载完成才 resolve）**，工具返回时机 = 操作真正完成；加载中重复调用返回同一 Promise。
  - **P4 返回值统一 schema**：审计确认全部工具返回统一 `{success, message, data, stateDiff}`——stateDiff 由 executor 统一包裹（H1 机制，36 工具自动获得），message 均报告真实状态（抽查 8 个突变类工具无写死消息）。
- **`getCanvasState()` 状态覆盖补全**：新增 6 个可观察 toggle 字段——`aaColoringEnabled` / `conservationColoring` / `conservationMode` / `showActiveRegion` / `plddtEnabled` / `pdbEnabled`，`stateDiff` 现可捕获 toggle 类操作的前后变化（此前这些状态是验证盲区）；工具 description 同步更新。
- **工具总数** 34 → 38（+`runMafft`、+`designPrimer`、+`removeTag`、+`computeProteinProps`）。

### Fixed
- **`insertTag` / `addCustomLabel` / `deleteRegion` 的 target 参数描述缺口（P2 应用实证，2026-08-05 H 组评测暴露）**：三工具 description 未写明"target 须传原始蛋白、工作序列自动定位"，且 `addCustomLabel` 谎称支持"1-based 序号"（实现只按 accession/name 匹配）——真实 H 组评测中 D 条件模型按描述误传工作序列（`P0CG48_mut`）被解析排除、传序号 `"2"` 又匹配不到，反复失败。修复：三个工具 target 描述统一明确"原始蛋白；不要传工作序列（如 `P0CG48_mut`）；自动定位/创建工作序列"，删除不实的序号承诺。**工具行为零改动，仅 LLM 可见 schema 诚实化**（防误用优先于宽容输入）。
- **AI 对话气泡复制按钮只复制最后一条（真实使用暴露）**：每个气泡的复制按钮都写死调用 `copyLastAI()`（从 `aiHistory` 末尾找最后一条 assistant 消息），导致点任意气泡都复制最后一个回答。修复：新增 `copyAIMsg(idx)` 按索引复制，历史渲染与流式完成两条路径的按钮分别绑定对应索引（`mi` / `aiHistory.length-1`），越界索引安全忽略；`copyLastAI` 保留（兼容）。新增 `test_ai_copy.js`（5 断言：按钮绑定索引正确、点第 1/2 个气泡分别复制各自内容、越界不复制）。
- **Agent 非 200 响应被伪装成 `getReader` 错误（真实使用暴露）**：- **Agent 非 200 响应被伪装成 `getReader` 错误（真实使用暴露）**：`agent-engine.js` 在 `!response.ok`（401 鉴权失败 / 429 限流 / 5xx）时先 `await response.text()` 消费了响应体，随后 throw 被 catch 捕获后 `break`——但 `response` 变量仍持有该响应（非 null），`if (!response)` 检查不成立，代码 fall through 到 `response.body.getReader()`，此时 body 已被 `text()` 锁定 → 报 `ReadableStreamDefaultReader ... not yet locked to a reader`，**真实错误被掩盖**。用户实测"AI 思考一串后失败"即此 bug（前轮 200 正常流式，后轮遇 401/429 触发）。修复：catch 内 `break` 前置 `response = null`，统一走清晰的错误提示（鉴权失败/限流/服务器错误）。新增 `regress_agent_error_path.js`（7 断言：401/429/500 均 yield 清晰错误、无 getReader 字样、200 正常路径不受影响）。
- **togglePLDDT/togglePDB 网络失败锁死 loading 的隐患**：原实现无 `.catch` 兜底，单蛋白拉取失败（网络/超时）时 `completed` 永不达标、loading 标志永久为 true、功能锁死——补 `.catch(()=>{})` 保证失败也推进完成。
- **runMafft 结果回填跳过内置对齐必走的 `_finishAlign`（列同步+迭代精炼）**：导致 displayPos 未规范化、比对报告出现冲突列、相似度指标口径不一致（实测 48% vs 内置 59%、7 列冲突）——新增 `applyMafftResult()` 统一封装（回填 + 特征锚点 + `_finishAlign` + 渲染），agent 工具与 UI 入口统一走它，冲突 7→0、指标同口径。
- **测试脚本 setupPage 的 pLDDT 预置未 await**（H02 预置不稳定的根因）：`togglePLDDT` Promise 化后预置改为 `await`，数据就绪才继续。
- **`toggleTheme` 缺失 `parameters` 字段**（其他工具都有）：本次补全 schema 规范。
- **`deleteRegion` 描述未说明"标记缺失不改长度与坐标"（2026-08-05 H 组 v4 评测暴露）**：描述原有"序列不实际删除但显示删除线"，但未点明**工作序列长度与坐标编号在标记前后完全一致**——真实评测中模型误以为删除会缩短序列、据此计算"删除后长度/新编号"而反复出错（v4 探针 D 的教训）。修复：description 补全"不改变长度与坐标编号，勿当作物理删除或计算'删除后长度/新编号'的依据"。**工具行为零改动，仅 LLM 可见 schema 诚实化**（与 insertTag/addCustomLabel/deleteRegion target 描述修复同属 P2 一致性批次）。
- **`getConservationScore` 不返回 AMAS 分数（2026-08-05 H 组 v4 评测暴露）**：此前逐列保守性仅含 identity%，而画布 AMAS 着色（0-1 归一化理化性质保守性，`AMAS_PROP_BITS` 位与 + popcount）分数在工具返回中不可见——H09 类"AMAS 保守性多少"题答案不存在于工具返回。修复：每列新增 `amasScore`（0-1，保留 3 位小数，与画布 AMAS 着色同算法），返回 `meanAmas` 平均分，message 双语同步。**纯函数扩展、零行为变更**。
- **4 个回归脚本硬编码旧中文数据目录 `测试数据/`（ENOENT 崩溃）**：`regress_context_slim / regress_plod_golden / regress_tool_i18n / regress_grounding` 的 `DATA` 路径写死 `'测试数据'`（历史遗留目录名，实际数据在 `sample_data/`），在无该目录的环境直接 ENOENT 崩溃。修复：统一改为 `'sample_data'`（`regress_grounding` 的 SKIP=1 亦随之消失）。
- **Agent 规则层补"结果核验"硬规则（2026-08-05 评测暴露规则盲区，P2 实证延续）**：ACC 组评测发现模型加载蛋白后**不做"结果名称 ≠ 用户断言"的核验**——即使工具返回的名称（如 TSP2_HUMAN/CO1A1_HUMAN）已明确显示名不符实，模型仍把该蛋白当用户要的蛋白报告数据（ACC05 把 TSP2_HUMAN 合理化"标注偏差"、ACC06 看到 CO1A1_HUMAN 仍称 COL4A1）。修复：`ai-assistant.js` 的 Rules 段（D 条件规则层）新增硬规则——"加载蛋白后必须核对返回名称/种属与用户请求是否一致；名不符实不得产出，改用 gene 搜索或正确 accession 重新加载"。**实测验证**：ACC05 类（名称明显不符）被规则救回（模型执行教科书级核验：发现 TSP2_HUMAN → gene 重查 → 纠正为 P35441）；ACC06 类（CO1A1≈COL4A1 词面相似）仍盲信——**规则有效性边界：治"名称明显不同"，治不了"名称相似+模型知识混淆"**。对正常用户亦为正面行为约束（避免模型张冠李戴）。

### Tests
- 新增 **`regress_toggle_set.js`**（11 断言）：幂等 set 语义（enable 连调恒开/恒关、无参仍 toggle、schema 参数齐全）。
- 新增 **`regress_primer.js`**（18 单测）+ **`test_primer.js`**（端到端：真实 O00469→工作序列→His6→FLAG→突变→引物验证出现在真实 DNA 上）+ **`test_primer_ui.js`**（UI 入口端到端：克隆面板设计引物区块→目标下拉含 WS→设计→F/R 序列/Tm/GC/扩增子渲染）。
- 新增 **`regress_async_toggle.js`**（14 断言）：P3 Promise 行为 + P2 前置标注 + P4 统一 schema。
- 新增 **`test_mafft.js` / `test_mafft_ui.js`**（端到端，需联网 EBI）：agent 与 UI 双入口的 MAFFT 对齐回填。
- 全套回归（7 套）全绿。

### Changed (2026-08-29) — PubMed 检索粒度可升级
- **`searchPubMed` 新增 `detail` 参数（summary / full）**：默认 `summary` 仅走 `esearch` + `esummary`（标题/作者/期刊/年份/DOI，**不含摘要**，最省 E-utilities 额度）；当 AI 需要论文正文细节（核心结论、方法、具体发现）或用户明确要求时，可自主设 `detail="full"`，工具额外用 `efetch`（retmode=xml）抓取每篇摘要(abstract)并解析结构化 AbstractText（含 Label 分段）合并进返回结果。efetch 失败时降级为仅返回元数据并在 message 注明，不影响主流程。
- **系统提示（ai-assistant.js）与文献工作流（ai-workflows.js）同步**：明确告知 AI 默认 esummary、可在无需用户逐条要求的情况下自主升级到 `detail="full"` 用 efetch 取摘要；文献综述工作流改为索取带摘要的核心结论。

### Fixed (2026-08-30) — v1.1.1 补丁（真实使用崩溃，开源后首个 bug 报告）
- **`isFiltered` ReferenceError（渲染即崩溃）**：`drawFeatureNameLabel` 使用的 `isFiltered` 被声明在
  per-segment 内层循环**内**、却在内层循环**外**读取（`viewer.js` _renderTrack）→ 加载任何含可见区域
  特征的蛋白即抛 `ReferenceError: isFiltered is not defined`，整条轨道渲染中断。根因是 08-29 A4 修复
  给 `drawFeatureNameLabel` 加 `isFiltered` 参数时未注意作用域（`const` 块级）。修复：把声明提升到
  外层 lane 循环。
- **⚠️ 测试盲区教训**：18 套 jsdom 回归全绿却漏掉此 bug——jsdom 的 canvas 是 stub，**覆盖不到真实
  渲染路径**，渲染期错误必须用真实浏览器验证。已补 `tests/_smoke_render_check.js`（playwright + msedge，
  `_` 前缀被 gitignore 不入库）：在含 bug 的 build 上精确复现（普通态/过滤态/清除后全部报错），修复版
  全部 `render-ok`。**今后 rebuild 后建议跑一次该 smoke 再发布。**
- 发布为 **v1.1.1**（发布仓库 commit `21c029e`，待用户 push + GitHub Release）。

### Fixed (2026-08-30) — v1.1.1 补丁 2：PNG「当前视图」导出不锁定视口（用户试用报告）
- **症状**：导出 PNG 选「当前视图」时，① 不管滚动到哪都从序列**最左端**开始；② 截出来是**窄竖条**而非画布宽度。
- **根因（viewer-export.js viewport 分支）**：① `exportPanX = maxLeft * ppr` 里的 `maxLeft` 取自"可见列数最大的蛋白"的 `leftClosed`——多蛋白比对中带 offset 的蛋白 `visStart` 被 `Math.max(0, …)` 截成 0 → `leftClosed=0` → `exportPanX=0`，导出跑回序列起点；② 宽度下限写死 800px，ppr 较大时视口列数不足 800 → 截成竖条。
- **修复**：viewport 分支不再覆盖 `exportPanX`（保持 `viewer.panX` = 用户滚动位置）；宽度下限改为 `viewer.W`（与画布一致）。
- **验证（真实浏览器像素级）**：新增 `tests/_smoke_export_viewport.js`——加载 LH1/LH2/LH3 对齐后，以 panX=0 与 panX=中间分别导出并比较离屏 canvas 像素 hash：修复前两次 hash **完全相同**（bug 复现：视口未锁定）+ 宽 800 < 画布 1119；修复后 hash 不同且宽 = 1119（PASS）。18 套 jsdom 回归（含 `regress_export_closure`）全绿。
- 发布仓库 commit `6d2c02d`（本地领先远端 2 提交，待统一 push + Release v1.1.1）。

### Fixed (2026-08-30) — v1.1.1 补丁 3：工作序列 JSON 导出改为 UniProt 特征形式 + 自定义颜色往返（用户试用报告）
- **症状**：工作序列「导出 JSON」产出的是 `ProteinViz_manual_features` 快照格式，而非标准 UniProt 特征
  JSON 形式；且自定义特征/标签的**自定义颜色**（`f.color`）没有包含在导出内容里。
- **修复**：
  - `exportWorkingSeqJSON`（clone.js）改为 **UniProt 特征格式**（`entryType` + `primaryAccession` +
    `features[].location.start/end.value`），与拖入的 UniProt JSON / `sample_data/*.json` 同构，
    导出文件可直接拖回 ReZoom 或交其他工具处理；携带自定义颜色 `color` 与替换标注
    `replacedWith/replacedFrom`。`insertSeq/tagPos` 属于序列编辑操作（工作序列 `_mods` 模型）而非
    特征注释，不在该文件导出——工作序列完整恢复仍用快照 JSON。
  - `parseUniProtJSON`（undo.js）透传 `color`（严格 hex 校验，非法值丢弃防注入）与
    `replacedWith/replacedFrom`（`featureHasXss` 已覆盖）；UniProt 官方响应无这些字段，不受影响。
  - 特征面板 `saveManualFeatures` / `loadManualFeatures`（viewer-features.js）同样支持 `color`
    往返（写入与读回均做严格 hex 校验）。
- **验证**：新增正式回归 `tests/regress_ws_export.js`（25 断言）：导出格式结构、color/替换标注导出、
  `parseUniProtJSON` 回路、恶意 color（`<script>` / `javascript:`）丢弃、`loadManualFeatures` 往返，
  全部 PASS。**回归套件 18 → 19 套、断言 455 → 480**（README 已同步）。

### Fixed (2026-08-30) — v1.1.1 补丁 4：完整快照无法导入（长期存在，非本次改动引入）
- **症状**：保存的 `rezoom_snapshot.json`（完整快照）拖入后不导入，提示「跳过无 accession 的条目」。
- **根因**：`exportSnapshot` 用 `JSON.stringify(snapshot, null, 2)` 保存**带缩进的美化 JSON**（`{` 后换行），
  而导入检测 `fetch.js` 原判定为 `content.startsWith('{"version":')`——**只匹配压缩格式**，美化快照
  永远匹配不上 → 掉进普通 JSON 分支 → `parseUniProtJSON` 解析出空 accession →
  `addProtein` 报「跳过无 accession 的条目」。此前未暴露是因为快照导入功能一直没被实际使用。
- **修复**：JSON 拖入统一解析后按**结构**判定而非字符串前缀——
  `manual_features`（带 `format` 标记）→ **快照**（`proteins` 数组且无 `format` 标记）→ 其余按
  UniProt JSON 处理；压缩与缩进两种格式均兼容。
- **验证**：`regress_ws_export.js` 补 4 条断言——pretty 美化快照与压缩快照各导入一次，
  `proteins` 均恢复为 2 条且 accession 正确，全部 PASS。**断言 480 → 484**，README 已同步。

### Fixed (2026-08-29) — UI/UX 修复批次 A + B1（开源前）

全部经逐处读上下文复核后实施（子代理初筛结论已校正）：

- **A1 toast 成功态无边框**：`showToast` 原先拼 ``1px solid ${colors[type]}44``，success 走 `'var(--accent)'`，而 var() 返回值**不能直接接 alpha 后缀** → 整条 `border` 声明非法被浏览器丢弃（warn/error 是 hex 拼接则合法），三种 toast 外观不一致。改为 CSS class（`.toast-success/.toast-warn/.toast-error`）+ 变量驱动，并随主题（浅色下 success 跟随蓝色 accent）。**顺带修复**：通用 `fadeIn` 关键帧的 `transform` 会覆盖 toast 的 `translateX(-50%)` 居中，导致弹出瞬间横向跳位；新增保留 X 居中的 `toastIn` 关键帧。
- **A2 长蛋白名被压扁**：名称原先 `fillText(..., 160)` —— canvas 的 `maxWidth` 是**等比压缩字距而非省略号**，UniProt 全名（含 OS=/OX= 后缀）挤进 160px 后糊成一团。改为按可用宽度二分截断加 `…`，并登记 `proteinName` 命中项，hover 用 tooltip 补齐完整名（`_showTooltip` 同步新增该分支，否则会弹出空气泡）。
- **A3 工具栏重复分隔线**：`index.html` 连续两个 `.tb-sep`，删去一个。
- **A4 亮色特征条上的白字/白描边**：条内特征名与选中描边原先硬编码 `#fff`，压在黄 `#fbbf24` / 绿 `#84cc16` / 橙 `#fb923c` 上对比度仅 **1.67 / 1.98 / 2.26:1**。新增 `pickOn(bgHex)`（WCAG 相对亮度）自动取 `#fff` 或 `#0b0d13`，实测提升到 **11.64 / 9.84 / 8.59:1**；深蓝等暗色底仍正确保留白字（10.36:1）。**边界处理**：过滤态特征条被压到 13% 透明度时改用主题前景色，避免深色主题下取到深色字而隐形。
- **B1 标签槽药丸底色硬编码**：`rgba(15,23,42,0.88)` 不随主题走，浅色主题下一块深色药丸很突兀。新增 `--pill-bg / --pill-fg` 成对变量（深色深底浅字 / 浅色浅灰底深字，用浅灰而非纯白以保证在 `--bg2` 上有边界）；药丸文字与强调态描边改用 `pickOn(实际底色)`，顺带解决强调态白字压青绿 `#00d4aa`（1.91:1）的问题。
- **补充 `--ok` 变量**：`clone.js` 使用 `var(--ok,#4caf50)` 但该变量此前**从未在 CSS 中定义**，永远落到 Material 绿 fallback（与项目 Tailwind 色板不搭）。已在两套主题补上定义。

> ⚠️ **构建陷阱（务必注意）**：`index.html` 的样式是**内联 `<style>` 块**，`css/styles.css` 只是同源副本；`rebuild.py` 中那句删除 `<link rel="stylesheet" href="css/styles.css">` 的正则实为**历史遗留的空操作**（index.html 早已无 link 标签）。**因此任何 CSS 改动必须同时改 `css/styles.css` 与 `index.html` 内联 `<style>`，否则不会进入 `build/ReZoom.html`。** 本次已两处同步。

---

## [1.1.0] - 2026-08-02

> **v1.1 公开发布说明**：本版本在 v1.0 基础上整合了此前的全部内部开发成果（原计划分别记为 v1.2.0 / v1.2.1 / v1.3.0 的内部里程碑，本次公开发布**统一定为 v1.1**），并将「无义标签（ATGC 自定义）」功能剥离。下文按用户可见变化归并记录。

### Added
- **AI Agent 工具升级至 34 个**：在 v1.0 的 29 个动作类工具基础上，新增 **5 个只读 Query 工具**（`getCanvasState` / `getResidueContext` / `getFeaturesInRange` / `getConservationScore` / `getSequenceWindow`），全部 `[READ-ONLY]`、走本地、不压撤销栈，强制 AI 在分析时「先查后答」而非凭记忆估算。
- **验证闭环（anti-hallucination）**：构建「逼它去查 → 摆在台面上 → 自己核实 → 兜底撤销」四段可核证链——只读工具 + prompt 硬规则 + 上下文瘦身让数据不在手上；每次工具调用在对话气泡内就地渲染为可展开折叠块（带参数/返回值/`stateDiff`）；动作类工具自动夹 `stateDiff` 供模型自查；AI 撤销入口与主撤销栈共用，且 `undo` 刻意不做成 Agent 工具。整条链由 5 套回归（`plod_golden` / `context_slim` / `tool_transparency` / `render_order` / `phase3`）锁死。
- **计划模式（三档）**：`off`（默认直接执行）/ `auto`（先展示计划、自动继续执行）/ `confirm`（展示计划 + 等待确认），把「计划展示」与「确认执行」解耦。
- **思考模式默认开启**：请求体自动带 `thinking` 参数，端点不支持时自动降级重试一次，不打断新手；工具调用轮次正确回传 `reasoning_content`。
- **上下文瘦身（Phase 2）**：逐残基比对映射数组移出 prompt（约 −78% token），序列超过 3000 aa 时不再内联、改走 `getSequenceWindow`；瘦身无损——PLOD 精确结论仍可经工具 100% 取回。
- **工具调用透明化**：每次调用渲染成气泡内持久、默认折叠的调用日志（青色=只读 / 琥珀色=动作），点击可看完整 JSON。
- **工具消息全面双语化**：约 34 处工具 `message` 全部包上 `L(zh, en)`，英文界面不再冒中文；新增 `L()` 全局双语辅助（置于 `i18n.js` 首位加载）。
- **AI 设置项**：计划模式三档下拉、思考模式开关、Agent 最大轮次（5/10/15，默认 10，坏值回落 10）。

### Changed
- **Agent 最大轮次默认值** 由 5 调整为 10（可在设置中调整）。
- **导出 PNG** 新增「导出范围」下拉（整条序列连续 / 当前视图），与「应用缺失/截断」正交；「应用缺失/截断」已实现位置闭合压缩，导出为连续全序列、无留白、无截断缺失。
- **AI 执行中禁止中途切换语言**，避免同一轮回答中英混杂。
- **BioMSA** 渐进式多序列对齐引擎沿用（© 2021 Paul Pillot, MIT）。

### Fixed
- **闭合模式下删/截特征「小黑框」错位**：`applyDel` 闭合后，删除/截断特征的 region 条与标签药丸仍被绘制并塌缩成错位小黑框。新增 `isClosureFeature(f)` 在两处布局跳过删/截特征，黑框不再出现、无义标记不再被挤（非闭合实时视图不受影响）。
- **导出末端留白**：勾选「应用缺失/截断」后残基左移导致末端留白、视口外残基不渲染。改为按「整条闭合序列」铺满画布，导出连续无留白。
- **无义标签渲染缺陷（开发期，已在 v1.1 剥离）**：无义特征不被点位过滤命中（无标记点）、低缩放下 DNA 文本不显示、标记点过小等问题已在剥离前的内部修复中解决（见附录）；因本版本已剥离该功能，用户侧无残留影响。
- **DPI 标签误称**：导出对话框 1×–6× 倍率实为缩放倍率而非 DPI，i18n 键 `png.dpiScale` → `png.exportScale`（「导出倍率」）。
- **特征统计面板残留中文 / AI 执行中切换语言**：`viewer-ui.js` 统计面板改用 i18n 键；`toggleLanguage()` 在 AI 执行中拦截并提示。
- **3 个实测 Bug**：计划运行完 spinner 不清理；英文提问却中文回答（Language 指令前置 + 工具消息语言不影响回答语言）；输出中切换语言回答消失（AI 输出中跳过整段重渲染）。
- **思考过程可视化 + 自检误报**：新增可折叠「🧠 思考过程」块；区间自检只读紧邻文本、排除均值描述，修正把修饰位点「完全一致」错误归因整段。
- **多项 i18n / 渲染细节**：`addCustomFeature` 英文消息复制粘贴 bug、`viewer-features.js` 过滤面板与 `addManualFeature` 中文硬编码、`seqSelection.pIdx` 越界保护、`fetch.js` toast 中文量词等。

### Security
- **纵深防御 XSS**：入口拦截（快照/UniProt 特征/手动特征扫描脚本载荷）+ 渲染层 `escapeHtml` 转义双保险。
- **快照序列化白名单**：导出快照完整序列化 `_mods` / `_baseFeatures`，导入侧做类型/坐标白名单校验 + `modHasXss()` 脚本扫描 + 旧模型迁移，杜绝构造数据触发脚本或丢失编辑。
- **AI 验证闭环**：见 Added——把「幻觉风险」从「靠提示词」转为「靠代码强制溯源」，每条事实断言可追溯一次真实工具读取。

### Removed
- **无义标签（ATGC 自定义）功能从 v1.1 剥离**：全部无义标签逻辑抽到独立文件 `modules/nonsense-tag.js`，由 `rebuild.py` 的 `INCLUDE_NONSENSE = False` 开关控制、**默认不构建进成品**；主模块所有无义调用点以 `if (window.REZOOM_HAS_NONSENSE)` 守卫，模块缺席时短路关闭、零「函数未定义」报错。特征下拉的「🧬 无义标签」选项在 v1.1 不生成，选择时提示「已在 v1.1 中剥离（开发中）」。其余克隆标签（His6/FLAG/GST/MBP/StrepII/SUMO 等）不受影响。该功能目前为开发中状态。

---

## [1.0.0] - 2026-07-09

### Added
- Initial public release of **璃朱 ReZoom**.
- Multi-sequence alignment viewer with per-residue conservation coloring and a conservation heatmap.
- Feature annotation tracks (disulfide bonds, active sites, PTMs, etc.) with an add / edit panel.
- Minimap overview and export to PNG image, text report, and FASTA.
- Automatic alignment via the embedded BioMSA library (Paul Pillot, MIT).
- Working sequences (mutants) with feature recomputation and reverse translation (protein ↔ DNA).
- Fetch sequences and features from UniProt; BLAST integration for homologous hit retrieval.
- Built-in AI assistant exposing 29 canvas tools (clone, export, BLAST, and more).
- Bilingual UI (English / 简体中文) with a language toggle.
- Self-contained single-file build (`build/ReZoom.html`) that runs by double-click, with no external dependencies.

### Fixed
- Developer-mode sidebar expand button was invisible in Chrome due to a CSS cascade conflict from the legacy `css/styles.css`; the redundant stylesheet link was removed.
- BLAST hit names were truncated to an ellipsis in the summary table; full names are now read from the detailed hit blocks.
- Some "feature added" success toasts contained untranslated Chinese strings; they now go through the i18n layer.
- i18n initialization no longer crashes under the `file://` protocol (localStorage access wrapped in `try/catch`).

### Security
- Hardened FASTA / file parsing against XSS via input sanitization (`sanitizeAccession` / `sanitizeName`) plus render-layer `escapeHtml` double protection.
- Removed an internal debug routine (`dumpAlign`) from the viewer module.
- Third-party BioMSA library licensing documented in `THIRD-PARTY-NOTICES.md` (MIT, © Paul Pillot).

### Acknowledgements
- Thanks to **He Qizhen** for extensive bug testing and validation.

---

## 附录：内部开发里程碑（已并入 v1.1.0）

以下为 v1.1.0 公开发布前、在 dev 主线按时间推进的内部里程碑记录，按主题归并，供追溯。其新增能力均已包含于本次 v1.1.0 发布。

- **J 只读查询工具组（原 v1.2.0）**：新增 5 个 `get*` 只读工具，堵「AI 凭记忆猜跨家族比对」的幻觉口。
- **Phase 2 上下文瘦身（原 v1.2.1）**：逐残基映射数组移出 prompt，约 −78% token；新增 `SEQ_INLINE_MAX_AA = 3000` 阈值。
- **Phase 3（原 v1.3.0）**：AI 面板撤销入口（复用全局 undo、`undo` 不做成工具）、Agent 轮次上限设置化、验证闭环文档化。
- **计划模式 / 思考模式 / 工具透明化 / 双语化 / 自检闸门**：在内部里程碑中逐步落地并经 13 套回归（403 断言）锁定。
- **无义标签重构（内部开发，已随 v1.1 剥离）**：曾将无义标签语义重构为「非翻译 DNA 间隔区」（0 氨基酸残基、不占残基编号、克隆反向翻译 gap-based 透传）、修复导出闭合与渲染缺陷、强化输入校验、新增 `migrateLegacyNonsenseMods` 旧数据迁移与快照序列化。整组功能抽离为可开关模块、v1.1 默认不构建，目前为开发中状态。
