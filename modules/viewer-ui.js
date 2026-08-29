// 从 viewer.js 拆出的顶层函数（W1 拆分，2026-07-28）。全局作用域，与 viewer.js 共享 window。

function toggleAAColoring() {
    aaColoringEnabled = !aaColoringEnabled;
    const btn = document.getElementById('btn-aa-color');
    if (btn) btn.classList.toggle('active', aaColoringEnabled);
    viewer.markDirty();
}

// ============================================
// 8a. 保守性着色切换
// ============================================

function toggleConservationColoring() {
    if (proteins.length < 2) { showToast(t('toast.need2seqs'), 'warn'); return; }
    conservationColoring = !conservationColoring;
    const btn = document.getElementById('btn-conservation');
    if (btn) btn.classList.toggle('active', conservationColoring);
    const dd = document.getElementById('btn-conservation-dd');
    if (dd) {
        if (conservationColoring) dd.style.background = (viewer && viewer._t ? viewer._t.accent10 : 'rgba(0,212,170,0.1)');
        else dd.style.background = '';
    }
    viewer.markDirty();
}

// ====== 热力图模式切换（一致度 ↔ AMAS 理化性质） ======

function toggleConservationMode() {
    conservationMode = conservationMode === 'match' ? 'AMAS' : 'match';
    const btn = document.getElementById('btn-conservation-mode');
    if (conservationMode === 'AMAS') {
        // 切换为 AMAS 时自动开启保守性着色
        if (!conservationColoring) toggleConservationColoring();
        if (btn) btn.innerHTML = '<i class="fas fa-flask"></i> ' + t('color.modeAMAS');
        showToast(t('color.amas'), 'success');
    } else {
        if (btn) btn.innerHTML = '<i class="fas fa-chart-simple"></i> ' + t('color.modeIdentity');
        showToast(t('color.identity'), 'success');
    }
    if (viewer) { viewer._heatCache = null; viewer.markDirty(); }
}


function computeConservationMatchPct() {
    // 计算每条序列 vs 参考序列的匹配百分比
    if (proteins.length < 2) return;
    const ref = proteins[0];
    const refSeq = ref.sequence;
    alignmentMatchPcts = {};
    for (let pi = 1; pi < proteins.length; pi++) {
        const p = proteins[pi];
        // 工作序列直接从父序列继承 matchPct
        if (p.isWorkingSeq && p.parentAccession) {
            alignmentMatchPcts[p.accession] = alignmentMatchPcts[p.parentAccession]
                || (alignmentData[p.parentAccession]?.matchPct ?? 0);
            continue;
        }
        const offset = sequenceAlignment[p.accession] || 0;
        let matches = 0, total = 0;
        for (let ri = 0; ri < p.sequence.length && ri + offset < refSeq.length; ri++) {
            if (ri + offset < 0) continue;
            total++;
            if (p.sequence[ri] === refSeq[ri + offset]) matches++;
        }
        alignmentMatchPcts[p.accession] = total > 0 ? Math.round(matches / total * 100) : 0;
    }
}

// ============================================
// 8b. 序列框选复制
// ============================================

function copySelectionToClipboard() {
    if (seqSelection.pIdx < 0 || seqSelection.pIdx >= proteins.length || seqSelection.start < 0 || seqSelection.end < 0) return;
    const p = proteins[seqSelection.pIdx];
    const selected = p.sequence.substring(seqSelection.start, seqSelection.end + 1);
    navigator.clipboard.writeText(selected).then(() => {
        showToast(selected.length + ' ' + t('toast.copied'), 'success');
    }).catch(() => {
        // 后备方案
        const ta = document.createElement('textarea');
        ta.value = selected;
        ta.style.position = 'fixed'; ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.select(); document.execCommand('copy');
        document.body.removeChild(ta);
        showToast(selected.length + ' ' + t('toast.copied'), 'success');
    });
}


function clearSelection() {
    const bar = document.getElementById('sel-copy-bar');
    if (bar) bar.remove();
    seqSelection.active = false;
    seqSelection.pIdx = -1;
    seqSelection.start = -1;
    seqSelection.end = -1;
    if (viewer) viewer.markDirty();
}

// ====== 隐藏/显示区域 ======

