// ====== 国际化引擎 (i18n) ======
// 加载顺序：i18n.js 必须在其他所有模块之前加载

// ====== 字典 ======
const I18N_DICT = {
  // --- 工具栏 ---
  'toolbar.subtitle':         { zh: '蛋白质特征可视化工具', en: 'Protein Feature Visualization Tool' },
  'toolbar.feedback':         { zh: '反馈 / 建议', en: 'Feedback' },
  'toolbar.structure':        { zh: '结构', en: 'Structure' },
  'toolbar.plddt':            { zh: 'pLDDT 置信度', en: 'pLDDT Confidence' },
  'toolbar.pdb':              { zh: 'PDB 结构覆盖', en: 'PDB Coverage' },
  'toolbar.color':            { zh: '着色', en: 'Color' },
  'toolbar.aaColor':          { zh: '氨基酸着色', en: 'AA Coloring' },
  'toolbar.conservColor':     { zh: '保守性着色', en: 'Conservation' },
  'toolbar.colorMode':        { zh: '着色: 一致度', en: 'Mode: Identity' },
  'toolbar.align':            { zh: '对齐', en: 'Align' },
  'toolbar.autoAlign':        { zh: '自动对齐', en: 'Auto Align' },
  'toolbar.mafftAlign':       { zh: 'MAFFT 高质量比对', en: 'MAFFT High-Quality Align' },
  'toolbar.mafftAlignTip':    { zh: '使用 EBI 在线 MAFFT（需联网，质量更高）', en: 'Use EBI online MAFFT (requires network, higher quality)' },
  'toast.mafftAligning':      { zh: 'MAFFT 高质量比对中…', en: 'MAFFT aligning…' },
  'toast.mafftDone':          { zh: 'MAFFT 高质量比对完成', en: 'MAFFT alignment complete' },
  'toast.mafftFail':          { zh: 'MAFFT 比对失败（网络/服务问题），请改用自动对齐', en: 'MAFFT failed (network/service), use Auto Align instead' },
  'toolbar.analysis':         { zh: '分析', en: 'Analysis' },
  'toolbar.diffList':         { zh: '差异列表', en: 'Diff List' },
  'toolbar.simMatrix':        { zh: '相似性矩阵', en: 'Similarity Matrix' },
  'toolbar.alignReport':      { zh: '比对报告', en: 'Alignment Report' },
  'toolbar.localAlign':       { zh: '局部比对', en: 'Local Align' },
  'toolbar.features':         { zh: '特征', en: 'Features' },
  'toolbar.featFilter':       { zh: '特征筛选', en: 'Feature Filter' },
  'toolbar.featStats':        { zh: '特征统计', en: 'Feature Stats' },
  'toolbar.featAdd':          { zh: '添加特征', en: 'Add Feature' },
  'toolbar.featSave':         { zh: '保存特征', en: 'Save Features' },
  'toolbar.export':           { zh: '导出', en: 'Export' },
  'toolbar.exportPNG':        { zh: '导出图片', en: 'Export PNG' },
  'toolbar.exportFASTA':      { zh: '导出对齐FASTA', en: 'Export FASTA' },
  'toolbar.settings':         { zh: '设置', en: 'Settings' },
  'toolbar.themeToggle':      { zh: '深色/浅色切换', en: 'Dark/Light Toggle' },
  'toolbar.langToggle':       { zh: '中英文切换', en: 'CN/EN Toggle' },
  'toolbar.apiKey':           { zh: 'API 密钥', en: 'API Key' },
  'toolbar.fetch':            { zh: '获取', en: 'Fetch' },

  // --- 侧边栏 ---
  'sidebar.title':            { zh: '序列列表', en: 'Sequences' },
  'sidebar.collapse':         { zh: '收起侧边栏', en: 'Collapse' },
  'sidebar.expand':           { zh: '展开侧边栏', en: 'Expand' },
  'sidebar.attach':           { zh: '选择文件', en: 'Select Files' },
  'sidebar.count':            { zh: '已加载蛋白数', en: 'Loaded proteins' },
  'sidebar.tabFeatures':      { zh: '特征', en: 'Features' },
  'sidebar.tabClone':         { zh: '克隆', en: 'Clone' },
  'sidebar.cloneHint':        { zh: '点击工具栏「克隆」按钮以开始', en: 'Click Clone button to start' },
  'sidebar.emptyDetail':      { zh: '点击残基查看特征详情', en: 'Click a residue for details' },

  // --- 画布 ---
  'canvas.dropTitle':         { zh: '释放鼠标以加载文件', en: 'Drop files to load' },
  'canvas.dropHint':          { zh: '支持 FASTA / JSON', en: 'Supports FASTA / JSON' },
  'canvas.emptyState':        { zh: '加载 FASTA 和 JSON 文件以开始可视化', en: 'Load FASTA & JSON files to start' },
  'canvas.position':          { zh: '位置:', en: 'Position:' },
  'canvas.hint':              { zh: '滚轮横向滚动浏览\n按住拖拽平移\nCtrl+滚轮缩放\nShift+拖拽框选序列', en: 'Scroll to pan horizontally\nHold & drag to pan\nCtrl+Scroll to zoom\nShift+drag to select' },

  // --- AI 助手 ---
  'ai.title':                 { zh: 'AI 助手', en: 'AI Assistant' },
  'ai.clear':                 { zh: '清空', en: 'Clear' },
  'ai.clearHistory':          { zh: '清空对话历史', en: 'Clear History' },
  'ai.undo':                  { zh: '撤销', en: 'Undo' },
  'ai.undoTip':               { zh: '撤销上一步操作 —— AI 的每步操作都可撤销', en: 'Undo the last action — every AI action is undoable' },
  'ai.planTitle':             { zh: 'AI 执行计划', en: 'AI Execution Plan' },
  'ai.planAutoNote':          { zh: '计划已生成，自动执行中…', en: 'Plan generated, auto-executing…' },
  'ai.thinkingTitle':         { zh: '思考过程（深度推理）', en: 'Thinking (deep reasoning)' },
  'ai.welcome':               { zh: '你好！我是蛋白质生物信息学助手。加载蛋白质后，我可以帮你分析序列、解释特征、设计克隆。', en: "Hi! I'm your protein bioinformatics assistant. Load proteins and I can help analyze sequences, interpret features, and design clones." },
  'ai.placeholder':           { zh: '输入问题...', en: 'Ask a question...' },
  'ai.thinking':              { zh: '思考中...', en: 'Thinking...' },
  'ai.stopBtn':               { zh: '停止', en: 'Stop' },
  'ai.stopped':               { zh: '已停止生成', en: 'Generation stopped' },
  'ai.apiNeeded':             { zh: '请先在 设置 → API 密钥 中配置 API Key', en: 'Please configure API Key in Settings → API Key first' },
  'ai.copySuccess':           { zh: '已复制到剪贴板', en: 'Copied to clipboard' },
  'ai.copyFail':              { zh: '复制失败', en: 'Copy failed' },
  'ai.agentExecuting':        { zh: '执行操作', en: 'Executing' },
  'ai.noResponse':            { zh: '未收到回复', en: 'No response received' },
  'ai.presetLabel':           { zh: '示例工作流', en: 'Workflows' },
  'ai.preset.overview':       { zh: '完整序列分析', en: 'Full Sequence Analysis' },
  'ai.preset.mutation':       { zh: '突变体对比', en: 'Mutant Comparison' },
  'ai.preset.clone':          { zh: '克隆/突变设计', en: 'Clone / Mutant Design' },
  'ai.preset.publish':        { zh: '出版&文献', en: 'Publish & Literature' },

  // --- 模态框 ---
  'modal.simMatrix':          { zh: '序列相似性矩阵（一致度 %）', en: 'Sequence Similarity Matrix (Identity %)' },
  'modal.apiKeyConfig':       { zh: 'AI API 密钥配置', en: 'AI API Key Configuration' },
  'modal.apiKeyLabel':        { zh: 'API Key', en: 'API Key' },
  'modal.endpointLabel':      { zh: '接口地址', en: 'Endpoint' },
  'modal.modelLabel':         { zh: '模型名称', en: 'Model Name' },
  'modal.maxRoundsLabel':     { zh: 'Agent 最大轮次', en: 'Agent Max Rounds' },
  'modal.maxRoundsDefault':   { zh: '默认', en: 'default' },
  'modal.maxRoundsHint':      { zh: 'AI 单次回答中最多可连续调用工具的轮数。调低更省 token，调高更适合多步复杂任务。', en: 'Max consecutive tool-calling rounds per answer. Lower saves tokens; higher suits multi-step tasks.' },
  'modal.planModeLabel':      { zh: 'AI 计划模式', en: 'AI Planning Mode' },
  'modal.planModeAuto':       { zh: '先给计划，自动执行（默认）', en: 'Show plan, auto-execute (default)' },
  'modal.planModeOff':        { zh: '关闭（直接执行）', en: 'Off (execute directly)' },
  'modal.planModeHint':       { zh: 'AI 会先展示执行计划再自动动手，适合大多数任务；直接执行适合极简快速操作。', en: 'AI shows its plan before acting automatically — good for most tasks. Direct execution suits tiny quick ops.' },
  'modal.thinkingLabel':      { zh: '思考模式（深度推理）', en: 'Thinking mode (deep reasoning)' },
  'modal.thinkingHint':       { zh: '让 AI 先深度思考再回答，提高分析准确性。大多数新模型默认支持；不支持的接口会自动降级为普通模式。', en: 'AI reasons deeply before answering for better analysis. Supported by most modern models; unsupported endpoints auto-fall back to normal mode.' },
  'modal.cancel':             { zh: '取消', en: 'Cancel' },
  'modal.save':               { zh: '保存', en: 'Save' },
  'modal.apiSaved':           { zh: 'API 密钥已保存', en: 'API Key saved' },
  'modal.apiSecurityNotice':  { zh: '密钥仅保存在您的浏览器中，在公共电脑使用请勾选"退出时清除"', en: 'Your key is stored only in your browser. On shared computers, check "Clear on exit"' },
  'modal.sessionOnly':        { zh: '退出时清除密钥（不保存到 localStorage）', en: 'Clear key on exit (don\'t save to localStorage)' },
  'modal.alignPanelTitle':    { zh: '序列对齐', en: 'Alignment' },
  'modal.reset':              { zh: '重置', en: 'Reset' },
  'modal.exportTitle':        { zh: '蛋白质特征可视化', en: 'Protein Feature Visualization' },
  // --- 特征详情面板 ---
  'detail.type':              { zh: '类型', en: 'Type' },
  'detail.position':          { zh: '位置', en: 'Position' },
  'detail.residue':           { zh: '残基', en: 'Residue' },
  'detail.replacement':       { zh: '替换', en: 'Replacement' },
  'detail.range':             { zh: '范围', en: 'Range' },
  'detail.description':       { zh: '描述', en: 'Description' },
  'detail.ligand':            { zh: '配体', en: 'Ligand' },
  'detail.evidence':          { zh: '证据', en: 'Evidence' },
  'detail.crossRef':          { zh: '交叉引用', en: 'Cross-ref' },
  'detail.deleteFeat':        { zh: '删除此特征', en: 'Delete this feature' },
  'detail.protein':           { zh: '蛋白', en: 'Protein' },
  'detail.features':          { zh: '特征', en: 'Features' },
  'detail.unknown':           { zh: '未知', en: 'Unknown' },
  'detail.fromPos':           { zh: '从位置', en: 'From position' },
  'detail.truncToEnd':        { zh: '开始截断至末尾', en: 'truncated to end' },
  'detail.ncAA':              { zh: ' (ncAA)', en: ' (ncAA)' },
  'detail.positionPrefix':    { zh: '位置 ', en: 'pos ' },
  'detail.ligandPrefix':      { zh: '配体: ', en: 'Ligand: ' },

  // --- 复制栏 ---
  'copybar.selected':         { zh: '已选择', en: 'Selected' },
  'copybar.residues':         { zh: '个残基', en: 'residues' },
  'copybar.copySeq':          { zh: '复制序列', en: 'Copy Sequence' },
  'copybar.cancel':           { zh: '取消', en: 'Cancel' },
  'copybar.localAlign':       { zh: '局部比对', en: 'Local Align' },
  'canvas.selectedRegion':    { zh: '选中', en: 'Selected' },
  'copybar.localSimilarity':   { zh: '查看局部相似度', en: 'Local Similarity' },
  'copybar.addFeature':       { zh: '添加特征', en: 'Add Feature' },
  'copybar.hideRegion':       { zh: '隐藏区域', en: 'Hide Region' },
  'copybar.hiddenRegion':     { zh: '此区域已隐藏', en: 'Hidden region' },
  'copybar.showHidden':       { zh: '展开', en: 'Show' },
  'toolbar.showHidden':       { zh: '展开隐藏区域', en: 'Show Hidden' },
  'toolbar.showAll':          { zh: '展开所有', en: 'Show All' },
  'toolbar.resetAlign':       { zh: '重置对齐', en: 'Reset Alignment' },
  'toast.cannotHideAll':      { zh: '已隐藏的残基加上本次选择已达到序列全长，无法继续隐藏', en: 'Already hidden residues + this selection covers the full sequence' },
  'toast.unsupportedFileType': { zh: '不支持的文件类型，仅支持 FASTA / JSON', en: 'Unsupported file type, only FASTA / JSON' },
  'toast.loadFailed':         { zh: '加载失败：网络连接失败或 API 无响应', en: 'Load failed: network error or API timeout' },
  'toast.featOutOfBounds':    { zh: '特征坐标超出序列范围，已跳过', en: 'Feature coordinates out of range, skipped' },
  'toast.regionHidden':       { zh: '已隐藏', en: 'Hidden' },
  'toast.regionShown':        { zh: '已展开隐藏区域', en: 'Hidden region shown' },
  'toast.allShown':           { zh: '已展开所有隐藏区域', en: 'All regions shown' },
  'toolbar.featTypeVis':      { zh: '特征展示', en: 'Feature Display' },
  'toolbar.hideRegionByName': { zh: '隐藏区域', en: 'Hide Region' },
  'feat.hideRangeTitle':      { zh: '隐藏序列区域', en: 'Hide Sequence Region' },
  'feat.hideRangeProtein':    { zh: '选择蛋白质', en: 'Select Protein' },
  'feat.hideRangeStart':      { zh: '起始位置', en: 'Start Position' },
  'feat.hideRangeEnd':        { zh: '结束位置', en: 'End Position' },
  'feat.hideRangeBtn':        { zh: '隐藏', en: 'Hide' },
  'feat.typeVisTitle':        { zh: '特征展示设置', en: 'Feature Display Settings' },
  'feat.typeVisDesc':         { zh: '勾选要在画布上显示的特征类型', en: 'Check feature types to display' },
  'feat.nonsenseTag':         { zh: '无义标签（ATGC 自定义）', en: 'Nonsense Tag (ATGC custom)' },
  'feat.nonsenseSeq':         { zh: 'ATGC 序列', en: 'ATGC Sequence' },
  'feat.nonsenseSeqPlaceholder': { zh: '输入小写 atgc 序列（长度须为 3 的倍数）...', en: 'Enter lowercase atgc sequence (length must be a multiple of 3)...' },
  'feat.nonsenseOnlyATGC':    { zh: '无义标签序列只能用小写 a、t、g、c 书写（与氨基酸大写区分），不能含 N 或其他字符', en: 'Nonsense tag must be lowercase a/t/g/c only (distinct from uppercase amino acids); N or other chars not allowed' },
  'feat.nonsenseTriplet':     { zh: '无义标签长度必须是 3 的倍数（按密码子书写）', en: 'Nonsense tag length must be a multiple of 3 (written as codons)' },
  'feat.nonsenseTagSeq':      { zh: '无义标签 DNA', en: 'Nonsense tag DNA' },
  'feat.stopCodon':           { zh: '终止密码子', en: 'Stop Codon' },
  'feat.exportApplyDel':      { zh: '应用缺失/截断到导出', en: 'Apply deletions/truncations' },

  // --- 特征面板 ---
  'feat.filterPlaceholder':   { zh: '输入特征类型或关键词...', en: 'Filter by type or keyword...' },
  'feat.allProteins':         { zh: '全部蛋白质', en: 'All Proteins' },
  'feat.clearFilter':         { zh: '清除筛选', en: 'Clear Filter' },
  'feat.confirm':             { zh: '确定', en: 'Apply' },
  'feat.selectProtein':       { zh: '-- 选择蛋白质 --', en: '-- Select Protein --' },
  'feat.viewStats':           { zh: '查看统计', en: 'View Stats' },
  'feat.addManualTitle':      { zh: '手动添加特征', en: 'Add Manual Feature' },
  'feat.targetProtein':       { zh: '目标蛋白质', en: 'Target Protein' },
  'feat.featType':            { zh: '特征类型', en: 'Feature Type' },
  'feat.selectType':          { zh: '-- 选择类型 --', en: '-- Select Type --' },
  'feat.replaceWith':         { zh: '替换为', en: 'Replace With' },
  'feat.insertPos':           { zh: '插入位置', en: 'Insert At' },
  'feat.start':               { zh: '起始', en: 'Start' },
  'feat.end':                 { zh: '结束', en: 'End' },
  'feat.description':         { zh: '描述（可选）', en: 'Description (optional)' },
  'feat.confirmAdd':          { zh: '确认添加', en: 'Confirm Add' },
  'feat.saveFeat':            { zh: '保存特征', en: 'Save Features' },
  'feat.nTerm':               { zh: 'N 端', en: 'N-terminus' },
  'feat.cTerm':               { zh: 'C 端', en: 'C-terminus' },
  'feat.specifiedPos':        { zh: '指定位置（使用上方起始编号）', en: 'Specified position (use start above)' },
  'feat.customTag':           { zh: '自定义标签', en: 'Custom Tag' },
  'feat.customTagSeq':        { zh: '标签氨基酸序列', en: 'Tag Amino Acid Sequence' },
  'feat.customTagPlaceholder': { zh: '输入 20 种标准氨基酸序列（如 HHHHHH）', en: 'Enter standard amino acid sequence (e.g. HHHHHH)' },
  'feat.customTagName':       { zh: '标签名称（可选，默认为序列）', en: 'Tag name (optional, defaults to sequence)' },
  'feat.customTagNamePlaceholder': { zh: '例如：MyTag, His6-SUMO…', en: 'e.g. MyTag, His6-SUMO…' },
  'feat.invalidAA':           { zh: '只能使用 20 种标准氨基酸', en: 'Only 20 standard amino acids allowed' },
  'feat.descPlaceholder':     { zh: '描述信息...', en: 'Description...' },
  'feat.replacePlaceholder':  { zh: '例如：E（用于 S87E）', en: 'e.g. E (for S87E)' },
  'feat.replaceSimple':      { zh: '例如：E, R, A…', en: 'e.g. E, R, A…' },
  'feat.customPlaceholder':   { zh: '输入自定义特征类型...', en: 'Enter custom type...' },
  'feat.customColor':         { zh: '自定义颜色（可选）', en: 'Custom color (optional)' },
  'feat.ncAAPlaceholder':    { zh: '输入 ncAA 名称（如 BpyAla, TCO*...）', en: 'Enter ncAA name (e.g. BpyAla, TCO*...)' },
  'feat.numStart':            { zh: '1', en: '1' },
  'feat.numEnd':              { zh: '1', en: '1' },
  'feat.replaceNatural':      { zh: '替换（为天然氨基酸）', en: 'Replacement (natural AA)' },
  'feat.replaceUnnatural':    { zh: '替换（为非天然氨基酸）', en: 'Replacement (unnatural AA)' },
  'feat.ncAA_photoXL':        { zh: '光交联', en: 'photo-crosslink' },
  'feat.ncAA_click':          { zh: '点击化学', en: 'click chemistry' },
  'feat.ncAA_metAnalog':      { zh: '甲硫氨酸类似物', en: 'Met analog' },
  'feat.ncAA_ketone':         { zh: '酮基反应', en: 'ketone reaction' },
  'sidebar.workingSeq':       { zh: '工作序列', en: 'Working Sequence' },
  'sidebar.workingSeqSuffix': { zh: '（工作序列）', en: ' (working seq)' },
  'sidebar.loadFromWeb':      { zh: '从网络加载', en: 'Load from Web' },
  'sidebar.allProteins':      { zh: '全部蛋白质', en: 'All Proteins' },
  'sidebar.loadFirst':        { zh: '请先加载序列', en: 'Load sequences first' },
  'sidebar.loadDataFirst':    { zh: '请先加载蛋白质数据', en: 'Load protein data first' },
  'sidebar.selectProtein':    { zh: '选择蛋白质', en: 'Select Protein' },
  'feat.enterCustomSeq':      { zh: '请输入自定义标签的氨基酸序列。', en: 'Please enter a custom tag sequence.' },
  'feat.sameAsOriginal':      { zh: '替换前后氨基酸相同（{from}→{to}），无需操作。', en: 'Same residue ({from}→{to}), no change needed.' },
  'feat.proteinNotFound':     { zh: '未找到目标蛋白质。', en: 'Target protein not found.' },
  'feat.fillAllFields':       { zh: '请填写完整的特征信息（类型、起始、结束）。', en: 'Please fill in all feature fields (type, start, end).' },
  'feat.xssRejected':         { zh: '⚠️ 检测到可疑脚本内容，已拒绝添加该特征', en: '⚠️ Suspicious script content detected; feature not added' },
  'feat.invalidAADetail':     { zh: '标签序列只能使用 20 种标准氨基酸', en: 'Only 20 standard amino acids allowed in tag sequence' },

  'feat.ncAA_photoCage':      { zh: '光解笼', en: 'photo-cage' },
  'feat.ncAA_other':          { zh: '其他 ncAA', en: 'Other ncAA' },
  'feat.ptm':                 { zh: '翻译后修饰 (PTM)', en: 'Post-translational Modifications' },
  'feat.phospho':             { zh: '磷酸化', en: 'Phosphorylation' },
  'feat.acetyl':              { zh: '乙酰化', en: 'Acetylation' },
  'feat.methyl':              { zh: '甲基化', en: 'Methylation' },
  'feat.disulfide':           { zh: '二硫键', en: 'Disulfide' },
  'feat.delTrunc':            { zh: '缺失/截断', en: 'Deletion/Truncation' },
  'feat.deletion':            { zh: '缺失', en: 'Deletion' },
  'feat.truncation':          { zh: '截断', en: 'Truncation' },
  'feat.insertTag':           { zh: '插入标签', en: 'Insert Tag' },
  'feat.replacement':         { zh: '替换', en: 'Replacement' },
  'feat.other':               { zh: '其他', en: 'Other' },
  'feat.crosslink':           { zh: '交联位点', en: 'Crosslink' },
  'feat.reporter':            { zh: '报告基团', en: 'Reporter' },
  'feat.custom':              { zh: '自定义输入', en: 'Custom Entry' },
  'feat.addedToWS':           { zh: '已添加', en: 'Added' },

  // --- 创建 WS 确认 ---
  'ws.confirmTitle':          { zh: '该操作会改变蛋白序列。是否创建工作序列（将修改保留到新序列中，用于克隆和反向翻译）？\n\n点击「确定」创建工作序列\n点击「取消」仅添加特征标记', en: 'This will modify the protein sequence. Create a working sequence? (Modifications are kept in a new sequence for cloning and reverse translation.)\n\nClick OK to create working sequence\nClick Cancel to only add feature marks' },

  // --- 对话框 ---
  'dialog.diffList':          { zh: '序列差异列表', en: 'Sequence Diff List' },
  'dialog.localAlign':        { zh: '🔍 交互式局部比对', en: '🔍 Interactive Local Alignment' },
  'dialog.alignReport':       { zh: '比对质量报告', en: 'Alignment Quality Report' },
  'dialog.refSeq':            { zh: '参考序列', en: 'Reference' },
  'dialog.diffDesc':          { zh: '显示各蛋白质 vs 参考的所有差异位点', en: 'Showing all differences vs reference' },
  'dialog.diffSites':         { zh: '个差异位点', en: 'diff sites' },
  'dialog.identical':         { zh: '序列完全一致', en: 'Sequences identical' },
  'dialog.tooManyDiffs':      { zh: '差异位点过多', en: 'Too many diffs' },
  'dialog.showFirst200':      { zh: '仅显示前 200 个', en: 'showing first 200 only' },
  'dialog.colPos':            { zh: '位置', en: 'Pos' },
  'dialog.colRef':            { zh: '参考', en: 'Ref' },
  'dialog.colVar':            { zh: '变异', en: 'Var' },
  'dialog.colType':           { zh: '类型', en: 'Type' },
  'dialog.selectedRegion':    { zh: '框选区域', en: 'Selected region' },
  'dialog.smithWaterman':     { zh: 'Smith-Waterman 局部比对 · 不修改全局对齐', en: 'Smith-Waterman local alignment · global alignment unchanged' },
  'dialog.querySeqs':         { zh: '条查询序列', en: 'query sequences' },
  'modal.legend':             { zh: '图例', en: 'Legend' },
  'legend.chain':             { zh: '链/亚基', en: 'Chain' },
  'legend.domain':            { zh: '结构域/区间', en: 'Domain/Region' },
  'legend.disulfide':         { zh: '二硫键', en: 'Disulfide bond' },
  'legend.glycosylation':     { zh: '糖基化', en: 'Glycosylation' },
  'legend.activeSite':        { zh: '活性位点', en: 'Active site' },
  'legend.bindingSite':       { zh: '结合位点', en: 'Binding site' },
  'legend.replacement':       { zh: '替换', en: 'Replacement' },
  'legend.deletion':          { zh: '缺失', en: 'Deletion' },
  'legend.truncation':        { zh: '截断', en: 'Truncation' },
  'legend.tag':               { zh: '标签', en: 'Tag' },
  'toolbar.exportScale':      { zh: 'DPI:', en: 'DPI:' },
  'toolbar.snapshotSave':     { zh: '保存快照', en: 'Save Snapshot' },
  'toolbar.snapshotLoad':     { zh: '加载快照', en: 'Load Snapshot' },
  'toast.snapshotEmpty':      { zh: '没有数据可保存', en: 'No data to save' },
  'toast.snapshotXss':        { zh: '⚠️ 快照含可疑脚本内容，已拒绝导入', en: '⚠️ Snapshot contains suspicious script content; import rejected' },
  'toast.nonsenseConflict':   { zh: '❌ 无义标签不能插在缺失/截断区间内部，请改插在区间边界或区间外', en: '❌ A nonsense tag cannot be placed inside a deleted/truncated region — insert it at the boundary or outside the region' },
  'toast.snapshotSaved':      { zh: '快照已保存', en: 'Snapshot saved' },
  'toast.snapshotLoaded':     { zh: '快照已加载', en: 'Snapshot loaded' },
  'toast.snapshotInvalid':    { zh: '无效的快照文件', en: 'Invalid snapshot file' },
  'toolbar.exportReport':     { zh: '导出报告', en: 'Export Report' },
  'toolbar.blast':            { zh: 'BLAST 搜索', en: 'BLAST Search' },

  // ====== 手动 BLAST 搜索 ======
  'blast.title':              { zh: 'BLAST 同源搜索', en: 'BLAST Homology Search' },
  'blast.selectProtein':      { zh: '选择要搜索的蛋白', en: 'Select protein to search' },
  'blast.run':                { zh: '运行 BLAST', en: 'Run BLAST' },
  'blast.note':               { zh: '基于序列比对查找同源物（EBI NCBI BLAST，blastp vs UniProtKB/Swiss-Prot）。需要联网；若以 file:// 直接打开本工具，浏览器会拦截跨域请求，建议改用本地 http 服务（如 python -m http.server）打开。', en: 'Find homologs by sequence alignment (EBI NCBI BLAST, blastp vs UniProtKB/Swiss-Prot). Requires network. Opening via file:// blocks cross-origin requests — use a local http server (e.g. python -m http.server) instead.' },
  'blast.running':            { zh: 'BLAST 搜索中…', en: 'BLAST running…' },
  'blast.noHits':             { zh: 'BLAST 未找到同源物', en: 'BLAST found no homologs' },
  'blast.foundHits':          { zh: 'BLAST 找到 {n} 个同源物（基于序列比对，非名称搜索）。最相似: {acc} ({id}% identity)', en: 'BLAST found {n} homologs (by sequence alignment, not name search). Best match: {acc} ({id}% identity)' },
  'blast.failed':             { zh: 'BLAST 失败', en: 'BLAST failed' },
  'blast.results':            { zh: 'BLAST 结果', en: 'BLAST Results' },
  'blast.hitsFound':          { zh: '找到', en: 'Found' },
  'blast.copyTable':          { zh: '📋 复制表格', en: '📋 Copy table' },
  'dialog.colsClean':         { zh: '列全部无冲突', en: 'columns, all clean' },
  'dialog.colsConflict':      { zh: '列中有', en: 'columns, ' },
  'dialog.conflictCols':      { zh: '列冲突', en: 'conflict columns' },
  'dialog.mostExtra':         { zh: '最多单列多出', en: 'max extra per column' },
  'dialog.suggestRealign':    { zh: '建议调整 gap 参数重新对齐', en: 'Try adjusting gap penalties' },

  // --- 标签描述 ---
  'tag.His6':                 { zh: '6×His 标签', en: '6×His Tag' },
  'tag.His8':                 { zh: '8×His 标签', en: '8×His Tag' },
  'tag.StrepII':              { zh: 'Strep-tag II', en: 'Strep-tag II' },
  'tag.FLAG':                 { zh: 'FLAG 标签', en: 'FLAG Tag' },
  'tag.HA':                   { zh: 'HA 标签', en: 'HA Tag' },
  'tag.Myc':                  { zh: 'c-Myc 标签', en: 'c-Myc Tag' },
  'tag.TEVsite':              { zh: 'TEV 蛋白酶切位点', en: 'TEV Protease Site' },
  'tag.3Csite':               { zh: 'HRV 3C 蛋白酶切位点', en: 'HRV 3C Protease Site' },
  'tag.SUMO':                 { zh: 'SUMO 标签', en: 'SUMO Tag' },
  'tag.琥珀':                  { zh: '琥珀终止密码子（TAG）', en: 'Amber Stop Codon (TAG)' },
  'tag.乳白':                  { zh: '乳白终止密码子（TGA）', en: 'Opal Stop Codon (TGA)' },
  'tag.赭石':                  { zh: '赭石终止密码子（TAA）', en: 'Ochre Stop Codon (TAA)' },

  // --- 克隆面板 ---
  'clone.targetProtein':      { zh: '目标蛋白', en: 'Target Protein' },
  'clone.workingSeq':         { zh: '工作序列', en: 'Working Sequence' },
  'clone.createWS':           { zh: '创建/重置工作序列', en: 'Create/Reset Working Seq.' },
  'clone.exportFASTA':        { zh: '导出 FASTA', en: 'Export FASTA' },
  'clone.exportJSON':         { zh: '导出 JSON', en: 'Export JSON' },
  'clone.reverseTranslate':   { zh: '反向翻译 → DNA', en: 'Reverse Translate → DNA' },
  'clone.selectWS':           { zh: '选择工作序列', en: 'Select Working Sequence' },
  'clone.doRevTrans':         { zh: '反向翻译', en: 'Reverse Translate' },
  'clone.applyDeletions':     { zh: '应用缺失/截断（从 DNA 中移除对应密码子）', en: 'Apply deletions/truncations (remove codons from DNA)' },
  'clone.deletionsApplied':   { zh: '已应用缺失/截断', en: 'Deletions/truncations applied' },
  'clone.codonsRemoved':      { zh: '个密码子已移除', en: ' codons removed' },
  'clone.dnaSeq':             { zh: 'DNA 序列', en: 'DNA Sequence' },
  'clone.copyDNA':            { zh: '复制 DNA', en: 'Copy DNA' },
  'clone.downloadDNA':        { zh: '下载', en: 'Download' },
  'clone.featureAnnotations': { zh: '特征注释', en: 'Feature Annotations' },
  'clone.nonsenseGaps':       { zh: '非翻译 DNA 间隔区', en: 'Non-translated DNA spacers' },
  'clone.nonsenseGap':        { zh: '无义间隔区', en: 'Nonsense spacer' },
  'clone.designPrimer':       { zh: '设计引物', en: 'Design Primers' },
  'clone.biochemProps':       { zh: '理化性质', en: 'Physicochemical Props' },
  'clone.biochemTarget':      { zh: '目标序列（工作序列优先，含标签/突变）', en: 'Target (working seq. preferred, tags/mutations included)' },
  'clone.biochemDo':          { zh: '计算性质', en: 'Compute' },
  'clone.biochemWsNote':      { zh: '正在计算工作序列（含标签/突变）', en: 'Computing working sequence (tags/mutations included)' },
  'clone.biochemNote':        { zh: '纯氨基酸计算（平均残基质量 + 水分子），不含 PTM/糖基化/二硫键修正；pI 为 Bjellqvist pKa 估算；ε280 按 half-cystine 计', en: 'Pure amino-acid computation (avg residue mass + H2O); PTM/glycosylation/disulfide excluded; pI via Bjellqvist pKa; ε280 as half-cystine' },
  'clone.biochemNoTarget':    { zh: '请选择目标序列', en: 'Select a target' },
  'clone.biochemFail':        { zh: '计算失败', en: 'Computation failed' },
  'clone.primerTarget':       { zh: '目标序列（含标签/突变的工作序列优先）', en: 'Target (working seq. with tags/mutations preferred)' },
  'clone.primerRegion':       { zh: '氨基酸区间（1-based，如 300-600，留空=整条）', en: 'AA region (1-based, e.g. 300-600, blank = full)' },
  'clone.primerDo':           { zh: '设计引物', en: 'Design' },
  'clone.primerFwd':          { zh: '正向引物', en: 'Forward' },
  'clone.primerRev':          { zh: '反向引物', en: 'Reverse' },
  'clone.primerLen':          { zh: '长度', en: 'Len' },
  'clone.primerAmplicon':     { zh: '扩增子', en: 'Amplicon' },
  'clone.primerQualityOk':    { zh: '质量检查通过', en: 'Quality checks passed' },
  'clone.primerWarnings':     { zh: '警告', en: 'Warnings' },
  'clone.primerFail':         { zh: '引物设计失败', en: 'Primer design failed' },
  'clone.primerNoTarget':     { zh: '请先加载蛋白或创建工作序列', en: 'Load a protein or create a working sequence first' },

  // --- 对齐面板 ---
  'align.info':               { zh: '对齐信息', en: 'Alignment Info' },
  'align.autoAligned':        { zh: '自动对齐', en: 'Auto Aligned' },
  'align.defaultPos':         { zh: '默认位置', en: 'Default Position' },
  'align.columns':            { zh: '列', en: ' cols' },
  'align.grade.excellent':    { zh: '优秀', en: 'Excellent' },
  'align.grade.good':         { zh: '良好', en: 'Good' },
  'align.grade.fair':         { zh: '一般', en: 'Fair' },
  'align.grade.poor':         { zh: '较差', en: 'Poor' },
  'align.overallScore':       { zh: '综合评分', en: 'Overall Score' },
  'align.identity':           { zh: '一致度', en: 'Identity' },
  'align.highCons':           { zh: '高度保守位点', en: 'Highly Conserved' },
  'align.lowCons':            { zh: '低保守位点', en: 'Low Conservation' },
  'align.consDistribution':   { zh: '位点保守性分布', en: 'Conservation Distribution' },
  'align.alignedPositions':   { zh: '个对齐位点', en: ' aligned positions' },
  'align.perSeqStats':        { zh: '每条序列详细统计', en: 'Per-Sequence Statistics' },
  'align.match':              { zh: '匹配', en: 'Match' },
  'align.gap':                { zh: '空位', en: 'Gap' },
  'align.mismatch':           { zh: '差异', en: 'Mismatch' },
  'align.regions':            { zh: '区域', en: ' regions' },
  'align.maxGap':             { zh: '最长 gap', en: 'Max Gap' },
  'align.gapTotal':           { zh: 'gap 总长', en: 'Total Gap' },
  'align.alignedResidues':    { zh: '比对残基', en: 'Aligned Residues' },
  'align.colSyncQuality':     { zh: '列同步质量', en: 'Column Sync Quality' },
  'align.reportHint':         { zh: '≥80% 绿色 = 该位置在所有序列中高度保守 · 红色区域表示对齐不可靠', en: '≥80% green = highly conserved across all sequences · red indicates unreliable alignment' },
  'align.optimizing':         { zh: '优化中…', en: 'Optimizing…' },
  'toolbar.aligning':         { zh: '对齐中…', en: 'Aligning…' },

  // --- 特征类型（展示用，不修改 f.type 数据值） ---
  'featType.deletion':        { zh: '缺失', en: 'Deletion' },
  'featType.truncation':      { zh: '截断', en: 'Truncation' },
  'featType.replacement':     { zh: '替换', en: 'Replacement' },
  'featType.insertion':       { zh: '插入', en: 'Insertion' },

  // --- AA 类名（展示用，不修改 AA_GROUP 数据值） ---
  'aaGroup.nonpolar':         { zh: '非极性', en: 'Nonpolar' },
  'aaGroup.aromatic':         { zh: '芳香族', en: 'Aromatic' },
  'aaGroup.polar':            { zh: '极性', en: 'Polar' },
  'aaGroup.positive':         { zh: '正电荷', en: 'Positive' },
  'aaGroup.negative':         { zh: '负电荷', en: 'Negative' },

  // --- 着色模式 ---
  'color.identity':           { zh: '着色已切换到一致度模式（vs 参考序列）', en: 'Coloring switched to Identity mode' },
  'color.amas':               { zh: '着色已切换到 AMAS 理化性质模式（序列+热力图）', en: 'Coloring switched to AMAS mode' },
  'color.modeIdentity':       { zh: '着色: 一致度', en: 'Mode: Identity' },
  'color.modeAMAS':           { zh: '着色: AMAS', en: 'Mode: AMAS' },

  // --- Toast 通用 ---
  'toast.undoEmpty':          { zh: '没有可撤销的操作', en: 'Nothing to undo' },
  'toast.redoEmpty':          { zh: '没有可重做的操作', en: 'Nothing to redo' },
  'toast.undone':             { zh: '已撤销', en: 'Undone' },
  'toast.redone':             { zh: '已重做', en: 'Redone' },
  'toast.noWSExport':         { zh: '没有工作序列可导出', en: 'No working sequence to export' },
  'toast.wsExported':         { zh: '已导出', en: 'Exported' },
  'toast.wsSelectFirst':      { zh: '请先选择工作序列', en: 'Select a working sequence first' },
  'toast.wsDeleted':          { zh: '已删除工作序列', en: 'Working sequence deleted' },
  'toast.wsUpdated':          { zh: '工作序列已更新', en: 'Working sequence updated' },
  'toast.wsExists':           { zh: '工作序列已存在，请先删除旧的工作序列再重建', en: 'Working sequence exists, delete it first' },
  'toast.wsCreated':          { zh: '已创建工作序列', en: 'Working sequence created' },
  'toast.wsSkippedAlign':     { zh: '工作序列已跳过，不参与比对', en: 'Working sequences skipped from alignment' },
  'toast.dnaCopied':          { zh: '✅ DNA 序列已复制', en: '✅ DNA sequence copied' },
  'toast.copied':             { zh: '✅ 已复制到剪贴板', en: '✅ Copied to clipboard' },
  'toast.copyFailed':         { zh: '⚠️ 复制失败', en: '⚠️ Copy failed' },
  'toast.nothingToCopy':      { zh: '没有可复制的内容', en: 'Nothing to copy' },
  'toast.dnaDownloaded':      { zh: '已下载 DNA FASTA', en: 'DNA FASTA downloaded' },
  'toast.featDeleted':        { zh: '特征已删除，序列已恢复', en: 'Feature deleted, sequence restored' },
  'toast.featNoSave':         { zh: '没有手动添加的特征需要保存', en: 'No manual features to save' },
  'toast.featSaved':          { zh: '个手动特征已保存到', en: 'manual features saved to' },
  'toast.alignReset':         { zh: '对齐已重置 ✓', en: 'Alignment reset ✓' },
  'toast.alignFirst':         { zh: '请先运行自动对齐', en: 'Run auto alignment first' },
  'toast.alignRunFirst':      { zh: '需要至少 2 条序列才能进行自动对齐', en: 'Need at least 2 sequences to align' },
  'toast.skipNoAcc':          { zh: '跳过无 accession 的条目', en: 'Skipped entry without accession' },
  'toast.snapshotVerMismatch':{ zh: '快照版本与当前程序不一致，字段可能缺失，已尽力兼容导入', en: 'Snapshot version differs from current app; fields may be missing, imported with best effort' },
  'toast.alignFailed':        { zh: '对齐失败:', en: 'Alignment failed:' },
  'toast.alignComplete':      { zh: '自动对齐完成', en: 'Auto alignment complete' },
  'toast.alignExport':        { zh: '已导出对齐FASTA', en: 'Aligned FASTA exported' },
  'toast.alignOptFail':       { zh: '优化失败', en: 'Optimization failed' },
  'toast.alignOptResult':     { zh: '最佳', en: 'Best' },
  'toast.need2seqs':          { zh: '需要至少 2 条序列', en: 'Need at least 2 sequences' },
  'toast.seqReorder':         { zh: '序列顺序已更新', en: 'Sequence order updated' },
  'toast.seqDeleted':         { zh: '已删除', en: 'Deleted' },
  'toast.seqLoaded':          { zh: '条序列已加载', en: 'sequences loaded' },
  'toast.proteins':           { zh: 'proteins', en: 'proteins' },
  'toast.countUnit':          { zh: '条序列', en: 'sequences' },
  'toast.fastaParseFail':     { zh: '无法解析', en: 'Cannot parse' },
  'toast.fastaInvalid':       { zh: '不是有效的 FASTA 格式', en: 'not a valid FASTA format' },
  'toast.jsonParseFail':      { zh: 'JSON 解析失败：', en: 'JSON parse failed:' },
  'toast.jsonInvalid':        { zh: '不是有效的 UniProt JSON', en: 'not a valid UniProt JSON' },
  'toast.manualFeatLoaded':   { zh: '已加载手动特征文件', en: 'Manual features file loaded' },
  'toast.pdbLoading':         { zh: '正在获取 PDB 映射…', en: 'Fetching PDB mapping…' },
  'toast.pdbLoaded':          { zh: '✅ PDB 数据已加载', en: '✅ PDB data loaded' },
  'toast.plddtLoading':       { zh: '正在加载 pLDDT…', en: 'Loading pLDDT…' },
  'toast.plddtPending':       { zh: '待获取 pLDDT:', en: 'Pending pLDDT:' },
  'toast.plddtFetching':      { zh: '正在获取 AlphaFold pLDDT 数据…', en: 'Fetching AlphaFold pLDDT data…' },
  'toast.uniprotPrompt':      { zh: '请输入 UniProt Accession 号', en: 'Enter a UniProt Accession' },
  'toast.uniprotInvalid':     { zh: '不是合法的 UniProt Accession', en: 'not a valid UniProt Accession' },
  'toast.uniprotSkipped':     { zh: '已跳过', en: 'Skipped' },
  'toast.uniprotNoValid':     { zh: '没有有效的 Accession', en: 'No valid Accessions' },
  'toast.uniprotFetching':    { zh: '从 UniProt 获取', en: 'Fetching from UniProt' },
  'toast.uniprotLoaded':      { zh: '条序列', en: 'sequences' },
  'toast.residues':           { zh: '个残基', en: 'residues' },
  'toast.uniprotExists':      { zh: '已存在，跳过重复加载', en: 'already loaded, skipped' },
  'toast.copied':             { zh: '个残基到剪贴板', en: 'residues copied to clipboard' },
  'toast.invalidPos':         { zh: '请输入有效位置', en: 'Enter a valid position' },

  // --- 欢迎弹窗 ---
  'welcome.title':            { zh: '欢迎使用 璃朱 ReZoom', en: 'Welcome to 璃朱 ReZoom' },
  'welcome.step1Title':       { zh: '🤖 配置 AI 助手（可选）', en: '🤖 Configure AI Assistant (Optional)' },
  'welcome.step1Desc1':       { zh: '配置后可以用自然语言操作画布，比如：', en: 'Once configured, control the canvas with natural language, e.g.:' },
  'welcome.step1Desc2':       { zh: '支持任意', en: 'Supports any' },
  'welcome.step1Desc2b':      { zh: 'OpenAI 兼容 API', en: 'OpenAI-compatible API' },
  'welcome.step1Desc2c':      { zh: '（DeepSeek、Moonshot、OpenAI、Azure 等）。需要', en: '(DeepSeek, Moonshot, OpenAI, Azure, etc.). You\'ll need' },
  'welcome.step1Desc2d':      { zh: '。', en: '.' },
  'welcome.modelName':        { zh: '模型名', en: 'model name' },
  'welcome.step1Hint':        { zh: '💡 可以跳过——不配也能用，只是 AI 助手不可用。其他功能（画布、对齐、克隆、导出）全部正常。', en: '💡 You can skip this—AI assistant will be unavailable, but all other features (canvas, alignment, cloning, export) work normally.' },
  'welcome.step1Example':     { zh: '「加载 O00469 并自动对齐」', en: '"Load O00469 and auto-align"' },
  'welcome.btnConfig':        { zh: '立即配置', en: 'Configure Now' },
  'welcome.btnSkip':          { zh: '稍后配置', en: 'Skip' },
  'welcome.step2Title':       { zh: '📖 基础用法（30 秒）', en: '📖 Quick Start (30 sec)' },
  'welcome.step2Item1b':      { zh: '加载序列', en: 'Load sequence' },
  'welcome.step2Item1t':      { zh: '：在工具栏搜索框输入 UniProt 号（', en: ': enter a UniProt ID in the toolbar search box (' },
  'welcome.step2Item1t2':     { zh: '），回车', en: ') and press Enter' },
  'welcome.step2Item2b':      { zh: '缩放', en: 'Zoom' },
  'welcome.step2Item2t':      { zh: '：Ctrl + 滚轮', en: ': Ctrl + scroll wheel' },
  'welcome.step2Item2b2':     { zh: '平移', en: 'Pan' },
  'welcome.step2Item2t2':     { zh: '：滚轮 或 鼠标拖拽', en: ': scroll wheel or drag' },
  'welcome.step2Item3b':      { zh: '框选', en: 'Box select' },
  'welcome.step2Item3t':      { zh: '：Shift + 拖拽 → 弹出操作栏（复制/比对/添加特征/隐藏）', en: ': Shift + drag → toolbar (copy/align/add feature/hide)' },
  'welcome.step2Item4b':      { zh: '批量', en: 'Batch' },
  'welcome.step2Item4t':      { zh: '：逗号分隔输入', en: ': comma-separated input' },
  'welcome.step2Item5b':      { zh: '拖入文件', en: 'Drag files' },
  'welcome.step2Item5t':      { zh: '：直接拖 FASTA / JSON 特征文件到画布', en: ': drag FASTA / JSON feature files directly onto canvas' },
  'welcome.btnPrev':          { zh: '上一步', en: 'Back' },
  'welcome.btnNext':          { zh: '继续', en: 'Next' },
  'welcome.step3Title':       { zh: '🚀 高级功能速览', en: '🚀 Advanced Features' },
  'welcome.step3Item1b':      { zh: '分析', en: 'Analysis' },
  'welcome.step3Item1t':      { zh: '：差异列表 / 相似性矩阵 / 比对报告 / 局部比对', en: ': diff list / similarity matrix / alignment report / local align' },
  'welcome.step3Item2b':      { zh: '着色', en: 'Coloring' },
  'welcome.step3Item2t':      { zh: '：氨基酸化学性质 / 保守性 / 一致度 vs AMAS 切换', en: ': AA chemistry / conservation / Identity vs AMAS' },
  'welcome.step3Item3b':      { zh: '结构', en: 'Structure' },
  'welcome.step3Item3t':      { zh: '：pLDDT 置信度曲线（AlphaFold）+ PDB 二级结构', en: ': pLDDT confidence curve (AlphaFold) + PDB 2° structure' },
  'welcome.step3Item4b':      { zh: '分子克隆', en: 'Molecular cloning' },
  'welcome.step3Item4t':      { zh: '：工作序列 / 反向翻译 / 标签插入（His6/FLAG/GST）', en: ': working seq / reverse translation / tag insertion (His6/FLAG/GST)' },
  'welcome.step3Item5b':      { zh: '导出', en: 'Export' },
  'welcome.step3Item5t':      { zh: '：出版级 PNG（白底 + 图例 + 1×–6× DPI）/ 交互快照 JSON / 完整 HTML 报告 / 对齐 FASTA', en: ': publication PNG (white bg + legend + 1×–6× DPI) / interactive snapshot JSON / full HTML report / aligned FASTA' },
  'welcome.step3Hint':        { zh: '💡 快捷操作：AI 面板支持多步骤指令，如', en: '💡 Pro tip: AI panel supports multi-step commands, e.g.' },
  'welcome.step3Example':     { zh: '「加载 O00469 和 Q02809，对齐，然后隐藏 200-600 位」', en: '"Load O00469 and Q02809, align, then hide 200-600"' },
  'welcome.btnStart':         { zh: '开始使用', en: 'Get Started' },
  'welcome.dontShow':         { zh: '下次启动时不再显示', en: "Don't show on next launch" },
  'toast.noAlignData':        { zh: '该序列无对齐数据', en: 'No alignment data for this sequence' },
  'toast.gapInserted':        { zh: '插入空格', en: 'gap inserted' },
  'toast.colHasAA':           { zh: '该列有氨基酸，不能删除', en: 'Column has residue, cannot delete' },
  'toast.gapDeleted':         { zh: '第', en: 'position' },
  'toast.gapDeleted2':        { zh: '列空格', en: 'gap deleted' },
  'toast.selectRegionFirst':  { zh: '请先在参考序列上 Shift+拖拽框选区域', en: 'Shift+drag on reference sequence first' },
  'toast.selectRefFirst':     { zh: '请在第一个蛋白质（参考序列）上框选', en: 'Select on the reference sequence' },
  'toast.regionTooSmall':     { zh: '框选区域至少需要 5 个残基', en: 'Selection needs at least 5 residues' },
  'toast.localAlignNoMatch':  { zh: '局部比对未找到匹配', en: 'Local alignment found no match' },
  'toast.debugExported':      { zh: '诊断报告已导出，含列冲突详情', en: 'Debug report exported' },
  'toast.conflictExported':   { zh: '冲突诊断已导出', en: 'Conflict report exported' },
  'toast.langSwitched':       { zh: '语言已切换', en: 'Language switched' },
  'toast.langBusy':           { zh: 'AI 正在执行中，请等它完成后切换语言', en: 'AI is still working — switch language after it finishes' },
  'toast.historyCleared':     { zh: '对话历史已清空', en: 'Conversation history cleared' },
  'toast.featureTypesHidden': { zh: '已隐藏 {n} 种特征类型', en: '{n} feature type(s) hidden' },
  'toast.featureTypesShown':  { zh: '所有特征类型已显示', en: 'All feature types shown' },
  'stats.sequence':           { zh: '序列', en: 'Sequence' },
  'stats.features':           { zh: '特征', en: 'features' },

  // ====== P1: PNG 导出对话框 / 克隆面板 / Toast（接入 i18n） ======
  'png.exportTitle':            { zh: '导出 PNG', en: 'Export PNG' },
  'png.exportScale':            { zh: '导出倍率', en: 'Export Scale' },
  'png.scope':                 { zh: '导出范围', en: 'Export range' },
  'png.scopeFull':             { zh: '整条序列（连续）', en: 'Full sequence (continuous)' },
  'png.scopeViewport':         { zh: '当前视图（隐藏被删段）', en: 'Current view (hide deleted)' },
  'png.includeLegend':          { zh: '包含图例', en: 'Include Legend' },
  'png.includeDate':            { zh: '包含日期', en: 'Include Date' },
  'png.showMinimap':            { zh: '显示迷你地图', en: 'Show Minimap' },
  'png.compactMode':            { zh: '紧凑模式', en: 'Compact Mode' },
  'png.displayElements':        { zh: '显示元素', en: 'Display Elements' },
  'png.plddt':                  { zh: 'pLDDT', en: 'pLDDT' },
  'png.pdb':                    { zh: 'PDB', en: 'PDB' },
  'png.featureMarks':           { zh: '特征标记', en: 'Feature Marks' },
  'png.heatmap':                { zh: '热力图/保守性', en: 'Heatmap / Conservation' },
  'png.download':               { zh: '下载 PNG', en: 'Download PNG' },
  'png.cancel':                 { zh: '取消', en: 'Cancel' },
  'png.generatingPreview':      { zh: '生成预览中…', en: 'Generating preview…' },
  'png.preview':                { zh: '预览 1×（{w}×{h}） · 实际下载 {s}×（{rw}×{rh}）', en: 'Preview 1× ({w}×{h}) · Actual download {s}× ({rw}×{rh})' },
  'toast.biomsaNotLoaded':      { zh: '⚠️ BioMSA 库未加载，使用默认 NW 对齐', en: '⚠️ BioMSA library not loaded, using default NW alignment' },
  'toast.biomsaAlignFailed':    { zh: '⚠️ BioMSA 对齐失败，已回退到 NW 对齐', en: '⚠️ BioMSA alignment failed, fell back to NW alignment' },
  'toast.aligning':             { zh: '⏳ 正在自动对齐…', en: '⏳ Aligning automatically…' },
  'toast.reselectRegion':       { zh: '请重新框选区域后查看相似度', en: 'Please re-select the region to view similarity' },
  'toast.invalidRange':         { zh: '请输入有效的起始和结束位置', en: 'Please enter valid start and end positions' },
  'toast.proteinNotFound':      { zh: '未找到蛋白质', en: 'Protein not found' },
  'toast.coordOutOfRange':      { zh: '坐标超出序列长度（{n}aa）', en: 'Coordinate exceeds sequence length ({n} aa)' },
  'toast.pngExported':          { zh: '✅ PNG 已导出（{w}×{h}px）', en: '✅ PNG exported ({w}×{h} px)' },
  'export.snapshotSaved':       { zh: '✅ 快照已保存（{kb}KB）', en: '✅ Snapshot saved ({kb} KB)' },
  'export.snapshotRestored':    { zh: '✅ 快照已恢复（{n} 条序列）', en: '✅ Snapshot restored ({n} sequences)' },
  'export.reportExported':      { zh: '✅ 报告已导出（{kb}KB）', en: '✅ Report exported ({kb} KB)' },
  'clone.delete':               { zh: '删除', en: 'Delete' },
};

