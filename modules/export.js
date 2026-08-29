// ====== 导出功能、快照、报告 ======
// 从 viewer.js 提取

function exportPNG(opts) {
    if (proteins.length === 0) return;
    const opt = opts || {};
    // 从 DPI 输入框读取缩放倍率
    const scaleInput = document.getElementById('export-scale');
    const scale = opt.scale || (scaleInput ? parseFloat(scaleInput.value) || 3 : 3);
    const bgColor = opt.bg || '#ffffff';            // 默认白色背景
    const footerText = opt.footer || (proteins.length > 0 ? proteins[0].accession + ' — ' + new Date().toISOString().slice(0, 10) : '');
    const includeLegend = opt.legend !== false;     // 默认包含图例

    // 保存渲染上下文
    const sScroll = viewer.scrollY, sPan = viewer.panX, sCtx = viewer.ctx;
    const sW = viewer.W, sH = viewer.H, sDpr = viewer.dpr, sHit = viewer.hitItems;
    const sExportBg = viewer._t.exportBg; // 保存原背景色

    // 计算总高度（正文 + 图例 + 底部边距）
    const legendH = includeLegend && typeof buildLegend !== 'undefined' ? 180 : 0;
    const footerH = 30;
    const contentH = viewer._getTotalHeight() + TL.MINIMAP_H + 10;
    const totalH = contentH + legendH + footerH;
    const totalW = Math.max(viewer.W, 800);

    // 离屏画布
    const offCanvas = document.createElement('canvas');
    offCanvas.width = totalW * scale;
    offCanvas.height = totalH * scale;
    const offCtx = offCanvas.getContext('2d');
    offCtx.scale(scale, scale);

    // 白色背景
    offCtx.fillStyle = bgColor;
    offCtx.fillRect(0, 0, totalW, totalH);

    // 渲染正文（修改 _t.exportBg 为白色不影响渲染）
    viewer._t.exportBg = bgColor;
    viewer.ctx = offCtx; viewer.W = totalW; viewer.H = contentH; viewer.dpr = 1;
    viewer.scrollY = 0; viewer.panX = 0; viewer.hitItems = [];
    viewer.render();

    // 恢复 viewer context（先恢复，后面用 ctx 画图例）
    viewer.ctx = sCtx; viewer.W = sW; viewer.H = sH; viewer.dpr = sDpr;
    viewer._t.exportBg = sExportBg;
    viewer.scrollY = sScroll; viewer.panX = sPan; viewer.hitItems = sHit; viewer.dirty = true;

    // 在图例区域用离屏 ctx 继续绘制
    let y = contentH;

    // 图例
    if (includeLegend && typeof buildLegend !== 'undefined') {
        const legendItems = [
            { label: t('legend.chain'), color: '#60a5fa' },
            { label: t('legend.domain'), color: '#a78bfa' },
            { label: t('legend.disulfide'), color: '#34d399' },
            { label: t('legend.glycosylation'), color: '#eab308' },
            { label: t('legend.activeSite'), color: '#f472b6' },
            { label: t('legend.bindingSite'), color: '#fb923c' },
            { label: t('legend.replacement'), swatch: '[E]', color: '#eab308' },
            { label: t('legend.deletion'), color: '#ef4444' },
            { label: t('legend.truncation'), color: '#ef4444' },
            { label: t('legend.tag'), color: '#22d3ee' },
        ];
        const colW = totalW / 4;
        offCtx.font = '500 12px Outfit, sans-serif';
        offCtx.fillStyle = '#333';
        offCtx.textAlign = 'left'; offCtx.textBaseline = 'middle';
        offCtx.fillText(t('modal.legend'), 16, y + 14);

        offCtx.font = '400 11px Outfit, sans-serif';
        for (let li = 0; li < legendItems.length; li++) {
            const item = legendItems[li];
            const col = li % 4;
            const row = Math.floor(li / 4);
            const lx = 16 + col * colW;
            const ly = y + 32 + row * 24;
            // 色块/标记
            if (item.swatch) {
                offCtx.font = `600 12px 'JetBrains Mono', monospace`;
                offCtx.fillStyle = item.color;
                offCtx.fillText(item.swatch, lx, ly);
                offCtx.font = `400 11px Outfit, sans-serif`;
                offCtx.fillStyle = '#555';
                offCtx.fillText(item.label, lx + 24, ly);
            } else {
                offCtx.fillStyle = item.color + 'cc';
                offCtx.fillRect(lx, ly - 5, 14, 10);
                offCtx.fillStyle = '#555';
                offCtx.fillText(item.label, lx + 20, ly);
            }
        }
        y += legendH;
    }

    // 底部信息
    if (footerText) {
        offCtx.font = '400 10px Outfit, sans-serif';
        offCtx.fillStyle = '#999';
        offCtx.textAlign = 'left'; offCtx.textBaseline = 'middle';
        offCtx.fillText(footerText, 16, y + 14);
    }

    // 下载
    const link = document.createElement('a');
    link.download = 'rezoom_export.png';
    link.href = offCanvas.toDataURL('image/png');
    link.click();
    showToast(t('toast.pngExported').replace('{w}', totalW * scale).replace('{h}', totalH * scale), 'success');
}


