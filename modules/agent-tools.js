// ====== Agent Tool Registry ======
// 依赖：viewer.js, clone.js, export.js, alignment.js, features-ui.js
// 加载顺序：viewer.js 之后，agent-executor.js / agent-engine.js 之前

const TOOL_REGISTRY = {};

function registerTool(tool) {
    TOOL_REGISTRY[tool.name] = tool;
}

// ============================================================
// 工具注册 — 所有工具返回格式统一为 { success, message, data }
// ============================================================

// ====== 1. fetchUniProt ======
registerTool({
    name: 'fetchUniProt',
    description: '从 UniProt 加载一个或多个蛋白的完整序列和特征数据。输入 UniProt Accession 编号或基因名（如 "O00469"、"PLOD2"），自动识别并转换基因名为 Accession。',
    parameters: {
        type: 'object',
        properties: {
            accessions: {
                type: 'string',
                description: 'UniProt Accession 编号或基因名，多个用逗号分隔（如 "O00469" 或 "PLOD2" 或 "O00469,Q02809"）'
            }
        },
        required: ['accessions']
    },
    prerequisite: () => typeof fetchUniProt === 'function',
    prerequisiteMsg: 'fetchUniProt 函数不可用',
    displayName: '🔍 UniProt 搜索',
    execute: async (args) => {
        const raw = args.accessions || '';
        const terms = raw.split(/[,; ]+/).map(s => s.trim()).filter(s => s.length > 0);
        const validPattern = /^[OPQ][0-9][A-Z0-9]{3}[0-9]$|^[A-NR-Z][0-9][A-Z][A-Z0-9]{2}[0-9]$|^[A-Z][0-9][A-Z0-9]{8}$/;
        const resolved = [], failedTerms = [];
        for (const term of terms) {
            if (validPattern.test(term.toUpperCase())) {
                resolved.push(term.toUpperCase());
            } else {
                try {
                    let searchUrl = 'https://rest.uniprot.org/uniprotkb/search?query=gene:' + encodeURIComponent(term) + '&format=json&size=10';
                    let res = await fetch(searchUrl, { signal: AbortSignal.timeout(10000) });
                    let data = res.ok ? await res.json() : null;
                    let results = data?.results || [];
                    let reviewed = results.find(r => r.entryType?.includes('(Swiss-Prot)') || r.entryType?.includes('reviewed'));
                    let acc = reviewed?.primaryAccession || results[0]?.primaryAccession;
                    if (!acc) {
                        const genericUrl = 'https://rest.uniprot.org/uniprotkb/search?query=' + encodeURIComponent(term) + '&format=json&size=5';
                        const genericRes = await fetch(genericUrl, { signal: AbortSignal.timeout(10000) });
                        if (genericRes.ok) {
                            const genericData = await genericRes.json();
                            const genericResults = genericData?.results || [];
                            const genericReviewed = genericResults.find(r => r.entryType?.includes('(Swiss-Prot)'));
                            acc = genericReviewed?.primaryAccession || genericResults[0]?.primaryAccession;
                        }
                    }
                    if (acc) resolved.push(acc);
                    else failedTerms.push(term);
                } catch (e) { failedTerms.push(term); }
            }
        }
        if (resolved.length === 0) throw new Error('未能识别任何 UniProt Accession 或基因名: ' + raw);
        const input = document.getElementById('uniprot-input');
        if (!input) throw new Error('UniProt 输入框未找到');
        input.value = resolved.join(',');
        await fetchUniProt();
        return {
            success: true,
            message: '已加载 ' + resolved.length + ' 个蛋白: ' + resolved.join(', ') + (failedTerms.length > 0 ? ' (' + failedTerms.length + ' 个未识别)' : ''),
            data: { loadedAccessions: resolved, totalTerms: terms.length, failedTerms }
        };
    }
});

// ====== 2. autoAlign ======
registerTool({
    name: 'autoAlign',
    description: '对当前加载的所有蛋白序列执行 Needleman-Wunsch 全局多序列比对（以第一条序列为参考）。至少需要 2 条序列。',
    parameters: { type: 'object', properties: {}, required: [] },
    prerequisite: () => typeof autoAlignSequences === 'function' && proteins && proteins.filter(p => !p.isWorkingSeq).length >= 2,
    prerequisiteMsg: '需要至少 2 条非工作序列蛋白才能进行比对',
    displayName: '🧬 自动对齐',
    execute: async () => {
        await autoAlignSequences();
        await new Promise(r => setTimeout(r, 100));
        const refAcc = proteins?.[0]?.accession || '';
        const alignCols = alignmentData?.[refAcc]?.cols || 0;
        const matchPct = alignmentData?.[refAcc]?.matchPct ?? null;
        return {
            success: true,
            message: '全局多序列对齐完成',
            data: { refAccession: refAcc, proteinCount: proteins.length, alignedColumns: alignCols, matchPct }
        };
    }
});

// ====== 自适应优化已移除（BioMSA 默认参数无需优化） ======

// ====== 3. localAlign ======
registerTool({
    name: 'localAlign',
    description: '对当前选区执行 Smith-Waterman 局部比对。用户说"局部比对"或"局部对齐"时，必须调用此工具，不能仅口头描述。调用后画布和模态框都会更新。',
    parameters: { type: 'object', properties: {}, required: [] },
    prerequisite: () => typeof alignSelectedRegion === 'function' && seqSelection && seqSelection.pIdx >= 0 && seqSelection.start >= 0 && seqSelection.end >= 0,
    prerequisiteMsg: '请先在第一条序列上 Shift+拖拽框选参考区域',
    displayName: '🎯 局部比对',
    execute: async () => {
        const refAcc = proteins?.[0]?.accession || '';
        const selStart = seqSelection.start, selEnd = seqSelection.end;
        await alignSelectedRegion();
        return {
            success: true,
            message: '局部 Smith-Waterman 比对完成',
            data: { refAccession: refAcc, region: [selStart + 1, selEnd + 1], queryCount: proteins.length - 1 }
        };
    }
});

// ====== 5. togglePLDDT ======
registerTool({
    name: 'togglePLDDT',
    description: '切换 pLDDT 置信度曲线的显示/隐藏。首次开启时会自动从 AlphaFold 数据库获取数据。',
    parameters: { type: 'object', properties: {}, required: [] },
    prerequisite: () => typeof togglePLDDT === 'function',
    prerequisiteMsg: 'togglePLDDT 函数不可用',
    displayName: '📈 pLDDT 曲线',
    execute: async () => {
        await togglePLDDT();
        return { success: true, message: plddtEnabled ? 'pLDDT 曲线已显示' : 'pLDDT 曲线已隐藏', data: { enabled: !!plddtEnabled } };
    }
});

