// ====== 撤销/重做历史栈 ======
let undoStack = [];
let redoStack = [];
const MAX_UNDO = 50;

function pushUndoState() {
    // 保存 alignmentData, sequenceAlignment, alignmentState, features, sequences, hiddenRanges
    const snapshot = { alignmentData: {}, sequenceAlignment: {}, alignmentState, features: {}, sequences: {}, hiddenRanges: {}, baseFeatures: {}, mods: {}, activeSite: activeSiteAlignResults, matchPcts: alignmentMatchPcts };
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
        snapshot.sequenceAlignment[p.accession] = sequenceAlignment[p.accession];
        snapshot.features[p.accession] = JSON.parse(JSON.stringify(p.features || []));
        snapshot.sequences[p.accession] = p.sequence;
        if (p._baseFeatures) snapshot.baseFeatures[p.accession] = JSON.parse(JSON.stringify(p._baseFeatures));
        if (p._mods) snapshot.mods[p.accession] = JSON.parse(JSON.stringify(p._mods));
        if (hiddenRanges[p.accession]?.length > 0) {
            snapshot.hiddenRanges[p.accession] = JSON.parse(JSON.stringify(hiddenRanges[p.accession]));
        }
    }
    // M-1 修补：记录 proteins 列表（含工作序列增删），否则创建/删除工作序列无法撤销
    snapshot.proteinAccs = proteins.map(p => p.accession);
    snapshot.proteinMeta = {};
    for (const p of proteins) {
        snapshot.proteinMeta[p.accession] = {
            name: p.name,
            sequence: p.sequence,
            isWorkingSeq: p.isWorkingSeq,
            parentAccession: p.parentAccession,
            _mods: p._mods ? JSON.parse(JSON.stringify(p._mods)) : null,
            _baseFeatures: p._baseFeatures ? JSON.parse(JSON.stringify(p._baseFeatures)) : null,
            _pendingTags: p._pendingTags ? JSON.parse(JSON.stringify(p._pendingTags)) : null,
        };
    }
    undoStack.push(snapshot);
    redoStack = [];
    if (undoStack.length > MAX_UNDO) undoStack.shift();
    // 压栈后同步指示器（原先只在 undo/redo 时刷新，导致计数长期陈旧）
    updateUndoDisplay();
}

// 供 Agent executor 判断「本次工具是否自行压入了撤销快照」
function getUndoDepth() {
    return undoStack.length;
}

function undo() {
    if (undoStack.length === 0) { showToast(t('toast.undoEmpty'), 'warn'); return; }
    // 保存当前状态到 redo
    const current = captureState();
    redoStack.push(current);
    // 恢复
    const state = undoStack.pop();
    restoreState(state);
    closeDetailPanel();
    if (viewer) { viewer._heatCache = null; viewer.markDirty(); }
    updateUndoDisplay();
    if (typeof updateProteinList === 'function') updateProteinList();
    showToast(t('toast.undone'), 'success');
}

function redo() {
    if (redoStack.length === 0) { showToast(t('toast.redoEmpty'), 'warn'); return; }
    const current = captureState();
    undoStack.push(current);
    const state = redoStack.pop();
    restoreState(state);
    if (viewer) { viewer._heatCache = null; viewer.markDirty(); }
    updateUndoDisplay();
    if (typeof updateProteinList === 'function') updateProteinList();
    showToast(t('toast.redone'), 'success');
}