// ====== 当前语言 ======
let _i18nLang = 'zh';

// ====== 初始化 ======
function i18nInit() {
  try { _i18nLang = localStorage.getItem('proteinviz-lang') || 'zh'; }
  catch (e) { _i18nLang = 'zh'; }   // file:// 等 opaque origin 下 localStorage 抛 SecurityError，降级为中文
  if (['zh', 'en'].indexOf(_i18nLang) < 0) _i18nLang = 'zh';
  applyI18n();
}

// ====== 翻译函数 ======
function t(key) {
  const entry = I18N_DICT[key];
  if (!entry) return key;
  return entry[_i18nLang] || entry['zh'] || key;
}

// ====== 获取当前语言 ======
function currentLang() {
  return _i18nLang;
}

// ====== 双语辅助：按当前界面语言返回中/英文本 ======
// 使用方式：L('中文', 'English') — 中文保持原样，英文返回英文。
// 定义在 i18n.js（首位加载），所有模块均可直接用。
function L(zh, en) {
    try { return _i18nLang === 'en' ? en : zh; }
    catch (e) { return zh; }
}

// ====== 语言切换 ======
function toggleLanguage() {
  // AI 执行中禁止切换语言：工具 message 语言在调用时读取 currentLang()，
  // 中途切换会造成同一次会话内中英混杂（如前面工具英文、后面工具中文）。
  // 待 AI 空闲后再切换，界面整体重渲染，所有面板语言一致。
  if (typeof currentAIController !== 'undefined' && currentAIController) {
    showToast(t('toast.langBusy'), 'warn');
    return;
  }
  _i18nLang = (_i18nLang === 'zh') ? 'en' : 'zh';
  try { localStorage.setItem('proteinviz-lang', _i18nLang); } catch (e) {}
  applyI18n();
  showToast(t('toast.langSwitched'), 'success');
  // 刷新画布
  if (typeof viewer !== 'undefined') {
    viewer._refreshTheme();
    viewer.dirty = true;
    viewer.render();
  }
  // 刷新 AI 面板 —— 仅当 AI 空闲时整体重渲染；若正在流式输出，跳过以避免清空当前回答气泡
  // （renderAIMessages 会清空 #ai-messages；正在输出的气泡节点会脱离 DOM 导致回答"消失"）
  if (!(typeof currentAIController !== 'undefined' && currentAIController)) {
    renderAIMessages();
  }
  // 刷新克隆面板
  if (typeof openClonePanel === 'function') openClonePanel();
  // 刷新特征面板（如果有选中项）
  if (typeof showDetailPanel === 'function' && window._lastDetailTarget) {
    showDetailPanel(window._lastDetailTarget.res, window._lastDetailTarget.idx);
  }
  // 刷新残基信息面板（点击画布残基后显示的特征列表）
  if (typeof showResidueInfo === 'function' && window._lastResidueTarget) {
    showResidueInfo(window._lastResidueTarget.protein, window._lastResidueTarget.pos);
  }
  // 刷新反向翻译结果（若有）：反向翻译面板生成后不随语言切换自动重渲染，否则会残留旧语言文本（如“琥珀”）
  if (typeof reverseTranslate === 'function' && window._lastDNAAcc) {
    try { reverseTranslate(); } catch (e) { console.warn('[i18n] reverseTranslate refresh failed', e); }
  }
  // BUG-01 修复：刷新工具栏动态文字按钮（这些按钮被 JS 改过 innerHTML 丢失了 data-i18n 标记）
  refreshDynamicButtons();
  // 刷新当前打开的动态面板（对话框 / PNG 导出）
  refreshOpenDialogs();
}