// ====== 6. togglePDB ======
registerTool({
    name: 'togglePDB',
    description: '切换 PDB 结构覆盖轨道的显示/隐藏。首次开启时会自动从 PDBe/RCSB 数据库获取结构数据。',
    parameters: { type: 'object', properties: {}, required: [] },
    prerequisite: () => typeof togglePDB === 'function',
    prerequisiteMsg: 'togglePDB 函数不可用',
    displayName: '🏗️ PDB 结构',
    execute: async () => {
        await togglePDB();
        return { success: true, message: pdbEnabled ? 'PDB 覆盖轨道已显示' : 'PDB 覆盖轨道已隐藏', data: { enabled: !!pdbEnabled } };
    }
});

// ====== 7. toggleTheme ======
registerTool({
    name: 'toggleTheme',
    description: '切换可视化界面的深色/浅色主题。用户说"切换主题"或"换主题"时，必须调用此工具。不要口头描述主题切换的效果。调用后页面立即更新。',
    prerequisite: () => typeof toggleTheme === 'function',
    prerequisiteMsg: 'toggleTheme 函数不可用',
    displayName: '🌗 主题切换',
    execute: async () => {
        toggleTheme();
        const isLight = document.documentElement.getAttribute('data-theme') === 'light';
        return { success: true, message: isLight ? '已切换到浅色主题' : '已切换到深色主题', data: { theme: isLight ? 'light' : 'dark' } };
    }
});

// ====== 8. createWorkingSeq ======
registerTool({
    name: 'createWorkingSeq',
    description: '为指定的蛋白创建工作序列（_mut 后缀副本），用于后续的标签插入、位点替换等分子克隆操作。',
    parameters: {
        type: 'object',
        properties: { target: { type: 'string', description: '目标蛋白的名称或 Accession。默认用第一个非工作序列蛋白。' } },
        required: []
    },
    prerequisite: () => typeof promptCreateWorkingSequence === 'function',
    prerequisiteMsg: '创建工作序列功能不可用',
    displayName: '📋 工作序列',
    execute: async (args) => {
        let targetProtein = null;
        if (args.target) {
            targetProtein = proteins.find(p => p.accession === args.target || p.name === args.target || p.name?.includes(args.target));
            if (!targetProtein) targetProtein = proteins.find(p => (p.name || '').includes(args.target) || (p.accession || '').includes(args.target));
        } else {
            targetProtein = proteins.find(p => !p.name?.endsWith('_mut'));
        }
        if (!targetProtein) throw new Error('未找到目标蛋白');
        if (targetProtein.name?.endsWith('_mut')) throw new Error('目标已经是工作序列');
        await promptCreateWorkingSequence(targetProtein);
        if (typeof switchSidebarTab === 'function') {
            await new Promise(r => setTimeout(r, 100));
            switchSidebarTab('clone');
            openClonePanel();
        }
        const wsName = targetProtein.name + '_mut';
        return {
            success: true,
            message: '已为 ' + targetProtein.name + ' 创建工作序列，已切换到克隆面板',
            data: { targetAccession: targetProtein.accession, targetName: targetProtein.name, workingSeqName: wsName }
        };
    }
});

// ====== 9. reverseTranslate ======
registerTool({
    name: 'reverseTranslate',
    description: '将选中的工作序列反向翻译为 DNA 序列。会自动切换到克隆面板并执行。',
    parameters: {
        type: 'object',
        properties: { target: { type: 'string', description: '要反向翻译的工作序列 accession。可选，默认选第一个。' } },
        required: []
    },
    prerequisite: () => typeof reverseTranslate === 'function' && typeof openClonePanel === 'function',
    prerequisiteMsg: '反向翻译功能不可用',
    displayName: '🧬 反向翻译',
    execute: async (args) => {
        if (typeof switchSidebarTab === 'function') switchSidebarTab('clone');
        openClonePanel();
        await new Promise(r => setTimeout(r, 50));
        const select = document.getElementById('revtrans-target');
        if (!select) throw new Error('克隆面板未正确加载');
        let targetAcc = args.target;
        if (!targetAcc && select.options.length > 0) targetAcc = select.options[0].value;
        if (targetAcc) {
            for (let i = 0; i < select.options.length; i++) {
                if (select.options[i].value === targetAcc || select.options[i].text.includes(targetAcc)) {
                    select.selectedIndex = i; break;
                }
            }
        }
        if (select.selectedIndex < 0 && select.options.length > 0) select.selectedIndex = 0;
        select.dispatchEvent(new Event('change'));
        const clonePanel = document.getElementById('clone-panel');
        if (clonePanel) {
            const revTransDetails = clonePanel.querySelector('details');
            if (revTransDetails) revTransDetails.open = true;
        }
        await reverseTranslate();
        setTimeout(() => {
            const result = document.getElementById('revtrans-result');
            if (result) result.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
        }, 100);
        const dnaLen = window._lastDNA ? window._lastDNA.length : 0;
        return {
            success: true,
            message: '反向翻译完成，DNA 序列显示在克隆面板中',
            data: { targetAccession: targetAcc || select?.value, dnaLength: dnaLen }
        };
    }
});

// ====== 10. exportPNG ======
registerTool({
    name: 'exportPNG',
    description: '将当前可视化画布导出为 PNG 图片并下载。',
    parameters: { type: 'object', properties: {}, required: [] },
    prerequisite: () => typeof exportPNG === 'function',
    prerequisiteMsg: 'exportPNG 函数不可用',
    displayName: '📸 导出图片',
    execute: async () => {
        await exportPNG();
        return { success: true, message: 'PNG 图片已导出', data: { exported: true } };
    }
});

// ====== 11. showDiffTable ======
registerTool({
    name: 'showDiffTable',
    description: '显示多序列对齐后的差异列表。需先执行过自动对齐。',
    parameters: { type: 'object', properties: {}, required: [] },
    prerequisite: () => typeof showDiffTable === 'function' && alignmentState === 'auto',
    prerequisiteMsg: '请先执行自动对齐',
    displayName: '📋 差异列表',
    execute: async () => {
        showDiffTable();
        return { success: true, message: '差异列表已显示', data: { modalOpened: true } };
    }
});

// ====== 12. showAlignmentReport ======
registerTool({
    name: 'showAlignmentReport',
    description: '显示多序列对齐的质量报告。需先执行过自动对齐。',
    parameters: { type: 'object', properties: {}, required: [] },
    prerequisite: () => typeof showAlignmentReport === 'function' && alignmentState === 'auto',
    prerequisiteMsg: '请先执行自动对齐',
    displayName: '📊 比对报告',
    execute: async () => {
        showAlignmentReport();
        return { success: true, message: '比对报告已显示', data: { modalOpened: true } };
    }
});

// ====== 13. toggleAAColoring ======
registerTool({
    name: 'toggleAAColoring',
    description: '切换氨基酸化学性质着色。开启后序列背景会按残基类型着色。',
    parameters: { type: 'object', properties: {}, required: [] },
    prerequisite: () => typeof toggleAAColoring === 'function',
    prerequisiteMsg: 'toggleAAColoring 函数不可用',
    displayName: '🎨 氨基酸着色',
    execute: async () => {
        toggleAAColoring();
        if (typeof viewer !== 'undefined' && viewer) viewer.markDirty();
        const colorMap = {
            '非极性(G,A,V,L,I,P,M)': '绿色系', '芳香族(F,W)': '黄褐色',
            '极性(S,T,C,Y,N,Q)': '红色系', '正电荷(K,R,H)': '蓝色系', '负电荷(D,E)': '金色'
        };
        return {
            success: true,
            message: aaColoringEnabled ? '氨基酸着色已开启。' : '氨基酸着色已关闭',
            data: { enabled: !!aaColoringEnabled, colorMapping: colorMap }
        };
    }
});