function exportSnapshot() {
    if (proteins.length === 0) { showToast(t('toast.snapshotEmpty'), 'warn'); return; }
    // 收集完整状态
    const snapshot = {
        version: 1,
        exportedAt: new Date().toISOString(),
        proteins: proteins.map(p => ({
            accession: p.accession,
            name: p.name,
            sequence: p.sequence,
            features: JSON.parse(JSON.stringify(p.features || [])),
            isWorkingSeq: !!p.isWorkingSeq,
            parentAccession: p.parentAccession || null,
            // P4：工作序列的「父序列 + 修改列表」模型必须随快照走，否则导入后
            // 缺失/截断/替换/标签/无义间隔区全部丢失（features 只是派生结果，无法反推）。
            _mods: p._mods ? JSON.parse(JSON.stringify(p._mods)) : null,
            _baseFeatures: p._baseFeatures ? JSON.parse(JSON.stringify(p._baseFeatures)) : null,
        })),
        alignmentData: {},
        sequenceAlignment: JSON.parse(JSON.stringify(sequenceAlignment || {})),
        alignmentState,
        aaColoringEnabled,
        conservationColoring,
        conservationMode,
        plddtEnabled,
        pdbEnabled,
        hiddenRanges: JSON.parse(JSON.stringify(hiddenRanges || {})),
    };
    for (const p of proteins) {
        const d = alignmentData[p.accession];
        if (d) {
            snapshot.alignmentData[p.accession] = {
                displayPos: d.displayPos ? [...d.displayPos] : null,
                refPos: d.refPos ? [...d.refPos] : null,
                cols: d.cols,
                matchPct: d.matchPct,
            };
        }
    }
    const json = JSON.stringify(snapshot, null, 2);
    downloadText(json, 'rezoom_snapshot.json', 'application/json');
    showToast(t('export.snapshotSaved').replace('{kb}', (json.length / 1024).toFixed(0)), 'success');
}



// P4：快照中的修改列表（_mods）来自不可信文件，必须逐条白名单校验后才准进内存模型。
// 返回清洗后的新数组；任何不合法条目直接丢弃（宁可少一条修改，不可让脏数据污染重算）。
// v1.1：无义标签默认剥离。仅当 rebuild INCLUDE_NONSENSE=True 时允许快照携带 nonsense 修改。
// 允许携带的快照修改类型。注意：必须在 sanitizeSnapshotMods 内部（运行时）按标志判定，
// 因为本文件在构建中位于 nonsense-tag.js（置 window.REZOOM_HAS_NONSENSE=true）之前加载，
// 若在顶层 const 读取该标志会得到 undefined。详见下方函数内定义。

function modHasXss(m) {
    if (!m || typeof m !== 'object') return false;
    return [m.type, m.featureId, m.tagType, m.tagDesc, m.tagPos, m.val, m.nonsenseDNA].some(looksLikeXss);
}

