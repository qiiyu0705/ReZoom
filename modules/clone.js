// ====== 工作序列 ======
// 注意：此文件与 viewer.js 共享函数名，但 viewer.js 加载更晚。
// 当前 viewer.js 中的版本是实际运行版本。
// 以下函数从 viewer.js 移至此处（保持内容不变）。

function generateWorkingSequence(protein) {
    let seq = protein.sequence.split('');
    // 收集所有序列修改特征（含未提交的标签）
    const mods = [];
    // 先处理已保存的手动特征
    for (const f of protein.features) {
        if (!f.manual) continue;
        if (f.replacedWith && f.start === f.end) {
            mods.push({ type: 'replace', pos: f.start - 1, val: f.replacedWith });
        } else if (f.insertSeq) {
            let insPos;
            if (f.tagPos === 'N') insPos = 0;
            else if (f.tagPos === 'C') insPos = seq.length;
            else insPos = f.start;
            mods.push({ type: 'insert', pos: insPos, val: f.insertSeq });
        }
        // 缺失/截断：方案 B 标记模式，不修改序列
    }
    // 处理暂存标签
    if (protein._pendingTags) {
        for (const f of protein._pendingTags) {
            let insPos;
            if (f.tagPos === 'N') insPos = 0;
            else if (f.tagPos === 'C') insPos = seq.length;
            else insPos = f.start;
            mods.push({ type: 'insert', pos: insPos, val: f.insertSeq });
        }
    }
    // 从右向左应用修改以保持索引正确（方案 B：仅替换和标签影响序列）
    mods.sort((a, b) => {
        const aPos = a.type === 'replace' ? a.pos : a.pos;
        const bPos = b.type === 'replace' ? b.pos : b.pos;
        return bPos - aPos;
    });
    for (const m of mods) {
        if (m.type === 'replace') seq[m.pos] = m.val;
        else if (m.type === 'insert') seq.splice(m.pos, 0, ...m.val.split(''));
    }
    return seq.join('');
}

// 计算每个原始位置的累计偏移量（方案 B：仅标签插入影响偏移）


function computePositionOffsets(seqLen, mods) {
    const insertMods = mods.filter(m => m.type === 'insert').sort((a, b) => a.pos - b.pos);
    const offsets = new Array(seqLen).fill(0);
    let cumOffset = 0;
    for (const m of insertMods) {
        cumOffset += m.val.length;
        for (let i = m.pos + 1; i < seqLen; i++) offsets[i] = cumOffset;
    }
    return { offsets, truncateAt: seqLen };
}



// 旧模型迁移 migrateLegacyNonsenseMods() 已抽到 modules/nonsense-tag.js（v1.1 默认不构建）；
// recomputeWorkingFeatures 入口处的调用由 window.REZOOM_HAS_NONSENSE 守卫。


