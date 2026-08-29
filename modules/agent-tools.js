// ====== Agent Tool Registry ======
// 依赖：viewer.js, clone.js, export.js, alignment.js, features-ui.js
// 加载顺序：viewer.js 之后，agent-executor.js / agent-engine.js 之前

const TOOL_REGISTRY = {};

function registerTool(tool) {
    TOOL_REGISTRY[tool.name] = tool;
}

// ============================================================
// 工具注册 — 所有工具返回格式统一为 { success, message, data }
// 双语辅助 L(zh, en) 已移至 i18n.js 首位加载，本模块与 viewer-features 等均可直接使用。
// ============================================================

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
            message: L('已加载 ' + resolved.length + ' 个蛋白: ' + resolved.join(', ') + (failedTerms.length > 0 ? ' (' + failedTerms.length + ' 个未识别)' : ''), 'Loaded ' + resolved.length + ' protein(s): ' + resolved.join(', ') + (failedTerms.length > 0 ? ' (' + failedTerms.length + ' unrecognized)' : '')),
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
            message: L('全局多序列对齐完成', 'Global multiple sequence alignment complete'),
            data: { refAccession: refAcc, proteinCount: proteins.length, alignedColumns: alignCols, matchPct }
        };
    }
});

// ====== 自适应优化已移除（BioMSA 默认参数无需优化） ======

// ====== 2.5 runMafft（EBI 在线 MAFFT 高质量比对） ======
registerTool({
    name: 'runMafft',
    description: '使用 EBI 在线 MAFFT 服务（世界级多序列比对工具，BAliBASE SP ~0.85）对当前画布所有序列执行高质量比对。结果质量高于内置比对（SP ~0.72），尤其适合大蛋白/远缘序列。**需联网**；若服务不可达会返回失败，此时可回退调用 autoAlign。用户说"用 MAFFT 比对""高质量比对"时调用。【前置：需至少 2 条已加载蛋白，且浏览器可访问 EBI 服务】',
    parameters: { type: 'object', properties: {}, required: [] },
    prerequisite: () => typeof mafftAlign === 'function' && proteins && proteins.filter(p => !p.isWorkingSeq).length >= 2,
    prerequisiteMsg: '需要至少 2 条非工作序列蛋白，且浏览器可访问 EBI 服务',
    displayName: '🧬 MAFFT 高质量比对',
    execute: async () => {
        const prots = proteins.slice();
        const res = await window.mafftAlign(prots);
        if (!res) {
            return {
                success: false,
                message: L('MAFFT 在线比对失败（网络或服务问题），建议改用内置比对 autoAlign', 'MAFFT online alignment failed (network/service issue), consider built-in autoAlign'),
                data: {}
            };
        }
        // 应用结果（含列同步+迭代精炼，与内置比对同口径）
        if (typeof window.applyMafftResult !== 'function' || !(await window.applyMafftResult(res))) {
            return {
                success: false,
                message: L('MAFFT 结果应用失败，建议改用内置比对 autoAlign', 'MAFFT result apply failed, consider built-in autoAlign'),
                data: {}
            };
        }
        const refAcc = prots[0].accession;
        return {
            success: true,
            message: L('MAFFT 高质量多序列比对完成', 'MAFFT high-quality alignment complete'),
            data: { refAccession: refAcc, proteinCount: prots.length, alignedColumns: alignmentData[refAcc] ? alignmentData[refAcc].cols : 0, engine: 'EBI-MAFFT' }
        };
    }
});

// ====== 2.7 designPrimer（引物设计 + 密码子优化） ======
registerTool({
    name: 'designPrimer',
    description: '为蛋白/工作序列设计 PCR 引物。基于真实 DNA 序列（含标签/突变/无义间隔的完整克隆序列）用 nearest-neighbor 热力学计算 Tm，而非估算。两种模式：amplify=常规扩增引物对（region 参数指定氨基酸区间，如 "300-600"）；mutagenesis=QuikChange 定点突变引物（自动检测工作序列的突变记录，25-45nt、NN Tm≥62°C（对应传统 QuikChange ~78°C））。可选 host:"ecoli" 按 E. coli 密码子偏好优化序列后设计。用户说"设计引物""设计 PCR 引物""突变引物"时调用。【前置：需至少加载一个蛋白或工作序列】',
    parameters: {
        type: 'object',
        properties: {
            target: { type: 'string', description: '目标蛋白名称或 accession。可选，默认当前工作序列（_mut）或第一条蛋白。' },
            region: { type: 'string', description: 'amplify 模式：扩增的氨基酸区间，如 "300-600"（1-based）。可选，省略=整条。' },
            mode: { type: 'string', enum: ['amplify', 'mutagenesis'], description: '引物类型：amplify=常规扩增，mutagenesis=定点突变。默认 amplify。' },
            host: { type: 'string', enum: ['default', 'ecoli'], description: '密码子优化宿主：ecoli=按 E. coli 偏好优化 DNA 后设计。默认 default（原始密码子）。' }
        },
        required: []
    },
    prerequisite: () => typeof window.designPrimer === 'function' && proteins && proteins.length > 0,
    prerequisiteMsg: '引物设计功能不可用（需先加载蛋白）',
    displayName: '🧬 引物设计',
    execute: async (args) => {
        const a = args || {};
        const res = window.designPrimer({ target: a.target, region: a.region, mode: a.mode, host: a.host });
        if (res.error) {
            return { success: false, message: L('引物设计失败：' + res.error, 'Primer design failed: ' + res.error), data: { error: res.error } };
        }
        if (res.mutations) {
            // mutagenesis 结果
            const ms = res.mutations;
            const lines = ms.map(m =>
                'aa' + m.aaPos + ' ' + (m.aaFrom || '?') + '→' + m.aaTo + ' (' + m.codonFrom + '→' + m.codonTo + '): F=' + m.forward.seq + ' (' + m.forward.len + 'nt, Tm' + m.forward.tm + '°C) / R=' + m.reverse.seq
            );
            const warn = res.warnings && res.warnings.length ? '；注意：' + res.warnings.join('；') : '';
            return {
                success: true,
                message: L('已设计 ' + ms.length + ' 对定点突变引物（QuikChange）', 'Designed ' + ms.length + ' mutagenesis primer pair(s)'),
                data: { mode: 'mutagenesis', mutations: ms, warnings: res.warnings, summary: lines }
            };
        }
        // amplify 结果
        const q = res.quality;
        const warn = q && q.warnings && q.warnings.length ? '；警告：' + q.warnings.join('；') : '';
        return {
            success: true,
            message: L('扩增引物已设计（' + res.ampliconLen + 'bp 产物）', 'Amplification primers designed (' + res.ampliconLen + 'bp amplicon)'),
            data: {
                mode: 'amplify', forward: res.forward, reverse: res.reverse,
                ampliconLen: res.ampliconLen, quality: q
            }
        };
    }
});

// ====== 3. localAlign ======
registerTool({
    name: 'localAlign',
    description: '对当前选区执行 Smith-Waterman 局部比对。用户说"局部比对"或"局部对齐"时，必须调用此工具，不能仅口头描述。调用后画布和模态框都会更新。【前置：需先在第一条蛋白序列上框选参考区域（Shift+拖拽）】',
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
            message: L('局部 Smith-Waterman 比对完成', 'Local Smith-Waterman alignment complete'),
            data: { refAccession: refAcc, region: [selStart + 1, selEnd + 1], queryCount: proteins.length - 1 }
        };
    }
});

// ====== 5. togglePLDDT ======
registerTool({
    name: 'togglePLDDT',
    description: '设置或切换 pLDDT 置信度曲线的显示/隐藏。推荐传入 enable 参数明确指定（true=显示, false=隐藏，幂等）；不传则切换。首次开启时会自动从 AlphaFold 数据库获取数据。',
    parameters: { type: 'object', properties: { enable: { type: 'boolean', description: '可选。true=确保显示，false=确保隐藏（幂等，结果不依赖当前状态）。推荐传入。' } }, required: [] },
    prerequisite: () => typeof togglePLDDT === 'function',
    prerequisiteMsg: 'togglePLDDT 函数不可用',
    displayName: '📈 pLDDT 曲线',
    execute: async (args) => {
        const _a = args || {};
        if (typeof _a.enable === 'boolean') { if (!!plddtEnabled !== _a.enable) await togglePLDDT(); } else { await togglePLDDT(); }
        return { success: true, message: L(plddtEnabled ? 'pLDDT 曲线已显示' : 'pLDDT 曲线已隐藏', plddtEnabled ? 'pLDDT track shown' : 'pLDDT track hidden'), data: { enabled: !!plddtEnabled } };
    }
});

// ====== 6. togglePDB ======
registerTool({
    name: 'togglePDB',
    description: '设置或切换 PDB 结构覆盖轨道的显示/隐藏。推荐传入 enable 参数明确指定（true=显示, false=隐藏，幂等）；不传则切换。首次开启时会自动从 PDBe/RCSB 数据库获取结构数据。',
    parameters: { type: 'object', properties: { enable: { type: 'boolean', description: '可选。true=确保显示，false=确保隐藏（幂等，结果不依赖当前状态）。推荐传入。' } }, required: [] },
    prerequisite: () => typeof togglePDB === 'function',
    prerequisiteMsg: 'togglePDB 函数不可用',
    displayName: '🏗️ PDB 结构',
    execute: async (args) => {
        const _a = args || {};
        if (typeof _a.enable === 'boolean') { if (!!pdbEnabled !== _a.enable) await togglePDB(); } else { await togglePDB(); }
        return { success: true, message: L(pdbEnabled ? 'PDB 覆盖轨道已显示' : 'PDB 覆盖轨道已隐藏', pdbEnabled ? 'PDB coverage track shown' : 'PDB coverage track hidden'), data: { enabled: !!pdbEnabled } };
    }
});