function sanitizeSnapshotMods(rawMods) {
    if (!Array.isArray(rawMods)) return null;
    // v1.1：无义标签默认剥离。仅当 rebuild INCLUDE_NONSENSE=True（运行时标志已置）时允许 nonsense 类型。
    const SNAPSHOT_MOD_TYPES = window.REZOOM_HAS_NONSENSE
        ? ['insert', 'delete', 'truncate', 'replace', 'nonsense']
        : ['insert', 'delete', 'truncate', 'replace'];
    const out = [];
    for (const m of rawMods) {
        if (!m || typeof m !== 'object') continue;
        // 旧快照可能是 insert+isNonsense 的旧无义模型，先归一再校验（仅启用无义标签时）
        if (window.REZOOM_HAS_NONSENSE && m.type === 'insert' && m.isNonsense) {
            const legacy = typeof m.val === 'string' ? m.val.toLowerCase() : '';
            m.type = 'nonsense';
            m.nonsenseDNA = /^[atgc]+$/.test(legacy) ? legacy : '';
            m.val = '';
        }
        if (!SNAPSHOT_MOD_TYPES.includes(m.type)) continue;
        const pos = Number(m.pos);
        if (!Number.isFinite(pos) || pos < 0 || pos > 1e6) continue;
        const clean = { type: m.type, pos: Math.floor(pos) };
        if (m.type === 'delete') {
            const end = Number(m.end);
            if (!Number.isFinite(end) || end < clean.pos || end > 1e6) continue;
            clean.end = Math.floor(end);
        }
        if (m.type === 'insert' || m.type === 'replace') {
            const val = typeof m.val === 'string' ? m.val.toUpperCase() : '';
            // 插入/替换写进蛋白序列，只允许 20 种标准氨基酸 + 终止符 *
            if (!/^[ACDEFGHIKLMNPQRSTVWY*]+$/.test(val) || val.length > 5000) continue;
            clean.val = val;
        } else {
            clean.val = '';
        }
        if (window.REZOOM_HAS_NONSENSE && m.type === 'nonsense') {
            // 非翻译 DNA 间隔区：仅允许小写 a/t/g/c（与输入规则一致；旧快照若含 N/大写/IUPAC 视为非法，整条丢弃）
            const dna = typeof m.nonsenseDNA === 'string' ? m.nonsenseDNA.toLowerCase() : '';
            if (!/^[atgc]+$/.test(dna) || dna.length > 30000) continue;
            clean.nonsenseDNA = dna;
            clean.isNonsense = true;
        }
        if (typeof m.featureId === 'string') clean.featureId = m.featureId.slice(0, 120);
        if (typeof m.tagType === 'string') clean.tagType = m.tagType.slice(0, 120);
        if (typeof m.tagDesc === 'string') clean.tagDesc = m.tagDesc.slice(0, 500);
        if (m.tagPos === 'N' || m.tagPos === 'C' || m.tagPos === 'custom') clean.tagPos = m.tagPos;
        if (typeof m.stopCodon === 'string' && /^(TAG|TGA|TAA)$/.test(m.stopCodon)) clean.stopCodon = m.stopCodon;
        out.push(clean);
    }
    return out;
}