// 从「父序列 + 修改列表」整体重算工作序列的序列与特征（标签偏移独立计算）。
// 这样插入/删除标签时，其它特征坐标由重算统一得到，删除标签即自动回退，多标签不串扰。
function recomputeWorkingFeatures(p) {
    const parent = proteins.find(x => x.accession === p.parentAccession);
    if (!parent) return;
    const parentSeq = parent.sequence;
    if (window.REZOOM_HAS_NONSENSE) migrateLegacyNonsenseMods(p._mods);
    const mods = p._mods || [];
    const insertMods = mods.filter(m => m.type === 'insert' && !m.isNonsense);
    // 1) 重建序列（从右往左应用，保持索引稳定）
    let seq = parentSeq.split('');
    const seqMods = [...mods].sort((a, b) => b.pos - a.pos);
    for (const m of seqMods) {
        if (m.type === 'replace') seq[m.pos] = m.val;
        else if (m.type === 'insert') seq.splice(m.pos, 0, ...m.val.split(''));
        // 缺失/截断：标记模式（方案 B），不修改序列 —— 残基保留、由 viewer 加删除线；
        // 仅反向翻译（reverseTranslate 带 applyDel）通过 features 真正跳过对应密码子。
        // else if (m.type === 'delete') seq.splice(m.pos, m.end - m.pos + 1);
        // else if (m.type === 'truncate') seq = seq.slice(0, m.pos);
    }
    p.sequence = seq.join('');
    // 2) 特征偏移（仅标签插入影响偏移）
    const { offsets, truncateAt } = computePositionOffsets(parentSeq.length, mods);
    const wsLen = p.sequence.length;
    // 计算每个标签在工作序列中的区间（增量累积，避免 offsets 越界）
    const tagRanges = [];
    let cum = 0;
    const sortedInserts = [...insertMods].sort((a, b) => a.pos - b.pos);
    for (const m of sortedInserts) {
        const wStart = m.pos + cum + 1;
        const wEnd = wStart + m.val.length - 1;
        tagRanges.push({ start: wStart, end: wEnd, mod: m });
        cum += m.val.length;
    }
    // 2b-1) 无义标签间隔区（非翻译 DNA，贡献 0 个 AA；不进序列，仅记元数据供渲染/反向翻译）
    // 与插入标签共用同一 pos 坐标系：按父坐标 pos 排序，累积之前插入的 AA 长度得到 WS 坐标。
    // v1.1：仅在启用无义标签（rebuild INCLUDE_NONSENSE=True）时构建；否则置空，功能完全关闭。
    let nonsenseGaps = [];
    if (window.REZOOM_HAS_NONSENSE) {
        const posMods = [...mods].filter(m => m.type === 'insert' || m.type === 'nonsense').sort((a, b) => a.pos - b.pos);
        let cumIns = 0;
        for (const m of posMods) {
            if (m.type === 'insert') { cumIns += m.val.length; continue; }
            // 无义：gap 插入在父坐标 pos 之前（pos 为 0-based 插入点），WS 残基索引 = pos-1 + 之前插入长度
            const afterResidue = m.pos - 1 + cumIns; // -1 表示 N 端之前
            nonsenseGaps.push({
                afterResidue, dna: m.nonsenseDNA || '',
                cols: (m.nonsenseDNA ? m.nonsenseDNA.length : 0) / 3,
                featureId: m.featureId, desc: m.tagDesc || '',
            });
        }
    }
    p._nonsenseGaps = nonsenseGaps;
    const out = [];
    // 2a) 继承 / 标注特征（父坐标）→ 偏移 + 跨标签拆分
    for (const f of (p._baseFeatures || [])) {
        let s = f.start, e = f.end;
        if (f.start > truncateAt) continue;
        if (f.end > truncateAt) e = truncateAt;
        const oStart = offsets[f.start - 1];
        const oEnd = offsets[f.end - 1];
        if (oStart !== null && oStart !== undefined) s = f.start + oStart;
        if (oEnd !== null && oEnd !== undefined) e = f.end + oEnd;
        s = Math.max(1, s); e = Math.min(wsLen, e);
        if (s > e) continue;
        let segs = [{ start: s, end: e }];
        for (const tr of tagRanges) {
            const next = [];
            for (const seg of segs) {
                if (seg.end < tr.start || seg.start > tr.end) next.push(seg);
                else {
                    if (seg.start < tr.start) next.push({ start: seg.start, end: tr.start - 1 });
                    if (seg.end > tr.end) next.push({ start: tr.end + 1, end: seg.end });
                }
            }
            segs = next;
        }
        for (const seg of segs) out.push({ ...f, start: seg.start, end: seg.end });
    }
    // 2b) 标签特征（由插入 mod 派生）
    for (const tr of tagRanges) {
        const m = tr.mod;
        out.push({
            type: m.tagType || '标签',
            start: tr.start, end: tr.end,
            description: m.tagDesc || '',
            category: 'region', manual: true,
            featureId: m.featureId,
            insertSeq: m.val, tagPos: m.tagPos,
            stopCodon: m.stopCodon || null,
            isNonsense: m.isNonsense || false,
        });
    }
    // 2b-2) 无义标签特征（仅面板/详情用；画布间隔块由 _nonsenseGaps 绘制，不占残基号）
    if (window.REZOOM_HAS_NONSENSE) {
        for (const g of nonsenseGaps) {
            if (!g.dna) continue;
            out.push({
                type: '无义标签',
                start: Math.max(1, g.afterResidue + 1), end: Math.max(1, g.afterResidue + 1),
                description: g.desc || g.dna, category: 'nonsense', manual: true,
                // 必须回填 mod 的 featureId，否则特征列表的删除按钮无法定位到对应 mod
                featureId: g.featureId || ('nonsense-' + p.accession + '-' + g.afterResidue),
                isNonsense: true, nonsenseDNA: g.dna, gapCols: g.cols,
            });
        }
    }
    p.features = out;
}

function addWorkingSequenceProtein(protein) {
    const accMut = sanitizeAccession(protein.accession + '_mut');
    if (proteins.find(p => p.accession === accMut)) {
        showToast(t('toast.wsExists'), 'warn');
        return;
    }
    // 记录撤销快照（M-1：创建工作序列应可撤销）
    if (typeof pushUndoState === 'function') pushUndoState();
    // 收集修改列表（父坐标）
    const mods = [];
    for (const f of protein.features) {
        if (!f.manual) continue;
        if (f.replacedWith && f.start === f.end) {
            mods.push({ type: 'replace', pos: f.start - 1, val: f.replacedWith, featureId: f.featureId });
        } else if (f.insertSeq) {
            let insPos;
            if (f.tagPos === 'N') insPos = 0;
            else if (f.tagPos === 'C') insPos = protein.sequence.length;
            else insPos = f.start - 1;
            mods.push({ type: 'insert', pos: insPos, val: f.insertSeq, featureId: f.featureId, tagType: f.type, tagDesc: f.description, tagPos: f.tagPos, stopCodon: f.stopCodon, isNonsense: f.isNonsense });
        } else if (f.type === '缺失') {
            // 缺失 = 标记模式（方案 B）：保留带删除线的残基、不真正删除序列，
            // recomputeWorkingFeatures 的 delete 分支为 no-op，故不再推 mods（L-12）
        } else if (f.type === '截断') {
            // 截断 = 标记模式：保留带删除线的残基、不真正截断，故不再推 mods（L-12）
        }
    }
    if (protein._pendingTags) {
        for (const f of protein._pendingTags) {
            let insPos;
            if (f.tagPos === 'N') insPos = 0;
            else if (f.tagPos === 'C') insPos = protein.sequence.length;
            else insPos = f.start - 1;
            const fid = 'tag-' + Date.now() + '-' + Math.random().toString(36).slice(2, 6);
            mods.push({ type: 'insert', pos: insPos, val: f.insertSeq, featureId: fid, tagType: f.type, tagDesc: f.description, tagPos: f.tagPos, stopCodon: f.stopCodon, isNonsense: f.isNonsense });
        }
    }
    const mutProtein = {
        name: sanitizeName(protein.name || protein.accession) + ' (mut)',
        accession: accMut,
        sequence: protein.sequence,
        features: [],
        isWorkingSeq: true,
        parentAccession: protein.accession,
        _mods: mods,
        // 标记型特征（缺失/截断/替换）需保留，使其在后代工作序列上仍渲染（删除线/括号）；
        // 标签（insertSeq）由 _mods 重派生，不在此复制（避免重复）。
        _baseFeatures: protein.features.filter(f =>
            !f.manual ||
            f.type === '缺失' || f.type === '截断' ||
            f.replacedWith
        ).map(f => ({ ...f })),
    };
    recomputeWorkingFeatures(mutProtein);
    const parentIdx = proteins.indexOf(protein);
    proteins.splice(parentIdx + 1, 0, mutProtein);
    sequenceAlignment[accMut] = 0;
    delete protein._pendingTags; // 清理暂存标签
    updateProteinList();
    if (viewer) viewer.fitToView();
    showToast('✅ ' + t('toast.wsCreated') + ' ' + accMut + '（' + mutProtein.sequence.length + 'aa）', 'success');
}