function captureState() {
    const s = { alignmentData: {}, sequenceAlignment: {}, alignmentState, features: {}, sequences: {}, hiddenRanges: {}, baseFeatures: {}, mods: {}, activeSite: activeSiteAlignResults, matchPcts: alignmentMatchPcts };
    for (const p of proteins) {
        const d = alignmentData[p.accession];
        if (d) {
            s.alignmentData[p.accession] = {
                displayPos: d.displayPos ? [...d.displayPos] : null,
                refPos: d.refPos ? [...d.refPos] : null,
                cols: d.cols,
                matchPct: d.matchPct,
            };
        }
        s.sequenceAlignment[p.accession] = sequenceAlignment[p.accession];
        s.features[p.accession] = JSON.parse(JSON.stringify(p.features || []));
        s.sequences[p.accession] = p.sequence;
        if (p._baseFeatures) s.baseFeatures[p.accession] = JSON.parse(JSON.stringify(p._baseFeatures));
        if (p._mods) s.mods[p.accession] = JSON.parse(JSON.stringify(p._mods));
        // 保存隐藏区域
        if (hiddenRanges[p.accession]?.length > 0) {
            s.hiddenRanges[p.accession] = JSON.parse(JSON.stringify(hiddenRanges[p.accession]));
        }
    }
    // M-1 修补：记录 proteins 列表（含工作序列增删），redo 才能正确还原
    s.proteinAccs = proteins.map(p => p.accession);
    s.proteinMeta = {};
    for (const p of proteins) {
        s.proteinMeta[p.accession] = {
            name: p.name,
            sequence: p.sequence,
            isWorkingSeq: p.isWorkingSeq,
            parentAccession: p.parentAccession,
            _mods: p._mods ? JSON.parse(JSON.stringify(p._mods)) : null,
            _baseFeatures: p._baseFeatures ? JSON.parse(JSON.stringify(p._baseFeatures)) : null,
            _pendingTags: p._pendingTags ? JSON.parse(JSON.stringify(p._pendingTags)) : null,
        };
    }
    return s;
}

function restoreState(state) {
    alignmentData = {};
    sequenceAlignment = {};
    hiddenRanges = {};
    // M-C 白名单：仅认 'none' | 'auto'，旧快照 'manual'（手动模式已移除）归 'none'
    alignmentState = (state.alignmentState === 'auto' || state.alignmentState === 'none') ? state.alignmentState : 'none';
    for (const acc of Object.keys(state.alignmentData)) {
        const d = state.alignmentData[acc];
        if (d) {
            alignmentData[acc] = {
                displayPos: d.displayPos ? [...d.displayPos] : [],
                refPos: d.refPos ? [...d.refPos] : null,
                cols: d.cols,
                matchPct: d.matchPct,
            };
        }
    }
    for (const acc of Object.keys(state.sequenceAlignment)) {
        sequenceAlignment[acc] = state.sequenceAlignment[acc];
    }
    // 恢复特征
    if (state.features) {
        for (const acc of Object.keys(state.features)) {
            const p = proteins.find(p => p.accession === acc);
            if (p) p.features = JSON.parse(JSON.stringify(state.features[acc]));
        }
    }
    // 恢复工作序列模型（标签偏移独立计算）
    if (state.baseFeatures) {
        for (const acc of Object.keys(state.baseFeatures)) {
            const p = proteins.find(p => p.accession === acc);
            if (p) p._baseFeatures = JSON.parse(JSON.stringify(state.baseFeatures[acc]));
        }
    }
    if (state.mods) {
        for (const acc of Object.keys(state.mods)) {
            const p = proteins.find(p => p.accession === acc);
            if (p) p._mods = JSON.parse(JSON.stringify(state.mods[acc]));
        }
    }
    // 恢复序列（工作序列的突变）
    if (state.sequences) {
        for (const acc of Object.keys(state.sequences)) {
            const p = proteins.find(p => p.accession === acc);
            if (p) p.sequence = state.sequences[acc];
        }
    }
    // 恢复隐藏区域
    if (state.hiddenRanges) {
        hiddenRanges = JSON.parse(JSON.stringify(state.hiddenRanges));
    }
    // L-11：撤销时同步活动位点比对结果与匹配百分比高亮，避免指向旧状态
    activeSiteAlignResults = state.activeSite !== undefined ? state.activeSite : null;
    alignmentMatchPcts = state.matchPcts !== undefined ? state.matchPcts : {};
    // M-1 修补：恢复 proteins 列表的增删（创建/删除工作序列可撤销）
    // 不重赋值 proteins（保留其他模块的引用），仅原地 splice/push
    if (state.proteinAccs) {
        const keep = new Set(state.proteinAccs);
        // 1) 加回被删除的工作序列（从 meta 重建对象，features 由快照恢复）
        for (const acc of state.proteinAccs) {
            if (!proteins.find(x => x.accession === acc)) {
                const m = state.proteinMeta[acc];
                if (m) {
                    proteins.push({
                        accession: acc,
                        name: m.name,
                        sequence: m.sequence,
                        features: (state.features && state.features[acc]) ? JSON.parse(JSON.stringify(state.features[acc])) : [],
                        isWorkingSeq: m.isWorkingSeq,
                        parentAccession: m.parentAccession,
                        _mods: m._mods ? JSON.parse(JSON.stringify(m._mods)) : null,
                        _baseFeatures: m._baseFeatures ? JSON.parse(JSON.stringify(m._baseFeatures)) : null,
                        _pendingTags: m._pendingTags ? JSON.parse(JSON.stringify(m._pendingTags)) : null,
                    });
                }
            }
        }
        // 2) 移除快照里没有的蛋白（新建的工作序列），保留其余对象引用
        for (let i = proteins.length - 1; i >= 0; i--) {
            if (!keep.has(proteins[i].accession)) proteins.splice(i, 1);
        }
    }
    _globalEmptyCache = null; // 清除全局空白列缓存
}