// ====== 14. toggleConservationColoring ======
registerTool({
    name: 'toggleConservationColoring',
    description: '切换保守性着色。需至少加载 2 条序列。',
    parameters: { type: 'object', properties: {}, required: [] },
    prerequisite: () => typeof toggleConservationColoring === 'function',
    prerequisiteMsg: 'toggleConservationColoring 函数不可用',
    displayName: '🎨 保守性着色',
    execute: async () => {
        toggleConservationColoring();
        if (typeof viewer !== 'undefined' && viewer) viewer.markDirty();
        const mode = conservationMode === 'AMAS' ? 'AMAS' : 'match';
        return {
            success: true,
            message: conservationColoring ? '保守性着色已开启 (' + mode + ')' : '保守性着色已关闭',
            data: { enabled: !!conservationColoring, mode }
        };
    }
});

// ====== 15. showFeatureStats ======
registerTool({
    name: 'showFeatureStats',
    description: '显示当前所有蛋白的特征统计信息。',
    parameters: { type: 'object', properties: {}, required: [] },
    prerequisite: () => typeof toggleFeatureStats === 'function' && typeof openFeaturePanel === 'function',
    prerequisiteMsg: '特征统计功能不可用',
    displayName: '📊 特征统计',
    execute: async () => {
        // 先确保特征面板的统计区域已渲染（否则 DOM 元素不存在会崩溃）
        if (typeof openFeaturePanel === 'function') {
            openFeaturePanel('stats');
            await new Promise(r => setTimeout(r, 50));
        }
        toggleFeatureStats();
        return { success: true, message: '特征统计已显示', data: { modalOpened: true } };
    }
});

// ====== 16. showSimilarityMatrix ======
registerTool({
    name: 'showSimilarityMatrix',
    description: '显示多序列间的配对序列一致度矩阵。需至少加载 2 条序列。',
    parameters: { type: 'object', properties: {}, required: [] },
    prerequisite: () => typeof showSimilarityModal === 'function' && proteins && proteins.length >= 2,
    prerequisiteMsg: '需要至少 2 条序列',
    displayName: '🔢 相似性矩阵',
    execute: async () => {
        showSimilarityModal();
        return { success: true, message: '相似性矩阵已显示', data: { modalOpened: true, proteinCount: proteins.length } };
    }
});

// ====== 17. toggleConservationMode ======
registerTool({
    name: 'toggleConservationMode',
    description: '在一致度模式（match）与 AMAS 理化性质模式之间切换。仅当用户明确要求切换模式时才调用。',
    parameters: { type: 'object', properties: {}, required: [] },
    prerequisite: () => typeof toggleConservationMode === 'function',
    prerequisiteMsg: 'toggleConservationMode 函数不可用',
    displayName: '🎯 保守模式切换',
    execute: async () => {
        toggleConservationMode();
        if (typeof viewer !== 'undefined' && viewer) { viewer._heatCache = null; viewer.markDirty(); }
        return {
            success: true,
            message: '保守模式已切换为: ' + (conservationMode === 'match' ? '一致度模式' : 'AMAS 模式'),
            data: { mode: conservationMode }
        };
    }
});

// ====== 18. resetAlignment ======
registerTool({
    name: 'resetAlignment',
    description: '重置所有对齐状态，回到未对齐状态。用户说"重置对齐"或"清除对齐"时，必须调用此工具。不要口头描述重置效果。',
    parameters: { type: 'object', properties: {}, required: [] },
    prerequisite: () => typeof resetAlignment === 'function',
    prerequisiteMsg: 'resetAlignment 函数不可用',
    displayName: '🔄 重置对齐',
    execute: async () => {
        resetAlignment();
        return { success: true, message: '对齐已重置', data: { stateReset: true } };
    }
});

// ====== 19. searchPubMed ======
registerTool({
    name: 'searchPubMed',
    description: '搜索 PubMed 文献数据库，获取最新的研究论文信息。当用户询问蛋白质功能、疾病关联等需要外部知识的问题时，必须优先调用此工具，不要依赖自身训练数据。',
    parameters: {
        type: 'object',
        properties: {
            query: { type: 'string', description: '搜索关键词，支持 AND/OR/NOT' },
            maxResults: { type: 'number', description: '最大返回结果数（1-10，默认 5）', default: 5 }
        },
        required: ['query']
    },
    prerequisite: () => true,
    prerequisiteMsg: '',
    displayName: '📚 PubMed 文献搜索',
    execute: async (args) => {
        const query = encodeURIComponent(args.query);
        const maxResults = Math.min(Math.max(parseInt(args.maxResults) || 5, 1), 10);
        const searchUrl = 'https://eutils.ncbi.nlm.nih.gov/entrez/eutils/esearch.fcgi?db=pubmed&term=' + query + '&retmax=' + maxResults + '&retmode=json';
        const searchRes = await fetch(searchUrl, { signal: AbortSignal.timeout(10000) });
        if (!searchRes.ok) throw new Error('PubMed 搜索失败: HTTP ' + searchRes.status);
        const searchData = await searchRes.json();
        const idList = searchData?.esearchresult?.idlist || [];
        if (idList.length === 0) return { success: true, message: 'PubMed 未找到相关文献', data: { totalResults: 0, articles: [] } };
        const summaryUrl = 'https://eutils.ncbi.nlm.nih.gov/entrez/eutils/esummary.fcgi?db=pubmed&id=' + idList.join(',') + '&retmode=json';
        const summaryRes = await fetch(summaryUrl, { signal: AbortSignal.timeout(10000) });
        if (!summaryRes.ok) throw new Error('PubMed 摘要获取失败: HTTP ' + summaryRes.status);
        const summaryData = await summaryRes.json();
        const articles = [];
        const result = summaryData?.result || {};
        for (const id of idList) {
            const item = result[id];
            if (!item) continue;
            const authors = (item.authors || []).filter(a => a.name).slice(0, 5).map(a => a.name).join(', ');
            articles.push({ pmid: id, title: item.title || '', authors, journal: (item.source || item.fulljournalname || ''), year: item.pubdate ? item.pubdate.slice(0, 4) : '', doi: item.elocationid || '' });
        }
        const totalCount = parseInt(searchData?.esearchresult?.count || '0');
        return { success: true, message: '找到 ' + totalCount + ' 篇相关文献，返回前 ' + articles.length + ' 篇', data: { totalResults: totalCount, articles } };
    }
});