function rebuildWorkingSequence(protein) {
    // 删除旧的工作序列
    const oldIdx = proteins.findIndex(x => x.isWorkingSeq && x.parentAccession === protein.accession);
    if (oldIdx >= 0) {
        delete sequenceAlignment[proteins[oldIdx].accession];
        proteins.splice(oldIdx, 1);
    }
    addWorkingSequenceProtein(protein);
    if (viewer) { viewer._heatCache = null; viewer.render(); }
    showToast(t('toast.wsUpdated'), 'success');
}



function promptCreateWorkingSequence(protein) {
    if (proteins.find(p => p.isWorkingSeq && p.parentAccession === protein.accession)) return;
    if (!confirm(t('ws.confirmTitle'))) return;
    addWorkingSequenceProtein(protein);
}
// 4a. 手动特征持久化 + 特征定位
// ============================================


function openClonePanel() {
    const body = document.getElementById('clone-panel');
    if (!body) return;
    body.innerHTML = '';

    let html = '<div style="padding:4px 0;font-size:13px;">';

    // 选择目标蛋白
    html += `<label for="clone-target" style="display:block;margin-bottom:4px;color:var(--fg2);font-size:12px;">${t('clone.targetProtein')}</label>`;
    html += '<select id="clone-target" style="width:100%;padding:6px 8px;margin-bottom:10px;background:var(--bg2);border:1px solid var(--border2);border-radius:6px;color:var(--fg);font-size:12px;">';
    for (const p of proteins) {
        if (p.isWorkingSeq) continue;
        html += `<option value="${escapeHtml(p.accession)}">${escapeHtml(p.accession)} — ${escapeHtml(p.name || '')}</option>`;
    }
    html += '</select>';

    // 现有工作序列
    const wsProteins = proteins.filter(p => p.isWorkingSeq);
    if (wsProteins.length > 0) {
        html += '<div style="margin-bottom:10px;padding:8px;background:var(--accent-bg-subtle);border:1px solid var(--accent-bg-intense);border-radius:6px;">';
        html += `<div style="font-size:12px;color:var(--accent);margin-bottom:4px;"><i class="fas fa-check-circle"></i> ${t('clone.workingSeq')}</div>`;
        for (const wp of wsProteins) {
            const parent = proteins.find(p => p.accession === wp.parentAccession);
            const diff = wp.sequence.length - (parent?.sequence.length || 0);
            html += `<div style="font-size:12px;color:var(--fg2);display:flex;justify-content:space-between;align-items:center;">`;
            html += `<span>${escapeHtml(wp.accession)} (${wp.sequence.length}aa${diff > 0 ? ', +' + diff : diff < 0 ? ', ' + diff : ''})</span>`;
            html += `<span><button onclick="exportWorkingSeqFASTA(${escapeHtml(JSON.stringify(wp.accession))})" style="background:none;border:none;color:var(--accent);cursor:pointer;font-size:12px;padding:4px 7px;margin:0 1px;" title="${t('clone.exportFASTA')}"><i class="fas fa-file-lines"></i></button>`;
            html += `<button onclick="exportWorkingSeqJSON(${escapeHtml(JSON.stringify(wp.accession))})" style="background:none;border:none;color:var(--accent);cursor:pointer;font-size:12px;padding:4px 7px;margin:0 1px;" title="${t('clone.exportJSON')}"><i class="fas fa-file-code"></i></button>`;
            html += `<button onclick="removeWorkingSeq(${escapeHtml(JSON.stringify(wp.accession))})" style="background:none;border:none;color:var(--danger);cursor:pointer;font-size:12px;padding:4px 7px;margin:0 1px;" title="${t('clone.delete')}"><i class="fas fa-trash-can"></i></button></span></div>`;
        }
        html += '</div>';
    }

    // 按钮：创建/重置工作序列
    html += `<button onclick="doCreateWorkingSeq()" id="ws-toggle-btn" style="width:100%;padding:8px;margin-bottom:6px;background:var(--accent-bg-light);border:1px solid var(--accent-border-light);border-radius:6px;color:var(--accent);font-size:12px;cursor:pointer;"><i class="fas fa-plus-circle"></i> ${t('clone.createWS')}</button>`;

    // 导出按钮
    html += '<div style="display:flex;gap:6px;margin-bottom:8px;">';
    html += `<button onclick="exportWorkingSeqFASTA()" style="flex:1;padding:8px;background:var(--bg2);border:1px solid var(--border2);border-radius:6px;color:var(--fg2);font-size:12px;cursor:pointer;"><i class="fas fa-file-lines"></i> ${t('clone.exportFASTA')}</button>`;
    html += `<button onclick="exportWorkingSeqJSON()" style="flex:1;padding:8px;background:var(--bg2);border:1px solid var(--border2);border-radius:6px;color:var(--fg2);font-size:12px;cursor:pointer;"><i class="fas fa-file-code"></i> ${t('clone.exportJSON')}</button>`;
    html += '</div>';

    // 反向翻译
    html += `<details style="margin-top:6px;"><summary style="cursor:pointer;font-size:12px;color:var(--accent);"><i class="fas fa-arrow-right-arrow-left"></i> ${t('clone.reverseTranslate')}</summary>`;
    html += '<div style="margin-top:8px;padding:8px;background:var(--bg2);border-radius:6px;">';
    html += `<label for="revtrans-target" style="display:block;margin-bottom:4px;color:var(--fg2);font-size:12px;">${t('clone.selectWS')}</label>`;
    html += '<select id="revtrans-target" style="width:100%;padding:6px 8px;margin-bottom:8px;background:var(--bg2);border:1px solid var(--border2);border-radius:6px;color:var(--fg);font-size:12px;">';
    for (const wp of wsProteins) {
        html += `<option value="${escapeHtml(wp.accession)}">${escapeHtml(wp.accession)}</option>`;
    }
    html += '</select>';
    html += `<button onclick="reverseTranslate()" style="width:100%;padding:8px;background:var(--accent-bg-light);border:1px solid var(--accent-border-light);border-radius:6px;color:var(--accent);font-size:12px;cursor:pointer;"><i class="fas fa-dna"></i> ${t('clone.doRevTrans')}</button>`;
    html += '<label style="display:flex;align-items:center;gap:4px;margin-top:6px;font-size:10px;color:var(--muted);cursor:pointer;"><input type="checkbox" id="revtrans-apply-del" checked> ' + t('clone.applyDeletions') + '</label>';
    html += '<div id="revtrans-result" style="margin-top:8px;font-size:11px;color:var(--fg2);word-break:break-all;font-family:JetBrains Mono,monospace;max-height:200px;overflow-y:auto;display:none;"></div>';
    html += '</details>';

    // 设计引物（amplify 模式；agent 也支持 mutagenesis，UI 提供基础入口保证功能可发现）
    html += `<details style="margin-top:6px;"><summary style="cursor:pointer;font-size:12px;color:var(--accent);"><i class="fas fa-print"></i> ${t('clone.designPrimer')}</summary>`;
    html += '<div style="margin-top:8px;padding:8px;background:var(--bg2);border-radius:6px;">';
    html += `<label for="primer-target" style="display:block;margin-bottom:4px;color:var(--fg2);font-size:12px;">${t('clone.primerTarget')}</label>`;
    html += '<select id="primer-target" style="width:100%;padding:6px 8px;margin-bottom:8px;background:var(--bg2);border:1px solid var(--border2);border-radius:6px;color:var(--fg);font-size:12px;">';
    const primerTargets = [...proteins.filter(p => p.isWorkingSeq), ...proteins.filter(p => !p.isWorkingSeq)];
    for (const pt of primerTargets) {
        html += `<option value="${escapeHtml(pt.accession)}">${escapeHtml(pt.accession)}${pt.isWorkingSeq ? ' (WS)' : ''} — ${escapeHtml((pt.name || '').slice(0, 40))}</option>`;
    }
    html += '</select>';
    html += `<label for="primer-region" style="display:block;margin-bottom:4px;color:var(--fg2);font-size:12px;">${t('clone.primerRegion')}</label>`;
    html += '<input id="primer-region" type="text" placeholder="300-600" style="width:100%;padding:6px 8px;margin-bottom:8px;background:var(--bg2);border:1px solid var(--border2);border-radius:6px;color:var(--fg);font-size:12px;box-sizing:border-box;">';
    html += `<button onclick="designPrimerUI()" style="width:100%;padding:8px;background:var(--accent-bg-light);border:1px solid var(--accent-border-light);border-radius:6px;color:var(--accent);font-size:12px;cursor:pointer;"><i class="fas fa-print"></i> ${t('clone.primerDo')}</button>`;
    html += '<div id="primer-result" style="margin-top:8px;font-size:11px;color:var(--fg2);display:none;"></div>';
    html += '</div>';
    html += '</details>';

    // 理化性质（纯氨基酸确定性计算，与 agent 工具 computeProteinProps 同源 modules/biochem.js）
    html += `<details style="margin-top:6px;"><summary style="cursor:pointer;font-size:12px;color:var(--accent);"><i class="fas fa-scale-balanced"></i> ${t('clone.biochemProps')}</summary>`;
    html += '<div style="margin-top:8px;padding:8px;background:var(--bg2);border-radius:6px;">';
    html += `<label for="biochem-target" style="display:block;margin-bottom:4px;color:var(--fg2);font-size:12px;">${t('clone.biochemTarget')}</label>`;
    html += '<select id="biochem-target" style="width:100%;padding:6px 8px;margin-bottom:8px;background:var(--bg2);border:1px solid var(--border2);border-radius:6px;color:var(--fg);font-size:12px;">';
    for (const bt of primerTargets) {
        html += `<option value="${escapeHtml(bt.accession)}">${escapeHtml(bt.accession)}${bt.isWorkingSeq ? ' (WS)' : ''} — ${escapeHtml((bt.name || '').slice(0, 40))}</option>`;
    }
    html += '</select>';
    html += `<button onclick="biochemPropsUI()" style="width:100%;padding:8px;background:var(--accent-bg-light);border:1px solid var(--accent-border-light);border-radius:6px;color:var(--accent);font-size:12px;cursor:pointer;"><i class="fas fa-calculator"></i> ${t('clone.biochemDo')}</button>`;
    html += '<div id="biochem-result" style="margin-top:8px;font-size:11px;color:var(--fg2);display:none;"></div>';
    html += '</div>';
    html += '</details>';

    html += '</div>';
    body.innerHTML = html;
    updateWSToggleBtn();
}

