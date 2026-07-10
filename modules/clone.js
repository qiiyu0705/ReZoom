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



// 从「父序列 + 修改列表」整体重算工作序列的序列与特征（标签偏移独立计算）。
// 这样插入/删除标签时，其它特征坐标由重算统一得到，删除标签即自动回退，多标签不串扰。
function recomputeWorkingFeatures(p) {
    const parent = proteins.find(x => x.accession === p.parentAccession);
    if (!parent) return;
    const parentSeq = parent.sequence;
    const mods = p._mods || [];
    const insertMods = mods.filter(m => m.type === 'insert');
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

    html += '</div>';
    body.innerHTML = html;
    updateWSToggleBtn();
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
    const data = {
        format: 'ProteinViz_manual_features',
        version: 1,
        proteins: [{
            accession: target.accession,
            name: target.name,
            sequence: target.sequence,
            features: target.features.filter(f => f.manual).map(f => ({
                type: f.type, start: f.start, end: f.end,
                description: f.description,
                replacedWith: f.replacedWith,
                replacedFrom: f.replacedFrom,
                insertSeq: f.insertSeq,
                tagPos: f.tagPos,
            })),
        }]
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

    // 构建 DNA（保留所有密码子用于注释定位，但跳过的密码子用空字符串替代）
    let dna = '';
    const aaIdxToDnaPos = new Map(); // aa索引 → dna起始位置 (仅有效密码子)
    for (let i = 0; i < seq.length; i++) {
        if (skipSet.has(i)) continue;
        aaIdxToDnaPos.set(i, dna.length);
        const aa = seq[i];
        // 检查是否在无义标签范围内（直接传递 ATGC 序列）
        const nonsenseFeat = (p.features || []).find(f => f.isNonsense && i + 1 >= f.start && i + 1 <= f.end);
        if (nonsenseFeat) {
            const localIdx = i - (nonsenseFeat.start - 1);
            const base = nonsenseFeat.insertSeq[localIdx] || 'N';
            dna += base;
            continue;
        }
        // 检查是否在终止密码子范围内（使用存�的密码子）
        const stopFeat = (p.features || []).find(f => f.stopCodon && i + 1 >= f.start && i + 1 <= f.end);
        if (stopFeat) {
            dna += stopFeat.stopCodon;
            continue;
        }
        const codons = CODON_TABLE[aa];
        const codonStr = codons && codons.length > 0 ? codons[0] : (aa === '-' ? '---' : 'NNN');
        dna += codonStr;
    }

    // 特征注释颜色
    function featColor(type) {
        if (type === '缺失' || type === 'del' || type === '截断') return '#ef444466';
        if (type?.startsWith('标签-') || type?.startsWith('Tag-')) return '#00d4aa44';
        if (type === '替换' || type?.startsWith('替换') || type === 'Replacement') return '#f59e0b55';
        if (type?.startsWith('ncAA-')) return '#a855f755';
        return 'transparent';
    }

    // 构建密码子→特征索引（只标注非缺失的有效密码子）
    const codonFeat = new Array(seq.length).fill(null);
    for (const f of manualFeats) {
        if (skipSet.has(f.start - 1)) continue; // 跳过已应用删除的特征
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
        const annotFeats = manualFeats.filter(f => !skipSet.has(f.start - 1));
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
                const dnaEndPos = lastValidPos >= 0 ? (f.isNonsense ? lastValidPos : lastValidPos + 3 - 1) : dnaStartPos + 2;
                const col = featColor(f.type);
                const typeName = (typeof tFeatType === 'function' ? tFeatType(f.type) : f.type);
                let label = escapeHtml(typeName) + ' [bp ' + (dnaStartPos !== undefined ? dnaStartPos : '?') + '-' + dnaEndPos + ']';
                if (f.description) label += ': ' + escapeHtml(typeof tTagDesc === 'function' ? tTagDesc(f.description) : f.description);
                html += '<span style="display:inline-block;padding:1px 6px;margin:2px;background:' + col + ';border:1px solid ' + col.replace('66', 'aa') + ';border-radius:3px;">' + label + '</span>';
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
            for (let i = lineStart; i < lineEnd; i++) {
                if (skipSet.has(i)) continue; // 跳过的密码子不显示
                const dnaStart = aaIdxToDnaPos.get(i);
                const feat = codonFeat[i];
                // 无义标签每个残基只占 1 个碱基（M-10）：按实际长度切取，避免吞掉下一密码子前 2 字符
                const codonLen = feat?.nonsense ? 1 : 3;
                const codon = dna.slice(dnaStart, dnaStart + codonLen);
                const bg = feat ? feat.color : 'transparent';
                const border = feat ? '1px solid ' + feat.color.replace('66', 'aa') : '1px solid transparent';
                const title = feat ? (feat.label + ' @aa' + (i + 1)) : '';
                dnaHtml += '<span style="display:inline-block;padding:0 1px;background:' + bg + ';border:' + border + ';border-radius:2px;cursor:default;" title="' + escapeHtml(title) + '">' + codon + '</span>';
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