function hideSelectedRegion() {
    if (seqSelection.pIdx < 0 || seqSelection.pIdx >= proteins.length || seqSelection.start < 0 || seqSelection.end < 0) return;
    const p = proteins[seqSelection.pIdx];
    if (!p) return;
    const acc = p.accession;
    const start = Math.min(seqSelection.start, seqSelection.end);
    const end = Math.max(seqSelection.start, seqSelection.end);
    if (!hiddenRanges[acc]) hiddenRanges[acc] = [];
    const totalHidden = [...hiddenRanges[acc], [start, end]].reduce((n, [s, e]) => n + (e - s + 1), 0);
    if (totalHidden >= p.sequence.length) { showToast(t('toast.cannotHideAll'), 'warn'); return; }
    if (typeof pushUndoState === 'function') pushUndoState();
    _globalEmptyCache = null;
    hiddenRanges[acc].push([start, end]);
    hiddenRanges[acc].sort((a, b) => a[0] - b[0]);
    const merged = [];
    for (const r of hiddenRanges[acc]) {
        const last = merged[merged.length - 1];
        if (last && r[0] <= last[1] + 1) last[1] = Math.max(last[1], r[1]);
        else merged.push([...r]);
    }
    hiddenRanges[acc] = merged;
    clearSelection();
    if (viewer) { viewer._heatCache = null; viewer.markDirty(); viewer.render(); }
    showToast(t('toast.regionHidden') + ' ' + (end - start + 1) + ' ' + t('toast.residues'), 'success');
}
// 判断某位置是否在隐藏区域内（给点击检测用）

function isInHiddenRegion(e) {
    const pIdx = seqSelection.pIdx;
    if (pIdx < 0) return false;
    const p = proteins[pIdx];
    if (!p) return false;
    const rect = viewer.canvas.getBoundingClientRect();
    const mx = e.clientX - rect.left;
    const my = e.clientY - rect.top;
    const hit = viewer.hitItems?.find(h => h.type === 'residue' && h.pIdx === pIdx && mx >= h.x && mx <= h.x + h.w && my >= h.y && my <= h.y + h.h);
    if (!hit) return false;
    return isHidden(p.accession, hit.pos);
}

// ====== 隐藏区域底部工具栏 ======

function showHiddenBar(acc) {
    // 移除已存在的 bar
    const oldBar = document.getElementById('sel-copy-bar');
    if (oldBar) oldBar.remove();
    const bar = document.createElement('div');
    bar.id = 'sel-copy-bar';
    bar.innerHTML = `
        <div style="display:flex;align-items:center;gap:10px;">
            <span style="color:var(--muted);font-size:12px;">
                <i class="fas fa-ellipsis"></i> ${t('copybar.hiddenRegion')}
            </span>
            <button class="tb-btn" onclick="showHiddenRegion(${escapeHtml(JSON.stringify(acc))})" style="padding:5px 14px;font-size:13px;border-color:var(--accent-border-light);color:var(--accent);">
                <i class="fas fa-eye"></i> ${t('copybar.showHidden')}
            </button>
            <button class="tb-btn" onclick="dismissHiddenBar()" style="padding:5px 12px;font-size:13px;border-color:rgba(239,68,68,0.3);color:var(--danger);">
                <i class="fas fa-xmark"></i> ${t('copybar.cancel')}
            </button>
        </div>
    `;
    Object.assign(bar.style, {
        position: 'fixed', bottom: '24px', left: '50%', transform: 'translateX(-50%)',
        padding: '10px 20px', background: 'var(--bg2)', border: '1px solid var(--border)',
        borderRadius: '10px', boxShadow: '0 4px 20px rgba(0,0,0,0.3)',
        zIndex: '9999', display: 'flex', alignItems: 'center',
    });
    document.body.appendChild(bar);
}


function dismissHiddenBar() {
    const bar = document.getElementById('sel-copy-bar');
    if (bar) bar.remove();
}


function showHiddenRegion(acc) {
    dismissHiddenBar();
    if (!hiddenRanges[acc] || hiddenRanges[acc].length === 0) return;
    if (typeof pushUndoState === 'function') pushUndoState();
    _globalEmptyCache = null;
    hiddenRanges[acc].shift();
    if (hiddenRanges[acc].length === 0) delete hiddenRanges[acc];
    if (viewer) { viewer._heatCache = null; viewer.markDirty(); viewer.render(); }
    showToast(t('toast.regionShown'), 'success');
}


function showAllRegions(acc) {
    if (acc) {
        // 展开单个蛋白的所有隐藏区域
        delete hiddenRanges[acc];
    } else {
        // 展开所有蛋白的所有隐藏区域
        hiddenRanges = {};
    }
    _globalEmptyCache = null;
    if (viewer) { viewer._heatCache = null; viewer.markDirty(); viewer.render(); }
    showToast(t('toast.allShown'), 'success');
}
// 8c. 特征统计面板
// ============================================