// 应用已解析的快照状态（H-B：从 importSnapshot 抽出，供拖拽导入与菜单按钮共用）
function applySnapshotState(state) {
    try {
        if (!state.proteins || !Array.isArray(state.proteins)) {
            showToast(t('toast.snapshotInvalid'), 'error');
            return false;
        }
        // L-2：跨版本快照校验（字段可能缺失），给出警告并尽力兼容导入
        if (typeof state.version !== 'undefined' && state.version !== 1) {
            showToast('⚠️ ' + t('toast.snapshotVerMismatch') + ' (v' + (state.version ?? '?') + ')', 'warn');
        }
        // 清洗导入快照中的接入号/名称（防御恶意快照注入；双保险：渲染层仍 escapeHtml）
        for (const sp of state.proteins) {
            if (sp.accession) sp.accession = sanitizeAccession(sp.accession);
            if (sp.name) sp.name = sanitizeName(sp.name);
        }
        // H-A 入口拦：快照含可疑脚本特征则整体拒绝导入（P4：修改列表与基线特征同样纳入扫描）
        if (state.proteins.some(sp =>
            (Array.isArray(sp.features) && sp.features.some(featureHasXss)) ||
            (Array.isArray(sp._baseFeatures) && sp._baseFeatures.some(featureHasXss)) ||
            (Array.isArray(sp._mods) && sp._mods.some(modHasXss))
        )) {
            showToast(t('toast.snapshotXss'), 'error');
            return false;
        }
        // 清空当前状态
        proteins.length = 0;
        loadedFiles.length = 0;
        alignmentData = {};
        sequenceAlignment = {};
        hiddenRanges = {};
        plddtEnabled = false;
        pdbEnabled = false;
        aaColoringEnabled = !!state.aaColoringEnabled;
        conservationColoring = !!state.conservationColoring;
        conservationMode = state.conservationMode || 'match';
        // M-C 白名单：仅认 'none' | 'auto'，旧快照 'manual'（手动模式已移除）归 'none'
        alignmentState = (state.alignmentState === 'auto' || state.alignmentState === 'none') ? state.alignmentState : 'none';
        // 恢复序列
        for (const pd of state.proteins) {
            const p = { accession: pd.accession, name: pd.name, sequence: pd.sequence, features: JSON.parse(JSON.stringify(pd.features || [])) };
            if (pd.isWorkingSeq) p.isWorkingSeq = true;
            if (pd.parentAccession) p.parentAccession = pd.parentAccession;
            // P4：恢复工作序列的修改列表模型（白名单清洗后）
            if (Array.isArray(pd._mods)) p._mods = sanitizeSnapshotMods(pd._mods);
            if (Array.isArray(pd._baseFeatures)) p._baseFeatures = JSON.parse(JSON.stringify(pd._baseFeatures));
            proteins.push(p);
        }
        // P4：所有蛋白入列后再重算，保证工作序列能找到父序列；
        // 旧快照没有 _mods 时跳过，沿用快照里的 features（向后兼容）。
        for (const p of proteins) {
            if (p.isWorkingSeq && p._mods && typeof recomputeWorkingFeatures === 'function') {
                if (!p._baseFeatures) p._baseFeatures = [];
                recomputeWorkingFeatures(p);
            }
        }
        // 恢复对齐数据
        if (state.alignmentData) {
            for (const acc of Object.keys(state.alignmentData)) {
                // M-11：跳过原型链键，防止不可信快照污染 Object.prototype
                if (acc === '__proto__' || acc === 'constructor' || acc === 'prototype') continue;
                const d = state.alignmentData[acc];
                alignmentData[acc] = { displayPos: d.displayPos ? [...d.displayPos] : [], refPos: d.refPos ? [...d.refPos] : null, cols: d.cols, matchPct: d.matchPct };
            }
        }
        if (state.sequenceAlignment) {
            for (const acc of Object.keys(state.sequenceAlignment)) {
                if (acc === '__proto__' || acc === 'constructor' || acc === 'prototype') continue;
                sequenceAlignment[acc] = state.sequenceAlignment[acc];
            }
        }
        if (state.hiddenRanges) {
            hiddenRanges = JSON.parse(JSON.stringify(state.hiddenRanges));
        }
        // 更新 UI
        updateProteinList();
        if (viewer) { viewer._heatCache = null; viewer.markDirty(); viewer.fitToView(); }
        showToast(t('export.snapshotRestored').replace('{n}', proteins.length), 'success');
        return true;
    } catch (err) {
        showToast(t('toast.snapshotInvalid') + ' ' + err.message, 'error');
    }
}

function importSnapshot(file) {
    const reader = new FileReader();
    reader.onload = function(e) {
        try {
            const state = JSON.parse(e.target.result);
            applySnapshotState(state);
        } catch (err) {
            showToast(t('toast.snapshotInvalid') + ' ' + err.message, 'error');
        }
    };
    reader.readAsText(file);
}