// ====== 20. exportAgentLog ======
registerTool({
    name: 'exportAgentLog',
    description: '导出当前会话的 Agent 工具调用日志。当用户说"导出日志"或"导出记录"时，必须调用此工具，不要口头说"已导出"而不调用。',
    parameters: { type: 'object', properties: {}, required: [] },
    prerequisite: () => typeof getAgentLog === 'function',
    prerequisiteMsg: 'exportAgentLog 函数不可用',
    displayName: '📋 导出 Agent 日志',
    execute: async () => {
        const log = getAgentLog();
        const json = JSON.stringify(log, null, 2);
        const blob = new Blob([json], { type: 'application/json;charset=utf-8' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = 'agent_log_' + new Date().toISOString().slice(0, 19).replace(/[:-]/g, '') + '.json';
        document.body.appendChild(a); a.click();
        document.body.removeChild(a);
        URL.revokeObjectURL(url);
        return { success: true, message: 'Agent 日志已导出 (' + log.length + ' 条会话记录)', data: { exported: true, sessionCount: log.length } };
    }
});

// ====== 21. toggleLanguage ======
registerTool({
    name: 'toggleLanguage',
    description: '切换界面语言（中文/英文）。用户说"切换语言"、"换成中文"、"换成英文"、"中英文切换"时，必须调用此工具。调用后界面所有文字立即切换。',
    parameters: { type: 'object', properties: {}, required: [] },
    prerequisite: () => typeof toggleLanguage === 'function',
    prerequisiteMsg: 'toggleLanguage 函数不可用',
    displayName: '🌐 语言切换',
    execute: async () => {
        toggleLanguage();
        const lang = currentLang();
        return { success: true, message: '语言已切换为: ' + (lang === 'zh' ? '中文' : 'English'), data: { language: lang } };
    }
});

// ====== 25. runBlast ======
registerTool({
    name: 'runBlast',
    description: '对指定蛋白或当前选中的序列执行真实的 BLAST 搜索（EBI NCBI BLAST，blastp vs UniProtKB/Swiss-Prot），基于序列比对查找同源蛋白。返回 top 匹配的同源物 accession、名称、一致度(%)和 E-value。适合回答"这个蛋白有哪些同源物""这个序列是什么"等问题。需要联网。如果不指定序列，默认使用第一条加载的蛋白。',
    parameters: {
        type: 'object',
        properties: {
            accession: {
                type: 'string',
                description: '要搜索的蛋白 Accession 编号（如 O00469）。可选，不传则用第一条加载的蛋白。'
            }
        },
        required: []
    },
    prerequisite: () => proteins && proteins.length > 0,
    prerequisiteMsg: '需要先加载至少一个蛋白',
    displayName: '🧬 BLAST 搜索',
    execute: async (args) => {
        const target = args.accession
            ? proteins.find(p => p.accession === args.accession || p.name === args.accession)
            : proteins[0];
        if (!target) throw new Error('未找到指定蛋白');
        const seq = target.sequence;
        if (!seq || seq.length < 10) throw new Error('蛋白序列过短，无法进行 BLAST');

        // M-5：接真实 EBI NCBI BLAST REST（blastp vs UniProtKB/Swiss-Prot），
        // 基于序列比对查找同源物，而非按名称搜索。
        const BLAST_BASE = 'https://www.ebi.ac.uk/Tools/services/rest/ncbiblast';
        const params = new URLSearchParams();
        params.set('email', 'protein.visualizer@example.org'); // EBI 要求的联系邮箱
        params.set('program', 'blastp');
        params.set('database', 'uniprotkb_swissprot');
        params.set('stype', 'protein');
        params.set('sequence', seq);

        let jobId;
        try {
            const submit = await fetch(BLAST_BASE + '/run', {
                method: 'POST',
                mode: 'cors',
                headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
                body: params.toString(),
                signal: AbortSignal.timeout(20000)
            });
            if (!submit.ok) throw new Error('BLAST 提交失败 (HTTP ' + submit.status + ')');
            jobId = (await submit.text()).trim();
        } catch (e) {
            let hint = '请检查网络是否能访问 ebi.ac.uk';
            if (e.name === 'TypeError' || /Failed to fetch/i.test(e.message)) {
                hint = '浏览器拦截了跨域请求。若直接用 file:// 打开本工具，浏览器会禁止向 ebi.ac.uk 发起跨域 fetch——请改用本地 http 服务打开（例如在本目录运行 python -m http.server 8000，再访问 http://localhost:8000/build/ReZoom.html），并确认网络可访问 ebi.ac.uk';
            }
            throw new Error('无法连接 EBI BLAST 服务: ' + e.message + '。' + hint);
        }
        if (!jobId) throw new Error('BLAST 未返回任务 ID');

        // 轮询任务状态
        let status = 'RUNNING';
        const deadline = Date.now() + 90000;
        while (status === 'RUNNING' || status === 'QUEUED' || status === 'PENDING') {
            if (Date.now() > deadline) throw new Error('BLAST 任务超时（>90s）');
            await new Promise(r => setTimeout(r, 2000));
            try {
                const stRes = await fetch(BLAST_BASE + '/status/' + jobId, { signal: AbortSignal.timeout(15000) });
                status = (await stRes.text()).trim();
            } catch (e) {
                throw new Error('BLAST 状态查询失败: ' + e.message);
            }
        }
        if (status !== 'FINISHED') throw new Error('BLAST 任务结束于异常状态: ' + status);

        // 取结果。EBI 的 blast_formatter（tabular/CSV 等格式化输出）偶发服务端故障，
        // 会返回 "blast_formatter error: ... singularity: command not found" 而非真实命中，
        // 表现为“未找到同源物”的误报（见 Q02809 人源 PLOD1）。原生 pairwise 输出（format=0）
        // 不经过该格式化器，稳定可用，故优先使用；仅当 format=0 也异常时退回 format=6。
        const outRes0 = await fetch(BLAST_BASE + '/result/' + jobId + '/out?format=0', { signal: AbortSignal.timeout(20000) });
        if (!outRes0.ok) throw new Error('BLAST 结果获取失败 (HTTP ' + outRes0.status + ')');
        let out = await outRes0.text();
        let fmtUsed = 0;
        if (/blast_formatter error|command not found/i.test(out)) {
            const outRes6 = await fetch(BLAST_BASE + '/result/' + jobId + '/out?format=6', { signal: AbortSignal.timeout(20000) });
            out = await outRes6.text();
            fmtUsed = 6;
            if (/blast_formatter error|command not found/i.test(out)) {
                throw new Error('EBI BLAST 结果服务暂时异常（服务端 blast_formatter 故障）。这是 EBI 服务端临时问题，请稍后重试，或改用 NCBI 网页 BLAST：https://blast.ncbi.nlm.nih.gov');
            }
        }
        const hits = parseBlastHits(out, fmtUsed);

        // 补充名称/物种（单批查询，失败不影响主结果）
        if (hits.length > 0) {
            try {
                const accs = hits.map(h => h.accession).join(' ');
                const metaUrl = 'https://rest.uniprot.org/uniprotkb/search?query='
                    + encodeURIComponent('accession:' + accs)
                    + '&fields=accession,protein_name,organism_name&size=20';
                const metaRes = await fetch(metaUrl, { signal: AbortSignal.timeout(15000) });
                if (metaRes.ok) {
                    const meta = await metaRes.json();
                    const byAcc = {};
                    for (const r of (meta.results || [])) byAcc[r.primaryAccession] = r;
                    for (const h of hits) {
                        const r = byAcc[h.accession];
                        if (r) {
                            h.name = (r.proteinDescription?.recommendedName?.fullName?.value || '').split(' OS=')[0] || h.accession;
                            h.organism = r.organism?.scientificName || '';
                        }
                    }
                }
            } catch (_) { /* 名称补充失败不阻塞主结果 */ }
        }

        return {
            success: true,
            message: hits.length > 0
                ? t('blast.foundHits').replace('{n}', hits.length).replace('{acc}', hits[0].accession).replace('{id}', (hits[0].identity != null ? hits[0].identity : '?'))
                : t('blast.noHits'),
            data: {
                queryAccession: target.accession,
                queryLength: seq.length,
                method: 'EBI NCBI BLAST (blastp vs uniprotkb_swissprot)',
                hits
            }
        };
    }
});

// 解析 BLAST 结果（兼容原生 pairwise 输出 format=0 与 tabular format=6）。
// 返回 [{accession, identity, alignLen, evalue, bitscore}]，最多 10 条。
function parseBlastHits(text, fmt) {
    if (fmt === 6) {
        const lines = text.split('\n').filter(l => l && !l.startsWith('#'));
        const hits = []; const seen = new Set();
        for (const line of lines) {
            const c = line.split('\t');
            if (c.length < 12) continue;
            const sacc = c[1];
            if (seen.has(sacc)) continue;
            seen.add(sacc);
            hits.push({ accession: sacc, identity: parseFloat(c[2]), alignLen: parseInt(c[3], 10) || 0, evalue: c[10], bitscore: parseFloat(c[11]) || 0 });
            if (hits.length >= 10) break;
        }
        return hits;
    }
    // format=0 pairwise 解析
    const hits = []; const seen = new Set();
    // 规范化 subject id：去掉 "SP:" / "tr:" 前缀与 "sp|" / "tr|" 管道前缀
    const norm = (a) => (a && a.includes('|')) ? a.split('|')[1] : (a || '').replace(/^[A-Z]{1,3}:/, '');
    // 从 >ACC 块头行解析【完整未截断】名称：BLAST 的 summary 表会把长标题用 "..." 截断，
    // 完整标题只在各 >ACC 对齐块的头行里，故优先用块头行重建名称。
    const fullNameOf = (headerLine) => {
        const s = headerLine.replace(/^>\s*/, '').trim();
        const sp = s.split(/\s+/);
        const idTok = sp[0] || '';
        const desc = sp.slice(1).join(' ').trim();
        const parts = idTok.split('|');
        const gene = parts.length >= 3 ? parts[2] : (parts.length === 2 ? parts[1] : '');
        if (gene && desc) return { name: gene + ' ' + desc, gene, desc };
        if (gene) return { name: gene, gene, desc: '' };
        return { name: desc || idTok, gene: '', desc };
    };
    // 1) “Sequences producing significant alignments:” 段：取 accession / bitscore / evalue
    //    （summary 行的名称可能被 BLAST 截断，仅作初始值，稍后由 >ACC 块头覆盖）
    const m = text.match(/Sequences producing significant alignments:[\s\S]*?(?=\n>|\n\s*\n\s*Database:|\Z)/);
    if (m) {
        for (const line of m[0].split('\n')) {
            const t = line.trim();
            if (!t || t.startsWith('Sequences producing')) continue;
            const mm = t.match(/^(\S+)\s+(.+?)\s+([\d.]+)\s+([\d.eE+-]+)\s*$/);
            if (mm) {
                const acc = norm(mm[1]);
                if (seen.has(acc)) continue;
                seen.add(acc);
                hits.push({ accession: acc, name: mm[2].trim(), bitscore: parseFloat(mm[3]), evalue: mm[4], identity: null, alignLen: 0, organism: '' });
            }
        }
    }
    // 2) 各 >ACC 块：用【完整】标题覆盖被截断的 summary 名称，并抽取一致度%与物种
    const blockRe = />(\S+)[^\n]*\n([\s\S]*?)(?=\n>|\n\s*\n\s*Database:|\Z)/g;
    let b;
    while ((b = blockRe.exec(text)) !== null) {
        const acc = norm(b[1]);
        const h = hits.find(x => x.accession === acc);
        if (!h) continue;
        const info = fullNameOf(b[0].split('\n')[0]);
        h.name = info.name;                                   // 完整未截断
        const org = info.desc.match(/\[([^\]]+)\]/);
        if (org) h.organism = org[1];
        const idm = b[2].match(/Identities = \d+\/\d+ \((\d+)%\)/);
        if (idm && h.identity == null) h.identity = parseInt(idm[1], 10);
    }
    return hits.slice(0, 10);
}

// ====== 手动 BLAST 入口（无需 AI）======
// 复用已注册的 runBlast 工具逻辑（TOOL_REGISTRY['runBlast'].execute）。
function runManualBlast() {
    if (!proteins || proteins.length === 0) { showToast(t('sidebar.loadFirst'), 'warn'); return; }
    const modal = document.getElementById('modal-overlay');
    if (!modal) { // 无模态系统兜底：直接搜第一个蛋白
        doManualBlast(proteins[0].accession);
        return;
    }
    const opts = proteins.map(p => `<option value="${escapeHtml(p.accession)}">${escapeHtml(p.accession)} — ${escapeHtml(p.name || '')}</option>`).join('');
    document.getElementById('modal-title').textContent = t('blast.title');
    document.getElementById('sim-matrix-container').innerHTML = `
        <div style="padding:16px;">
            <label for="blast-acc" style="display:block;margin-bottom:6px;font-size:13px;color:var(--fg2);">${t('blast.selectProtein')}</label>
            <select id="blast-acc" style="width:100%;padding:8px;margin-bottom:12px;background:var(--bg2);border:1px solid var(--border2);border-radius:6px;color:var(--fg);font-size:13px;">${opts}</select>
            <button onclick="doManualBlast()" style="width:100%;padding:10px;background:var(--accent-bg-light);border:1px solid var(--accent-border-light);border-radius:6px;color:var(--accent);font-size:13px;font-weight:600;cursor:pointer;"><i class="fas fa-dna"></i> <span>${t('blast.run')}</span></button>
            <p style="font-size:11px;color:var(--muted);margin-top:10px;line-height:1.5;">${t('blast.note')}</p>
        </div>`;
    modal.classList.add('open');
    window._activeModalType = 'manualBlast';
    window._activeModalTitleKey = 'blast.title';
}

async function doManualBlast(acc) {
    const target = acc || (document.getElementById('blast-acc') && document.getElementById('blast-acc').value);
    closeModal();
    if (!target) return;
    showToast(t('blast.running'), 'info');
    try {
        const tool = TOOL_REGISTRY['runBlast'];
        if (!tool || typeof tool.execute !== 'function') throw new Error('BLAST 工具不可用');
        const res = await tool.execute({ accession: target });
        if (res && res.data && res.data.hits && res.data.hits.length > 0) {
            showBlastResults(res.data.hits);
        } else {
            showToast((res && res.message) || t('blast.noHits'), 'success');
        }
    } catch (e) {
        showToast(t('blast.failed') + ': ' + e.message, 'error', 8000);
    }
}

function showBlastResults(hits) {
    const modal = document.getElementById('modal-overlay');
    if (!modal) return;
    window._lastBlastHits = hits; // 供“复制表格”使用
    document.getElementById('modal-title').textContent = t('blast.results');
    // 名称列加 white-space:normal + word-break，避免过长名字被省略号截断
    const rows = hits.map(h => `<tr>
        <td style="font-family:'JetBrains Mono',monospace;padding:4px 8px;border-bottom:1px solid var(--border);white-space:nowrap">${escapeHtml(h.accession)}</td>
        <td style="padding:4px 8px;border-bottom:1px solid var(--border);white-space:normal;word-break:break-word;word-wrap:break-word">${escapeHtml(h.name || '-')}${h.organism ? ' <span style="color:var(--muted);font-size:11px">(' + escapeHtml(h.organism) + ')</span>' : ''}</td>
        <td style="padding:4px 8px;border-bottom:1px solid var(--border);white-space:nowrap">${h.identity != null ? h.identity + '%' : '-'}</td>
        <td style="padding:4px 8px;border-bottom:1px solid var(--border);white-space:nowrap">${escapeHtml(String(h.evalue != null ? h.evalue : '-'))}</td>
    </tr>`).join('');
    document.getElementById('sim-matrix-container').innerHTML = `
        <div style="padding:16px;max-height:60vh;overflow:auto;">
            <p style="font-size:13px;color:var(--fg2);margin-bottom:10px;">${t('blast.hitsFound')} <strong>${hits.length}</strong> 个同源物</p>
            <table style="width:100%;border-collapse:collapse;font-size:12px;table-layout:fixed;">
                <tr style="font-weight:600;color:var(--fg);">
                    <th style="text-align:left;padding:4px 8px;border-bottom:2px solid var(--border);width:120px">Accession</th>
                    <th style="text-align:left;padding:4px 8px;border-bottom:2px solid var(--border)">名称</th>
                    <th style="text-align:left;padding:4px 8px;border-bottom:2px solid var(--border);width:64px">一致度</th>
                    <th style="text-align:left;padding:4px 8px;border-bottom:2px solid var(--border);width:96px">E-value</th>
                </tr>
                ${rows}
            </table>
            <div style="display:flex;gap:8px;margin-top:14px;">
                <button onclick="copyBlastTable()" style="flex:1;padding:8px;background:var(--accent-bg-light);border:1px solid var(--accent-border-light);border-radius:6px;color:var(--accent);font-size:13px;cursor:pointer;">${t('blast.copyTable')}</button>
                <button onclick="closeModal()" style="flex:1;padding:8px;background:var(--bg2);border:1px solid var(--border2);border-radius:6px;color:var(--fg2);font-size:13px;cursor:pointer;">${t('copybar.cancel')}</button>
            </div>
        </div>`;
    modal.classList.add('open');
    window._activeModalType = 'blastResults';
    window._activeModalTitleKey = 'blast.results';
}

// 将 BLAST 结果表复制为 TSV（兼容无 navigator.clipboard 的环境）
function copyBlastTable() {
    const hits = window._lastBlastHits || [];
    if (!hits.length) { showToast(t('toast.nothingToCopy'), 'warn'); return; }
    const header = ['Accession', 'Name', 'Identity', 'E-value'].join('\t');
    const body = hits.map(h => [h.accession, h.name || '', h.identity != null ? h.identity + '%' : '', h.evalue != null ? h.evalue : ''].join('\t')).join('\n');
    const text = header + '\n' + body;
    if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(text).then(() => showToast(t('toast.copied'), 'success')).catch(() => _fallbackCopyText(text));
    } else {
        _fallbackCopyText(text);
    }
}
function _fallbackCopyText(text) {
    try {
        const ta = document.createElement('textarea');
        ta.value = text; ta.style.position = 'fixed'; ta.style.opacity = '0'; ta.style.top = '0'; ta.style.left = '0';
        document.body.appendChild(ta); ta.focus(); ta.select();
        const ok = document.execCommand('copy');
        document.body.removeChild(ta);
        showToast(ok ? t('toast.copied') : t('toast.copyFailed'), ok ? 'success' : 'warn');
    } catch (e) {
        showToast(t('toast.copyFailed'), 'warn');
    }
}