function toggleFeatureStats() {
    const body = document.getElementById('feature-stats-body');
    const select = document.getElementById('feature-stats-protein');
    if (body.style.display === 'block') {
        body.style.display = 'none';
        select.style.display = 'none';
        return;
    }
    body.style.display = 'block';
    select.style.display = proteins.length > 0 ? '' : 'none';
    renderFeatureStats();
}


function renderFeatureStats() {
    const body = document.getElementById('feature-stats-body');
    const select = document.getElementById('feature-stats-protein');
    if (proteins.length === 0) {
        body.innerHTML = '<span style="color:var(--muted)">' + t('sidebar.loadDataFirst') + '</span>';
        return;
    }

    // 更新下拉选项
    const currentVal = select.value;
    select.innerHTML = '<option value="">-- ' + t('sidebar.selectProtein') + ' --</option>';
    for (const p of proteins) {
        const sel = p.accession === currentVal ? ' selected' : '';
        select.innerHTML += `<option value="${escapeHtml(p.accession)}"${sel}>${escapeHtml(p.accession)}</option>`;
    }

    const selectedProtein = select.value;
    let html = '';
    const targetProteins = selectedProtein ? proteins.filter(p => p.accession === selectedProtein) : proteins;
    for (const p of targetProteins) {
        const seqLen = p.sequence.length || 1;
        const typeCounts = {};
        let total = 0;
        for (const f of p.features) {
            if (!typeCounts[f.type]) typeCounts[f.type] = { count: 0, coverage: 0 };
            typeCounts[f.type].count++;
            total++;
            const cat = f.category || categorizeFeature(f);
            if (cat === 'region' && f.start && f.end) {
                typeCounts[f.type].coverage += (f.end - f.start + 1);
            } else if (cat === 'bridge' && f.start && f.end) {
                typeCounts[f.type].coverage += 2;
            } else {
                typeCounts[f.type].coverage += 1;
            }
        }

        html += `<div style="margin-bottom:10px;padding:8px;background:var(--bg2);border-radius:6px;border:1px solid var(--border);">`;
        html += `<div style="font-weight:600;color:var(--fg);font-size:13px;margin-bottom:4px;">${p.accession}</div>`;
        html += `<div style="color:var(--muted);font-size:11px;margin-bottom:6px;">${t('stats.sequence')}: ${seqLen} aa · ${t('stats.features')}: ${total}</div>`;

        const sorted = Object.entries(typeCounts).sort((a, b) => b[1].count - a[1].count);
        for (const [type, info] of sorted) {
            const color = FEATURE_COLORS[type] || '#64748b';
            const covPct = (info.coverage / seqLen * 100).toFixed(1);
            html += `<div style="display:flex;align-items:center;gap:6px;padding:2px 0;">`;
            html += `<span style="width:8px;height:8px;border-radius:2px;background:${color};flex-shrink:0;"></span>`;
            html += `<span style="flex:1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${escapeHtml(typeof tFeatType === 'function' ? tFeatType(type) : type)}</span>`;
            html += `<span style="color:var(--muted);font-family:'JetBrains Mono',monospace;font-size:11px;">${info.count}×</span>`;
            html += `<span style="color:var(--accent);font-family:'JetBrains Mono',monospace;font-size:11px;">${covPct}%</span>`;
            html += `</div>`;
        }
        html += `</div>`;
    }
    body.innerHTML = html;
}


function refreshFeatureStats() {
    const body = document.getElementById('feature-stats-body');
    if (body.style.display !== 'block') return;
    renderFeatureStats();
}

// ============================================
// 9. 序列对齐功能
// ============================================