function updateUndoDisplay() {
    const el = document.getElementById('undo-indicator');
    if (el) el.textContent = undoStack.length ? `↩ ${undoStack.length}` : '';
    // G2：AI 面板撤销按钮与主撤销栈共享状态
    if (typeof syncAIUndoButton === 'function') syncAIUndoButton(undoStack.length);
}

function parseFASTA(text) {
    const entries = [];
    const lines = text.split(/\r?\n/);
    let current = null, anonIdx = 0;
    for (const line of lines) {
        if (!line.trim()) continue; // 跳过空行
        if (line.startsWith('>')) {
            if (current) {
                // 验证序列仅含合法氨基酸字符
                if (!/^[ACDEFGHIKLMNPQRSTVWY\s-]*$/i.test(current.sequence)) {
                    console.warn('[parseFASTA] 序列包含非标准字符:', current.accession);
                }
                entries.push(current);
            }
            const header = line.substring(1).trim();
            const parts = header.split('|');
            let accession = '', name = header;
            if (parts.length >= 3) {
                accession = parts[1].trim();
                name = parts[2].split(' OS=')[0].split(' ')[0];
            } else {
                accession = header.split(' ')[0];
                name = header;
            }
            // 清洗接入号/名称：移除引号、尖括号、& 等（见代码审查报告）
            accession = sanitizeAccession(accession);
            name = sanitizeName(name);
            if (!accession) accession = 'seq' + (++anonIdx); // 清洗后为空时给占位 id
            current = { accession, name, sequence: '' };
        } else if (current) {
            current.sequence += line.replace(/[-\s]/g, '');
        }
    }
    if (current) {
        if (!/^[ACDEFGHIKLMNPQRSTVWY\s-]*$/i.test(current.sequence)) {
            console.warn('[parseFASTA] 序列包含非标准字符:', current.accession);
        }
        entries.push(current);
    }
    return entries;
}

// UniProt 中不显示的无用特征类型（变异/突变/替代序列等，对结构分析无意义）
const SKIP_FEATURE_TYPES = new Set([
    'Natural variant', 'Mutagenesis', 'Alternative sequence',
    'Non-standard residue', 'Sequence conflict', 'Sequence uncertainty',
    'Non-adjacent residues', 'Non-terminal residue',
    'Helix', 'Beta strand', 'Turn', 'Strand',
    'Compositional bias',
]);