/**
 * 设计引物（UI 入口，amplify 模式）。
 * 调 window.designPrimer（真实生化计算：SantaLucia NN Tm + 质量检查），
 * 渲染 F/R 引物序列 / Tm / GC / 长度 / 质量警告。
 * 注：mutagenesis（定点突变引物）请通过 AI Agent 调用 designPrimer 工具。
 */
function designPrimerUI() {
    const acc = document.getElementById('primer-target')?.value;
    const box = document.getElementById('primer-result');
    if (!acc || !box) {
        showToast(t('clone.primerNoTarget'), 'warn');
        return;
    }
    const region = (document.getElementById('primer-region')?.value || '').trim();
    let res;
    try {
        res = window.designPrimer({ target: acc, region: region || undefined, mode: 'amplify' });
    } catch (e) {
        res = { error: e.message };
    }
    box.style.display = 'block';
    if (!res || res.error) {
        box.innerHTML = '<span style="color:var(--danger);">' + t('clone.primerFail') + ': ' + escapeHtml(res.error || '') + '</span>';
        return;
    }
    const f = res.forward, r = res.reverse;
    const row = (label, p) =>
        '<div style="margin-bottom:8px;">' +
        '<div style="font-size:11px;color:var(--fg2);margin-bottom:2px;">' + label +
        ' &nbsp;<span style="color:var(--muted);">' + t('clone.primerLen') + ' ' + p.len + 'nt · Tm ' + p.tm + '°C · GC ' + p.gc + '%</span></div>' +
        '<div style="font-family:JetBrains Mono,monospace;font-size:12px;color:var(--fg);word-break:break-all;background:var(--bg);padding:6px 8px;border-radius:4px;border:1px solid var(--border2);user-select:all;">' + p.seq + '</div>' +
        '</div>';
    let h = row(t('clone.primerFwd'), f) + row(t('clone.primerRev'), r);
    h += '<div style="font-size:11px;color:var(--muted);margin-bottom:4px;">' + t('clone.primerAmplicon') + ': ' + res.ampliconLen + ' bp</div>';
    if (res.quality && res.quality.ok) {
        h += '<div style="font-size:11px;color:var(--ok,#4caf50);"><i class="fas fa-check-circle"></i> ' + t('clone.primerQualityOk') + '</div>';
    }
    if (res.quality && res.quality.warnings && res.quality.warnings.length) {
        h += '<div style="font-size:11px;color:var(--warn,#e6a23c);margin-top:4px;"><i class="fas fa-triangle-exclamation"></i> ' + t('clone.primerWarnings') + ':</div>';
        h += '<ul style="margin:4px 0 0 16px;padding:0;font-size:11px;color:var(--warn,#e6a23c);">';
        for (const w of res.quality.warnings) h += '<li>' + escapeHtml(w) + '</li>';
        h += '</ul>';
    }
    box.innerHTML = h;
}