function showHideRegionDialog() {
    const modal = document.getElementById('modal-overlay');
    document.getElementById('modal-title').textContent = t('feat.hideRangeTitle');
    const html = `
        <div style="padding:16px;">
            <label for="hide-range-protein" style="display:block;margin-bottom:6px;font-size:13px;color:var(--fg2);" data-i18n="feat.hideRangeProtein">${t('feat.hideRangeProtein')}</label>
            <select id="hide-range-protein" style="width:100%;padding:8px;margin-bottom:12px;background:var(--bg2);border:1px solid var(--border2);border-radius:6px;color:var(--fg);font-size:13px;">
                ${proteins.map(p => `<option value="${escapeHtml(p.accession)}">${escapeHtml(p.accession)} — ${escapeHtml(p.name || '')}</option>`).join('')}
            </select>
            <div style="display:flex;gap:8px;margin-bottom:12px;">
                <div style="flex:1;">
                    <label for="hide-range-start" style="display:block;margin-bottom:4px;font-size:12px;color:var(--fg2);" data-i18n="feat.hideRangeStart">${t('feat.hideRangeStart')}</label>
                    <input type="number" id="hide-range-start" min="1" style="width:100%;padding:8px;background:var(--bg2);border:1px solid var(--border2);border-radius:6px;color:var(--fg);font-size:13px;box-sizing:border-box;">
                </div>
                <div style="flex:1;">
                    <label for="hide-range-end" style="display:block;margin-bottom:4px;font-size:12px;color:var(--fg2);" data-i18n="feat.hideRangeEnd">${t('feat.hideRangeEnd')}</label>
                    <input type="number" id="hide-range-end" min="1" style="width:100%;padding:8px;background:var(--bg2);border:1px solid var(--border2);border-radius:6px;color:var(--fg);font-size:13px;box-sizing:border-box;">
                </div>
            </div>
            <button onclick="doHideRegion()" style="width:100%;padding:10px;background:var(--accent-bg-light);border:1px solid var(--accent-border-light);border-radius:6px;color:var(--accent);font-size:13px;font-weight:600;cursor:pointer;"><i class="fas fa-eye-slash"></i> <span data-i18n="feat.hideRangeBtn">${t('feat.hideRangeBtn')}</span></button>
        </div>`;
    document.getElementById('sim-matrix-container').innerHTML = html;
    modal.classList.add('open');
    window._activeModalType = 'hideRegion';
    window._activeModalTitleKey = 'feat.hideRangeTitle';
}


function doHideRegion() {
    const acc = document.getElementById('hide-range-protein').value;
    const start = parseInt(document.getElementById('hide-range-start').value);
    const end = parseInt(document.getElementById('hide-range-end').value);
    if (!acc || isNaN(start) || isNaN(end) || start < 1 || end < 1) {
        showToast(t('toast.invalidRange'), 'warn');
        return;
    }
    const p = proteins.find(x => x.accession === acc);
    if (!p) { showToast(t('toast.proteinNotFound'), 'error'); return; }
    if (start > p.sequence.length || end > p.sequence.length) {
        showToast(t('toast.coordOutOfRange').replace('{n}', p.sequence.length), 'warn');
        return;
    }
    // 模拟框选后隐藏（转换为 0-based 内部坐标）
    const s = Math.min(start, end) - 1;
    const e = Math.max(start, end) - 1;
    closeModal();
    // 直接在 hideSelectedRegion 的代码逻辑上操作
    if (!hiddenRanges[acc]) hiddenRanges[acc] = [];
    const totalHidden = [...hiddenRanges[acc], [s, e]].reduce((n, [ss, ee]) => n + (ee - ss + 1), 0);
    if (totalHidden >= p.sequence.length) { showToast(t('toast.cannotHideAll'), 'warn'); return; }
    if (typeof pushUndoState === 'function') pushUndoState();
    _globalEmptyCache = null;
    hiddenRanges[acc].push([s, e]);
    hiddenRanges[acc].sort((a, b) => a[0] - b[0]);
    const merged = [];
    for (const r of hiddenRanges[acc]) {
        const last = merged[merged.length - 1];
        if (last && r[0] <= last[1] + 1) last[1] = Math.max(last[1], r[1]);
        else merged.push([...r]);
    }
    hiddenRanges[acc] = merged;
    if (viewer) { viewer._heatCache = null; viewer.markDirty(); viewer.render(); }
    showToast(t('toast.regionHidden') + ' ' + acc + ' ' + (s + 1) + '-' + (e + 1), 'success', 2000);
}

// ====== 特征类型展示对话框 ======
// 所有已知特征类型分类

const KNOWN_FEATURE_TYPES = {
    'region': ['Chain', 'Domain', 'Region', 'Coiled coil', 'Transmembrane', 'Topological domain',
               'Intramembrane', 'Repeat', 'Zinc finger', 'Signal peptide', 'Propeptide', 'Peptide',
               'Compositional bias', 'Motif'],
    'point': ['Active site', 'Binding site', 'Site', 'Metal binding', 'Modified residue',
              'Lipidation', 'Glycosylation', 'Disulfide bond', 'Cross-link'],
    'manual': ['标签', '替换', '缺失', '截断', 'ncAA'],
};