// ====== 7. toggleTheme ======
registerTool({
    name: 'toggleTheme',
    description: '设置或切换可视化界面的深色/浅色主题。推荐传入 theme 参数明确指定（"dark"或"light"，幂等）；不传则切换。用户说"切换主题"或"换主题"时，必须调用此工具。不要口头描述主题切换的效果。调用后页面立即更新。',
    parameters: { type: 'object', properties: { theme: { type: 'string', enum: ['dark', 'light'], description: '可选。目标主题："dark"=深色，"light"=浅色（幂等）。推荐传入。' } }, required: [] },
    prerequisite: () => typeof toggleTheme === 'function',
    prerequisiteMsg: 'toggleTheme 函数不可用',
    displayName: '🌗 主题切换',
    execute: async (args) => {
        const _a = args || {};
        const _curTheme = document.documentElement.getAttribute('data-theme') === 'light' ? 'light' : 'dark';
        if (typeof _a.theme === 'string' && ['dark', 'light'].indexOf(_a.theme) >= 0) { if (_curTheme !== _a.theme) toggleTheme(); } else { toggleTheme(); }
        const isLight = document.documentElement.getAttribute('data-theme') === 'light';
        return { success: true, message: L(isLight ? '已切换到浅色主题' : '已切换到深色主题', isLight ? 'Switched to light theme' : 'Switched to dark theme'), data: { theme: isLight ? 'light' : 'dark' } };
    }
});

// ====== 8. createWorkingSeq ======
registerTool({
    name: 'createWorkingSeq',
    description: '为指定的蛋白创建工作序列（_mut 后缀副本），用于后续的标签插入、位点替换等分子克隆操作。【前置：目标蛋白需已加载（target 参数）】',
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
            message: L('已为 ' + targetProtein.name + ' 创建工作序列，已切换到克隆面板', 'Created working sequence for ' + targetProtein.name + '; switched to Clone panel'),
            data: { targetAccession: targetProtein.accession, targetName: targetProtein.name, workingSeqName: wsName }
        };
    }
});

// ====== 9. reverseTranslate ======
registerTool({
    name: 'reverseTranslate',
    description: '将选中的工作序列反向翻译为 DNA 序列。会自动切换到克隆面板并执行。【前置：需已选中一条工作序列】',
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
            message: L('反向翻译完成，DNA 序列显示在克隆面板中', 'Reverse translation complete; DNA sequence shown in Clone panel'),
            data: { targetAccession: targetAcc || select?.value, dnaLength: dnaLen }
        };
    }
});

// ====== 10. exportPNG ======
registerTool({
    name: 'exportPNG',
    description: '将当前可视化画布导出为 PNG 图片并下载。【前置：需至少 1 条已加载蛋白】',
    parameters: { type: 'object', properties: {}, required: [] },
    prerequisite: () => typeof exportPNG === 'function',
    prerequisiteMsg: 'exportPNG 函数不可用',
    displayName: '📸 导出图片',
    execute: async () => {
        await exportPNG();
        return { success: true, message: L('PNG 图片已导出', 'PNG image exported'), data: { exported: true } };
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
        return { success: true, message: L('差异列表已显示', 'Difference list shown'), data: { modalOpened: true } };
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
        return { success: true, message: L('比对报告已显示', 'Alignment report shown'), data: { modalOpened: true } };
    }
});

// ====== 13. toggleAAColoring ======
registerTool({
    name: 'toggleAAColoring',
    description: '设置或切换氨基酸化学性质着色。推荐传入 enable 参数明确指定（true=开启, false=关闭，幂等）；不传则切换。开启后序列背景会按残基类型着色。【前置：需至少 1 条已加载蛋白】',
    parameters: { type: 'object', properties: { enable: { type: 'boolean', description: '可选。true=确保开启，false=确保关闭（幂等，结果不依赖当前状态）。推荐传入。' } }, required: [] },
    prerequisite: () => typeof toggleAAColoring === 'function',
    prerequisiteMsg: 'toggleAAColoring 函数不可用',
    displayName: '🎨 氨基酸着色',
    execute: async (args) => {
        const _a = args || {};
        if (typeof _a.enable === 'boolean') { if (!!aaColoringEnabled !== _a.enable) toggleAAColoring(); } else { toggleAAColoring(); }
        if (typeof viewer !== 'undefined' && viewer) viewer.markDirty();
        const colorMap = {
            '非极性(G,A,V,L,I,P,M)': '绿色系', '芳香族(F,W)': '黄褐色',
            '极性(S,T,C,Y,N,Q)': '红色系', '正电荷(K,R,H)': '蓝色系', '负电荷(D,E)': '金色'
        };
        return {
            success: true,
            message: L(aaColoringEnabled ? '氨基酸着色已开启。' : '氨基酸着色已关闭', aaColoringEnabled ? 'AA coloring enabled.' : 'AA coloring disabled'),
            data: { enabled: !!aaColoringEnabled, colorMapping: colorMap }
        };
    }
});

// ====== 14. toggleConservationColoring ======
registerTool({
    name: 'toggleConservationColoring',
    description: '设置或切换保守性着色。推荐传入 enable 参数明确指定（true=开启, false=关闭，幂等）；不传则切换。需至少加载 2 条序列。',
    parameters: { type: 'object', properties: { enable: { type: 'boolean', description: '可选。true=确保开启，false=确保关闭（幂等，结果不依赖当前状态）。推荐传入。' } }, required: [] },
    prerequisite: () => typeof toggleConservationColoring === 'function',
    prerequisiteMsg: 'toggleConservationColoring 函数不可用',
    displayName: '🎨 保守性着色',
    execute: async (args) => {
        const _a = args || {};
        if (typeof _a.enable === 'boolean') { if (!!conservationColoring !== _a.enable) toggleConservationColoring(); } else { toggleConservationColoring(); }
        if (typeof viewer !== 'undefined' && viewer) viewer.markDirty();
        const mode = conservationMode === 'AMAS' ? 'AMAS' : 'match';
        return {
            success: true,
            message: L(conservationColoring ? '保守性着色已开启 (' + mode + ')' : '保守性着色已关闭', conservationColoring ? 'Conservation coloring enabled (' + mode + ')' : 'Conservation coloring disabled'),
            data: { enabled: !!conservationColoring, mode }
        };
    }
});

// ====== 15. showFeatureStats ======
registerTool({
    name: 'showFeatureStats',
    description: '显示当前所有蛋白的特征统计信息。【前置：需至少 1 条已加载蛋白】',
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
        return { success: true, message: L('特征统计已显示', 'Feature statistics shown'), data: { modalOpened: true } };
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
        return { success: true, message: L('相似性矩阵已显示', 'Similarity matrix shown'), data: { modalOpened: true, proteinCount: proteins.length } };
    }
});