function parseUniProtJSON(text) {
    try {
        const data = typeof text === 'object' ? text : JSON.parse(text);
        const accession = data.primaryAccession || '';
        // ReZoom 扩展字段透传（UniProt 官方响应无这些字段，仅 ReZoom 导出的文件携带）：
        //   color —— 自定义颜色，严格 hex 校验（getFeatureColor 同规则），非法值丢弃防注入
        //   replacedWith/replacedFrom —— 替换标注（featureHasXss 已覆盖这两个字段）
        const HEX = /^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/;
        const features = (data.features || [])
            .filter(f => !SKIP_FEATURE_TYPES.has(f.type))
            .filter(f => { if (featureHasXss(f)) { console.warn('[parseUniProtJSON] 丢弃含可疑脚本的特征:', f.type); return false; } return true; })
            .map(f => ({
            type: f.type,
            start: f.location?.start?.value || 1,
            end: f.location?.end?.value || 1,
            description: f.description || '',
            featureId: f.featureId || '',
            evidences: f.evidences || [],
            ligand: f.ligand || null,
            featureCrossReferences: f.featureCrossReferences || [],
            color: (typeof f.color === 'string' && HEX.test(f.color)) ? f.color : '',
            replacedWith: f.replacedWith || '',
            replacedFrom: f.replacedFrom || '',
            category: categorizeFeature({ type: f.type, start: f.location?.start?.value || 1, end: f.location?.end?.value || f.location?.start?.value || 1 }),
        }));
        return { accession, features };
    } catch(e) {
        console.error('JSON 解析失败:', e);
        return null;
    }
}

function addProtein(entry) {
    if (!entry) { console.warn('[addProtein] 跳过空条目'); return null; }
    // 清洗接入号/名称（见代码审查报告）：移除引号、尖括号、& 等符号，从源头杜绝注入
    const acc = sanitizeAccession(entry.accession);
    if (!acc) { console.warn('[addProtein] 跳过无 accession 的条目'); showToast(t('toast.skipNoAcc'), 'warn'); return null; }
    entry.accession = acc;
    if (entry.name) entry.name = sanitizeName(entry.name);
    let existing = proteins.find(p => p.accession === entry.accession);
    if (!existing) {
        existing = { name: entry.name, accession: entry.accession, sequence: entry.sequence || '', features: [], files: [] };
        proteins.push(existing);
        sequenceAlignment[entry.accession] = 0;
    }
    if (entry.sequence && entry.sequence.length > 0) {
        const hadSeq = existing.sequence.length > 0;
        existing.sequence = entry.sequence;
        // L-4：若序列是在特征之后才赋值的（先 JSON 后 FASTA），重新校验已有特征坐标，剔除越界项
        if (!hadSeq && existing.features.length > 0) {
            existing.features = existing.features.filter(f => {
                const ok = f.start >= 1 && f.end >= 1 && f.start <= existing.sequence.length && f.end <= existing.sequence.length;
                if (!ok) console.warn('[addProtein] 序列赋值后剔除越界特征:', f.type, f.start, f.end, '(序列长度:', existing.sequence.length, ')');
                return ok;
            });
        }
    }
    if (entry.name) existing.name = entry.name;
    if (entry.features && entry.features.length > 0) {
        for (const f of entry.features) {
            if (existing.sequence.length > 0) {
                // 坐标超出序列范围的特征跳过（不 clamp，避免误导）
                if (f.start < 1 || f.end < 1 || f.start > existing.sequence.length || f.end > existing.sequence.length) {
                    console.warn('[addProtein] 跳过坐标超出范围的特征:', f.type, f.start, f.end, '(序列长度:', existing.sequence.length, ')');
                    continue;
                }
            }
            if (!f.category) f.category = categorizeFeature(f);
            const dup = existing.features.find(ef =>
                ef.type === f.type && ef.start === f.start && ef.end === f.end && ef.description === f.description
            );
            if (!dup) existing.features.push(f);
        }
    }
    return existing;
}