/**
 * 理化性质（UI 入口）。
 * 调 window.BIOCHEM.computeProteinProps（与 agent 工具 computeProteinProps 同源，确定性纯函数），
 * 渲染长度 / MW / pI / ε280 / GRAVY 卡片 + 纯氨基酸说明。
 */
function biochemPropsUI() {
    const acc = document.getElementById('biochem-target')?.value;
    const box = document.getElementById('biochem-result');
    if (!acc || !box) {
        showToast(t('clone.biochemNoTarget'), 'warn');
        return;
    }
    const target = proteins.find(p => p.accession === acc || p.name === acc);
    if (!target) {
        box.style.display = 'block';
        box.innerHTML = '<span style="color:var(--danger);">' + t('clone.biochemFail') + '</span>';
        return;
    }
    // 工作序列优先（含标签/突变的实际构建体）
    const ws = proteins.find(p => p.isWorkingSeq && p.parentAccession === target.accession);
    const seqObj = ws || target;
    let p;
    try {
        if (!window.BIOCHEM || !window.BIOCHEM.computeProteinProps) throw new Error('BIOCHEM module missing');
        p = window.BIOCHEM.computeProteinProps(seqObj.sequence);
    } catch (e) {
        box.style.display = 'block';
        box.innerHTML = '<span style="color:var(--danger);">' + t('clone.biochemFail') + ': ' + escapeHtml(e.message || '') + '</span>';
        return;
    }
    const card = (k, v) => '<div style="padding:6px;background:var(--bg1);border-radius:6px;">' +
        '<div style="color:var(--muted);font-size:10px;">' + k + '</div>' +
        '<div style="font-family:JetBrains Mono,monospace;color:var(--fg);font-size:12px;">' + v + '</div></div>';
    let h = (ws ? '<div style="color:var(--accent);margin-bottom:6px;font-size:11px;">' + t('clone.biochemWsNote') + '</div>' : '');
    h += '<div style="display:grid;grid-template-columns:repeat(2,1fr);gap:6px;">' +
        card(t('clone.primerLen'), p.length + ' aa') +
        card('MW', p.mw.toFixed(1) + ' Da') +
        card('MW', (p.mw / 1000).toFixed(1) + ' kDa') +
        card('pI', p.pI) +
        card('ε280', p.extinction280 + ' M⁻¹·cm⁻¹') +
        card('GRAVY', p.gravy) +
        '</div>';
    h += '<div style="margin-top:6px;font-size:10px;color:var(--muted);">' + t('clone.biochemNote') + '</div>';
    box.style.display = 'block';
    box.innerHTML = h;
}


function doCreateWorkingSeq() {
    const acc = document.getElementById('clone-target')?.value;
    if (!acc) return;
    const p = proteins.find(p => p.accession === acc);
    if (!p) return;
    // 删除旧的
    const oldIdx = proteins.findIndex(x => x.isWorkingSeq && x.parentAccession === acc);
    if (oldIdx >= 0) proteins.splice(oldIdx, 1);
    addWorkingSequenceProtein(p);
    openClonePanel(); // 刷新面板
    if (viewer) { viewer._heatCache = null; viewer.render(); }
}