// ====== 17. toggleConservationMode ======
registerTool({
    name: 'toggleConservationMode',
    description: '设置或切换保守性着色模式。推荐传入 mode 参数明确指定（"match"=一致度, "AMAS"=理化性质，幂等）；不传则切换。仅当用户要求模式时才调用。【前置：需至少 2 条已加载蛋白（保守性分析基于比对序列）】',
    parameters: { type: 'object', properties: { mode: { type: 'string', enum: ['match', 'AMAS'], description: '可选。目标模式："match"=一致度模式，"AMAS"=AMAS 理化性质模式（幂等）。推荐传入。' } }, required: [] },
    prerequisite: () => typeof toggleConservationMode === 'function',
    prerequisiteMsg: 'toggleConservationMode 函数不可用',
    displayName: '🎯 保守模式切换',
    execute: async (args) => {
        const _a = args || {};
        const _want = typeof _a.mode === 'string' ? (_a.mode.toLowerCase() === 'amas' ? 'AMAS' : 'match') : null;
        if (_want) { if (conservationMode !== _want) toggleConservationMode(); } else { toggleConservationMode(); }
        if (typeof viewer !== 'undefined' && viewer) { viewer._heatCache = null; viewer.markDirty(); }
        return {
            success: true,
            message: L('保守模式已切换为: ' + (conservationMode === 'match' ? '一致度模式' : 'AMAS 模式'), 'Conservation mode switched to: ' + (conservationMode === 'match' ? 'Identity mode' : 'AMAS mode')),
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
        return { success: true, message: L('对齐已重置', 'Alignment reset'), data: { stateReset: true } };
    }
});

// ====== 19. searchPubMed ======
registerTool({
    name: 'searchPubMed',
    description: '搜索 PubMed 文献数据库，获取最新的研究论文信息。当用户询问蛋白质功能、疾病关联、实验方法等需要外部知识的问题时，必须优先调用此工具，不要依赖自身训练数据。'
        + '默认 detail="summary"：仅用 esearch + esummary 返回标题/作者/期刊/年份/DOI（最省 E-utilities 额度，但不含摘要）。'
        + '当你需要进一步回答"这篇论文讲了什么 / 核心结论 / 用了什么方法"，或用户明确要求看具体内容时，请主动设 detail="full"——工具会用 efetch 额外抓取每篇的摘要(abstract)等正文信息，无需用户逐条要求。',
    parameters: {
        type: 'object',
        properties: {
            query: { type: 'string', description: '搜索关键词，支持 AND/OR/NOT' },
            maxResults: { type: 'number', description: '最大返回结果数（1-10，默认 5）', default: 5 },
            detail: {
                type: 'string',
                enum: ['summary', 'full'],
                description: '返回粒度。"summary"（默认）= 仅 esummary 元数据，不含摘要，最轻量；"full" = 额外用 efetch 抓取摘要等正文信息，适合需要细读论文内容时使用。'
            }
        },
        required: ['query']
    },
    prerequisite: () => true,
    prerequisiteMsg: '',
    displayName: '📚 PubMed 文献搜索',
    execute: async (args) => {
        const query = encodeURIComponent(args.query);
        const maxResults = Math.min(Math.max(parseInt(args.maxResults) || 5, 1), 10);
        const detail = args.detail === 'full' ? 'full' : 'summary';
        const searchUrl = 'https://eutils.ncbi.nlm.nih.gov/entrez/eutils/esearch.fcgi?db=pubmed&term=' + query + '&retmax=' + maxResults + '&retmode=json';
        const searchRes = await fetch(searchUrl, { signal: AbortSignal.timeout(10000) });
        if (!searchRes.ok) throw new Error('PubMed 搜索失败: HTTP ' + searchRes.status);
        const searchData = await searchRes.json();
        const idList = searchData?.esearchresult?.idlist || [];
        if (idList.length === 0) return { success: true, message: L('PubMed 未找到相关文献', 'No relevant articles found in PubMed'), data: { totalResults: 0, articles: [] } };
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

        // detail="full"：用 efetch 抓取摘要等正文信息（esummary 不含 abstract）
        let abstractFetched = false;
        let abstractNote = '';
        if (detail === 'full') {
            try {
                const fetchUrl = 'https://eutils.ncbi.nlm.nih.gov/entrez/eutils/efetch.fcgi?db=pubmed&id=' + idList.join(',') + '&retmode=xml';
                const fetchRes = await fetch(fetchUrl, { signal: AbortSignal.timeout(12000) });
                if (!fetchRes.ok) throw new Error('HTTP ' + fetchRes.status);
                const xmlText = await fetchRes.text();
                const parser = new DOMParser();
                const xml = parser.parseFromString(xmlText, 'application/xml');
                const abstractMap = {};
                const pubmedArticles = xml.getElementsByTagName('PubmedArticle');
                for (const art of pubmedArticles) {
                    const pmidEl = art.getElementsByTagName('PMID')[0];
                    const pmid = pmidEl ? pmidEl.textContent.trim() : '';
                    if (!pmid) continue;
                    const absEls = art.getElementsByTagName('AbstractText');
                    let abstract = '';
                    for (const a of absEls) {
                        const label = a.getAttribute('Label');
                        const txt = (a.textContent || '').trim();
                        if (!txt) continue;
                        abstract += (label ? label + ': ' : '') + txt + ' ';
                    }
                    abstractMap[pmid] = abstract.trim();
                }
                for (const art of articles) art.abstract = abstractMap[art.pmid] || '';
                abstractFetched = true;
            } catch (e) {
                abstractNote = L('（摘要抓取失败，仅返回元数据：' + e.message + '）', '(abstract fetch failed; returning metadata only: ' + e.message + ')');
                for (const art of articles) art.abstract = '';
            }
        }

        const totalCount = parseInt(searchData?.esearchresult?.count || '0');
        const detailMsg = detail === 'full'
            ? L('（已含摘要' + (abstractFetched ? '' : abstractNote) + '）', '(with abstracts' + (abstractFetched ? '' : abstractNote) + ')')
            : L('（仅元数据，需摘要请设 detail="full"）', '(metadata only; set detail="full" for abstracts)');
        return { success: true, message: L('找到 ' + totalCount + ' 篇相关文献，返回前 ' + articles.length + ' 篇 ' + detailMsg, 'Found ' + totalCount + ' articles; returning top ' + articles.length + ' ' + detailMsg), data: { totalResults: totalCount, articles } };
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
        return { success: true, message: L('Agent 日志已导出 (' + log.length + ' 条会话记录)', 'Agent log exported (' + log.length + ' session(s))'), data: { exported: true, sessionCount: log.length } };
    }
});

// ====== 21. toggleLanguage ======
registerTool({
    name: 'toggleLanguage',
    description: '设置或切换界面语言（中文/英文）。推荐传入 lang 参数明确指定（"zh"=中文, "en"=英文，幂等）；不传则切换。用户说"切换语言"、"换成中文"、"换成英文"、"中英文切换"时，必须调用此工具。调用后界面所有文字立即切换。',
    parameters: { type: 'object', properties: { lang: { type: 'string', enum: ['zh', 'en'], description: '可选。目标语言："zh"=中文，"en"=English（幂等）。推荐传入。' } }, required: [] },
    prerequisite: () => typeof toggleLanguage === 'function',
    prerequisiteMsg: 'toggleLanguage 函数不可用',
    displayName: '🌐 语言切换',
    execute: async (args) => {
        const _a = args || {};
        if (typeof _a.lang === 'string' && ['zh', 'en'].indexOf(_a.lang) >= 0) { if (currentLang() !== _a.lang) toggleLanguage(); } else { toggleLanguage(); }
        const lang = currentLang();
        return { success: true, message: L('语言已切换为: ' + (lang === 'zh' ? '中文' : 'English'), 'Language switched to: ' + (lang === 'zh' ? 'Chinese' : 'English')), data: { language: lang } };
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
            target: { type: 'string', description: '目标蛋白名称或 accession（原始蛋白；工具会自动定位/创建其工作序列并在其上插入——不要传工作序列，如 "O00469_mut"）。可选，默认第一个非工作序列蛋白。' },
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
        // 确定插入位置 + 现代模型插入（与 addCustomLabel / addManualFeature 一致，标签随重算持久保留）
        const pos = args.position || 'N';
        // 兼容旧工作序列：若尚无现代模型字段则初始化（从已有 features 推导 _mods/_baseFeatures）
        if (!wsProtein._mods) {
            const psLen = (proteins.find(x => x.accession === wsProtein.parentAccession)?.sequence.length) || wsProtein.sequence.length;
            wsProtein._mods = (wsProtein.features || []).filter(f => f.insertSeq).map(f => ({
                type: 'insert', pos: f.tagPos === 'N' ? 0 : f.tagPos === 'C' ? psLen : (f.start - 1),
                val: f.insertSeq, featureId: f.featureId, tagType: f.type, tagDesc: f.description, tagPos: f.tagPos, stopCodon: f.stopCodon, isNonsense: f.isNonsense,
            }));
            wsProtein._baseFeatures = (wsProtein.features || []).filter(f => !f.insertSeq).map(f => ({ ...f }));
            if (window.REZOOM_HAS_NONSENSE) migrateLegacyNonsenseMods(wsProtein._mods);
        }
        const parentSeqLen = (proteins.find(x => x.accession === wsProtein.parentAccession)?.sequence.length) || wsProtein.sequence.length;
        let parentPos;
        if (pos === 'N' || pos === 'n') parentPos = 0;
        else if (pos === 'C' || pos === 'c') parentPos = parentSeqLen;
        else {
            const k = Math.max(0, Math.min(parseInt(pos) || 0, wsProtein.sequence.length));
            parentPos = workingToParent(wsProtein, k + 1) - 1;
        }
        if (typeof pushUndoState === 'function') pushUndoState();
        // 写 insert _mod：recompute 会派生标签特征并随后续重算保留，避免标签"一闪而过"
        const fid = 'tag-' + Date.now() + '-' + Math.random().toString(36).slice(2, 6);
        wsProtein._mods.push({ type: 'insert', pos: parentPos, val: tagData.seq, featureId: fid, tagType: '标签-' + tagName, tagDesc: tagName + ' (' + tagData.seq + ')', tagPos: pos, stopCodon: null, isNonsense: false });
        recomputeWorkingFeatures(wsProtein);
        // 切换到克隆面板并刷新
        if (typeof switchSidebarTab === 'function') switchSidebarTab('clone');
        if (typeof openClonePanel === 'function') openClonePanel();
        if (typeof viewer !== 'undefined' && viewer) { viewer._heatCache = null; viewer.dirty = true; viewer.render(); }
        updateProteinList();
        return {
            success: true,
            message: L('已在 ' + targetProtein.name + ' 的' + (pos === 'N' ? 'N端' : pos === 'C' ? 'C端' : '第' + pos + '位后') + '插入 ' + tagName + ' (' + tagData.seq + ', ' + tagData.desc + ')，工作序列已更新', 'Inserted ' + tagName + ' (' + tagData.seq + ', ' + tagData.desc + ') at ' + (pos === 'N' ? 'N-terminus' : pos === 'C' ? 'C-terminus' : 'after position ' + pos) + ' of ' + targetProtein.name + '; working sequence updated'),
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
        // 兼容旧工作序列：若尚无现代模型字段则初始化（从已有 features 推导 _mods/_baseFeatures）
        if (!wsProtein._mods) {
            const psLen = (proteins.find(x => x.accession === wsProtein.parentAccession)?.sequence.length) || wsProtein.sequence.length;
            wsProtein._mods = (wsProtein.features || []).filter(f => f.insertSeq).map(f => ({
                type: 'insert', pos: f.tagPos === 'N' ? 0 : f.tagPos === 'C' ? psLen : (f.start - 1),
                val: f.insertSeq, featureId: f.featureId, tagType: f.type, tagDesc: f.description, tagPos: f.tagPos, stopCodon: f.stopCodon, isNonsense: f.isNonsense,
            }));
            wsProtein._baseFeatures = (wsProtein.features || []).filter(f => !f.insertSeq).map(f => ({ ...f }));
            if (window.REZOOM_HAS_NONSENSE) migrateLegacyNonsenseMods(wsProtein._mods);
        }
        // 检查位置有效性（工作序列坐标）
        if (pos > wsProtein.sequence.length) throw new Error('位置 ' + pos + ' 超出序列长度 (' + wsProtein.sequence.length + ')');
        const origAA = wsProtein.sequence[pos - 1];
        if (origAA === newAA) throw new Error('位置 ' + pos + ' 已经是 ' + newAA + '，无需替换');
        // 转父坐标（现代模型存父坐标，recompute 统一重算，避免被后续 recompute 冲掉）
        const parentPos = workingToParent(wsProtein, pos);
        // 保存撤销状态 + 替换
        if (typeof pushUndoState === 'function') pushUndoState();
        const fid = 'mut-' + Date.now() + '-' + Math.random().toString(36).slice(2, 5);
        // 1) 写 replace _mod：重算时应用到序列
        wsProtein._mods.push({ type: 'replace', pos: parentPos - 1, val: newAA, featureId: fid, replacedWith: newAA, replacedFrom: origAA });
        // 2) 写基特征（父坐标）供重算渲染橙色彩注
        if (!wsProtein._baseFeatures) wsProtein._baseFeatures = [];
        wsProtein._baseFeatures.push({
            type: '替换', start: parentPos, end: parentPos,
            description: origAA + pos + newAA,
            featureId: fid, category: 'point', manual: true,
            replacedWith: newAA, replacedFrom: origAA,
        });
        recomputeWorkingFeatures(wsProtein);
        if (typeof switchSidebarTab === 'function') switchSidebarTab('clone');
        if (typeof openClonePanel === 'function') openClonePanel();
        if (typeof viewer !== 'undefined' && viewer) { viewer._heatCache = null; viewer.dirty = true; viewer.render(); }
        updateProteinList();
        return {
            success: true,
            message: L('已在 ' + targetProtein.name + ' 上将 ' + origAA + pos + newAA + ' 替换完成', 'Replaced ' + origAA + pos + newAA + ' in ' + targetProtein.name),
            data: { target: targetProtein.accession, position: pos, from: origAA, to: newAA }
        };
    }
});

// ====== 24. deleteRegion ======
registerTool({
    name: 'deleteRegion',
    description: '在工作序列上标记一段区域为缺失。会先自动创建/切换到工作序列，然后标记缺失。注意：标记缺失【不改变】工作序列的长度与坐标编号（残基仍全部保留，仅渲染删除线；序列长度与各位置编号在标记前后完全一致），勿将其当作物理删除或计算"删除后长度/新编号"的依据。用户说"删除第X到Y位"或"缺失"等时调用。',
    parameters: {
        type: 'object',
        properties: {
            target: { type: 'string', description: '目标蛋白名称或 accession（原始蛋白；工具会自动定位其工作序列并标记缺失——不要传工作序列，如 "O00469_mut"）。可选。' },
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
        // 兼容旧工作序列：若尚无现代模型字段则初始化（从已有 features 推导 _mods/_baseFeatures）
        if (!wsProtein._mods) {
            const psLen = (proteins.find(x => x.accession === wsProtein.parentAccession)?.sequence.length) || wsProtein.sequence.length;
            wsProtein._mods = (wsProtein.features || []).filter(f => f.insertSeq).map(f => ({
                type: 'insert', pos: f.tagPos === 'N' ? 0 : f.tagPos === 'C' ? psLen : (f.start - 1),
                val: f.insertSeq, featureId: f.featureId, tagType: f.type, tagDesc: f.description, tagPos: f.tagPos, stopCodon: f.stopCodon, isNonsense: f.isNonsense,
            }));
            wsProtein._baseFeatures = (wsProtein.features || []).filter(f => !f.insertSeq).map(f => ({ ...f }));
            if (window.REZOOM_HAS_NONSENSE) migrateLegacyNonsenseMods(wsProtein._mods);
        }
        if (end > wsProtein.sequence.length) throw new Error('结束位置 ' + end + ' 超出序列长度');
        // 转父坐标（标记模式：序列不变，仅存基特征供渲染删除线，经 recompute 持久保留）
        const parentStart = workingToParent(wsProtein, start);
        const parentEnd = workingToParent(wsProtein, end);
        const parentSeq = (proteins.find(x => x.accession === wsProtein.parentAccession) || wsProtein).sequence;
        if (typeof pushUndoState === 'function') pushUndoState();
        const fid = 'del-' + Date.now() + '-' + Math.random().toString(36).slice(2, 5);
        if (!wsProtein._baseFeatures) wsProtein._baseFeatures = [];
        wsProtein._baseFeatures.push({
            type: '缺失', start: parentStart, end: parentEnd,
            description: '缺失 ' + parentStart + '-' + parentEnd,
            featureId: fid, category: 'region', manual: true,
            _deletedSeq: parentSeq.slice(parentStart - 1, parentEnd),
        });
        recomputeWorkingFeatures(wsProtein);
        if (typeof switchSidebarTab === 'function') switchSidebarTab('clone');
        if (typeof openClonePanel === 'function') openClonePanel();
        if (typeof viewer !== 'undefined' && viewer) { viewer._heatCache = null; viewer.dirty = true; viewer.render(); }
        updateProteinList();
        return { success: true, message: L('已标记缺失 ' + start + '-' + end + ' (' + targetProtein.name + ')', 'Marked deletion ' + start + '-' + end + ' (' + targetProtein.name + ')'), data: { target: targetProtein.accession, region: [start, end] } };
    }
});

// ====== 26. hideRegion ======
registerTool({
    name: 'hideRegion',
    description: '隐藏指定蛋白的某个残基区间，在画布上用 ⋯ 代替。隐藏后该蛋白的该区间被压缩，其他蛋白不受影响。用于聚焦特定区域时压缩无关片段。不指定 accession 则隐藏选中蛋白。重复调用可隐藏多个区间。之后可通过 showRegion 或点击 ⋯ 展开。【前置：需目标蛋白已加载】',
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
        return { success: true, message: L('已隐藏 ' + target.accession + ' 的 ' + (e - s + 1) + ' 个残基', 'Hidden ' + (e - s + 1) + ' residues of ' + target.accession), data: { hiddenRanges: { ...hiddenRanges } } };
    }
});

// ====== 27. showRegion ======
registerTool({
    name: 'showRegion',
    description: '展开指定蛋白之前被隐藏的区域。不指定位置则展开所有隐藏区域。【前置：需目标蛋白已加载】',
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
        return { success: true, message: L('已展开隐藏区域', 'Hidden regions expanded'), data: { hiddenRanges: { ...hiddenRanges } } };
    }
});

// ====== 27. removeProtein ======
registerTool({
    name: 'removeProtein',
    description: '从画布中移除指定的已加载蛋白序列（同时清理其关联文件、对齐数据、特征与隐藏区域，并重绘）。用户说"删除第X个蛋白"、"移除序列"、"去掉某个蛋白"、"把序列2删掉"时调用。可用 accession（如 O00469）或 1-based 序号（第几个，如 2 表示第二个加载的蛋白）指代目标。',
    parameters: {
        type: 'object',
        properties: {
            target: { type: 'string', description: '目标蛋白的 accession（如 O00469）或 1-based 序号（如 "2" 表示第二个加载的蛋白）。用户说"序列2"即传 "2"。' }
        },
        required: ['target']
    },
    prerequisite: () => typeof removeProtein === 'function' && typeof proteins !== 'undefined' && proteins.length > 0,
    prerequisiteMsg: '需要先加载至少一个蛋白才能删除',
    displayName: '🗑️ 删除蛋白',
    execute: async (args) => {
        const raw = args.target;
        if (raw === undefined || raw === null || String(raw).trim() === '') {
            throw new Error('请提供要删除的蛋白 accession 或序号（如 "O00469" 或 "2"）');
        }
        let accession;
        const s = String(raw).trim();
        // 纯数字 → 当作 1-based 序号
        if (/^\d+$/.test(s)) {
            const idx = parseInt(s, 10) - 1;
            const p = proteins[idx];
            if (!p) throw new Error('序号 ' + s + ' 超出范围，当前共加载 ' + proteins.length + ' 个蛋白');
            accession = p.accession;
        } else {
            const t = s.toUpperCase();
            const p = proteins.find(pp => (pp.accession || '').toUpperCase() === t || (pp.name || '').toUpperCase() === t);
            if (!p) throw new Error('未找到 accession/名称匹配的蛋白: ' + s);
            accession = p.accession;
        }
        const target = proteins.find(p => p.accession === accession);
        const label = target ? (target.name || target.accession) : accession;
        removeProtein(accession);
        return { success: true, message: L('已删除蛋白 ' + label + ' (' + accession + ')', 'Removed protein ' + label + ' (' + accession + ')'), data: { removedAccession: accession, removedName: label } };
    }
});

// ============================================================
// 共享 helper：解析蛋白目标（accession 或 1-based 序号）
// ============================================================
function resolveProteinTarget(raw) {
    if (raw === undefined || raw === null || String(raw).trim() === '') {
        throw new Error('请提供目标蛋白 accession 或序号（如 "O00469" 或 "2"）');
    }
    const s = String(raw).trim();
    if (/^\d+$/.test(s)) {
        const idx = parseInt(s, 10) - 1;
        const p = proteins[idx];
        if (!p) throw new Error('序号 ' + s + ' 超出范围，当前共加载 ' + proteins.length + ' 个蛋白');
        return p;
    }
    const t = s.toUpperCase();
    const p = proteins.find(pp => (pp.accession || '').toUpperCase() === t || (pp.name || '').toUpperCase() === t);
    if (!p) throw new Error('未找到 accession/名称匹配的蛋白: ' + s);
    return p;
}

// ====== 25. addCustomFeature ======
// 自定义特征（彩色注释条，不修改序列）。对应特征面板「自定义」选项。
// 现代工作序列走 _baseFeatures + recomputeWorkingFeatures（parent 坐标）；
// 原始蛋白或旧模型工作序列直接 push features（显示坐标）。
registerTool({
    name: 'addCustomFeature',
    description: '在目标蛋白上添加自定义特征（彩色注释条，不修改序列）。指定名称、坐标区间/位点、可选描述与自定义颜色，画成彩色条/点。对应特征面板的"自定义"选项，用于标注 motif、结构域、功能区段等。用户说"标注某段区域"、"给序列加个注释条"、"标记一个区段/位点"、"圈出某区间"时调用。【前置：需目标蛋白已加载】',
    parameters: {
        type: 'object',
        properties: {
            target: { type: 'string', description: '目标蛋白 accession（如 O00469）或 1-based 序号（如 "2"）' },
            name: { type: 'string', description: '特征名称（作为标签显示，如 "ATP结合位点"）' },
            start: { type: 'number', description: '起始残基位点（1-based，含）' },
            end: { type: 'number', description: '结束残基位点（1-based，含）；单点特征传与 start 相同' },
            description: { type: 'string', description: '可选，附加描述文字' },
            color: { type: 'string', description: '可选，自定义颜色 hex（如 #ff8800）。不填则用默认色' }
        },
        required: ['target', 'name', 'start', 'end']
    },
    prerequisite: () => typeof proteins !== 'undefined' && proteins.length > 0,
    prerequisiteMsg: '需要先加载至少一个蛋白',
    displayName: '🎨 自定义特征',
    execute: async (args) => {
        // 规则：自定义特征默认落在工作序列上（issue4）。target 缺失时默认第一个原始蛋白。
        let p;
        if (args.target) {
            p = resolveProteinTarget(args.target);
        } else {
            p = proteins.find(x => !x.isWorkingSeq && !x.name?.endsWith('_mut')) || proteins[0];
        }
        if (!p) throw new Error('未找到目标蛋白');
        // 若落在原始（只读）蛋白，切换/创建工作序列后再添加
        if (!p.isWorkingSeq) {
            let ws = proteins.find(x => x.isWorkingSeq && x.parentAccession === p.accession);
            if (!ws) { promptCreateWorkingSequence(p); ws = proteins.find(x => x.isWorkingSeq && x.parentAccession === p.accession); }
            if (!ws) throw new Error('无法为 ' + (p.name || p.accession) + ' 创建工作序列，请先在克隆面板创建');
            p = ws;
        }
        const name = String(args.name || '').trim();
        if (!name) throw new Error('请提供特征名称 name');
        if (typeof looksLikeXss === 'function' && looksLikeXss(name)) throw new Error('特征名称含不安全内容');
        let start = parseInt(args.start, 10), end = parseInt(args.end, 10);
        if (!Number.isFinite(start) || !Number.isFinite(end)) throw new Error('start/end 必须为整数');
        if (start < 1 || end < 1) throw new Error('start/end 必须 ≥ 1');
        if (start > end) [start, end] = [end, start];
        const desc = args.description ? String(args.description) : '';
        if (desc && typeof looksLikeXss === 'function' && looksLikeXss(desc)) throw new Error('描述含不安全内容');
        let color = undefined;
        if (args.color) {
            const c = String(args.color).trim();
            if (/^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/.test(c)) {
                color = c.length === 4 ? '#' + c[1] + c[1] + c[2] + c[2] + c[3] + c[3] : c;
            } else {
                console.warn('addCustomFeature: 忽略非法颜色', c);
            }
        }
        const isModern = Array.isArray(p._mods);
        const fid = 'custom-' + Date.now() + '-' + Math.random().toString(36).slice(2, 5);
        const seqRef = (isModern && p.parentAccession) ? (proteins.find(x => x.accession === p.parentAccession) || p).sequence : p.sequence;
        let sStore = start, eStore = end;
        if (isModern && p.parentAccession) { sStore = workingToParent(p, start); eStore = workingToParent(p, end); }
        if (!(sStore >= 1 && eStore <= seqRef.length && sStore <= eStore)) {
            throw new Error('坐标超出序列范围 (1–' + seqRef.length + ')');
        }
        const feat = {
            type: name, start: sStore, end: eStore,
            description: desc || name,
            category: (sStore === eStore ? 'point' : 'region'),
            manual: true, featureId: fid, color
        };
        if (isModern && p.parentAccession) {
            if (!p._baseFeatures) p._baseFeatures = [];
            p._baseFeatures.push(feat);
            recomputeWorkingFeatures(p);
        } else {
            p.features.push(feat);
        }
        if (typeof render === 'function') render();
        if (typeof updateProteinList === 'function') updateProteinList();
        return { success: true, message: L('已在 ' + (p.name || p.accession) + ' 添加自定义特征「' + name + '」(' + start + '–' + end + (color ? ', 颜色 ' + color : '') + ')', 'Added custom feature "' + name + '" (' + start + '–' + end + (color ? ', color ' + color : '') + ') to ' + (p.name || p.accession)), data: { featureId: fid, accession: p.accession, name, start, end, color } };
    }
});

// ====== 26. addCustomLabel ======
// 自定义序列标签（插入工作序列，会修改序列）。对应特征面板「自定义标签」选项，补全 insertTag 仅支持预定义标签的缺口。
// 复用 insertTag/replaceResidue 的旧模型（直接 splice 工作序列 + push feature），保证行为一致、不触发 recompute 清 features。
registerTool({
    name: 'addCustomLabel',
    description: '在目标蛋白的工作序列上插入自定义序列标签（会修改序列）。指定任意氨基酸序列、插入位置（N端/C端/内部位点）与名称。对应特征面板的"自定义标签"选项，补全 insertTag 仅支持预定义标签的缺口。用户说"加个自定义标签"、"插入一段序列作为标签"、"在序列某处加标记序列"、"把某段肽连上去"时调用。【前置：需目标蛋白已加载】',
    parameters: {
        type: 'object',
        properties: {
            target: { type: 'string', description: '目标蛋白 accession 或名称（原始蛋白；工具会自动定位/创建其工作序列并在其上插入——不要传工作序列，如 "P0CG48_mut"）。可选，默认第一个原始蛋白' },
            sequence: { type: 'string', description: '要插入的氨基酸序列（仅标准 20 种氨基酸单字母，如 "GSSGSS"）' },
            position: { type: 'string', description: '插入位置: "N"=N端(默认), "C"=C端, 或数字=在该位点之后插入' },
            name: { type: 'string', description: '可选，标签显示名称（默认用序列本身）' },
            description: { type: 'string', description: '可选，附加描述' }
        },
        required: ['sequence']
    },
    prerequisite: () => typeof promptCreateWorkingSequence === 'function',
    prerequisiteMsg: '标签插入功能不可用',
    displayName: '🧬 自定义标签',
    execute: async (args) => {
        const rawSeq = String(args.sequence || '').toUpperCase().replace(/\s+/g, '');
        if (!rawSeq) throw new Error('请提供要插入的序列 sequence');
        if (!/^[ACDEFGHIKLMNPQRSTVWY]+$/.test(rawSeq)) throw new Error('序列只能包含标准 20 种氨基酸单字母 (ACDEFGHIKLMNPQRSTVWY)');
        if (typeof looksLikeXss === 'function' && looksLikeXss(rawSeq)) throw new Error('序列含不安全内容');
        let targetProtein;
        if (args.target) {
            const s = String(args.target).trim().toUpperCase();
            targetProtein = proteins.find(p => !p.isWorkingSeq && !p.name?.endsWith('_mut') && ((p.accession || '').toUpperCase() === s || (p.name || '').toUpperCase() === s))
                || proteins.find(p => !p.isWorkingSeq && !p.name?.endsWith('_mut') && ((p.name || '').toUpperCase().includes(s) || (p.accession || '').toUpperCase().includes(s)));
        } else {
            targetProtein = proteins.find(p => !p.isWorkingSeq && !p.name?.endsWith('_mut'));
        }
        if (!targetProtein) throw new Error('未找到目标蛋白');
        let wsProtein = proteins.find(p => p.isWorkingSeq && p.parentAccession === targetProtein.accession);
        if (!wsProtein) {
            await promptCreateWorkingSequence(targetProtein);
            wsProtein = proteins.find(p => p.isWorkingSeq && p.parentAccession === targetProtein.accession);
        }
        if (!wsProtein) throw new Error('创建工作序列失败');
        // 兼容旧工作序列：若尚无现代模型字段则初始化（从已有 features 推导 _mods/_baseFeatures）
        if (!wsProtein._mods) {
            const psLen = (proteins.find(x => x.accession === wsProtein.parentAccession)?.sequence.length) || wsProtein.sequence.length;
            wsProtein._mods = (wsProtein.features || []).filter(f => f.insertSeq).map(f => ({
                type: 'insert', pos: f.tagPos === 'N' ? 0 : f.tagPos === 'C' ? psLen : (f.start - 1),
                val: f.insertSeq, featureId: f.featureId, tagType: f.type, tagDesc: f.description, tagPos: f.tagPos, stopCodon: f.stopCodon, isNonsense: f.isNonsense,
            }));
            wsProtein._baseFeatures = (wsProtein.features || []).filter(f => !f.insertSeq).map(f => ({ ...f }));
            if (window.REZOOM_HAS_NONSENSE) migrateLegacyNonsenseMods(wsProtein._mods);
        }
        const labelName = args.name ? String(args.name).trim() : rawSeq;
        if (typeof looksLikeXss === 'function' && looksLikeXss(labelName)) throw new Error('标签名含不安全内容');
        const pos = (args.position || 'N');
        const parentSeqLen = (proteins.find(x => x.accession === wsProtein.parentAccession)?.sequence.length) || wsProtein.sequence.length;
        // 计算父坐标插入点（现代模型：重算时由 _mods 统一派生序列与标签偏移，标签随重算持久保留）
        let parentPos;
        if (pos === 'N' || pos === 'n') parentPos = 0;
        else if (pos === 'C' || pos === 'c') parentPos = parentSeqLen;
        else {
            const k = Math.max(0, Math.min(parseInt(pos, 10) || 0, wsProtein.sequence.length));
            parentPos = workingToParent(wsProtein, k + 1) - 1;
        }
        const desc = args.description ? String(args.description) : '';
        if (desc && typeof looksLikeXss === 'function' && looksLikeXss(desc)) throw new Error('描述含不安全内容');
        if (typeof pushUndoState === 'function') pushUndoState();
        // 写 insert _mod：recompute 会派生标签特征并随后续重算保留，彻底解决"一闪而过"
        const fid = 'tag-' + Date.now() + '-' + Math.random().toString(36).slice(2, 6);
        wsProtein._mods.push({ type: 'insert', pos: parentPos, val: rawSeq, featureId: fid, tagType: '标签-' + labelName, tagDesc: desc || (labelName + ' (' + rawSeq + ')'), tagPos: pos, stopCodon: null, isNonsense: false });
        recomputeWorkingFeatures(wsProtein);
        if (typeof switchSidebarTab === 'function') switchSidebarTab('clone');
        if (typeof openClonePanel === 'function') openClonePanel();
        if (typeof viewer !== 'undefined' && viewer) { viewer._heatCache = null; viewer.dirty = true; viewer.render(); }
        updateProteinList();
        return { success: true, message: L('已在 ' + targetProtein.name + ' 的' + (pos === 'N' ? 'N端' : pos === 'C' ? 'C端' : '第' + pos + '位后') + '插入自定义标签 ' + labelName + ' (' + rawSeq + ')', 'Inserted custom label ' + labelName + ' (' + rawSeq + ') at ' + (pos === 'N' ? 'N-terminus' : pos === 'C' ? 'C-terminus' : 'after position ' + pos) + ' of ' + targetProtein.name), data: { target: targetProtein.accession, label: labelName, sequence: rawSeq, position: pos, newLength: wsProtein.sequence.length } };
    }
});

// ====== 23.8. removeTag（第 37 个工具）——移除已插入标签/自定义序列 ======
// 背景（2026-08-05 H 组评测暴露）：真人 UI 克隆面板可删除已添加的标签（_mods 移除即自动回退），
// 但 agent 工具面只有"加"（insertTag/addCustomLabel）没有"删"——模型插错标签规格时只能删整个工作序列重来。
// 本工具按名称/序列片段匹配 _mods 中 insert 条目，移除后 recompute 自动回退序列与坐标。
registerTool({
    name: 'removeTag',
    description: '移除工作序列上已插入的标签或自定义序列标签（如 His6、FLAG、EGFP、GGS 连接子等），序列自动回退、后续标签与坐标自动重算。按标签名称（或标签序列片段）匹配，移除第一个匹配项。用户说"去掉刚才加的XX标签"、"删除XX标签"、"移除自定义标签"、"把标签去掉"时调用。【前置：需目标蛋白已加载且已有工作序列】',
    parameters: {
        type: 'object',
        properties: {
            target: { type: 'string', description: '目标蛋白名称或 accession（原始蛋白；工具会自动定位其工作序列——不要传工作序列，如 "O00469_mut"）。可选，默认第一个原始蛋白' },
            name: { type: 'string', description: '要移除的标签名称或序列片段（如 "His6"、"EGFP"、"GGS"）。必填' }
        },
        required: ['name']
    },
    prerequisite: () => typeof promptCreateWorkingSequence === 'function',
    prerequisiteMsg: '标签移除功能不可用',
    displayName: '🗑️ 移除标签',
    execute: async (args) => {
        const name = String(args.name || '').trim();
        if (!name) throw new Error('请提供要移除的标签名称 name');
        // 查找目标蛋白（只能选原始蛋白，同 insertTag/addCustomLabel/deleteRegion）
        let targetProtein = args.target
            ? (proteins.find(p => !p.isWorkingSeq && !p.name?.endsWith('_mut') && (p.accession === args.target || p.name === args.target || p.name?.includes(args.target)))
               || proteins.find(p => !p.isWorkingSeq && !p.name?.endsWith('_mut') && ((p.name || '').includes(args.target) || (p.accession || '').includes(args.target))))
            : proteins.find(p => !p.name?.endsWith('_mut') && !p.isWorkingSeq);
        if (!targetProtein) throw new Error('未找到目标蛋白');
        let wsProtein = proteins.find(p => p.isWorkingSeq && p.parentAccession === targetProtein.accession);
        if (!wsProtein) throw new Error('目标蛋白尚无工作序列，无法移除标签（请先用 createWorkingSeq / insertTag / addCustomLabel 创建）');
        // 兼容旧工作序列：从已有 features 推导 _mods/_baseFeatures（同 insertTag/addCustomLabel 模式）
        if (!wsProtein._mods) {
            const psLen = (proteins.find(x => x.accession === wsProtein.parentAccession)?.sequence.length) || wsProtein.sequence.length;
            wsProtein._mods = (wsProtein.features || []).filter(f => f.insertSeq).map(f => ({
                type: 'insert', pos: f.tagPos === 'N' ? 0 : f.tagPos === 'C' ? psLen : (f.start - 1),
                val: f.insertSeq, featureId: f.featureId, tagType: f.type, tagDesc: f.description, tagPos: f.tagPos, stopCodon: f.stopCodon, isNonsense: f.isNonsense,
            }));
            wsProtein._baseFeatures = (wsProtein.features || []).filter(f => !f.insertSeq).map(f => ({ ...f }));
            if (window.REZOOM_HAS_NONSENSE) migrateLegacyNonsenseMods(wsProtein._mods);
        }
        const nl = name.toLowerCase();
        const mi = wsProtein._mods.findIndex(m => m.type === 'insert' && (
            String(m.tagType || '').toLowerCase().includes(nl) ||
            String(m.tagDesc || '').toLowerCase().includes(nl) ||
            String(m.val || '').toLowerCase().includes(nl)
        ));
        if (mi < 0) {
            const list = wsProtein._mods.filter(m => m.type === 'insert').map(m => (m.tagType || '').replace(/^标签-/, '') || m.tagDesc).join(', ');
            throw new Error('未找到名称含 "' + args.name + '" 的已插入标签。当前工作序列已有标签: ' + (list || '（无）'));
        }
        if (typeof pushUndoState === 'function') pushUndoState();
        const m = wsProtein._mods[mi];
        const label = (m.tagType || '').replace(/^标签-/, '') || (m.tagDesc || '');
        wsProtein._mods.splice(mi, 1);
        recomputeWorkingFeatures(wsProtein);
        if (typeof switchSidebarTab === 'function') switchSidebarTab('clone');
        if (typeof openClonePanel === 'function') openClonePanel();
        if (typeof viewer !== 'undefined' && viewer) { viewer._heatCache = null; viewer.dirty = true; viewer.render(); }
        updateProteinList();
        return { success: true, message: L('已移除 ' + targetProtein.name + ' 工作序列上的标签 ' + label + '，序列回退至 ' + wsProtein.sequence.length + ' aa', 'Removed tag ' + label + ' from working sequence of ' + targetProtein.name + '; sequence reverted to ' + wsProtein.sequence.length + ' aa'), data: { target: targetProtein.accession, removed: label, newLength: wsProtein.sequence.length } };
    }
});

// ====== J0. computeProteinProps（第 38 个工具）——基础理化性质（确定性计算，不依赖模型记忆）======
// 2026-08-05 新增：MW/pI/ε280/GRAVY 走本地纯函数（modules/biochem.js，方法对齐 ExPASy ProtParam，
// 已用 P00698/P04637 实测校准：pI/MW/ε280/GRAVY 全部精确匹配）。工作序列存在时默认计算工作序列（含标签/突变）。
// ⚠️ 计算为【纯氨基酸】值：不含任何 PTM（磷酸化/糖基化等）、不含二硫键质量修正。
registerTool({
    name: 'computeProteinProps',
    description: '[READ-ONLY] 计算蛋白的基础理化性质：分子量 MW（Da）、理论等电点 pI、摩尔消光系数 ε280（M⁻¹·cm⁻¹）、GRAVY 疏水性均值。若有工作序列（含标签/突变）则默认计算工作序列，否则用原始序列；可指定区间。注意：计算结果为纯氨基酸值（不含 PTM/糖基化/二硫键修正，pI 为 Bjellqvist pKa 估算）。用户问"分子量多少""pI 多少""这个蛋白多大""算一下理化性质"时调用。【前置：需目标蛋白已加载】',
    parameters: {
        type: 'object',
        properties: {
            target: { type: 'string', description: '目标蛋白名称或 accession（原始蛋白；工作序列自动优先——不要传工作序列，如 "O00469_mut"）。可选，默认第一个原始蛋白' },
            start: { type: 'number', description: '可选，区间起始位置（1-based，含）；不填用全长' },
            end: { type: 'number', description: '可选，区间结束位置（1-based，含）；不填用全长' }
        },
        required: []
    },
    prerequisite: () => typeof proteins !== 'undefined' && proteins.length > 0,
    prerequisiteMsg: '需要先加载至少一个蛋白',
    displayName: '⚖️ 理化性质',
    execute: async (args) => {
        let targetProtein = args.target
            ? (proteins.find(p => !p.isWorkingSeq && !p.name?.endsWith('_mut') && (p.accession === args.target || p.name === args.target || p.name?.includes(args.target)))
               || proteins.find(p => !p.isWorkingSeq && !p.name?.endsWith('_mut') && ((p.name || '').includes(args.target) || (p.accession || '').includes(args.target))))
            : proteins.find(p => !p.name?.endsWith('_mut') && !p.isWorkingSeq);
        if (!targetProtein) throw new Error('未找到目标蛋白');
        // 工作序列优先（含标签/突变的实际构建体）
        const ws = proteins.find(p => p.isWorkingSeq && p.parentAccession === targetProtein.accession);
        const seqObj = ws || targetProtein;
        let seq = seqObj.sequence || '';
        const start = args.start != null ? parseInt(args.start, 10) : 1;
        const end = args.end != null ? parseInt(args.end, 10) : seq.length;
        if (start < 1 || end < start || end > seq.length) throw new Error('无效区间: ' + start + '-' + end + '（序列长度 ' + seq.length + '）');
        seq = seq.slice(start - 1, end);
        if (!seq) throw new Error('序列为空');
        if (typeof window.BIOCHEM === 'undefined' || !window.BIOCHEM.computeProteinProps) throw new Error('理化性质计算模块不可用');
        let p;
        try { p = window.BIOCHEM.computeProteinProps(seq); }
        catch (e) { throw new Error(e.message); }
        const which = ws ? '工作序列（含标签/突变）' : '原始序列';
        const range = (args.start != null || args.end != null) ? start + '-' + end : '全长';
        const msg = L(
            (ws || targetProtein).name + ' ' + which + ' ' + range + '：' + p.length + ' aa，分子量 ' + p.mw.toFixed(1) + ' Da（' + (p.mw / 1000).toFixed(1) + ' kDa），理论 pI ' + p.pI + '，ε280 ' + p.extinction280 + ' M⁻¹·cm⁻¹，GRAVY ' + p.gravy + '。注意：纯氨基酸计算，不含 PTM。',
            (ws || targetProtein).name + ' ' + which + ' ' + range + ': ' + p.length + ' aa, MW ' + p.mw.toFixed(1) + ' Da (' + (p.mw / 1000).toFixed(1) + ' kDa), theoretical pI ' + p.pI + ', ε280 ' + p.extinction280 + ' M⁻¹·cm⁻¹, GRAVY ' + p.gravy + '. Note: pure amino-acid computation, PTM excluded.'
        );
        return { success: true, message: msg, data: { accession: targetProtein.accession, usedWorkingSeq: !!ws, range: start + '-' + end, length: p.length, mw: p.mw, mwKDa: Math.round(p.mw / 1000 * 10) / 10, pI: p.pI, extinction280: p.extinction280, extinction280Reduced: p.extinctionReduced, gravy: p.gravy, note: p.note } };
    }
});

// ============================================================
// J 层 — 只读查询工具（不修改画布，不压撤销栈）
// 设计：所有工具以 [READ-ONLY] 开头，供 system prompt 自动分组为 Query Tools；
// 返回统一 { success, message, data }；stateDiff 由 executor 自动附加（查询工具 diff 为空对象，无害）。
// 红线：只读 get* 工具豁免「不增动作类工具数」约束（用户 2026-07-29 确认）。
// ============================================================

// helper：在一条蛋白的 displayPos 中二分查找列号 col 对应的残基索引（displayPos 严格递增）。
// 返回 -1 表示该蛋白在此列是 gap（无残基）。
function _residueIndexAtColumn(align, col) {
    if (!align || !align.displayPos) return -1;
    const dp = align.displayPos;
    let lo = 0, hi = dp.length - 1;
    while (lo <= hi) {
        const mid = (lo + hi) >> 1;
        if (dp[mid] === col) return mid;
        else if (dp[mid] < col) lo = mid + 1;
        else hi = mid - 1;
    }
    return -1;
}

// ====== J1. getCanvasState（只读包装 H1 内部快照）======
registerTool({
    name: 'getCanvasState',
    description: '[READ-ONLY] 返回当前画布的整体状态快照（已加载蛋白列表、是否已对齐、特征总数、当前选区、是否存在工作序列、隐藏区间数、氨基酸着色开关、保守性着色开关、保守性模式、活性区域显示、pLDDT 开关、PDB 开关）。用于在执行动作类工具后核实操作是否生效，或随时确认全局状态。',
    parameters: { type: 'object', properties: {}, required: [] },
    prerequisite: () => typeof getCanvasState === 'function',
    prerequisiteMsg: 'getCanvasState 函数不可用',
    displayName: '📊 画布状态',
    execute: async () => {
        const s = getCanvasState();
        return {
            success: true,
            message: L('画布状态：' + s.proteins.length + ' 条蛋白，对齐=' + s.alignment + '，特征=' + s.featureCount + '，工作序列=' + (s.workingSeq ? '是' : '否'), 'Canvas state: ' + s.proteins.length + ' protein(s), alignment=' + s.alignment + ', features=' + s.featureCount + ', working seq=' + (s.workingSeq ? 'yes' : 'no')),
            data: s
        };
    }
});

// ====== J2. getResidueContext ======
registerTool({
    name: 'getResidueContext',
    description: '[READ-ONLY] 给定一个蛋白的 accession（或 1-based 序号）与 1-based 残基位置，返回该残基的氨基酸、理化分组、命中的特征，以及在多序列比对中该列对应的所有同源蛋白残基（跨家族对应关系）。未对齐时只返回本蛋白信息。【前置：需目标蛋白已加载】',
    parameters: {
        type: 'object',
        properties: {
            target: { type: 'string', description: '目标蛋白 accession（如 O00469）或 1-based 序号（如 "2"）。' },
            pos: { type: 'number', description: '残基位置（1-based）。必填。' }
        },
        required: ['target', 'pos']
    },
    prerequisite: () => typeof proteins !== 'undefined' && proteins.length > 0,
    prerequisiteMsg: '需要先加载至少一个蛋白',
    displayName: '🔬 残基上下文',
    execute: async (args) => {
        const pos = parseInt(args.pos, 10);
        if (!pos || pos < 1) throw new Error('无效的位置: ' + args.pos);
        const p = resolveProteinTarget(args.target);
        if (!p) throw new Error('未找到目标蛋白');
        if (pos > p.sequence.length) throw new Error('位置 ' + pos + ' 超出 ' + (p.name || p.accession) + ' 序列长度 (' + p.sequence.length + ')');
        const aa = p.sequence[pos - 1];
        const group = (typeof getAAGroupDisplay === 'function') ? getAAGroupDisplay(aa) : '';
        const featuresAtPos = (p.features || []).filter(f => pos >= f.start && pos <= f.end).map(f => ({
            type: f.type, start: f.start, end: f.end, description: f.description || '', category: f.category || 'region'
        }));
        const align = alignmentData?.[p.accession];
        let alignedColumn = null;
        const alignedResidues = [];
        if (align && align.displayPos && align.displayPos[pos - 1] !== undefined) {
            const col = align.displayPos[pos - 1];
            alignedColumn = col; // 0-based 列号
            for (const q of proteins) {
                const qa = alignmentData?.[q.accession];
                if (!qa || !qa.displayPos) continue;
                const j = _residueIndexAtColumn(qa, col);
                if (j >= 0 && q.sequence && j < q.sequence.length) {
                    alignedResidues.push({ accession: q.accession, name: q.name || '', residue: q.sequence[j], pos: j + 1 });
                }
            }
        }
        const plddtVal = (p.pLDDT && Array.isArray(p.pLDDT) && p.sequence && p.pLDDT[pos - 1] != null) ? p.pLDDT[pos - 1] : null;
        const data = {
            accession: p.accession,
            name: p.name || '',
            pos,
            residue: aa,
            group,
            plddt: plddtVal,
            featuresAtPos,
            alignedColumn: alignedColumn === null ? null : alignedColumn + 1, // 1-based 列
            alignedResidues
        };
        const msg = L(
            (p.name || p.accession) + ' 第 ' + pos + ' 位 ' + aa + (group ? '（' + group + '）' : '')
                + '，命中特征 ' + featuresAtPos.length + ' 个，比对列 ' + (alignedColumn === null ? '未对齐' : (alignedColumn + 1))
                + '，对应 ' + alignedResidues.length + ' 条蛋白残基',
            (p.name || p.accession) + ' pos ' + pos + ' = ' + aa + (group ? ' (' + group + ')' : '')
                + ', hit ' + featuresAtPos.length + ' feature(s), aligned col ' + (alignedColumn === null ? 'unaligned' : (alignedColumn + 1))
                + ', corresponds to ' + alignedResidues.length + ' protein residue(s)'
        );
        return { success: true, message: msg, data };
    }
});

// ====== J3. getFeaturesInRange ======
registerTool({
    name: 'getFeaturesInRange',
    description: '[READ-ONLY] 返回指定蛋白某个区间内的所有特征（类型、坐标、描述）。用于回答"200-260 位有什么特征"这类区间分析问题。【前置：需目标蛋白已加载】',
    parameters: {
        type: 'object',
        properties: {
            target: { type: 'string', description: '目标蛋白 accession 或 1-based 序号。' },
            start: { type: 'number', description: '区间起始位置（1-based，含）。' },
            end: { type: 'number', description: '区间结束位置（1-based，含）。' }
        },
        required: ['target', 'start', 'end']
    },
    prerequisite: () => typeof proteins !== 'undefined' && proteins.length > 0,
    prerequisiteMsg: '需要先加载至少一个蛋白',
    displayName: '📏 区间特征',
    execute: async (args) => {
        const start = parseInt(args.start, 10), end = parseInt(args.end, 10);
        if (!Number.isFinite(start) || !Number.isFinite(end) || start < 1 || end < start) throw new Error('无效的区间: ' + args.start + '-' + args.end);
        const p = resolveProteinTarget(args.target);
        if (!p) throw new Error('未找到目标蛋白');
        if (end > p.sequence.length) throw new Error('结束位置 ' + end + ' 超出序列长度 (' + p.sequence.length + ')');
        const feats = (p.features || []).filter(f => f.start <= end && f.end >= start).map(f => ({
            type: f.type, start: f.start, end: f.end, description: f.description || '', category: f.category || 'region'
        }));
        const msg = L(
            (p.name || p.accession) + ' 区间 ' + start + '-' + end + ' 内有 ' + feats.length + ' 个特征',
            (p.name || p.accession) + ' has ' + feats.length + ' feature(s) in range ' + start + '-' + end
        );
        return { success: true, message: msg, data: { accession: p.accession, start, end, features: feats, count: feats.length } };
    }
});

// ====== J4. getConservationScore（逐列保守性，新算法）======
registerTool({
    name: 'getConservationScore',
    description: '[READ-ONLY] 返回多序列比对中指定列范围（1-based 比对列）的逐列保守性：每一列给出参考残基、相对参考的同一性(identity%)、AMAS 理化性质保守性分数(0-1，与画布 AMAS 着色同算法)、众数残基与众数频率，以及该列各蛋白的残基。用于精确判断"某个位点保守吗""H666 与 D668 谁更保守"。单次最多 200 列。【前置：需至少 2 条已对齐的蛋白】',
    parameters: {
        type: 'object',
        properties: {
            start: { type: 'number', description: '起始比对列（1-based，含）。必填。' },
            end: { type: 'number', description: '结束比对列（1-based，含）。必填。单次上限 200 列。' },
            accession: { type: 'string', description: '可选，作为"参考"的蛋白 accession 或序号；不填则用第一条已对齐蛋白。identity% 相对于该蛋白计算。' }
        },
        required: ['start', 'end']
    },
    prerequisite: () => typeof alignmentData !== 'undefined' && alignmentData && Object.keys(alignmentData).filter(k => k !== 'cols' && k !== 'matchPct').length >= 2,
    prerequisiteMsg: '需要至少 2 条已对齐的蛋白',
    displayName: '📐 逐列保守性',
    execute: async (args) => {
        const cStart = parseInt(args.start, 10), cEnd = parseInt(args.end, 10);
        if (!Number.isFinite(cStart) || !Number.isFinite(cEnd) || cStart < 1 || cEnd < cStart) throw new Error('无效的比对列范围: ' + args.start + '-' + args.end);
        if (cEnd - cStart + 1 > 200) throw new Error('单次最多查询 200 列，当前 ' + (cEnd - cStart + 1) + ' 列');
        const popcount = (n) => { let c = 0; while (n) { c += n & 1; n >>>= 1; } return c; };
        const alignKeys = Object.keys(alignmentData).filter(k => k !== 'cols' && k !== 'matchPct');
        const refAcc = (args.accession && resolveProteinTarget(args.accession)?.accession) || alignKeys[0];
        const refAlign = alignmentData[refAcc];
        if (!refAlign || !refAlign.displayPos) throw new Error('参考蛋白未对齐');
        const columns = [];
        let identitySum = 0, identityN = 0, amasSum = 0, amasN = 0;
        for (let col = cStart - 1; col <= cEnd - 1; col++) {
            const residues = {};
            let refAA = null;
            for (const k of alignKeys) {
                const a = alignmentData[k];
                if (!a || !a.displayPos) continue;
                const j = _residueIndexAtColumn(a, col);
                if (j >= 0 && j < (proteins.find(pp => pp.accession === k)?.sequence || '').length) {
                    const prot = proteins.find(pp => pp.accession === k);
                    if (prot) residues[k] = prot.sequence[j];
                    if (k === refAcc) refAA = residues[k];
                }
            }
            const vals = Object.values(residues);
            let consensusResidue = null, consensusFreq = 0;
            if (vals.length > 0) {
                const cnt = {};
                for (const v of vals) cnt[v] = (cnt[v] || 0) + 1;
                let best = 0;
                for (const [aa, c] of Object.entries(cnt)) { if (c > best) { best = c; consensusResidue = aa; consensusFreq = c; } }
                consensusFreq = Math.round(consensusFreq / vals.length * 100);
            }
            let refIdentity = null;
            if (refAA && vals.length > 0) {
                const m = vals.filter(v => v === refAA).length;
                refIdentity = Math.round(m / vals.length * 100);
                identitySum += refIdentity; identityN++;
            }
            // AMAS 理化性质保守性（0-1 归一化）：所有残基理化性质位的交集 / 单残基最大性质位数（与画布 AMAS 着色同算法）
            let amasScore = null;
            if (typeof AMAS_PROP_BITS !== 'undefined' && vals.length > 0) {
                let allBits = 0xFFFF, maxBits = 0;
                for (const v of vals) {
                    const bits = AMAS_PROP_BITS[v];
                    if (bits !== undefined) {
                        allBits &= bits;
                        const n = popcount(bits & 0xFFFF);
                        if (n > maxBits) maxBits = n;
                    }
                }
                const nBits = (allBits & 0xFFFF) ? popcount(allBits & 0xFFFF) : 0;
                amasScore = maxBits > 0 ? Math.round(nBits / maxBits * 1000) / 1000 : 0;
                amasSum += amasScore; amasN++;
            }
            columns.push({ col: col + 1, refResidue: refAA, refIdentity, amasScore, consensusResidue, consensusFreq, residues });
        }
        const meanIdentity = identityN > 0 ? Math.round(identitySum / identityN) : null;
        const meanAmas = amasN > 0 ? Math.round(amasSum / amasN * 1000) / 1000 : null;
        // 顺带返回参考序列串（refSeq），让模型直接引用、不必凭记忆默写/转录（消除“抄错序列”这类错）
        const refSeq = columns.map(c => c.refResidue || '-').join('');
        const msg = L(
            '比对列 ' + cStart + '-' + cEnd + ' 逐列保守性已计算，平均相对 ' + refAcc + ' 的 identity = ' + (meanIdentity != null ? meanIdentity + '%' : 'N/A')
                + (meanAmas != null ? '，平均 AMAS 理化性质保守性 = ' + meanAmas : '') + '；参考序列(refSeq)=' + refSeq,
            'Per-column conservation for alignment columns ' + cStart + '-' + cEnd + ' computed; mean identity vs ' + refAcc + ' = ' + (meanIdentity != null ? meanIdentity + '%' : 'N/A')
                + (meanAmas != null ? '; mean AMAS physico-chemical conservation = ' + meanAmas : '') + '; reference seq (refSeq)=' + refSeq
        );
        return { success: true, message: msg, data: { refAccession: refAcc, start: cStart, end: cEnd, columns, meanIdentity, meanAmas, refSeq } };
    }
});

// ====== J5. getSequenceWindow ======
registerTool({
    name: 'getSequenceWindow',
    description: '[READ-ONLY] 返回指定蛋白某区间的氨基酸序列（1-based，含），可选 flank 侧翼残基数。用于按需获取序列片段，避免一次性把所有序列塞进上下文。单次最多 500 个残基。【前置：需目标蛋白已加载】',
    parameters: {
        type: 'object',
        properties: {
            target: { type: 'string', description: '目标蛋白 accession 或 1-based 序号。' },
            start: { type: 'number', description: '起始位置（1-based，含）。' },
            end: { type: 'number', description: '结束位置（1-based，含）。' },
            flank: { type: 'number', description: '可选，两侧各额外包含的侧翼残基数（默认 0）。' }
        },
        required: ['target', 'start', 'end']
    },
    prerequisite: () => typeof proteins !== 'undefined' && proteins.length > 0,
    prerequisiteMsg: '需要先加载至少一个蛋白',
    displayName: '🧩 序列窗口',
    execute: async (args) => {
        const flank = Math.max(0, parseInt(args.flank) || 0);
        const start = parseInt(args.start, 10), end = parseInt(args.end, 10);
        if (!Number.isFinite(start) || !Number.isFinite(end) || start < 1 || end < start) throw new Error('无效的区间: ' + args.start + '-' + args.end);
        const p = resolveProteinTarget(args.target);
        if (!p) throw new Error('未找到目标蛋白');
        const s0 = Math.max(1, start - flank), e0 = Math.min(p.sequence.length, end + flank);
        if (e0 - s0 + 1 > 500) throw new Error('单次最多返回 500 个残基，当前 ' + (e0 - s0 + 1));
        const seq = p.sequence.slice(s0 - 1, e0);
        const msg = L(
            '已返回 ' + (p.name || p.accession) + ' 的序列窗口 ' + s0 + '-' + e0 + '（' + seq.length + ' 残基）',
            'Returned sequence window ' + s0 + '-' + e0 + ' of ' + (p.name || p.accession) + ' (' + seq.length + ' residues)'
        );
        return { success: true, message: msg, data: { accession: p.accession, start: s0, end: e0, sequence: seq } };
    }
});

/**
 * 构建 OpenAI Function Calling 兼容的工具定义列表
 */
function buildToolSchemas() {
    // ablation 开关：window.__ABLATION_QUERY_TOOLS=false 时过滤只读 Query 工具
    const filter = (window.__ABLATION_QUERY_TOOLS !== false) ? () => true
        : (t => !t.description || !/^\[READ-ONLY\]/.test(t.description));
    return Object.values(TOOL_REGISTRY).filter(filter).map(t => {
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