// ── W2-D：方法学段落 + BibTeX（驱动"被引用"）──
// 英文 Methods 段落：根据当前分析状态动态生成，用户可直接粘贴进论文 Methods。
function _rezoomMethodsText() {
    const n = proteins.length;
    const accs = proteins.map(p => p.accession).join(', ');
    const aligned = alignmentState === 'auto' && n >= 2;
    const cons = conservationColoring;
    const plddt = plddtEnabled;
    const hasFeatures = proteins.some(p => p.features && p.features.length > 0);
    const scaleEl = document.getElementById('export-scale');
    const scale = scaleEl ? scaleEl.value : '3';
    // 启发式判断是否来自 UniProt（避免把手动粘贴序列说成来自 UniProt）
    const uniProtRe = /^[A-NR-Z][0-9](?:[A-Z][A-Z0-9]{2}[0-9]){1,2}$|^[OPQ][0-9][A-Z0-9]{3}[0-9]$/i;
    const fromUniProt = proteins.some(p => uniProtRe.test(p.accession || ''));

    let s = `Protein sequences (${n} in total: ${accs}) `;
    if (fromUniProt) s += `were retrieved from the UniProt knowledgebase (Bateman et al., 2025) `;
    else s += `were provided as input `;
    s += `and analyzed using ReZoom (He & He, 2026), an open-source, browser-based tool for protein feature visualization and sequence alignment. `;
    if (aligned) {
        s += `Pairwise and multiple sequence alignments were computed with BioMSA (Pillot, 2021) using the BLOSUM62 substitution matrix with affine gap penalties, and pairwise identity plus a similarity matrix were derived from the alignments. `;
    }
    if (cons) s += `Per-residue conservation was calculated across aligned positions and mapped onto the visualization. `;
    if (plddt) s += `Predicted local-distance difference test (pLDDT) scores were overlaid where available to indicate model confidence. `;
    if (hasFeatures) {
        if (fromUniProt) s += `Per-residue functional annotations (domains, active sites, binding sites, post-translational modifications) from UniProt were rendered as feature tracks. `;
        else s += `Per-residue functional annotations were rendered as feature tracks. `;
    }
    s += `Publication figures were exported at ${scale}× resolution.`;
    return s;
}

// BibTeX 引用块：仅列出用户实际用到的来源（ReZoom 始终；对齐才列 BioMSA；来自 UniProt 才列 UniProt）。
function _rezoomBibTeX() {
    const n = proteins.length;
    const aligned = alignmentState === 'auto' && n >= 2;
    const uniProtRe = /^[A-NR-Z][0-9](?:[A-Z][A-Z0-9]{2}[0-9]){1,2}$|^[OPQ][0-9][A-Z0-9]{3}[0-9]$/i;
    const fromUniProt = proteins.some(p => uniProtRe.test(p.accession || ''));
    let b = `@software{rezoom2026,
  title  = {ReZoom: an open-source browser-based protein feature visualization and alignment tool},
  author = {He, Qiyu and He, Qizhen},
  year   = {2026},
  url    = {https://github.com/qiiyu0705/ReZoom}
}`;
    if (fromUniProt) {
        b += `\n\n@article{uniProt2025,
  title   = {UniProt: the Universal Protein Knowledgebase in 2025},
  author  = {Bateman, A. and Martin, M.-J. and Orchard, S. and Magrane, M. and others},
  journal = {Nucleic Acids Research},
  volume  = {53},
  number  = {D1},
  pages   = {D609--D617},
  year    = {2025},
  doi     = {10.1093/nar/gkae1010}
}`;
    }
    if (aligned) {
        b += `\n\n@software{biomsa2021,
  title  = {BioMSA: a multiple sequence alignment library for JavaScript},
  author = {Pillot, Paul},
  year   = {2021},
  url    = {https://github.com/ppillot/biomsalign}
}`;
    }
    return b;
}