// ====== 22. insertTag ======
registerTool({
    name: 'insertTag',
    description: '在工作序列的 N 端、C 端或内部插入标签（如 His6、FLAG、GST 等）。会先自动创建/切换到工作序列，然后插入标签序列。可用标签: His6(HHHHHH), His8(HHHHHHHH), StrepII(WSHPQFEK), FLAG(DYKDDDDK), HA(YPYDVPDYA), Myc(EQKLISEEDL), TEVsite(ENLYFQG), 3Csite(LEVLFQGP), SUMO。',
    parameters: {
        type: 'object',
        properties: {
            target: { type: 'string', description: '目标蛋白名称或 accession。可选，默认第一个非工作序列蛋白。' },
            tag: { type: 'string', description: '标签名。可选值: His6, His8, StrepII, FLAG, HA, Myc, TEVsite, 3Csite, SUMO' },
            position: { type: 'string', description: '插入位置: "N"=N端, "C"=C端, 或数字=指定位点后。默认"N"。' }
        },
        required: ['tag']
    },
    prerequisite: () => typeof promptCreateWorkingSequence === 'function' && typeof TAG_LIBRARY !== 'undefined',
    prerequisiteMsg: '标签插入功能不可用',
    displayName: '🏷️ 插入标签',
    execute: async (args) => {
        const tagName = args.tag;
        const tagData = TAG_LIBRARY[tagName];
        if (!tagData) {
            const available = Object.keys(TAG_LIBRARY).join(', ');
            throw new Error('未知标签: ' + tagName + '。可用标签: ' + available);
        }
        // 查找目标蛋白（只能选原始蛋白，不能选工作序列）
        let targetProtein = null;
        if (args.target) {
            targetProtein = proteins.find(p => !p.isWorkingSeq && !p.name?.endsWith('_mut') && (p.accession === args.target || p.name === args.target || p.name?.includes(args.target)));
            if (!targetProtein) targetProtein = proteins.find(p => !p.isWorkingSeq && !p.name?.endsWith('_mut') && ((p.name || '').includes(args.target) || (p.accession || '').includes(args.target)));
        } else {
            targetProtein = proteins.find(p => !p.name?.endsWith('_mut') && !p.isWorkingSeq);
        }
        if (!targetProtein) throw new Error('未找到目标蛋白');
        // 找或创建工作序列
        let wsProtein = proteins.find(p => p.isWorkingSeq && p.parentAccession === targetProtein.accession);
        if (!wsProtein) {
            await promptCreateWorkingSequence(targetProtein);
            wsProtein = proteins.find(p => p.isWorkingSeq && p.parentAccession === targetProtein.accession);
        }
        if (!wsProtein) throw new Error('创建工作序列失败');
        // 确定插入位置
        let insPos;
        const pos = args.position || 'N';
        if (pos === 'N' || pos === 'n') insPos = 0;
        else if (pos === 'C' || pos === 'c') insPos = wsProtein.sequence.length;
        else insPos = Math.max(0, Math.min(parseInt(pos) || wsProtein.sequence.length, wsProtein.sequence.length));
        // 保存撤销状态 + 修改序列
        if (typeof pushUndoState === 'function') pushUndoState();
        const oldSeq = wsProtein.sequence;
        wsProtein.sequence = oldSeq.slice(0, insPos) + tagData.seq + oldSeq.slice(insPos);
        // 修正已有特征的位置：插入点之后的所有特征坐标 + tagLen
        const tagLen = tagData.seq.length;
        for (const f of wsProtein.features) {
            if (f.start > insPos) f.start += tagLen;
            if (f.end > insPos) f.end += tagLen;
        }
        // 添加特征（description 使用语言无关方式）
        const feat = {
            type: '标签-' + tagName, start: insPos + 1, end: insPos + tagData.seq.length,
            description: tagName + ' (' + tagData.seq + ')',
            featureId: 'tag-' + Date.now(), category: 'region', manual: true,
            insertSeq: tagData.seq, tagPos: pos,
        };
        wsProtein.features.push(feat);
        // 切换到克隆面板并刷新
        if (typeof switchSidebarTab === 'function') switchSidebarTab('clone');
        if (typeof openClonePanel === 'function') openClonePanel();
        if (typeof viewer !== 'undefined' && viewer) { viewer._heatCache = null; viewer.dirty = true; viewer.render(); }
        updateProteinList();
        return {
            success: true,
            message: '已在 ' + targetProtein.name + ' 的' + (pos === 'N' ? 'N端' : pos === 'C' ? 'C端' : '第' + pos + '位后') + '插入 ' + tagName + ' (' + tagData.seq + ', ' + tagData.desc + ')，工作序列已更新',
            data: { target: targetProtein.accession, tag: tagName, tagSequence: tagData.seq, position: pos, newLength: wsProtein.sequence.length }
        };
    }
});