function showFeatureTypeDialog() {
    const hidden = window._hiddenFeatureTypes || new Set();
    // 中文翻译
    const typeNames = {
        'Chain': '多肽链', 'Domain': '结构域', 'Region': '区域', 'Coiled coil': '卷曲螺旋',
        'Transmembrane': '跨膜区', 'Topological domain': '拓扑结构域', 'Intramembrane': '膜内区',
        'Repeat': '重复', 'Zinc finger': '锌指', 'Signal peptide': '信号肽',
        'Propeptide': '前肽', 'Peptide': '肽段', 'Compositional bias': '组成偏向', 'Motif': '基序',
        'Active site': '活性位点', 'Binding site': '结合位点', 'Site': '位点',
        'Metal binding': '金属结合', 'Modified residue': '修饰残基', 'Lipidation': '脂化',
        'Glycosylation': '糖基化', 'Disulfide bond': '二硫键', 'Cross-link': '交联',
        '标签': '标签', '替换': '替换', '缺失': '缺失', '截断': '截断', 'ncAA': '非天然氨基酸',
    };
    const typeNamesEn = {
        '标签': 'Tag', '替换': 'Replacement', '缺失': 'Deletion', '截断': 'Truncation', 'ncAA': 'ncAA',
    };
    const isZh = (typeof currentLang === 'function' ? currentLang() : 'zh') === 'zh';
    const catLabels = isZh
        ? { region: '📐 区域特征', point: '📍 点位特征', manual: '✏️ 手动特征' }
        : { region: '📐 Region', point: '📍 Point', manual: '✏️ Manual' };
    let html = '<div style="padding:16px;display:flex;flex-direction:column;max-height:60vh;"><p style="font-size:13px;color:var(--fg2);margin-bottom:12px;">' + t('feat.typeVisDesc') + '</p>';
    html += '<div style="flex:1;overflow-y:auto;column-count:2;column-gap:20px;">';
    for (const [cat, types] of Object.entries(KNOWN_FEATURE_TYPES)) {
        const catLabel = catLabels[cat];
        html += '<div style="break-inside:avoid;margin-bottom:8px;"><div style="font-weight:600;font-size:12px;color:var(--fg);margin-bottom:4px;">' + catLabel + '</div>';
        for (const type of types) {
            const isHidden = hidden.has(type);
            const displayName = isZh ? (typeNames[type] || type) : (typeNamesEn[type] || type);
            html += '<label style="display:flex;align-items:center;gap:4px;margin-bottom:2px;padding:2px 4px;border-radius:3px;cursor:pointer;font-size:11px;color:var(--fg2);">'
                + '<input type="checkbox" ' + (isHidden ? '' : 'checked') + ' data-feat-type="' + type + '" style="width:12px;height:12px;cursor:pointer;">'
                + '<span>' + displayName + '</span></label>';
        }
        html += '</div>';
    }
    html += '</div>'; // end scrollable
    html += '<div style="margin-top:12px;padding-top:12px;border-top:1px solid var(--border);display:flex;gap:8px;flex-shrink:0;">'
        + '<button onclick="applyFeatureTypeVisibility()" style="flex:1;padding:10px;background:var(--accent-bg-light);border:1px solid var(--accent-border-light);border-radius:6px;color:var(--accent);font-size:13px;font-weight:600;cursor:pointer;"><i class="fas fa-check"></i> ' + t('feat.confirm') + '</button>'
        + '<button onclick="closeModal()" style="flex:1;padding:10px;background:var(--bg2);border:1px solid var(--border2);border-radius:6px;color:var(--fg2);font-size:13px;cursor:pointer;">' + t('copybar.cancel') + '</button></div>';
    html += '</div>';
    document.getElementById('modal-title').textContent = t('feat.typeVisTitle');
    document.getElementById('sim-matrix-container').innerHTML = html;
    document.getElementById('modal-overlay').classList.add('open');
    window._activeModalType = 'featureType';
    window._activeModalTitleKey = 'feat.typeVisTitle';
}


function applyFeatureTypeVisibility() {
    const hidden = new Set();
    document.querySelectorAll('[data-feat-type]').forEach(cb => {
        if (!cb.checked) hidden.add(cb.dataset.featType);
    });
    window._hiddenFeatureTypes = hidden;
    if (viewer) viewer.markDirty();
    closeModal();
    showToast(hidden.size > 0 ? t('toast.featureTypesHidden').replace('{n}', hidden.size) : t('toast.featureTypesShown'), 'success');
}

// 检查某特征类型是否被用户隐藏

function isFeatureTypeHidden(type) {
    const hidden = window._hiddenFeatureTypes;
    if (!hidden || hidden.size === 0) return false;
    // 手动特征类型（标签/替换/缺失/截断/ncAA）通过关键词匹配
    if (type.startsWith('标签') || type === '替换' || type === '缺失' || type === '截断' || type.startsWith('ncAA')) {
        return hidden.has('标签') || hidden.has('替换') || hidden.has('缺失') || hidden.has('截断') || hidden.has('ncAA');
    }
    return hidden.has(type);
}