// BUG-01 修复：刷新被动态改写过 innerHTML 的工具栏按钮
function refreshDynamicButtons() {
  // 1) 对齐下拉按钮 — 恢复 "自动对齐"
  const alignBtn = document.querySelector('.tb-dropbtn.tb-primary');
  if (alignBtn) {
    // 仅在不是 "对齐中" 状态时重置（避免打断正在运行的进度显示）
    if (!alignBtn.innerHTML.includes('fa-spinner') && !alignBtn.innerHTML.includes('⏳') && !alignBtn.disabled) {
      alignBtn.innerHTML = '<i class="fas fa-play"></i> <span data-i18n="toolbar.align">' + t('toolbar.align') + '</span>';
    } else if (alignBtn.disabled) {
      // 正在对齐中，只更新"对齐中"的文字部分
      alignBtn.innerHTML = '<span style="pointer-events:none">⏳ ' + t('toolbar.aligning') + '</span>';
    }
  }
  // 2) 保守性着色模式按钮 — "一致度" vs "AMAS" 文案会随状态变
  const modeBtn = document.getElementById('btn-conservation-mode');
  if (modeBtn) {
    const isAmas = (typeof conservationMode !== 'undefined' && conservationMode === 'AMAS');
    const icon = isAmas ? 'fa-flask' : 'fa-chart-simple';
    const key = isAmas ? 'color.modeAMAS' : 'color.modeIdentity';
    modeBtn.innerHTML = '<i class="fas ' + icon + '"></i> ' + t(key);
  }
  // 3) AI 配置相关按钮的 placeholder 等可能也涉及（保守处理）
  // 工作序列按钮
  const wsBtn = document.getElementById('ws-toggle-btn');
  if (wsBtn) wsBtn.innerHTML = '<i class="fas fa-plus-circle"></i> ' + t('clone.createWS');
}