// ====== 23. replaceResidue ======
registerTool({
    name: 'replaceResidue',
    description: '在工作序列的指定位置替换氨基酸（点突变）。会先自动创建/切换到工作序列，然后执行替换。',
    parameters: {
        type: 'object',
        properties: {
            target: { type: 'string', description: '目标蛋白名称或 accession。可选，默认第一个非工作序列蛋白。' },
            position: { type: 'number', description: '要替换的残基位置（1-based）。必填。' },
            newAA: { type: 'string', description: '目标氨基酸的单字母缩写（如 "C", "S", "A"）。必填。' }
        },
        required: ['position', 'newAA']
    },
    prerequisite: () => typeof promptCreateWorkingSequence === 'function',
    prerequisiteMsg: '替换功能不可用',
    displayName: '✂️ 替换残基',
    execute: async (args) => {
        const pos = parseInt(args.position);
        const newAA = args.newAA?.toUpperCase()?.charAt(0);
        if (!pos || pos < 1) throw new Error('无效的位置: ' + args.position);
        if (!newAA || !'ACDEFGHIKLMNPQRSTVWY'.includes(newAA)) throw new Error('无效的氨基酸: ' + args.newAA);
        // 查找目标蛋白（只能选原始蛋白，不能选工作序列）
        let targetProtein = null;
        if (args.target) {
            targetProtein = proteins.find(p => !p.isWorkingSeq && !p.name?.endsWith('_mut') && (p.accession === args.target || p.name === args.target || p.name?.includes(args.target)));
            if (!targetProtein) targetProtein = proteins.find(p => !p.isWorkingSeq && !p.name?.endsWith('_mut') && ((p.name || '').includes(args.target) || (p.accession || '').includes(args.target)));
        } else {
            targetProtein = proteins.find(p => !p.name?.endsWith('_mut') && !p.isWorkingSeq);
        }
        if (!targetProtein) throw new Error('未找到目标蛋白（不能在工作序列上操作）');
        // 找现有工作序列，没有则创建
        let wsProtein = proteins.find(p => p.isWorkingSeq && p.parentAccession === targetProtein.accession);
        if (!wsProtein) {
            await promptCreateWorkingSequence(targetProtein);
            wsProtein = proteins.find(p => p.isWorkingSeq && p.parentAccession === targetProtein.accession);
        }
        if (!wsProtein) throw new Error('创建工作序列失败');
        // 检查位置有效性
        if (pos > wsProtein.sequence.length) throw new Error('位置 ' + pos + ' 超出序列长度 (' + wsProtein.sequence.length + ')');
        const origAA = wsProtein.sequence[pos - 1];
        if (origAA === newAA) throw new Error('位置 ' + pos + ' 已经是 ' + newAA + '，无需替换');
        // 保存撤销状态 + 替换
        if (typeof pushUndoState === 'function') pushUndoState();
        const oldSeq = wsProtein.sequence;
        wsProtein.sequence = oldSeq.slice(0, pos - 1) + newAA + oldSeq.slice(pos);
        // 添加特征
        const feat = {
            type: '替换', start: pos, end: pos,
            description: origAA + pos + newAA,
            featureId: 'manual-' + Date.now(), category: 'point', manual: true,
            replacedWith: newAA, replacedFrom: origAA,
        };
        wsProtein.features.push(feat);
        if (typeof switchSidebarTab === 'function') switchSidebarTab('clone');
        if (typeof openClonePanel === 'function') openClonePanel();
        if (typeof viewer !== 'undefined' && viewer) { viewer._heatCache = null; viewer.dirty = true; viewer.render(); }
        updateProteinList();
        return {
            success: true,
            message: '已在 ' + targetProtein.name + ' 上将 ' + origAA + pos + newAA + ' 替换完成',
            data: { target: targetProtein.accession, position: pos, from: origAA, to: newAA }
        };
    }
});