function removeWorkingSeq(acc) {
    const idx = proteins.findIndex(p => p.accession === acc && p.isWorkingSeq);
    if (idx < 0) return;
    // 记录撤销快照（M-1：删除工作序列应可撤销）
    if (typeof pushUndoState === 'function') pushUndoState();
    proteins.splice(idx, 1);
    delete sequenceAlignment[acc];
    delete alignmentData[acc];   // ① 清理：与 removeFile 的"清三处"规范一致，避免残留孤儿对齐数据
    delete hiddenRanges[acc];    // ① 清理：隐藏区域同样随工作序列移除
    updateProteinList();
    openClonePanel();
    if (viewer) { viewer._heatCache = null; viewer.render(); }
    showToast(t('toast.wsDeleted'), 'success');
}



function exportWorkingSeqFASTA(acc) {
    const p = acc ? proteins.find(x => x.accession === acc) : null;
    const target = p || proteins.find(x => x.isWorkingSeq);
    if (!target) { showToast(t('toast.noWSExport'), 'warn'); return; }
    const fasta = '>' + target.accession + ' ' + (target.name || '') + '\n' + target.sequence.replace(/(.{60})/g, '$1\n') + '\n';
    downloadText(fasta, target.accession + '.fasta', 'text/plain');
    showToast(t('toast.wsExported') + ' ' + target.accession + '.fasta', 'success');
}



function exportWorkingSeqJSON(acc) {
    const p = acc ? proteins.find(x => x.accession === acc) : null;
    const target = p || proteins.find(x => x.isWorkingSeq);
    if (!target) { showToast(t('toast.noWSExport'), 'warn'); return; }
    // UniProt 特征格式（primaryAccession + location.value），与拖入的 UniProt JSON / sample_data/*.json
    // 同构，导出后可直接拖回 ReZoom 或交给其他工具处理。附加 ReZoom 扩展字段：
    //   color            自定义颜色（严格 hex，导入侧 parseUniProtJSON 同样校验后透传）
    //   replacedWith/From 替换标注（featureHasXss 覆盖，可安全往返）
    // 注意：insertSeq/tagPos 属于序列编辑操作（工作序列 _mods 模型），不属于特征注释，不在此导出——
    // 工作序列完整恢复请用快照 JSON；本文件定位是「特征注释交换格式」。
    const data = {
        entryType: 'ReZoom working sequence features',
        primaryAccession: target.accession,
        features: target.features.filter(f => f.manual).map(f => {
            const feat = {
                type: f.type,
                location: {
                    start: { value: f.start, modifier: 'EXACT' },
                    end: { value: f.end, modifier: 'EXACT' }
                },
                description: f.description || ''
            };
            if (f.color && /^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/.test(f.color)) feat.color = f.color;
            if (f.replacedWith) {
                feat.replacedWith = f.replacedWith;
                if (f.replacedFrom) feat.replacedFrom = f.replacedFrom;
            }
            return feat;
        })
    };
    downloadText(JSON.stringify(data, null, 2), target.accession + '.json', 'application/json');
    showToast(t('toast.wsExported') + ' ' + target.accession + '.json', 'success');
}



function downloadText(text, filename, mimeType) {
    const blob = new Blob([text], { type: mimeType });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url; a.download = filename;
    document.body.appendChild(a); a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
}

// ====== 反向翻译（CODON_TABLE 定义在 constants.js） ======


