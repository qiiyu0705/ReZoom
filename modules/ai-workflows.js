// ====== AI 预设工作流（W2-A / E） ======
// 在 AI 输入框上方提供"示例工作流"芯片按钮：点击即把写好 + 按当前语言本地化的
// 多步分析提示词注入输入框，用户确认/修改后自行发送（sendAIMessage）。
// 这是纯 UI 增强：不新增任何 Agent 工具（不破"不增工具数"红线）。
//
// 设计要点（2026-07-28 与用户对齐后修正）：
// - 不内联 FASTA：``buildContext()`` → ``buildSystemPrompt()`` 每轮已把每条蛋白的
//   全长 sequence + features + 一致性矩阵等完整状态注入 system prompt JSON，
//   Agent 本就能读到数据，"内联 FASTA"在当前架构下冗余。预设提示词只需给出清晰
//   的多步目标，Agent 基于已注入上下文自行调用工具完成。
// - 仅填入不自动发送（用户选择：先审阅/改写再发）。
// - 提示词 <1KB（约 200–350 字符），符合 roadmap#4「AI 预设工作流」轻量定位。

// 预设定义：每个预设含 zh / en 两套提示词（按 currentLang() 选择）。
const AI_PRESETS = {
  // A：完整序列分析（通用，适配任意已加载序列）
  overview: {
    icon: 'fa-dna',
    titleKey: 'ai.preset.overview',
    prompt: {
      zh:
        '请对当前画布上已加载的所有蛋白质做一次完整的生物信息学分析：\n' +
        '1. 确认已加载的序列数量、各自长度与主要特征类型；\n' +
        '2. 若已加载多条序列，调用 autoAlign 运行自动对齐；对齐后用 getConservationScore 查询逐列保守性，指出高度保守位点；\n' +
        '3. 调用 showFeatureStats 与 showDiffTable 展示主要特征与序列间差异；\n' +
        '4. 结合上下文中的序列与特征数据，用中文总结这些蛋白质的功能、结构域分布，以及保守区域可能的功能意义。\n' +
        '如果尚未加载任何序列，请提示我先在工具栏搜索框输入 UniProt 号加载。',
      en:
        'Perform a complete bioinformatics analysis of all proteins currently loaded on the canvas:\n' +
        '1. Confirm how many sequences are loaded, their lengths, and main feature types.\n' +
        '2. If multiple sequences are loaded, call autoAlign to align them; after alignment, use getConservationScore to compute per-column conservation and point out highly conserved sites.\n' +
        '3. Call showFeatureStats and showDiffTable to show the main features and inter-sequence differences.\n' +
        '4. Using the sequence and feature data in context, summarize in English the biological function, domain distribution, and likely functional significance of conserved regions.\n' +
        'If no sequences are loaded yet, tell me to load some via the toolbar search box (UniProt ID).',
    },
  },

  // E：突变体对比（针对 WT vs 突变体工作流）
  mutation: {
    icon: 'fa-exchange-alt',
    titleKey: 'ai.preset.mutation',
    prompt: {
      zh:
        '请对比当前已加载的野生型 (WT) 与突变体序列：\n' +
        '1. 确认已加载的序列；\n' +
        '2. 调用 autoAlign 运行自动对齐；\n' +
        '3. 调用 showDiffTable 列出所有差异位点；\n' +
        '4. 对每个突变位点，调用 getResidueContext / getConservationScore 获取该位点的保守性与跨家族对应关系，结合特征数据，判断它落在结构域 / 活性位点 / 高度保守区的概率，并分析其对结构或功能的潜在影响；\n' +
        '5. 用中文给出结论与建议。\n' +
        '若只加载了一条序列，请提示我需要同时加载 WT 与突变体再运行。',
      en:
        'Compare the wild-type (WT) and mutant sequences currently loaded:\n' +
        '1. Confirm the loaded sequences.\n' +
        '2. Call autoAlign to align them.\n' +
        '3. Call showDiffTable to list all differing sites.\n' +
        '4. For each mutation, call getResidueContext / getConservationScore to fetch the conservation and cross-family correspondence of that site, then use the feature data to assess whether it falls in a domain / active site / highly conserved region, and analyze its potential impact on structure or function.\n' +
        '5. Conclude in English with recommendations.\n' +
        'If only one sequence is loaded, tell me I need to load both WT and mutant before running.',
    },
  },

  // 克隆 / 突变体设计（对应工具栏克隆流程）
  clone: {
    icon: 'fa-dna fa-flip-horizontal',
    titleKey: 'ai.preset.clone',
    prompt: {
      zh:
        '请帮我设计一个克隆 / 突变体构建方案，基于当前已加载的序列与工作序列：\n' +
        '1. 确认参考序列与（如有）工作序列；\n' +
        '2. 若尚未创建工作序列，调用 createWorkingSeq 创建；\n' +
        '3. 如需插入标签，调用 insertTag（如 His6 / FLAG / SUMO）；\n' +
        '4. 如需引入特定突变，调用 replaceResidue；\n' +
        '5. 调用 reverseTranslate 将工作序列反向翻译为 DNA，并说明阅读框与密码子选择；\n' +
        '6. 用中文总结构建方案、关键位点与注意事项。\n' +
        '若尚未加载序列，请提示我先加载。',
      en:
        'Help me design a cloning / mutant construct plan based on the currently loaded sequences and working sequence:\n' +
        '1. Confirm the reference sequence and (if any) working sequence.\n' +
        '2. If no working sequence exists yet, call createWorkingSeq to create one.\n' +
        '3. If a tag is needed, call insertTag (e.g. His6 / FLAG / SUMO).\n' +
        '4. If a specific mutation is needed, call replaceResidue.\n' +
        '5. Call reverseTranslate to reverse-translate the working sequence into DNA, and explain reading frame and codon choices.\n' +
        '6. Summarize in English the construct plan, key sites, and caveats.\n' +
        'If no sequences are loaded yet, tell me to load some first.',
    },
  },

  // 出版导出 / 文献调研（服务"被引用"北极星）
  publish: {
    icon: 'fa-file-export',
    titleKey: 'ai.preset.publish',
    prompt: {
      zh:
        '请帮我产出可引用的成果，分步骤操作：\n' +
        '1. 确认当前可视化状态与已加载序列；\n' +
        '2. 调用 exportPNG 导出当前视图为出版级 PNG（含图例）；\n' +
        '3. 针对蛋白功能 / 疾病关联 / 实验方法，调用 searchPubMed（设 detail="full" 以抓取摘要）检索最新文献，给出 3–5 篇关键文献的标题、年份与基于摘要的核心结论；\n' +
        '4. 用中文总结：本研究可引用的图（PNG）与支撑文献，并写成一段可放入论文「结果」或「讨论」的简短文段。\n' +
        '若尚未加载序列，请提示我先加载。',
      en:
        'Help me produce citable outputs, step by step:\n' +
        '1. Confirm the current visualization state and loaded sequences.\n' +
        '2. Call exportPNG to export the current view as a publication-grade PNG (with legend).\n' +
        '3. For protein function / disease association / experimental methods, call searchPubMed with detail:"full" (to also fetch abstracts) to find recent literature; give 3–5 key papers with title, year, and core conclusion drawn from the abstract.\n' +
        '4. Summarize in English: the citable figure (PNG) and supporting literature, plus a short paragraph suitable for the Results or Discussion section.\n' +
        'If no sequences are loaded yet, tell me to load some first.',
    },
  },
};

// 运行预设工作流：把本地化提示词写入输入框（仅填入，不自动发送，用户确认后自行发送）。
function runPresetWorkflow(id) {
  const preset = AI_PRESETS[id];
  if (!preset) {
    console.warn('[ai-workflows] unknown preset:', id);
    return;
  }
  const input = document.getElementById('ai-input');
  if (!input) {
    console.warn('[ai-workflows] #ai-input not found');
    return;
  }

  const lang = (typeof currentLang === 'function') ? currentLang() : 'zh';
  input.value = (preset.prompt[lang] || preset.prompt.zh);

  // 聚焦并把光标移到末尾，方便用户续写/审阅
  input.focus();
  const len = input.value.length;
  try { input.setSelectionRange(len, len); } catch (e) {}
  input.scrollTop = input.scrollHeight;
}