function exportReport() {
    if (proteins.length === 0) { showToast(t('toast.snapshotEmpty'), 'warn'); return; }

    // 报告整体跟随工具当前语言（导出时刻的 currentLang）
    const _isEn = (typeof currentLang === 'function' ? currentLang() : _i18nLang) === 'en';
    const R = _isEn ? {
        reportTitle: '璃朱 ReZoom Analysis Report',
        sequences: 'sequences', seq: 'Sequences', align: 'Alignment', coloringMode: 'Coloring',
        aligned: 'Aligned', notAligned: 'Not aligned',
        hiddenRegions: 'Hidden regions', segments: ' segments', none: 'none',
        seqDetails: 'Sequence Details', workingSeq: 'working sequence', from: 'from',
        type: 'Type', pos: 'Position', desc: 'Description', src: 'Source',
        manual: 'Manual', uniprot: 'UniProt', noFeat: 'No feature data', hidden: '🙈 Hidden regions',
        msa: 'Multiple Sequence Alignment', identity: 'Identity', cols: 'Columns',
        simMatrix: 'Similarity Matrix', aiConv: '🤖 AI Conversation Log',
        exportSettings: 'Export Settings', pngScale: 'PNG scale', reportContains: 'Report contains',
        appName: '璃朱 ReZoom · Protein Feature Visualization Tool',
        methodsTitle: '📑 Methods & Citation',
        methodsHint: 'The English paragraph and BibTeX below can be pasted directly into your paper’s Methods / References. Verify the entries (especially DOIs) before submission.'
    } : {
        reportTitle: '璃朱 ReZoom 分析报告',
        sequences: '条序列', seq: '序列', align: '对齐', coloringMode: '着色模式',
        aligned: '已对齐', notAligned: '未对齐',
        hiddenRegions: '隐藏区域', segments: ' 段', none: '无',
        seqDetails: '序列详情', workingSeq: '工作序列', from: '源自',
        type: '类型', pos: '位置', desc: '描述', src: '来源',
        manual: '手动', uniprot: 'UniProt', noFeat: '无特征数据', hidden: '🙈 隐藏区域',
        msa: '多序列比对', identity: '一致度', cols: '列数',
        simMatrix: '相似性矩阵', aiConv: '🤖 AI 完整对话记录',
        exportSettings: '导出设置', pngScale: '导出 PNG 倍率', reportContains: '报告包含',
        appName: '璃朱 ReZoom · 蛋白质特征可视化工具',
        methodsTitle: '📑 方法学与引用',
        methodsHint: '以下英文段落与 BibTeX 可直接用于论文 Methods / References 章节（提交前请核对文献信息，尤其是 DOI）。'
    };

    let html = `<!DOCTYPE html><html lang="${_isEn ? 'en' : 'zh'}"><head><meta charset="UTF-8">
<title>${R.reportTitle}</title>
<style>
body{font-family:'Outfit','Segoe UI',sans-serif;max-width:960px;margin:0 auto;padding:30px;color:#222;background:#fff;line-height:1.6}
h1{font-size:28px;font-weight:700;margin-bottom:4px;border-bottom:3px solid #00d4aa;padding-bottom:8px}
h2{font-size:20px;font-weight:600;margin:24px 0 12px;color:#0b0d13}
h3{font-size:16px;font-weight:600;margin:16px 0 8px;color:#334}
table{border-collapse:collapse;width:100%;margin:8px 0 16px;font-size:13px}
th,td{padding:6px 10px;text-align:left;border:1px solid #e2e8f0}
th{background:#f8fafc;font-weight:600;color:#475569}
.feature-badge{display:inline-block;padding:2px 8px;border-radius:4px;font-size:11px;font-weight:600;margin:1px 2px;color:#fff}
.bg-chain{background:#60a5fa} .bg-domain{background:#a78bfa} .bg-disulfide{background:#34d399}
.bg-glyco{background:#eab308} .bg-active{background:#f472b6} .bg-binding{background:#fb923c}
.bg-replace{background:#eab308} .bg-delete{background:#ef4444} .bg-tag{background:#22d3ee} .bg-other{background:#94a3b8}
.match-bar{display:inline-block;height:10px;border-radius:5px;min-width:1px}
.summary-grid{display:grid;grid-template-columns:1fr 1fr;gap:12px;margin:12px 0}
.summary-card{background:#f8fafc;padding:12px 16px;border-radius:8px;border:1px solid #e2e8f0}
.summary-card .label{font-size:11px;color:#94a3b8;text-transform:uppercase;letter-spacing:.5px}
.summary-card .value{font-size:18px;font-weight:700;color:#0b0d13;margin-top:2px}
.hidden-note{color:#94a3b8;font-size:12px;font-style:italic}
code{font-family:'JetBrains Mono',monospace;font-size:12px;background:#f1f5f9;padding:1px 4px;border-radius:3px}
</style></head><body>
<h1>🔬 ${R.reportTitle}</h1>
<p style="color:#94a3b8;margin-bottom:20px">${new Date().toLocaleString()} · ${proteins.length} ${R.sequences}</p>`;

    // ── 概览 ──
    const seqsLabel = proteins.length + ' ' + R.sequences;
    const alignLabel = alignmentState === 'auto' ? R.aligned : R.notAligned;
    const coloringLabels = [];
    if (aaColoringEnabled) coloringLabels.push('氨基酸着色');
    if (conservationColoring) coloringLabels.push('保守性着色 (' + conservationMode + ')');
    if (plddtEnabled) coloringLabels.push('pLDDT');
    if (pdbEnabled) coloringLabels.push('PDB');
    const hiddenCount = Object.values(hiddenRanges).reduce((n, r) => n + r.length, 0);

    html += `<div class="summary-grid">
        <div class="summary-card"><div class="label">${R.seq}</div><div class="value">${seqsLabel}</div></div>
        <div class="summary-card"><div class="label">${R.align}</div><div class="value">${alignLabel}</div></div>
        <div class="summary-card"><div class="label">${R.coloringMode}</div><div class="value">${coloringLabels.length > 0 ? coloringLabels.join(' · ') : R.none}</div></div>
        <div class="summary-card"><div class="label">${R.hiddenRegions}</div><div class="value">${hiddenCount > 0 ? hiddenCount + R.segments : R.none}</div></div>
    </div>`;

    // ── 序列详情 ──
    html += `<h2>🧬 ${R.seqDetails}</h2>`;
    for (const p of proteins) {
        const featCount = p.features?.length || 0;
        const isWS = p.isWorkingSeq;
        const pHidden = hiddenRanges[p.accession];
        html += `<h3>${isWS ? '⚙️ ' : ''}${escapeHtml(p.accession)} ${escapeHtml(p.name || '')} <span style="font-weight:400;font-size:13px;color:#94a3b8">(${p.sequence.length} aa${isWS ? ', ' + R.workingSeq : ''}${p.parentAccession ? ', ' + R.from + ' ' + escapeHtml(p.parentAccession) : ''})</span></h3>`;

        // 特征列表
        if (featCount > 0) {
            html += `<table><tr><th>${R.type}</th><th>${R.pos}</th><th>${R.desc}</th><th>${R.src}</th></tr>`;
            for (const f of p.features) {
                const cat = f.category || (typeof categorizeFeature === 'function' && categorizeFeature(f)) || 'other';
                const cls = 'bg-' + cat;
                const posStr = f.start === f.end ? String(f.start) : (f.start + '–' + f.end);
                const src = f.manual ? R.manual : R.uniprot;
                const rawDesc = f.description || (f.replacedWith ? (f.replacedFrom ?? '') + '→' + (f.replacedWith ?? '') : '') || '';
                const desc = (typeof tTagDesc === 'function' ? tTagDesc(rawDesc) : rawDesc).toString();
                html += `<tr><td><span class="feature-badge ${cls}">${escapeHtml(typeof tFeatType === 'function' ? tFeatType(f.type) : f.type)}</span></td><td>${posStr}</td><td>${escapeHtml(desc)}</td><td>${src}</td></tr>`;
            }
            html += `</table>`;
        } else {
            html += `<p style="color:#94a3b8;font-size:13px;">${R.noFeat}</p>`;
        }

        // 隐藏区域
        if (pHidden && pHidden.length > 0) {
            html += `<p class="hidden-note">${R.hidden} : ${pHidden.map(r => (r[0] + 1) + '–' + (r[1] + 1)).join(', ')}</p>`;
        }
    }

    // ── 比对详情 ──
    if (proteins.length >= 2 && alignmentState === 'auto') {
        html += `<h2>🔗 ${R.msa}</h2>`;
        html += `<table><tr><th>${R.seq}</th><th>${R.identity}</th><th>${R.cols}</th></tr>`;
        for (const p of proteins) {
            const d = alignmentData[p.accession];
            const pct = d ? d.matchPct : '—';
            const cols = d ? d.cols : '—';
            html += `<tr><td>${escapeHtml(p.accession)}</td><td>${typeof pct === 'number' ? pct + '%' : pct}</td><td>${cols}</td></tr>`;
        }
        html += `</table>`;

        // 相似性矩阵
        if (typeof showSimilarityModal !== 'undefined') {
            html += `<h3>${R.simMatrix}</h3><table><tr><th></th>`;
            for (const p of proteins) html += `<th>${escapeHtml(p.accession)}</th>`;
            html += `</tr>`;
            for (const pi of proteins) {
                html += `<tr><th>${escapeHtml(pi.accession)}</th>`;
                for (const pj of proteins) {
                    const pct = typeof needlemanWunsch === 'function' ? needlemanWunsch(pi.sequence, pj.sequence) : 0;
                    html += `<td>${pct}%</td>`;
                }
                html += `</tr>`;
            }
            html += `</table>`;
        }
    }

    // ── AI 完整对话记录（6.3：贴入全部对话，不再截断为摘要）──
    // 实际 DOM 结构：用户消息 class="ai-msg user"，助手消息 class="ai-msg"（无额外类），
    // 气泡为 .ai-msg-bubble，复制/重试按钮在 .ai-msg-footer（需排除以免把按钮文字带进报告）。
    const aiMessages = document.getElementById('ai-messages');
    if (aiMessages) {
        const msgs = aiMessages.querySelectorAll('.ai-msg');
        const conv = [];
        for (const m of msgs) {
            if (m.classList.contains('ai-welcome')) continue; // 跳过欢迎语
            const isUser = m.classList.contains('user');
            const bubble = m.querySelector('.ai-msg-bubble');
            let text = '';
            if (bubble) {
                const clone = bubble.cloneNode(true);
                const footer = clone.querySelector('.ai-msg-footer');
                if (footer) footer.remove();
                text = (clone.textContent || '').trim();
            }
            if (!text) continue;
            conv.push({ isUser, text });
        }
            if (conv.length > 0) {
            html += `<h2>${R.aiConv}</h2><div style="font-size:12px;max-height:600px;overflow-y:auto;border:1px solid #e2e8f0;border-radius:8px;padding:12px;">`;
            for (const c of conv) {
                const role = c.isUser ? '👤' : '🤖';
                html += `<div style="margin:6px 0;padding:6px 10px;background:${c.isUser ? '#f1f5f9' : '#f8fafc'};border-radius:6px;border-left:3px solid ${c.isUser ? '#94a3b8' : '#00d4aa'}"><strong>${role}</strong> <span style="white-space:pre-wrap">${escapeHtml(c.text)}</span></div>`;
            }
            html += `</div>`;
        }
    }

    // ── 导出设置 ──
    const scaleEl = document.getElementById('export-scale');
    const exportScale = scaleEl ? scaleEl.value : '3';
    html += `<h2>⚙️ ${R.exportSettings}</h2>`;
    html += `<p style="font-size:13px;color:#475569">${R.pngScale}: ${exportScale}× · ${R.reportContains} ${proteins.length} ${R.sequences} · ${new Date().toISOString().slice(0, 10)}</p>`;

    // ── 方法学与引用（W2-D：驱动"被引用"）──
    html += `<h2>${escapeHtml(R.methodsTitle)}</h2>`;
    html += `<p style="font-size:12px;color:#64748b;margin:4px 0 10px">${R.methodsHint}</p>`;
    html += `<h3 style="margin-top:6px">Methods</h3>`;
    html += `<p style="font-size:13px;line-height:1.7;background:#f8fafc;padding:12px 16px;border-radius:8px;border:1px solid #e2e8f0;white-space:pre-wrap">${escapeHtml(_rezoomMethodsText())}</p>`;
    html += `<h3 style="margin-top:16px">References (BibTeX)</h3>`;
    html += `<pre style="font-family:'JetBrains Mono',monospace;font-size:11px;background:#f1f5f9;color:#0b0d13;padding:14px 16px;border-radius:8px;overflow-x:auto;white-space:pre;border:1px solid #e2e8f0">${escapeHtml(_rezoomBibTeX())}</pre>`;

    html += `<div style="margin-top:30px;padding:12px 0;border-top:1px solid #e2e8f0;font-size:11px;color:#94a3b8;text-align:center">${R.appName} · ${new Date().toISOString().slice(0, 10)}</div>`;
    html += `</body></html>`;

    downloadText(html, 'rezoom_report.html', 'text/html');
    showToast(t('export.reportExported').replace('{kb}', (html.length / 1024).toFixed(0)), 'success');
}