function reverseTranslate() {
    const acc = document.getElementById('revtrans-target')?.value;
    if (!acc) { showToast(t('toast.wsSelectFirst'), 'warn'); return; }
    const p = proteins.find(x => x.accession === acc);
    if (!p) return;
    const seq = p.sequence;
    const manualFeats = (p.features || []).filter(f => f.manual);
    const applyDel = document.getElementById('revtrans-apply-del')?.checked ?? true;

    // 缺失/截断类型的特征：应用缺失时跳过对应密码子
    const skipSet = new Set();
    if (applyDel) {
        for (const f of manualFeats) {
            if (f.type === '缺失' || f.type === 'del' || f.type === '截断') {
                for (let ai = f.start - 1; ai <= f.end - 1 && ai < seq.length; ai++) skipSet.add(ai);
            }
        }
    }

    // 无义标签间隔区（按 WS 残基索引锚定，gap 在残基之间；DNA 不翻译、0 个 AA）
    const gaps = (p._nonsenseGaps || []).map(g => ({ afterResidue: g.afterResidue, dna: g.dna || '' })).filter(g => g.dna);
    const gapAfter = new Map();
    for (const g of gaps) gapAfter.set(g.afterResidue, g.dna);

    // 构建 DNA（保留所有密码子用于注释定位，但跳过的密码子用空字符串替代）
    let dna = '';
    const aaIdxToDnaPos = new Map(); // aa索引 -> dna起始位置 (仅有效密码子)
    const gapAnn = []; // {afterResidue, bpStart, bpEnd, dna}
    const emitGap = (afterResidue) => {
        const gd = gapAfter.get(afterResidue);
        if (!gd) return;
        const bpStart = dna.length;
        dna += gd;
        gapAnn.push({ afterResidue, bpStart, bpEnd: dna.length - 1, dna: gd });
    };
    emitGap(-1); // N 端之前的 gap
    for (let i = 0; i < seq.length; i++) {
        if (!skipSet.has(i)) {
            aaIdxToDnaPos.set(i, dna.length);
            const aa = seq[i];
            // 终止密码子：使用存储的密码子（挂在残基上，与无义间隔正交）
            const stopFeat = (p.features || []).find(f => f.stopCodon && i + 1 >= f.start && i + 1 <= f.end);
            if (stopFeat) {
                dna += stopFeat.stopCodon;
            } else {
                const codons = CODON_TABLE[aa];
                const codonStr = codons && codons.length > 0 ? codons[0] : (aa === '-' ? '---' : 'NNN');
                dna += codonStr;
            }
        }
        // 残基 i 之后的 gap 始终发射（即使 i 被删除，gap 仍插在 i 之后）
        emitGap(i);
    }

    // 特征注释颜色
    function featColor(type) {
        if (type === '缺失' || type === 'del' || type === '截断') return '#ef444466';
        if (type?.startsWith('标签-') || type?.startsWith('Tag-')) return '#00d4aa44';
        if (type === '替换' || type?.startsWith('替换') || type === 'Replacement') return '#f59e0b55';
        if (type?.startsWith('ncAA-')) return '#a855f755';
        if (type === '无义标签' || type === 'nonsense') return '#94a3b855';
        return 'transparent';
    }

    // 构建密码子→特征索引（只标注非缺失的有效密码子）
    const codonFeat = new Array(seq.length).fill(null);
    for (const f of manualFeats) {
        if (skipSet.has(f.start - 1)) continue; // 跳过已应用删除的特征
        if (f.category === 'nonsense') continue; // 无义间隔由 gapAnn 单独渲染（不占残基）
        const aaStart = f.start - 1, aaEnd = f.end - 1;
        const col = featColor(f.type);
        for (let ai = aaStart; ai <= aaEnd && ai < seq.length; ai++) {
            if (!codonFeat[ai]) codonFeat[ai] = { color: col, label: (typeof tFeatType === 'function' ? tFeatType(f.type) : f.type), nonsense: !!f.isNonsense };
        }
    }

    const result = document.getElementById('revtrans-result');
    if (result) {
        result.style.display = 'block';
        let html = '<div style="margin-bottom:4px;color:var(--fg);font-weight:600">' + t('clone.dnaSeq') + ' (' + dna.length + ' bp)</div>';

        // 特征注释标签
        const annotFeats = manualFeats.filter(f => !skipSet.has(f.start - 1) && f.category !== 'nonsense');
        if (annotFeats.length > 0) {
            html += '<div style="font-size:10px;color:var(--muted);margin-bottom:6px;">' + t('clone.featureAnnotations') + ':<br>';
            for (const f of annotFeats) {
                const aaStart = f.start - 1, aaEnd = f.end - 1;
                // 计算 DNA 坐标（考虑跳过的密码子）
                const dnaStartPos = aaIdxToDnaPos.get(aaStart);
                const aaEndPos = aaEnd;
                // 找最后一个有效密码子的 DNA 位置
                let lastValidPos = -1;
                for (let ai = aaEnd; ai >= aaStart; ai--) {
                    if (aaIdxToDnaPos.has(ai)) { lastValidPos = aaIdxToDnaPos.get(ai); break; }
                }
                const dnaEndPos = lastValidPos >= 0 ? (lastValidPos + 3 - 1) : dnaStartPos + 2;
                const col = featColor(f.type);
                const typeName = (typeof tFeatType === 'function' ? tFeatType(f.type) : f.type);
                let label = escapeHtml(typeName) + ' [bp ' + (dnaStartPos !== undefined ? dnaStartPos : '?') + '-' + dnaEndPos + ']';
                if (f.description) label += ': ' + escapeHtml(typeof tTagDesc === 'function' ? tTagDesc(f.description) : f.description);
                html += '<span style="display:inline-block;padding:1px 6px;margin:2px;background:' + col + ';border:1px solid ' + col.replace('66', 'aa') + ';border-radius:3px;">' + label + '</span>';
            }
            html += '</div>';
        }
        if (gapAnn.length > 0) {
            html += '<div style="font-size:10px;color:var(--muted);margin-bottom:6px;">' + t('clone.nonsenseGaps') + ':<br>';
            for (const g of gapAnn) {
                const col = '#94a3b855';
                const label = escapeHtml(t('clone.nonsenseGap')) + ' [bp ' + g.bpStart + '-' + g.bpEnd + ']: ' + g.dna;
                html += '<span style="display:inline-block;padding:1px 6px;margin:2px;background:' + col + ';border:1px solid ' + col.replace('55', 'aa') + ';border-radius:3px;font-style:italic;">' + label + '</span>';
            }
            html += '</div>';
        }

        // 如果应用了缺失，显示提示
        if (skipSet.size > 0) {
            html += '<div style="font-size:9px;color:var(--muted);margin-bottom:4px;">' + t('clone.deletionsApplied') + ' (' + skipSet.size + ' ' + t('clone.codonsRemoved') + ')</div>';
        }

        // DNA 序列：密码子分组 + 颜色高亮 + 行号
        const codonsPerLine = 20;
        let dnaHtml = '';
        for (let lineStart = 0; lineStart < seq.length; lineStart += codonsPerLine) {
            const lineEnd = Math.min(lineStart + codonsPerLine, seq.length);
            const lineBpStart = dna.length > 0 ? 1 : 0;
            let rowLabel = '';
            // 找这一行第一个有效密码子的 DNA 位置
            for (let i = lineStart; i < lineEnd; i++) {
                if (aaIdxToDnaPos.has(i)) { rowLabel = (aaIdxToDnaPos.get(i) + 1) + ' '; break; }
            }
            if (!rowLabel) continue; // 整行都被跳过了

            dnaHtml += '<div style="font-size:10px;line-height:1.8;white-space:nowrap;">';
            dnaHtml += '<span style="display:inline-block;width:28px;text-align:right;color:var(--muted);font-size:9px;margin-right:4px;">' + rowLabel + '</span>';
            if (lineStart === 0 && gapAfter.has(-1)) {
                const gd = gapAfter.get(-1);
                const gCodon = dna.slice(0, gd.length);
                dnaHtml += '<span style="display:inline-block;padding:0 1px;background:#94a3b844;border:1px solid #94a3b8aa;border-radius:2px;cursor:default;font-style:italic;" title="' + escapeHtml(t('clone.nonsenseGap') + ' ' + gd) + '">' + gCodon + '</span>';
            }
            for (let i = lineStart; i < lineEnd; i++) {
                if (skipSet.has(i)) continue; // 跳过的密码子不显示
                const dnaStart = aaIdxToDnaPos.get(i);
                const feat = codonFeat[i];
                const codon = dna.slice(dnaStart, dnaStart + 3);
                const bg = feat ? feat.color : 'transparent';
                const border = feat ? '1px solid ' + feat.color.replace('66', 'aa') : '1px solid transparent';
                const title = feat ? (feat.label + ' @aa' + (i + 1)) : '';
                dnaHtml += '<span style="display:inline-block;padding:0 1px;background:' + bg + ';border:' + border + ';border-radius:2px;cursor:default;" title="' + escapeHtml(title) + '">' + codon + '</span>';
                // 残基 i 之后的无义间隔区：独立斜纹块（DNA 不翻译）
                if (gapAfter.has(i)) {
                    const gd = gapAfter.get(i);
                    const gStart = dnaStart + 3;
                    const gCodon = dna.slice(gStart, gStart + gd.length);
                    dnaHtml += '<span style="display:inline-block;padding:0 1px;background:#94a3b844;border:1px solid #94a3b8aa;border-radius:2px;cursor:default;font-style:italic;" title="' + escapeHtml(t('clone.nonsenseGap') + ' ' + gd) + '">' + gCodon + '</span>';
                }
            }
            dnaHtml += '</div>';
        }

        html += '<code style="font-size:11px;line-height:1.8;">' + dnaHtml + '</code>';
        html += '<br><button onclick="copyDNA()" style="margin-top:6px;padding:4px 12px;background:var(--bg2);border:1px solid var(--border2);border-radius:4px;color:var(--accent);font-size:11px;cursor:pointer;"><i class="fas fa-copy"></i> ' + t('clone.copyDNA') + '</button>';
        html += '<button onclick="downloadDNA()" style="margin-left:4px;padding:4px 12px;background:var(--bg2);border:1px solid var(--border2);border-radius:4px;color:var(--fg2);font-size:11px;cursor:pointer;"><i class="fas fa-download"></i> ' + t('clone.downloadDNA') + '</button>';
        html += '<div style="margin-top:4px;font-size:9px;color:var(--muted);">'
            + '<span style="display:inline-block;width:10px;height:10px;background:#00d4aa44;border-radius:2px;vertical-align:middle;"></span> ' + t('feat.insertTag')
            + ' <span style="display:inline-block;width:10px;height:10px;background:#f59e0b55;border-radius:2px;vertical-align:middle;"></span> ' + t('feat.replacement')
            + ' <span style="display:inline-block;width:10px;height:10px;background:#ef444466;border-radius:2px;vertical-align:middle;"></span> ' + t('feat.deletion')
            + ' <span style="display:inline-block;width:10px;height:10px;background:#a855f755;border-radius:2px;vertical-align:middle;"></span> ncAA</div>';
        result.innerHTML = html;
        window._lastDNA = dna;
        window._lastDNAAcc = acc;
        window._lastDnaPosMap = aaIdxToDnaPos;
    }
}