// ====== 反馈入口 ======
// 反馈入口指向 GitHub Issues（仓库已建好：qiiyu0705/ReZoom）。
const FEEDBACK_URL = 'https://github.com/qiiyu0705/ReZoom/issues/new';
function openFeedback() {
  window.open(FEEDBACK_URL, '_blank', 'noopener');
}

// ====== 语言切换时刷新当前打开的动态面板 ======
// 机制：
//   - 数据驱动型对话框（相似度矩阵 / 差异列表 / 比对报告 / 特征展示 / PNG 导出）整体重渲染，
//     其状态分别由全局变量保存（_hiddenFeatureTypes / _pngDialogLastOpts），刷新不丢状态。
//   - 含用户输入的对话框（隐藏区域 / 局部比对 / API 密钥）改用 data-i18n 静态刷新，
//     避免覆盖用户正在输入的内容、或清掉画布高亮。
// 每个对话框在打开时设置 window._activeModalType / window._activeModalTitleKey。
function refreshOpenDialogs() {
  // 1) PNG 导出对话框（复用 _pngDialogLastOpts 保存勾选状态）
  const png = document.getElementById('png-dialog-overlay');
  if (png && png.style.display === 'flex') {
    if (typeof refreshPNGDialog === 'function') {
      try { refreshPNGDialog(); } catch (e) { console.warn('[i18n] PNG dialog refresh failed', e); }
    }
  }
  // 2) 通用模态框（modal-overlay）
  const modal = document.getElementById('modal-overlay');
  if (!modal || !modal.classList.contains('open')) return;
  // 修正被 modal-title 默认 data-i18n="modal.simMatrix" 覆盖的标题
  if (window._activeModalTitleKey) {
    const titleEl = document.getElementById('modal-title');
    if (titleEl) titleEl.textContent = t(window._activeModalTitleKey);
  }
  // 仅对“无法用 data-i18n 覆盖的动态内容”整体重渲染
  const RENDER = {
    simMatrix:   () => showSimilarityModal(),
    diffList:    () => showDiffTable(),
    alignReport: () => showAlignmentReport(),
    featureType: () => showFeatureTypeDialog(),
    // hideRegion / localAlign / apiKey 通过 data-i18n 静态刷新（见各对话框改法）
  };
  const type = window._activeModalType;
  if (type && RENDER[type]) {
    try { RENDER[type](); } catch (e) { console.warn('[i18n] modal refresh failed:', type, e); }
  }
}