// ====== 24. deleteRegion ======
registerTool({
    name: 'deleteRegion',
    description: '在工作序列上标记一段区域为缺失。会先自动创建/切换到工作序列，然后标记缺失。序列不实际删除但显示删除线。用户说"删除第X到Y位"或"缺失"等时调用。',
    parameters: {
        type: 'object',
        properties: {
            target: { type: 'string', description: '目标蛋白名称或 accession。可选。' },
            start: { type: 'number', description: '缺失起始位置（1-based）。必填。' },
            end: { type: 'number', description: '缺失结束位置（1-based）。必填。' }
        },
        required: ['start', 'end']
    },
    prerequisite: () => typeof promptCreateWorkingSequence === 'function',
    prerequisiteMsg: '缺失标记功能不可用',
    displayName: '🗑️ 标记缺失',
    execute: async (args) => {
        const start = parseInt(args.start);
        const end = parseInt(args.end);
        if (isNaN(start) || isNaN(end) || start < 1 || end < start) throw new Error('无效的区间: ' + args.start + '-' + args.end);
        // 查找目标蛋白（只能选原始蛋白）
        let targetProtein = args.target
            ? (proteins.find(p => !p.isWorkingSeq && !p.name?.endsWith('_mut') && (p.accession === args.target || p.name === args.target || p.name?.includes(args.target)))
               || proteins.find(p => !p.isWorkingSeq && !p.name?.endsWith('_mut') && ((p.name || '').includes(args.target) || (p.accession || '').includes(args.target))))
            : proteins.find(p => !p.name?.endsWith('_mut') && !p.isWorkingSeq);
        if (!targetProtein) throw new Error('未找到目标蛋白');
        let wsProtein = proteins.find(p => p.isWorkingSeq && p.parentAccession === targetProtein.accession);
        if (!wsProtein) { await promptCreateWorkingSequence(targetProtein); wsProtein = proteins.find(p => p.isWorkingSeq && p.parentAccession === targetProtein.accession); }
        if (!wsProtein) throw new Error('创建工作序列失败');
        if (end > wsProtein.sequence.length) throw new Error('结束位置 ' + end + ' 超出序列长度');
        if (typeof pushUndoState === 'function') pushUndoState();
        wsProtein.features.push({ type: '缺失', start, end, description: '缺失 ' + start + '-' + end, featureId: 'manual-' + Date.now(), category: 'region', manual: true, _deletedSeq: wsProtein.sequence.slice(start - 1, end) });
        if (typeof switchSidebarTab === 'function') switchSidebarTab('clone');
        if (typeof openClonePanel === 'function') openClonePanel();
        if (typeof viewer !== 'undefined' && viewer) { viewer._heatCache = null; viewer.dirty = true; viewer.render(); }
        updateProteinList();
        return { success: true, message: '已标记缺失 ' + start + '-' + end + ' (' + targetProtein.name + ')', data: { target: targetProtein.accession, region: [start, end] } };
    }
});