function copyDNA() {
    if (window._lastDNA) {
        navigator.clipboard.writeText(window._lastDNA).then(() => showToast(t('toast.dnaCopied'), 'success'));
    }
}



function downloadDNA() {
    if (window._lastDNA && window._lastDNAAcc) {
        // 获取特征注释
        const p = proteins.find(x => x.accession === window._lastDNAAcc);
        let header = '>' + window._lastDNAAcc + ' DNA';
        if (p) {
            const manualFeats = (p.features || []).filter(f => f.manual);
            if (manualFeats.length > 0) {
                const posMap = window._lastDnaPosMap;
                header += ' features: ' + manualFeats.map(f => {
                    const aaStart = f.start - 1, aaEnd = f.end - 1;
                    const dnaStart = posMap ? (posMap.get(aaStart) ?? '?') : (f.start * 3 - 3);
                    let dnaEnd = '?';
                    if (posMap) {
                        for (let ai = aaEnd; ai >= aaStart; ai--) {
                            if (posMap.has(ai)) { dnaEnd = posMap.get(ai) + 2; break; }
                        }
                    } else {
                        dnaEnd = f.end * 3;
                    }
                    return f.type + '[' + dnaStart + '-' + dnaEnd + 'bp]';
                }).join('; ');
            }
        }
        const lines = header + '\n' + window._lastDNA.replace(/(.{60})/g, '$1\n');
        downloadText(lines, window._lastDNAAcc + '_dna.fasta', 'text/plain');
        showToast(t('toast.dnaDownloaded'), 'success');
    }
}



function closeDetailPanel() {
    const fp = document.getElementById('feature-panel');
    if (fp) fp.innerHTML = '<div style="color:var(--muted);font-size:13px;text-align:center;padding:20px;">' + t('sidebar.emptyDetail') + '</div>';
    // 关闭面板时清除画布上的交互状态
    if (clickTimer) { clearTimeout(clickTimer.timer); clickTimer = null; }
    if (viewer) { viewer.selectedHit = null; viewer._selectedFeatHit = null; viewer.markDirty(); }
}

// ============================================
// 5. 文件上传
// ============================================