// ====== 将 data-i18n 属性应用到 DOM ======
function applyI18n() {
  // 更新 data-i18n 元素
  document.querySelectorAll('[data-i18n]').forEach(el => {
    const key = el.getAttribute('data-i18n');
    // 处理带 replace 参数的 key
    if (key.includes(':')) {
      const parts = key.split(':');
      if (parts.length === 2) {
        el.textContent = t(parts[0]) + parts[1] + t(parts[2] || '');
      }
    } else {
      el.textContent = t(key);
    }
  });

  // 更新 data-i18n-title 元素
  document.querySelectorAll('[data-i18n-title]').forEach(el => {
    el.title = t(el.getAttribute('data-i18n-title'));
  });

  // 更新 data-i18n-placeholder 元素
  document.querySelectorAll('[data-i18n-placeholder]').forEach(el => {
    el.placeholder = t(el.getAttribute('data-i18n-placeholder'));
  });

  // 刷新动态渲染的侧边栏序列列表（含“工作序列”分隔符与后缀），使其跟随语言切换
  if (typeof updateProteinList === 'function') updateProteinList();
}

// ====== AA 组名翻译 ======
const AA_GROUP_EN = {
  G:'Nonpolar', A:'Nonpolar', V:'Nonpolar', L:'Nonpolar', I:'Nonpolar', P:'Nonpolar',
  F:'Aromatic', W:'Aromatic', M:'Nonpolar',
  S:'Polar', T:'Polar', C:'Polar', Y:'Polar', N:'Polar', Q:'Polar',
  K:'Positive', R:'Positive', H:'Positive',
  D:'Negative', E:'Negative',
  '*':'Stop Codon',
};