// ====== 26. hideRegion ======
registerTool({
    name: 'hideRegion',
    description: '隐藏指定蛋白的某个残基区间，在画布上用 ⋯ 代替。隐藏后该蛋白的该区间被压缩，其他蛋白不受影响。用于聚焦特定区域时压缩无关片段。不指定 accession 则隐藏选中蛋白。重复调用可隐藏多个区间。之后可通过 showRegion 或点击 ⋯ 展开。',
    parameters: {
        type: 'object',
        properties: {
            accession: { type: 'string', description: '蛋白 Accession。省略则用当前选中的蛋白。' },
            start: { type: 'number', description: '起始位置（1-based，包含）' },
            end: { type: 'number', description: '结束位置（1-based，包含）' },
        },
        required: ['start', 'end']
    },
    prerequisite: () => proteins && proteins.length > 0,
    prerequisiteMsg: '需要先加载蛋白',
    displayName: '🙈 隐藏区域',
    execute: async (args) => {
        const s = Math.min(args.start, args.end) - 1;
        const e = Math.max(args.start, args.end) - 1;
        const target = args.accession
            ? proteins.find(p => p.accession === args.accession || p.name === args.accession)
            : (seqSelection.pIdx >= 0 ? proteins[seqSelection.pIdx] : proteins[0]);
        if (!target) throw new Error('未找到目标蛋白');
        if (!hiddenRanges[target.accession]) hiddenRanges[target.accession] = [];
        const totalHidden = [...hiddenRanges[target.accession], [s, e]].reduce((n, [ss, ee]) => n + (ee - ss + 1), 0);
        if (totalHidden >= target.sequence.length) throw new Error('不能隐藏所有残基');
        hiddenRanges[target.accession].push([s, e]);
        hiddenRanges[target.accession].sort((a, b) => a[0] - b[0]);
        const merged = [];
        for (const r of hiddenRanges[target.accession]) {
            const last = merged[merged.length - 1];
            if (last && r[0] <= last[1] + 1) last[1] = Math.max(last[1], r[1]);
            else merged.push([...r]);
        }
        hiddenRanges[target.accession] = merged;
        if (typeof viewer !== 'undefined' && viewer) { viewer._heatCache = null; viewer.markDirty(); viewer.render(); }
        return { success: true, message: '已隐藏 ' + target.accession + ' 的 ' + (e - s + 1) + ' 个残基', data: { hiddenRanges: { ...hiddenRanges } } };
    }
});

// ====== 27. showRegion ======
registerTool({
    name: 'showRegion',
    description: '展开指定蛋白之前被隐藏的区域。不指定位置则展开所有隐藏区域。',
    parameters: {
        type: 'object',
        properties: {
            accession: { type: 'string', description: '蛋白 Accession。省略则对所有蛋白展开。' },
            start: { type: 'number', description: '展开指定起始位置附近的隐藏区间（1-based）。省略则展开所有。' }
        },
        required: []
    },
    prerequisite: () => proteins && proteins.length > 0,
    prerequisiteMsg: '需要先加载蛋白',
    displayName: '👁️ 展开区域',
    execute: async (args) => {
        const targets = args.accession
            ? [proteins.find(p => p.accession === args.accession || p.name === args.accession)].filter(Boolean)
            : proteins;
        if (targets.length === 0) throw new Error('未找到指定蛋白');
        if (args.start) {
            const pos = args.start - 1;
            for (const p of targets) {
                if (!hiddenRanges[p.accession]) continue;
                for (let ri = 0; ri < hiddenRanges[p.accession].length; ri++) {
                    if (pos >= hiddenRanges[p.accession][ri][0] && pos <= hiddenRanges[p.accession][ri][1]) {
                        hiddenRanges[p.accession].splice(ri, 1);
                        if (hiddenRanges[p.accession].length === 0) delete hiddenRanges[p.accession];
                        break;
                    }
                }
            }
        } else {
            for (const p of targets) delete hiddenRanges[p.accession];
        }
        if (typeof viewer !== 'undefined' && viewer) { viewer._heatCache = null; viewer.markDirty(); viewer.render(); }
        return { success: true, message: '已展开隐藏区域', data: { hiddenRanges: { ...hiddenRanges } } };
    }
});

/**
 * 构建 OpenAI Function Calling 兼容的工具定义列表
 */
function buildToolSchemas() {
    // M-4：OpenAI strict 模式要求 parameters 必须含 additionalProperties:false
    // 且所有属性都进 required 数组，否则返回 400 Invalid schema。
    return Object.values(TOOL_REGISTRY).map(t => {
        const src = t.parameters || { type: 'object', properties: {}, required: [] };
        const props = src.properties || {};
        const required = Object.keys(props); // strict 模式：所有属性必填
        const parameters = {
            type: 'object',
            properties: props,
            required: required,
            additionalProperties: false,
        };
        return {
            type: 'function',
            function: { name: t.name, description: t.description, parameters, strict: true }
        };
    });
}