// ====== 特征类型展示名翻译 ======
function tFeatType(zhType) {
  if (!zhType) return zhType;
  const map = { '缺失': 'featType.deletion', '截断': 'featType.truncation', '替换': 'featType.replacement' };
  const key = map[zhType];
  if (key) return t(key);
  // 标签类型："标签-His6" / "tag-琥珀" / "标签-乳白" / "tag-赭石"
  // （5.4 修复：终止密码子标签曾残留中文“琥珀/乳白/赭石”，现统一走 tag.* 翻译键）
  const tagMatch = zhType.match(/^(?:标签-|tag-)(.+)$/);
  if (tagMatch) {
    const name = tagMatch[1];
    if (name === '琥珀') return t('tag.琥珀');
    if (name === '乳白') return t('tag.乳白');
    if (name === '赭石') return t('tag.赭石');
    return _i18nLang === 'en' ? 'Tag-' + name : zhType;
  }
  return zhType;
}

// ====== 获取 AA 组名翻译 ======
function getAAGroupDisplay(aa) {
  const zh = AA_GROUP[aa];
  if (!zh) return t('detail.unknown');
  if (_i18nLang === 'en') return AA_GROUP_EN[aa] || zh;
  return zh;
}

// ====== 标签描述翻译 ======
function tTagDesc(tagName) {
  const key = 'tag.' + tagName;
  const val = t(key);
  // L-7：未命中翻译时降级显示原名，而非字面量键（如 "tag.mytag"）
  return val === key ? tagName : val;
}
