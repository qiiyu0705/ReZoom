// 从 viewer.js 拆出的顶层函数（W1 拆分，2026-07-28）。全局作用域，与 viewer.js 共享 window。

function needlemanWunsch(seq1, seq2) {
    // 用和主对齐完全相同的算法，确保一致性
    const result = computeAlignmentNW(seq1, seq2);
    return result.matchPct;
}


function quickIdentity(seq1, seq2) {
    const shorter = seq1.length <= seq2.length ? seq1 : seq2;
    const longer = seq1.length <= seq2.length ? seq2 : seq1;
    if (shorter.length === 0) return 0;
    let bestMatch = 0;
    const step = Math.max(1, Math.floor(longer.length / 30));
    for (let offset = 0; offset <= longer.length - shorter.length; offset += step) {
        let matches = 0;
        for (let i = 0; i < shorter.length; i++) { if (shorter[i] === longer[offset + i]) matches++; }
        bestMatch = Math.max(bestMatch, matches);
    }
    return (bestMatch / shorter.length * 100);
}


function showSimilarityModal() {
    if (proteins.length < 2) return;
    const container = document.getElementById('sim-matrix-container');
    const n = proteins.length;
    let html = '<table id="sim-matrix"><thead><tr><th class="corner"></th>';
    for (const p of proteins) html += `<th title="${escapeHtml(p.name)}">${escapeHtml(p.accession)}</th>`;
    html += '</tr></thead><tbody>';
    for (let i = 0; i < n; i++) {
        html += `<tr><th title="${escapeHtml(proteins[i].name)}">${escapeHtml(proteins[i].accession)}</th>`;
        for (let j = 0; j < n; j++) {
            if (i === j) { html += `<td style="color:var(--muted)">—</td>`; }
            else if (j < i) { html += `<td></td>`; }
            else {
                const pct = needlemanWunsch(proteins[i].sequence, proteins[j].sequence);
                const bg = pct > 80 ? 'var(--accent-bg-light)' : pct > 50 ? 'rgba(245,158,11,0.15)' : 'rgba(239,68,68,0.1)';
                const fg = pct > 80 ? 'var(--accent)' : pct > 50 ? '#f59e0b' : '#ef4444';
                html += `<td style="background:${bg};color:${fg};font-weight:600">${pct.toFixed(1)}%</td>`;
            }
        }
        html += '</tr>';
    }
    html += '</tbody></table>';
    container.innerHTML = html;
    container.style.display = 'block';
    document.getElementById('apikey-container').style.display = 'none';
    document.getElementById('modal-title').textContent = t('modal.simMatrix');
    document.getElementById('modal-overlay').classList.add('open');
    window._activeModalType = 'simMatrix';
    window._activeModalTitleKey = 'modal.simMatrix';
}

// ============================================
// 6.5. AlphaFold pLDDT 获取
// ============================================




function showAlignmentControls() {
    // 将对齐摘要渲染到特征面板
    let html = '<div style="padding:4px 0;font-size:13px;"><div style="font-weight:600;margin-bottom:10px;color:var(--fg);">' + t('align.info') + '</div>';
    for (const p of proteins) {
        const d = alignmentData[p.accession];
        const alignPct = d ? d.matchPct : 0;
        const cols = d ? d.cols : p.sequence.length;
        const isAligned = alignmentState === 'auto' && d;
        html += '<div style="margin-bottom:8px;padding:8px 10px;background:var(--bg2);border-radius:6px;border:1px solid var(--border);' + (isAligned ? '' : 'opacity:0.6') + '">';
        if (isAligned) {
            html += `<div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:4px;">
                <span style="font-size:13px;font-weight:500;color:var(--fg);">${p.accession}</span>
                <span style="font-size:11px;color:var(--muted);">${alignPct}% · ${cols}${t('align.columns')}</span></div>
                <div style="font-size:11px;color:var(--muted);"><i class="fas fa-lock"></i> ${t('align.autoAligned')}</div>`;
        } else {
            html += `<div style="font-size:13px;color:var(--fg2);">${p.accession}</div>
                <div style="font-size:11px;color:var(--muted);margin-top:4px;">${p.sequence.length} aa · ${t('align.defaultPos')}</div>`;
        }
        html += '</div>';
    }
    html += '</div>';
    switchSidebarTab('features');
    document.getElementById('feature-panel').innerHTML = html;
    if (viewer) viewer.markDirty();
}


function closeAlignmentControls() {
    // 对齐控制已整合到特征面板，关闭无操作
}





function resetAlignment() {
    pushUndoState();
    alignmentState = 'none';
    for (const p of proteins) {
        sequenceAlignment[p.accession] = 0;
        if (alignmentData[p.accession]) delete alignmentData[p.accession];
    }
    sequenceAlignment = {};
    alignmentData = {};
    activeSiteAlignResults = null;
    showActiveRegion = false;
    if (viewer) { viewer._heatCache = null; viewer.markDirty(); }
    viewer.fitToView();
    showToast(t('toast.alignReset'), 'success');
    showAlignmentControls();
}


// ====== 自适应优化已移除：BioMSA 默认参数无需优化 ======

// ============================================
// 9b. 自动序列对齐（完整 NW 全局比对 + BLOSUM62 + 仿射gap + 迭代精炼）
// ============================================

// BLOSUM62 替换矩阵（定义在 constants.js）

function blosumScore(a, b) {
    // 终止密码子（*）不参与比对对齐。
    // 注：无义标签是非翻译 DNA 间隔区，贡献 0 个残基、不进蛋白序列，故天然不影响比对。
    if (a === '*' || b === '*') return a === b ? 0 : -100;
    const ai = aaIdx[a], bi = aaIdx[b];
    if (ai !== undefined && bi !== undefined) return BLOSUM62[ai][bi];
    return a === b ? 4 : -4;
}


function computeAlignmentNW(refSeq, querySeq, refAnchors, refWeights, gapOpen, gapExtend) {
    // 返回 { refDisplayPos, queryDisplayPos, refPos, matchPct, cols, offset }
    // refAnchors: { [0-based refPos]: weightMultiplier } 特征位点加权
    // refWeights: Float64Array(len) 迭代精炼的位置权重
    const n = refSeq.length, m = querySeq.length;
    if (n === 0 || m === 0) return { refDisplayPos: [], queryDisplayPos: [], refPos: [], matchPct: 0, cols: 0, offset: 0 };

    // gapOpen/gapExtend: 从参数或全局自定义参数获取
    const go = gapOpen || window._customGapOpen || -8;
    const ge = gapExtend || window._customGapExtend || -2;
    const GAP_OPEN = go, GAP_EXTEND = ge;

    function score(a, b) {
        const s = blosumScore(a, b);
        // 负分放大：不太差的替换(-1,-2)×2，很差的替换(≤-3)×3
        // 让算法更愿意开 gap 而不是强行匹配不相似的残基
        if (s < 0) return s <= -3 ? s * 3 : s * 2;
        return s;
    }
    // 三矩阵仿射gap Needleman-Wunsch
    const M = Array(n + 1).fill(null).map(() => new Float64Array(m + 1));
    const I = Array(n + 1).fill(null).map(() => new Float64Array(m + 1));  // gap in query
    const D = Array(n + 1).fill(null).map(() => new Float64Array(m + 1));  // gap in ref
    const tbM = Array(n + 1).fill(null).map(() => new Uint8Array(m + 1));
    const tbI = Array(n + 1).fill(null).map(() => new Uint8Array(m + 1));
    const tbD = Array(n + 1).fill(null).map(() => new Uint8Array(m + 1));

    // 初始化：空序列对齐
    for (let j = 1; j <= m; j++) { I[0][j] = GAP_OPEN + (j - 1) * GAP_EXTEND; D[0][j] = -1e9; M[0][j] = I[0][j]; tbI[0][j] = 2; }
    for (let i = 1; i <= n; i++) { D[i][0] = GAP_OPEN + (i - 1) * GAP_EXTEND; I[i][0] = -1e9; M[i][0] = D[i][0]; tbD[i][0] = 1; }
    M[0][0] = 0; I[0][0] = -1e9; D[0][0] = -1e9;

    // 填充 DP
    for (let i = 1; i <= n; i++) {
        for (let j = 1; j <= m; j++) {
            let s = score(refSeq[i - 1], querySeq[j - 1]);
            // 特征锚点加权：匹配时翻倍
            if (refAnchors && refAnchors[i - 1] && s > 0) s *= refAnchors[i - 1];
            // 迭代精炼权重：位置特异性
            if (refWeights) s *= refWeights[i - 1];

            // M: 从 M/I/D 对齐过来 + match/mismatch
            const mDiag = M[i - 1][j - 1] + s;
            const iDiag = I[i - 1][j - 1] + s;
            const dDiag = D[i - 1][j - 1] + s;
            const mBest = Math.max(mDiag, iDiag, dDiag);
            M[i][j] = mBest;
            tbM[i][j] = mBest === mDiag ? 0 : (mBest === iDiag ? 1 : 2);

            // I: gap in query (ref advancement, no query)
            const iOpen = M[i - 1][j] + GAP_OPEN;
            const iExt = I[i - 1][j] + GAP_EXTEND;
            if (iOpen >= iExt) { I[i][j] = iOpen; tbI[i][j] = 0; }
            else { I[i][j] = iExt; tbI[i][j] = 1; }

            // D: gap in ref (insertion in query)
            const dOpen = M[i][j - 1] + GAP_OPEN;
            const dExt = D[i][j - 1] + GAP_EXTEND;
            if (dOpen >= dExt) { D[i][j] = dOpen; tbD[i][j] = 0; }
            else { D[i][j] = dExt; tbD[i][j] = 1; }
        }
    }

    // 重建路径：从 M[n][m] 回溯
    const steps = [];
    let i = n, j = m, state = 0;  // 0=M, 1=I, 2=D
    const finalScore = Math.max(M[n][m], I[n][m], D[n][m]);
    if (finalScore === I[n][m]) state = 1;
    else if (finalScore === D[n][m]) state = 2;

    while (i > 0 || j > 0) {
        // 边界安全：当 i==0 时填充 query 插入 gap（step 2），j==0 时填充 ref gap（step 1）
        if (i === 0) { steps.push(2); j--; continue; }
        if (j === 0) { steps.push(1); i--; continue; }
        if (state === 0) {
            if (!tbM[i] || tbM[i][j] === undefined) break;
            const prev = tbM[i][j];
            steps.push(0); i--; j--;
            state = prev;
        } else if (state === 1) {
            const prev = tbI[i][j];
            steps.push(1); i--;  // gap in query
            state = prev === 0 ? 0 : 1;
        } else {
            const prev = tbD[i][j];
            steps.push(2); j--;  // gap in ref
            state = prev === 0 ? 0 : 2;
        }
    }
    steps.reverse();

    // 计算 refDisplayPos（ref 残基 → 比对列）和 queryDisplayPos（query 残基 → 比对列）和 refPos
    const refDisplayPos = [];
    const queryDisplayPos = [];
    const refPos = [];
    let col = 0, ri = 0, qi = 0;
    let matchCount = 0, pairedCount = 0;
    for (const step of steps) {
        if (step === 0) {  // match/mismatch
            refDisplayPos.push(col);
            queryDisplayPos.push(col);
            refPos.push(ri);
            if (refSeq[ri] === querySeq[qi]) matchCount++;
            pairedCount++;
            ri++; qi++; col++;
        } else if (step === 1) {  // gap in query (ref residue only)
            refDisplayPos.push(col);
            ri++; col++;
        } else {  // gap in ref (insertion in query)
            queryDisplayPos.push(col);
            refPos.push(-1);
            qi++; col++;
        }
    }

    const matchPct = pairedCount > 0 ? Math.round(matchCount / pairedCount * 100) : 0;

    // 计算初始偏移（第一个对齐的残基的 ref_pos vs query_pos）
    let offset = 0;
    let ri2 = 0, qi2 = 0;
    for (const step of steps) {
        if (step === 0) {  // first match found
            offset = qi2 - ri2;
            break;
        } else if (step === 1) { ri2++; }
        else { qi2++; }
    }

    return { refDisplayPos, queryDisplayPos, refPos, matchPct, cols: col, offset };
}


function autoAlignSequences() {
    // 工作序列（克隆/mutation）也参与比对，便于直接对照野生型
    if (proteins.length < 2) {
        showToast(t('toast.alignRunFirst'), 'warn');
        return;
    }

    // 检查序列长度：即使使用 BioMSA，超长序列（>5000aa）的计算量也可能导致卡顿
    const TOO_LONG = 5000;
    const longSeqs = proteins.filter(p => p.sequence && p.sequence.length > TOO_LONG);
    if (longSeqs.length > 0) {
        const names = longSeqs.map(p => p.accession + ' (' + p.sequence.length + 'aa)').join(', ');
        const ok = confirm('⚠️ ' + longSeqs.length + ' 条序列超过 ' + TOO_LONG + 'aa（' + names + '）。\n\n使用 BioMSA 对齐超长序列可能导致浏览器卡顿或崩溃。\n\n是否仍要继续？');
        if (!ok) return;
    }

    // 加载状态
    const btn = document.querySelector('.tb-dropbtn.tb-primary');
    if (btn) { btn.disabled = true; btn.style.opacity = '0.5'; btn.innerHTML = '<span style="pointer-events:none">⏳ ' + t('toolbar.aligning') + '</span>'; }

    setTimeout(() => {
        try {
            _runAlign();
        } catch(e) {
            console.error('自动对齐失败:', e);
            showToast(t('toast.alignFailed') + ' ' + (e.message || e), 'error');
        }
        if (btn) { btn.disabled = false; btn.style.opacity = ''; btn.innerHTML = '<i class="fas fa-play"></i> ' + t('toolbar.autoAlign'); }
    }, 10);
}

/**
 * MAFFT 高质量比对（UI 入口）：使用 EBI 在线 MAFFT 服务。
 * 需联网；失败时提示回退自动对齐。一般场景无需使用（内置对齐已足够）。
 */
function mafftAlignUI() {
    if (proteins.length < 2) {
        showToast(t('toast.alignRunFirst'), 'warn');
        return;
    }
    if (typeof window.mafftAlign !== 'function') {
        showToast(t('toast.mafftFail'), 'error');
        return;
    }
    const btn = document.querySelector('.tb-dropbtn.tb-primary');
    if (btn) { btn.disabled = true; btn.style.opacity = '0.5'; btn.innerHTML = '<span style="pointer-events:none">⏳ ' + t('toast.mafftAligning') + '</span>'; }

    (async () => {
        try {
            const res = await window.mafftAlign(proteins);
            if (!res || !(await window.applyMafftResult(res))) {
                showToast(t('toast.mafftFail'), 'error');
                return;
            }
            showToast(t('toast.mafftDone'), 'ok');
        } catch (e) {
            console.error('MAFFT 比对失败:', e);
            showToast(t('toast.mafftFail'), 'error');
        } finally {
            if (btn) { btn.disabled = false; btn.style.opacity = ''; btn.innerHTML = '<i class="fas fa-play"></i> ' + t('toolbar.align'); }
        }
    })();
}

/**
 * 应用 MAFFT 比对结果：回填 alignmentData 并执行与内置比对一致的
 * 列同步 + 迭代精炼（_finishAlign），保证 displayPos 无冲突、指标口径一致。
 * @param {Object} res - window.mafftAlign 返回的 alignmentData 格式结果
 * @returns {Promise<boolean>} 是否成功
 */
window.applyMafftResult = async function (res) {
    if (!res) return false;
    if (!proteins || proteins.length === 0) return false;
    alignmentData = res;
    alignmentState = 'auto';
    sequenceAlignment = {};
    activeSiteAlignResults = null;
    showActiveRegion = false;
    for (const acc in res) {
        if (acc !== proteins[0].accession) sequenceAlignment[acc] = res[acc].offset || 0;
    }
    // 与 _runAlign 相同的后处理：列同步 + 迭代精炼
    const ref = proteins[0];
    const refDP = [];
    for (let i = 0; i < ref.sequence.length; i++) refDP.push(i);
    // 特征锚点权重（活性位点/结合位点 x10，与 _runAlign 一致）
    const refAnchors = {};
    for (const f of ref.features || []) {
        const type = f.type || '';
        if (type === 'Active site' || type === 'Binding site') {
            const center = Math.floor((f.start + f.end) / 2) - 1;
            for (let d = -2; d <= 2; d++) {
                const pos = center + d;
                if (pos >= 0 && pos < ref.sequence.length) {
                    refAnchors[pos] = Math.max(refAnchors[pos] || 1, d === 0 ? 10 : 5);
                }
            }
        }
    }
    _finishAlign(ref, refDP, refAnchors);
    if (viewer) { viewer._heatCache = null; viewer.markDirty(); viewer.render(); }
    return true;
};


function _runAlign() {
    const ref = proteins[0];
    alignmentData = {};
    sequenceAlignment = {};
    activeSiteAlignResults = null;
    showActiveRegion = false;
    alignmentState = 'auto';
    delete window._customGapOpen; delete window._customGapExtend;
    if (viewer) viewer._heatCache = null;

    // 生成特征锚点权重：活性位点/结合位点权重 x10，确保优先对齐
    const refAnchors = {};
    for (const f of ref.features) {
        const type = f.type || '';
        if (type === 'Active site' || type === 'Binding site') {
            // 锚点区域：位点本身 ±2 aa
            const center = Math.floor((f.start + f.end) / 2) - 1;  // 0-based
            for (let d = -2; d <= 2; d++) {
                const pos = center + d;
                if (pos >= 0 && pos < ref.sequence.length) {
                    refAnchors[pos] = Math.max(refAnchors[pos] || 1, d === 0 ? 10 : 5);
                }
            }
        }
    }

    // ref 的 displayPos 恒等于恒等映射 [0,1,2,...,len-1]
    // 保证所有 query 独立地列同步到 ref 的原始索引，互不干扰
    const refDP = [];
    for (let i = 0; i < ref.sequence.length; i++) refDP.push(i);
    alignmentData[ref.accession] = { displayPos: refDP, cols: ref.sequence.length, matchPct: 100, offset: 0 };
    sequenceAlignment[ref.accession] = 0;

    // 尝试使用 BioMSA（渐进式多序列对齐）
    // BioMSA 是纯 JS、MIT 协议、24KB 的 MSA 库，精度 ~0.72 SP（BAliBASE 386 例评测）
    // 比默认的 pairwise NW 精度更高，尤其适合多条序列对比
    _tryBioMSA(ref, refAnchors).then(() => {
        // BioMSA 完成或失败后，执行后续列同步和迭代精炼
        _finishAlign(ref, refDP, refAnchors);
        // 确保画布反映最终对齐结果
        if (viewer) { viewer._heatCache = null; viewer.markDirty(); viewer.render(); }
    });
}

/**
 * 尝试使用 BioMSA 进行渐进式多序列对齐。
 * 如果 BioMSA 不可用或失败，回退到默认的 pairwise NW。
 */

async function _tryBioMSA(ref, refAnchors) {
    // 检查 BioMSA 是否可用
    if (typeof biomsa === 'undefined') {
        showToast(t('toast.biomsaNotLoaded'), 'warn');
        _fallbackAlign(ref, refAnchors);
        return;
    }

    try {
        const bioResult = await window.biomsaAlign(proteins);
        if (bioResult) {
            // 用 BioMSA 结果覆盖 alignmentData
            for (const acc in bioResult) {
                alignmentData[acc] = bioResult[acc];
                if (acc !== ref.accession) {
                    sequenceAlignment[acc] = bioResult[acc].offset || 0;
                }
            }
            return;
        }
    } catch (e) {
        console.warn('[BioMSA] 异常:', e);
    }
    // BioMSA 失败，回退 NW 并提示用户
    showToast(t('toast.biomsaAlignFailed'), 'warn');
    _fallbackAlign(ref, refAnchors);
}

/**
 * 回退到默认的 pairwise Needleman-Wunsch 对齐
 */

function _fallbackAlign(ref, refAnchors) {
    for (let i = 1; i < proteins.length; i++) {
        const query = proteins[i];
        const result = computeAlignmentNW(ref.sequence, query.sequence, refAnchors);
        alignmentData[query.accession] = {
            displayPos: result.queryDisplayPos,
            refPos: result.refPos,
            cols: result.cols,
            matchPct: result.matchPct,
            offset: result.offset,
        };
        sequenceAlignment[query.accession] = result.offset;
    }
}

/**
 * 对齐后的列同步、迭代精炼和渲染
 * 无论使用 BioMSA 还是 NW，都会执行此步骤
 */

function _finishAlign(ref, refDP, refAnchors) {
    // 扩展 ref 的 displayPos：统计每条 query 在相邻 ref 残基之间的最大插入数
    const extraCols = new Array(ref.sequence.length).fill(0);
    let maxPreShift = 0; // 所有 query 中在第一个对齐残基之前的最大插入数
    for (let pi = 1; pi < proteins.length; pi++) {
        const refPosArr = alignmentData[proteins[pi].accession]?.refPos;
        if (!refPosArr) continue;
        let prevRi = -1, insCount = 0, firstMatch = true;
        for (let qi = 0; qi < refPosArr.length; qi++) {
            const ri = refPosArr[qi];
            if (ri >= 0) {
                if (insCount > 0) {
                    if (prevRi >= 0) {
                        for (let r = prevRi; r < ri && r < extraCols.length; r++) {
                            extraCols[r] = Math.max(extraCols[r], insCount);
                        }
                    } else {
                        // 在第一个对齐残基之前的插入 → 记录 preShift
                        maxPreShift = Math.max(maxPreShift, insCount);
                    }
                }
                prevRi = ri; insCount = 0; firstMatch = false;
            } else { insCount++; }
        }
    }
    const hasExtra = extraCols.some(n => n > 0) || maxPreShift > 0;
    if (hasExtra) {
        const newRefDP = [];
        let shift = maxPreShift; // 起始偏移量
        for (let ri = 0; ri < ref.sequence.length; ri++) {
            newRefDP.push(ri + shift);
            shift += extraCols[ri];
        }
        alignmentData[ref.accession].displayPos = newRefDP;
        alignmentData[ref.accession].cols = newRefDP[newRefDP.length - 1] + 1;
    }

    // 统一列同步：每条 query 根据扩展后的 ref displayPos 重建 displayPos
    for (let pi = 1; pi < proteins.length; pi++) {
        const q = proteins[pi];
        const qAlign = alignmentData[q.accession];
        if (!qAlign || !qAlign.refPos || !qAlign.displayPos) continue;
        const refPosArr = qAlign.refPos;
        const n = refPosArr.length;
        const newDP = new Array(n);
        // 第一遍：对齐的残基固定到 ref 的原始索引列
        for (let qi = 0; qi < n; qi++) {
            const ri = refPosArr[qi];
            if (ri >= 0 && ri < refDP.length) {
                newDP[qi] = refDP[ri];  // = ri
            }
        }
        // 第二遍：插入残基在两个对齐残基之间均匀插空
        for (let qi = 0; qi < n; qi++) {
            if (refPosArr[qi] >= 0) continue;
            let leftQI = qi - 1;
            while (leftQI >= 0 && refPosArr[leftQI] < 0) leftQI--;
            let rightQI = qi + 1;
            while (rightQI < n && refPosArr[rightQI] < 0) rightQI++;
            if (leftQI >= 0 && rightQI < n) {
                const leftCol = newDP[leftQI], rightCol = newDP[rightQI];
                const insertCount = rightQI - leftQI - 1;
                if (insertCount > 0 && rightCol - leftCol > insertCount) {
                    const step = (rightCol - leftCol) / (insertCount + 1);
                    newDP[qi] = Math.round(leftCol + step * (qi - leftQI));
                } else {
                    newDP[qi] = Math.round(leftCol + (rightCol - leftCol) * (qi - leftQI) / (rightQI - leftQI + 1));
                }
            } else if (leftQI >= 0) {
                newDP[qi] = newDP[leftQI] + (qi - leftQI);
            } else if (rightQI < n) {
                newDP[qi] = Math.max(0, Math.min(newDP[rightQI] - 1, qi));
            } else {
                newDP[qi] = 0;
            }
        }
        qAlign.displayPos = newDP;
        qAlign.cols = newDP.reduce((m, v) => v > m ? v : m, 0) + 1;
    }

    // ====== 迭代精炼（第 2 轮） ======
    // 从第一轮结果计算每个位置的平均BLOSUM得分，作为第二轮权重
    const refSeq = ref.sequence;
    const iterWeights = new Float64Array(refSeq.length);
    for (let ri = 0; ri < refSeq.length; ri++) {
        let sum = 0, count = 0;
        for (let pi = 1; pi < proteins.length; pi++) {
            const q = proteins[pi];
            const qAlign = alignmentData[q.accession];
            let qi = -1;
            if (qAlign && qAlign.refPos) {
                for (let t = 0; t < qAlign.refPos.length; t++) {
                    if (qAlign.refPos[t] === ri) { qi = t; break; }
                }
            } else {
                const off = sequenceAlignment[q.accession] || 0;
                qi = ri - off;
            }
            if (qi >= 0 && qi < q.sequence.length) {
                const s = blosumScore(refSeq[ri], q.sequence[qi]);
                sum += s; count++;
            }
        }
        // 权重 = 平均得分的指数映射，保守位点权重高
        const avg = count > 0 ? sum / count : 0;
        iterWeights[ri] = Math.max(0.5, Math.min(3.0, (avg + 4) / 4));
    }

    // 使用迭代权重重新比对
    alignmentData = {};
    sequenceAlignment = {};
    // ref 恒等映射
    const refDP2 = [];
    for (let i = 0; i < refSeq.length; i++) refDP2.push(i);
    alignmentData[ref.accession] = { displayPos: refDP2, cols: refSeq.length, matchPct: 100, offset: 0 };
    sequenceAlignment[ref.accession] = 0;

    for (let i = 1; i < proteins.length; i++) {
        const query = proteins[i];
        const result = computeAlignmentNW(refSeq, query.sequence, refAnchors, iterWeights);
        alignmentData[query.accession] = {
            displayPos: result.queryDisplayPos,
            refPos: result.refPos,
            cols: result.cols,
            matchPct: result.matchPct,
            offset: result.offset,
        };
        sequenceAlignment[query.accession] = result.offset;
    }

    // 扩展 ref displayPos（第2轮）
    const extraCols2 = new Array(refSeq.length).fill(0);
    let maxPreShift2 = 0;
    for (let pi = 1; pi < proteins.length; pi++) {
        const refPosArr = alignmentData[proteins[pi].accession]?.refPos;
        if (!refPosArr) continue;
        let prevRi = -1, insCount = 0;
        for (let qi = 0; qi < refPosArr.length; qi++) {
            const ri = refPosArr[qi];
            if (ri >= 0) {
                if (insCount > 0) {
                    if (prevRi >= 0) {
                        for (let r = prevRi; r < ri && r < extraCols2.length; r++) {
                            extraCols2[r] = Math.max(extraCols2[r], insCount);
                        }
                    } else {
                        maxPreShift2 = Math.max(maxPreShift2, insCount);
                    }
                }
                prevRi = ri; insCount = 0;
            } else { insCount++; }
        }
    }
    if (extraCols2.some(n => n > 0) || maxPreShift2 > 0) {
        const newRefDP = [];
        let shift = maxPreShift2;
        for (let ri = 0; ri < refSeq.length; ri++) {
            newRefDP.push(ri + shift);
            shift += extraCols2[ri];
        }
        alignmentData[ref.accession].displayPos = newRefDP;
        alignmentData[ref.accession].cols = newRefDP[newRefDP.length - 1] + 1;
    }

    // 统一列同步（第2轮）
    for (let pi = 1; pi < proteins.length; pi++) {
        const q = proteins[pi];
        const qAlign = alignmentData[q.accession];
        if (!qAlign || !qAlign.refPos || !qAlign.displayPos) continue;
        const refPosArr = qAlign.refPos;
        const n = refPosArr.length;
        const newDP = new Array(n);
        for (let qi = 0; qi < n; qi++) {
            const ri = refPosArr[qi];
            if (ri >= 0 && ri < refDP2.length) { newDP[qi] = refDP2[ri]; }
        }
        for (let qi = 0; qi < n; qi++) {
            if (refPosArr[qi] >= 0) continue;
            let leftQI = qi - 1;
            while (leftQI >= 0 && refPosArr[leftQI] < 0) leftQI--;
            let rightQI = qi + 1;
            while (rightQI < n && refPosArr[rightQI] < 0) rightQI++;
            if (leftQI >= 0 && rightQI < n) {
                const leftCol = newDP[leftQI], rightCol = newDP[rightQI];
                const insertCount = rightQI - leftQI - 1;
                if (insertCount > 0 && rightCol - leftCol > insertCount) {
                    newDP[qi] = Math.round(leftCol + (rightCol - leftCol) / (insertCount + 1) * (qi - leftQI));
                } else {
                    newDP[qi] = Math.round(leftCol + (rightCol - leftCol) * (qi - leftQI) / (rightQI - leftQI + 1));
                }
            } else if (leftQI >= 0) {
                newDP[qi] = newDP[leftQI] + (qi - leftQI);
            } else if (rightQI < n) {
                newDP[qi] = Math.max(0, Math.min(newDP[rightQI] - 1, qi));
            } else {
                newDP[qi] = 0;
            }
        }
        qAlign.displayPos = newDP;
        qAlign.cols = newDP.reduce((m, v) => v > m ? v : m, 0) + 1;
    }
    // 第2轮结束，统一列数

    // ====== 统一列数：确保所有 displayPos 映射到同一列空间 ======
    // 不修改 refPos（NW 原始结果已经正确）
    let maxCols = 0;
    for (let pi = 0; pi < proteins.length; pi++) {
        const d = alignmentData[proteins[pi].accession];
        if (d && d.cols && d.cols > maxCols) maxCols = d.cols;
    }
    if (maxCols > 0) {
        for (let pi = 0; pi < proteins.length; pi++) {
            const d = alignmentData[proteins[pi].accession];
            if (d) d.cols = maxCols;
        }
    }

    // ====== 基于 refPos 重建 displayPos ======
    // 核心思路：refPos[qi]=ri → query[qi] 应与 ref[ri] 在同一列
    // 插入残基(refPos=-1)在相邻对齐残基之间插空放置
    const syncRefDP = alignmentData[ref.accession]?.displayPos;
    if (syncRefDP && syncRefDP.length > 0) {
        for (let pi = 1; pi < proteins.length; pi++) {
            const q = proteins[pi];
            const qAlign = alignmentData[q.accession];
            if (!qAlign || !qAlign.refPos || !qAlign.displayPos) continue;
            const refPosArr = qAlign.refPos;
            const n = refPosArr.length;
            // 跳过包含终止密码子 * 的序列（列同步会错误产生间隙）
            if (q.sequence.includes('*')) {
                continue;
            }
            const newDP = new Array(n);

            // 第一遍：对齐的残基固定到 ref 的列
            for (let qi = 0; qi < n; qi++) {
                const ri = refPosArr[qi];
                if (ri >= 0 && ri < syncRefDP.length) {
                    newDP[qi] = syncRefDP[ri];
                }
            }

            // 第二遍：插入残基在两个对齐残基之间均匀插空
            for (let qi = 0; qi < n; qi++) {
                if (refPosArr[qi] >= 0) continue; // 已设置
                // 找左侧最近对齐残基
                let leftQI = qi - 1;
                while (leftQI >= 0 && refPosArr[leftQI] < 0) leftQI--;
                // 找右侧最近对齐残基
                let rightQI = qi + 1;
                while (rightQI < n && refPosArr[rightQI] < 0) rightQI++;
                if (leftQI >= 0 && rightQI < n) {
                    // 两侧都有对齐 → 在中间均匀分布
                    const leftCol = newDP[leftQI];
                    const rightCol = newDP[rightQI];
                    const insertCount = rightQI - leftQI - 1;
                    if (insertCount > 0 && rightCol - leftCol > insertCount) {
                        const step = (rightCol - leftCol) / (insertCount + 1);
                        newDP[qi] = Math.round(leftCol + step * (qi - leftQI));
                    } else {
                        // 空间不够，紧跟在左侧之后
                        newDP[qi] = leftCol + (qi - leftQI);
                    }
                } else if (leftQI >= 0) {
                    // 只有左侧 → 跟在后面
                    newDP[qi] = newDP[leftQI] + (qi - leftQI);
                } else if (rightQI < n) {
                    // 只有右侧 → 放在前面
                    newDP[qi] = Math.max(0, Math.min(newDP[rightQI] - 1, qi));
                } else {
                    // 两边都没有 → 保持原列
                    newDP[qi] = qAlign.displayPos[qi];
                }
            }
            // 平移确保最小列为 0
            const colsMin = newDP.reduce((m, v) => v < m ? v : m, 0);
            if (colsMin < 0) {
                for (let i = 0; i < n; i++) newDP[i] -= colsMin;
            }
            // 兜底：确保无负列
            const minCol2 = newDP.reduce((m, v) => v < m ? v : m, 0);
            if (minCol2 < 0) {
                for (let i = 0; i < n; i++) newDP[i] -= minCol2;
            }
            qAlign.displayPos = newDP;
            const maxD = newDP.reduce((m, v) => v > m ? v : m, 0);
            qAlign.cols = maxD + 1;
            // 更新 matchPct
            let matches = 0, total = 0;
            for (let qi = 0; qi < refPosArr.length; qi++) {
                const ri = refPosArr[qi];
                if (ri >= 0 && ri < refSeq.length) {
                    total++;
                    if (q.sequence[qi] === refSeq[ri]) matches++;
                }
            }
            qAlign.matchPct = total > 0 ? Math.round(matches / total * 100) : 0;
        }
        // 更新 ref cols
        const maxRefD = syncRefDP.reduce((m, v) => v > m ? v : m, 0);
        alignmentData[ref.accession].cols = maxRefD + 1;
    }

    // ===== 标签内联为新列：在所有序列中插入「标签缺口列」，使工作序列的标签残基作为插入列出现，
    //       其余序列在该处为 gap，且工作序列的实序列残基仍精确对齐父序列。 =====
    // 1) 计算 N 端 gutter（最长 N 端标签）与所有内部/C 端标签的插入点（父坐标列）
    let nTermGutter = 0;
    for (const p of proteins) {
        if (!p.isWorkingSeq || !p.parentAccession) continue;
        const nTags = (p.features || []).filter(f => f.manual && f.insertSeq && f.insertSeq.length > 0 && (f.start - 1) === 0);
        for (const t of nTags) nTermGutter = Math.max(nTermGutter, t.insertSeq.length);
    }
    // 收集插入点：origCol -> 需要插入的列数（相同位置取最大值）
    const insMap = new Map();
    if (nTermGutter > 0) insMap.set(0, Math.max(insMap.get(0) || 0, nTermGutter));
    for (const p of proteins) {
        if (!p.isWorkingSeq || !p.parentAccession) continue;
        const parentDPp = alignmentData[p.parentAccession]?.displayPos;
        if (!parentDPp) continue;
        const tmods = (p.features || []).filter(f => f.manual && f.insertSeq && f.insertSeq.length > 0)
            .map(f => { const ms = f.start - 1, me = f.end - 1; return { ms, me, L: me - ms + 1 }; });
        const trb = (ws) => { let n = 0; for (const t of tmods) if (ws > t.me) n += t.L; return n; };
        for (const t of tmods) {
            if (t.ms === 0) continue; // N 端由 gutter 处理
            const prevParentPos = (t.ms - 1) - trb(t.ms - 1);
            if (prevParentPos < 0) continue;
            // 缺口插在该父残基之前（该残基随后右移）；C 端则插在末尾之后
            const origCol = (prevParentPos + 1 < parentDPp.length)
                ? parentDPp[prevParentPos + 1]
                : (parentDPp[parentDPp.length - 1] || 0) + 1;
            insMap.set(origCol, Math.max(insMap.get(origCol) || 0, t.L));
        }
    }
    // 列重映射：在插入点之前累积位移（oc == col 时该列本身也右移，给缺口让位）
    const insList = [...insMap.entries()].sort((a, b) => a[0] - b[0]);
    const beforeAdd = (col) => { let a = 0; for (const [oc, L] of insList) if (oc < col) a += L; return a; };
    const remap = (col) => col + beforeAdd(col) + (insMap.has(col) ? insMap.get(col) : 0);

    // 2) 工作序列：实序列残基走 remap(parentDP)，标签残基落在插入缺口列
    for (const p of proteins) {
        if (!p.isWorkingSeq || !p.parentAccession) continue;
        const parentAlign = alignmentData[p.parentAccession];
        if (!parentAlign) continue;
        const parentDP = parentAlign.displayPos;
        if (!parentDP) continue;

        // 复制父序列的 matchPct/cols（浅拷贝），然后替换 displayPos 和 refPos
        alignmentData[p.accession] = { ...parentAlign };
        sequenceAlignment[p.accession] = sequenceAlignment[p.parentAccession] || 0;

        // 收集所有手动标签特征（按起始位置排序）。标签由 insertSeq 标识，兼容任意 type 命名。
        const tagMods = (p.features || [])
            .filter(f => f.manual && f.insertSeq && f.insertSeq.length > 0)
            .sort((a, b) => a.start - b.start)
            .map(f => {
                const ms = f.start - 1, me = f.end - 1;
                return { ms, me, L: me - ms + 1, isNTerm: ms === 0 };
            });

        const newDP = [];   // displayPos：实序列残基对齐父序列列（经缺口重映射）；标签内联为缺口列
        const newRef = [];  // refPos：用于着色比较（标签→-1，实序列→正确参考位置）

        // 辅助：统计 wsPos 之前累计的标签残基数（用于把工作坐标还原成父坐标）
        const tagResBeforeAt = (ws) => {
            let n = 0;
            for (const t of tagMods) if (ws > t.me) n += t.L;
            return n;
        };

        for (let wsPos = 0; wsPos < p.sequence.length; wsPos++) {
            const tag = tagMods.find(t => wsPos >= t.ms && wsPos <= t.me);
            if (tag) {
                const local = wsPos - tag.ms;
                if (tag.isNTerm) {
                    newDP.push(beforeAdd(0) + local); // 左侧 gutter 缺口列 0..L-1
                } else {
                    const prevParentPos = (tag.ms - 1) - tagResBeforeAt(tag.ms - 1);
                    const k = prevParentPos + 1; // 该父残基之前插入缺口
                    const origCol = (k >= 0 && k < parentDP.length)
                        ? parentDP[k]
                        : (parentDP[parentDP.length - 1] || 0) + 1;
                    newDP.push(origCol + beforeAdd(origCol) + local);
                }
                newRef.push(-1); // 无参考映射
            } else {
                // 实序列残基：parentPos = 之前累计的真实残基数（工作坐标 − 之前标签残基数）
                const parentPos = wsPos - tagResBeforeAt(wsPos);
                if (parentPos >= 0 && parentPos < parentDP.length) {
                    // 实序列残基对齐父序列对应列（经缺口重映射），保证与其它序列正确对齐
                    newDP.push(remap(parentDP[parentPos]));
                    // refPos 必须映射到「全局参考 proteins[0]」的索引，而非父序列原始索引，
                    // 否则父序列不是第一条序列时，保守性/一致度着色会用错参考位置。
                    const pRef = parentAlign.refPos;
                    newRef.push((pRef && parentPos < pRef.length) ? pRef[parentPos] : parentPos);
                } else {
                    newDP.push(-1);
                    newRef.push(-1);
                }
            }
        }

        alignmentData[p.accession].displayPos = newDP;
        alignmentData[p.accession].refPos = newRef;
        let mc = 0; for (const c of newDP) if (c > mc) mc = c;
        alignmentData[p.accession].cols = mc + 1;
    }

    // 3) 其余（非工作）序列整体重映射，腾出标签缺口列（与缺口列一致，保证对齐）
    for (const p of proteins) {
        if (p.isWorkingSeq) continue;
        const d = alignmentData[p.accession];
        if (!d || !d.displayPos) continue;
        let mc = 0;
        d.displayPos = d.displayPos.map(c => {
            if (c < 0) return c;
            const v = remap(c);
            if (v > mc) mc = v;
            return v;
        });
        d.cols = mc + 1;
    }

    computeConservationMatchPct();

    // 显示匹配百分比摘要
    const pctParts = [];
    for (let pi = 1; pi < proteins.length; pi++) {
        const p = proteins[pi];
        const d = alignmentData[p.accession];
        const pct = d ? d.matchPct : 0;
        pctParts.push(`${p.accession}: ${pct}%`);
    }
    showToast(t('toast.alignComplete') + ' · ' + pctParts.join(' · '), 'success');

    // 显示保守性着色按钮
    const conservationBtn = document.getElementById('btn-conservation');
    if (conservationBtn) conservationBtn.style.display = '';
    const conDD = document.getElementById('btn-conservation-dd');
    if (conDD) conDD.style.display = '';
    viewer._clampScroll();
    viewer.fitToView();
    showAlignmentControls();
}

// ====== 活性位点锚定局部比对 (Smith-Waterman)

function smithWaterman(refSeq, querySeq, refRegionLen) {
    // 返回 { score, refStart, refEnd, qryStart, qryEnd, refAligned, qryAligned, matchPct }
    // 仿射gap Smith-Waterman：高 match + 低 gap 惩罚
    const n = refSeq.length, m = querySeq.length;
    if (n === 0 || m === 0) return null;

    const MATCH = 3, MISMATCH = -2, GAP_OPEN = -8, GAP_EXTEND = -2;
    const M = Array(n + 1).fill(null).map(() => new Float64Array(m + 1));
    const I = Array(n + 1).fill(null).map(() => new Float64Array(m + 1));
    const D = Array(n + 1).fill(null).map(() => new Float64Array(m + 1));
    const tbM = Array(n + 1).fill(null).map(() => new Uint8Array(m + 1));
    const tbI = Array(n + 1).fill(null).map(() => new Uint8Array(m + 1));
    const tbD = Array(n + 1).fill(null).map(() => new Uint8Array(m + 1));

    let maxScore = 0, maxI = 0, maxJ = 0, maxState = 0;
    for (let i = 1; i <= n; i++) {
        for (let j = 1; j <= m; j++) {
            const s = refSeq[i - 1] === querySeq[j - 1] ? MATCH : MISMATCH;
            // M
            const mDiag = M[i - 1][j - 1] + s;
            const iDiag = I[i - 1][j - 1] + s;
            const dDiag = D[i - 1][j - 1] + s;
            const mBest = Math.max(0, mDiag, iDiag, dDiag);
            if (mBest === 0) { M[i][j] = 0; tbM[i][j] = 3; }
            else {
                M[i][j] = mBest;
                tbM[i][j] = mBest === mDiag ? 0 : (mBest === iDiag ? 1 : 2);
                if (mBest > maxScore) { maxScore = mBest; maxI = i; maxJ = j; maxState = 0; }
            }
            // I (gap in query)
            const iOpen = M[i - 1][j] + GAP_OPEN;
            const iExt = I[i - 1][j] + GAP_EXTEND;
            const iBest = Math.max(0, iOpen, iExt);
            if (iBest === 0) { I[i][j] = 0; tbI[i][j] = 3; }
            else { I[i][j] = iBest; tbI[i][j] = iBest === iOpen ? 0 : 1; }
            // D (gap in ref)
            const dOpen = M[i][j - 1] + GAP_OPEN;
            const dExt = D[i][j - 1] + GAP_EXTEND;
            const dBest = Math.max(0, dOpen, dExt);
            if (dBest === 0) { D[i][j] = 0; tbD[i][j] = 3; }
            else { D[i][j] = dBest; tbD[i][j] = dBest === dOpen ? 0 : 1; }
        }
    }

    if (maxScore === 0) return null;

    // Traceback from best cell
    const refAligned = [], qryAligned = [];
    let i = maxI, j = maxJ, state = maxState;
    while (i > 0 && j > 0) {
        let val;
        if (state === 0) val = M[i][j]; else if (state === 1) val = I[i][j]; else val = D[i][j];
        if (val <= 0) break;

        if (state === 0) {
            const prev = tbM[i][j];
            if (prev === 3) break;
            refAligned.push(refSeq[i-1]); qryAligned.push(querySeq[j-1]);
            i--; j--; state = prev;
        } else if (state === 1) {
            const prev = tbI[i][j];
            if (prev === 3) break;
            refAligned.push(refSeq[i-1]); qryAligned.push('-');
            i--; state = prev === 0 ? 0 : 1;
        } else {
            const prev = tbD[i][j];
            if (prev === 3) break;
            refAligned.push('-'); qryAligned.push(querySeq[j-1]);
            j--; state = prev === 0 ? 0 : 2;
        }
    }
    const refStart = i, qryStart = j;
    const refEnd = maxI - 1, qryEnd = maxJ - 1;
    refAligned.reverse(); qryAligned.reverse();

    // 计算 matchPct：基于 refRegionLen（选定区域的长度）
    // 这样低相似度序列不会只取 1-2 个残基然后显示 100%
    const ra = refAligned.join(''), qa = qryAligned.join('');
    let matches = 0, total = 0;
    for (let k = 0; k < ra.length; k++) {
        if (ra[k] !== '-' && qa[k] !== '-') { total++; if (ra[k] === qa[k]) matches++; }
    }
    // 如果 total 太小（< refRegionLen 的 1/3），用区域长度做分母
    const effectiveTotal = Math.max(total, refRegionLen > 0 ? Math.round(refRegionLen * 0.4) : total);
    const matchPct = effectiveTotal > 0 ? Math.round(matches / effectiveTotal * 100) : 0;

    return { score: maxScore, refStart, refEnd, qryStart, qryEnd, refAligned: ra, qryAligned: qa, matchPct, alnLen: ra.length };
}

// ============================================
// 9d. 交互式局部比对（框选区域）
// ============================================

function alignSelectedRegion() {
    if (proteins.length < 2 || seqSelection.pIdx < 0 || seqSelection.start < 0 || seqSelection.end < 0) {
        showToast(t('toast.selectRegionFirst'), 'warn');
        return;
    }

    // 如果没有对齐过，先自动对齐
    if (!alignmentData || Object.keys(alignmentData).length < 2) {
        showToast(t('toast.aligning'), 'info');
        autoAlignSequences();
        setTimeout(() => showToast(t('toast.reselectRegion'), 'info'), 100);
        return;
    }

    const selProtein = proteins[seqSelection.pIdx];
    const start = seqSelection.start;
    const end = seqSelection.end;
    const regionLen = end - start + 1;
    if (regionLen < 5) {
        showToast(t('toast.regionTooSmall'), 'warn');
        return;
    }

    // SW 找每条序列的最佳匹配区域
    const refSubSeq = selProtein.sequence.substring(start, end + 1);
    const results = [];

    for (let pi = 0; pi < proteins.length; pi++) {
        const query = proteins[pi];
        if (pi === seqSelection.pIdx || query.isWorkingSeq) continue;

        const swResult = smithWaterman(refSubSeq, query.sequence, regionLen);
        if (swResult) {
            results.push({
                accession: query.accession,
                start: swResult.qryStart + 1,
                end: swResult.qryEnd + 1,
                matchPct: swResult.matchPct,
                score: swResult.score,
                alnLen: swResult.alnLen,
            });
        }
    }

    if (results.length === 0) {
        showToast(t('toast.localAlignNoMatch'), 'warn');
        return;
    }

    // 画布高亮
    showActiveRegion = true;
    activeSiteAlignResults = {
        region: { refStart: start + 1, refEnd: end + 1, protein: selProtein.accession },
        queries: results,
    };
    viewer.markDirty();

    // 模态框
    let html = `<div style="padding:16px;max-height:70vh;overflow-y:auto;">`;
    html += `<h3 style="color:var(--accent);margin:0 0 4px 0;" data-i18n="dialog.localAlign">${t('dialog.localAlign')}</h3>`;
    html += `<div style="font-size:13px;color:var(--fg2);margin-bottom:12px;">`;
    html += `<b>${selProtein.accession}</b> ${start}–${end} (${regionLen} aa) · Smith-Waterman</div>`;
    html += `<div style="margin-bottom:12px;padding:10px;background:var(--bg2);border-radius:6px;border:1px solid var(--border);font-family:JetBrains Mono,monospace;font-size:12px;word-break:break-all;"><span style="color:var(--accent)">${refSubSeq.substring(0, 80)}</span>${refSubSeq.length > 80 ? '<span style="color:var(--muted)">…</span>' : ''}</div>`;
    for (const r of results) {
        const color = r.matchPct > 80 ? 'var(--accent)' : r.matchPct > 50 ? '#f59e0b' : 'var(--danger)';
        html += `<div style="margin-bottom:8px;padding:10px;background:var(--bg2);border-radius:6px;border:1px solid var(--border);">
          <div style="display:flex;justify-content:space-between;"><b>${r.accession}</b><span style="color:${color};font-weight:600;">${r.matchPct}%</span></div>
          <div style="font-size:12px;color:var(--fg2);margin-top:2px;">位置 ${r.start}–${r.end} · SW 得分 ${r.score} · 对齐 ${r.alnLen} aa</div></div>`;
    }
    html += `</div>`;
    document.getElementById('modal-title').textContent = t('dialog.localAlign');
    document.getElementById('sim-matrix-container').innerHTML = html;
    document.getElementById('modal-overlay').classList.add('open');
    window._activeModalType = 'localAlign';
    window._activeModalTitleKey = 'dialog.localAlign';
    clearSelection();
}

// ============================================
// 9e. 序列差异列表 (Feature D)
// ============================================

function showDiffTable() {
    if (proteins.length < 2) {
        showToast(t('toast.need2seqs'), 'warn');
        return;
    }

    const ref = proteins[0];
    const refDP = alignmentData[ref.accession]?.displayPos;
    let html = `<div style="padding:16px;max-height:75vh;overflow-y:auto;font-size:13px;">`;
    html += `<h3 style="color:var(--fg);margin:0 0 4px 0;">${t('dialog.diffList')}</h3>`;
    html += `<p style="color:var(--fg2);margin-bottom:12px;">${t('dialog.refSeq')}: <b>${ref.accession}</b> (${ref.sequence.length} aa) · ${t('dialog.diffDesc')}</p>`;

    for (let pi = 1; pi < proteins.length; pi++) {
        const qry = proteins[pi];
        const qAlign = alignmentData[qry.accession];
        const offset = sequenceAlignment[qry.accession] || 0;
        const diffs = [];

        if (qAlign && qAlign.refPos) {
            // 使用 NW 比对数据
            for (let i = 0; i < qAlign.refPos.length; i++) {
                const refIdx = qAlign.refPos[i];
                if (refIdx < 0) {
                    // 插入：找到它前面最近一个对齐的 ref 位置
                    let prevRef = 0;
                    for (let b = i - 1; b >= 0; b--) {
                        if (qAlign.refPos[b] >= 0) { prevRef = qAlign.refPos[b] + 1; break; }
                    }
                    const insPos = prevRef === 0 ? '1' : (prevRef + '-' + (prevRef + 1));
                    diffs.push({ pos: insPos, ref: '—', qry: qry.sequence[i], type: 'insertion' });
                } else if (refIdx < ref.sequence.length) {
                    if (qry.sequence[i] !== ref.sequence[refIdx]) {
                        diffs.push({ pos: refIdx + 1, ref: ref.sequence[refIdx], qry: qry.sequence[i], type: 'substitution' });
                    }
                }
            }
            // 检查 ref 中有但 query 没有的残基（gap in query = deletion）
            const qrySet = new Set(qAlign.refPos.filter(r => r >= 0));
            for (let ri = 0; ri < ref.sequence.length; ri++) {
                if (!qrySet.has(ri)) {
                    diffs.push({ pos: ri + 1, ref: ref.sequence[ri], qry: '—', type: 'deletion' });
                }
            }
        } else {
            // 使用简单偏移
            for (let i = 0; i < qry.sequence.length && i + offset < ref.sequence.length; i++) {
                const ri = i + offset;
                if (ri < 0) continue;
                if (qry.sequence[i] !== ref.sequence[ri]) {
                    diffs.push({ pos: ri + 1, ref: ref.sequence[ri], qry: qry.sequence[i], type: 'substitution' });
                }
            }
            if (offset > 0) {
                for (let i = 0; i < offset && i < ref.sequence.length; i++) {
                    diffs.push({ pos: i + 1, ref: ref.sequence[i], qry: '—', type: 'deletion' });
                }
            }
        }

        diffs.sort((a, b) => a.pos - b.pos);

        html += `<div style="margin-bottom:14px;padding:12px;background:var(--bg2);border-radius:6px;border:1px solid var(--border);">`;
        html += `<div style="font-weight:600;color:var(--fg);font-size:14px;margin-bottom:6px;">${qry.accession}`;
        html += ` <span style="font-weight:400;color:var(--fg2);font-size:12px;">${diffs.length} ${t('dialog.diffSites')}</span></div>`;

        if (diffs.length === 0) {
            html += `<div style="color:var(--accent);font-size:13px;">✅ ${t('dialog.identical')}</div>`;
        } else if (diffs.length > 200) {
            html += `<div style="color:var(--muted);font-size:12px;">${t('dialog.tooManyDiffs')} (${diffs.length})，${t('dialog.showFirst200')}</div>`;
            html += buildDiffTable(diffs.slice(0, 200));
        } else {
            html += buildDiffTable(diffs);
        }
        html += `</div>`;
    }
    html += `</div>`;
    document.getElementById('modal-title').textContent = t('dialog.diffList');
    document.getElementById('sim-matrix-container').innerHTML = html;
    document.getElementById('modal-overlay').classList.add('open');
    window._activeModalType = 'diffList';
    window._activeModalTitleKey = 'dialog.diffList';
}


function buildDiffTable(diffs) {
    let html = `<div style="max-height:300px;overflow-y:auto;font-family:JetBrains Mono,monospace;font-size:12px;">`;
    html += `<table style="width:100%;border-collapse:collapse;">`;
    html += `<thead><tr style="position:sticky;top:0;background:var(--bg2);">
        <th style="padding:4px 8px;text-align:left;color:var(--muted);border-bottom:1px solid var(--border);">${t('dialog.colPos')}</th>
        <th style="padding:4px 8px;text-align:center;color:var(--muted);border-bottom:1px solid var(--border);">${t('dialog.colRef')}</th>
        <th style="padding:4px 8px;text-align:center;color:var(--muted);border-bottom:1px solid var(--border);">${t('dialog.colVar')}</th>
        <th style="padding:4px 8px;text-align:left;color:var(--muted);border-bottom:1px solid var(--border);">${t('dialog.colType')}</th>
    </tr></thead><tbody>`;
    for (const d of diffs) {
        const typeColor = d.type === 'substitution' ? '#f59e0b' : d.type === 'deletion' ? '#ef4444' : '#3b82f6';
        const typeLabel = d.type === 'substitution' ? t('featType.replacement') : d.type === 'deletion' ? t('featType.deletion') : t('featType.insertion');
        html += `<tr>
            <td style="padding:3px 8px;color:var(--fg2);">${d.pos}</td>
            <td style="padding:3px 8px;text-align:center;color:var(--accent);">${d.ref}</td>
            <td style="padding:3px 8px;text-align:center;color:${d.qry === '—' ? 'var(--muted)' : 'var(--danger)'};">${d.qry}</td>
            <td style="padding:3px 8px;color:${typeColor};">${typeLabel}</td>
        </tr>`;
    }
    html += `</tbody></table></div>`;
    return html;
}

// ============================================
// 9f. 比对质量报告
// ============================================

function showAlignmentReport() {
    if (proteins.length < 2) {
        showToast(t('toast.need2seqs'), 'warn');
        return;
    }

    const ref = proteins[0];
    const refSeq = ref.sequence;
    const seqLen = refSeq.length;
    let html = `<div style="padding:16px;max-height:75vh;overflow-y:auto;font-size:13px;">`;
    html += `<h3 style="color:var(--fg);margin:0 0 4px 0;">🔍 ${t('dialog.alignReport')}</h3>`;
    html += `<p style="color:var(--fg2);margin-bottom:12px;">${t('dialog.refSeq')}: <b>${ref.accession}</b> (${seqLen} aa) · ${proteins.length - 1} ${t('dialog.querySeqs')}</p>`;

    // 全局统计
    let totalIdentical = 0, totalPositions = 0;
    const conservationBuckets = { high: 0, mid: 0, low: 0 };

    // 对每个 ref 位置计算保守度
    for (let ri = 0; ri < seqLen; ri++) {
        let matches = 0, total = 0;
        for (let pi = 1; pi < proteins.length; pi++) {
            const q = proteins[pi];
            const qAlign = alignmentData[q.accession];
            let qIdx = -1;
            if (qAlign && qAlign.refPos) {
                for (let qi = 0; qi < qAlign.refPos.length; qi++) {
                    if (qAlign.refPos[qi] === ri) { qIdx = qi; break; }
                }
            } else {
                const off = sequenceAlignment[q.accession] || 0;
                qIdx = ri - off;
            }
            if (qIdx >= 0 && qIdx < q.sequence.length) {
                total++;
                if (q.sequence[qIdx] === refSeq[ri]) matches++;
            }
        }
        if (total > 0) {
            totalPositions++;
            const pct = matches / total;
            if (pct >= 0.8) { conservationBuckets.high++; totalIdentical++; }
            else if (pct >= 0.5) conservationBuckets.mid++;
            else conservationBuckets.low++;
        }
    }

    const overallPct = totalPositions > 0 ? Math.round(totalIdentical / totalPositions * 100) : 0;
    let grade, gradeColor;
    if (overallPct >= 80) { grade = t('align.grade.excellent'); gradeColor = '#22c55e'; }
    else if (overallPct >= 60) { grade = t('align.grade.good'); gradeColor = '#f59e0b'; }
    else if (overallPct >= 40) { grade = t('align.grade.fair'); gradeColor = '#f97316'; }
    else { grade = t('align.grade.poor'); gradeColor = '#ef4444'; }

    // 总结卡片
    html += `<div style="display:flex;gap:12px;margin-bottom:14px;flex-wrap:wrap;">`;
    html += `<div style="flex:1;min-width:120px;padding:12px;background:var(--bg2);border-radius:8px;border:1px solid var(--border);text-align:center;">
        <div style="font-size:28px;font-weight:700;color:${gradeColor};">${grade}</div>
        <div style="font-size:11px;color:var(--muted);margin-top:4px;">${t('align.overallScore')}</div></div>`;
    html += `<div style="flex:1;min-width:100px;padding:12px;background:var(--bg2);border-radius:8px;border:1px solid var(--border);text-align:center;">
        <div style="font-size:24px;font-weight:600;color:var(--fg);">${overallPct}%</div>
        <div style="font-size:11px;color:var(--muted);margin-top:4px;">${t('align.identity')}</div></div>`;
    html += `<div style="flex:1;min-width:100px;padding:12px;background:var(--bg2);border-radius:8px;border:1px solid var(--border);text-align:center;">
        <div style="font-size:24px;font-weight:600;color:var(--accent);">${conservationBuckets.high}</div>
        <div style="font-size:11px;color:var(--muted);margin-top:4px;">${t('align.highCons')}</div></div>`;
    html += `<div style="flex:1;min-width:100px;padding:12px;background:var(--bg2);border-radius:8px;border:1px solid var(--border);text-align:center;">
        <div style="font-size:24px;font-weight:600;color:var(--danger);">${conservationBuckets.low}</div>
        <div style="font-size:11px;color:var(--muted);margin-top:4px;">${t('align.lowCons')}</div></div>`;
    html += `</div>`;

    // 保守性分布条
    const highPct = totalPositions > 0 ? Math.round(conservationBuckets.high / totalPositions * 100) : 0;
    const midPct = totalPositions > 0 ? Math.round(conservationBuckets.mid / totalPositions * 100) : 0;
    const lowPct = totalPositions > 0 ? Math.round(conservationBuckets.low / totalPositions * 100) : 0;
    html += `<div style="margin-bottom:14px;padding:10px;background:var(--bg2);border-radius:6px;border:1px solid var(--border);">`;
    html += `<div style="font-size:12px;color:var(--fg2);margin-bottom:6px;">${t('align.consDistribution')} (${totalPositions}${t('align.alignedPositions')})</div>`;
    html += `<div style="display:flex;height:20px;border-radius:4px;overflow:hidden;">`;
    html += `<div style="flex:${highPct};background:#22c55e;display:flex;align-items:center;justify-content:center;font-size:10px;color:#fff;font-weight:600;${highPct < 10 ? 'min-width:4px' : ''}">${highPct > 8 ? highPct + '%' : ''}</div>`;
    html += `<div style="flex:${midPct};background:#f59e0b;display:flex;align-items:center;justify-content:center;font-size:10px;color:#fff;font-weight:600;${midPct < 10 ? 'min-width:4px' : ''}">${midPct > 8 ? midPct + '%' : ''}</div>`;
    html += `<div style="flex:${lowPct};background:#ef4444;display:flex;align-items:center;justify-content:center;font-size:10px;color:#fff;font-weight:600;${lowPct < 10 ? 'min-width:4px' : ''}">${lowPct > 8 ? lowPct + '%' : ''}</div>`;
    html += `</div>`;
    html += `<div style="display:flex;justify-content:space-between;font-size:10px;color:var(--muted);margin-top:3px;">
        <span>🟢 ≥80% (${conservationBuckets.high})</span>
        <span>🟡 50-80% (${conservationBuckets.mid})</span>
        <span>🔴 &lt;50% (${conservationBuckets.low})</span>
    </div></div>`;

    // 每条序列详细统计
    html += `<div style="font-size:13px;font-weight:600;color:var(--fg);margin-bottom:8px;">${t('align.perSeqStats')}</div>`;
    for (let pi = 1; pi < proteins.length; pi++) {
        const q = proteins[pi];
        const qAlign = alignmentData[q.accession];
        const off = sequenceAlignment[q.accession] || 0;
        let matchCount = 0, totalCount = 0, gapCount = 0, gapLen = 0, maxGap = 0;

        if (qAlign && qAlign.refPos) {
            const gapRuns = [];
            let curGap = 0;
            for (let qi = 0; qi < qAlign.refPos.length; qi++) {
                const r = qAlign.refPos[qi];
                if (r < 0) { curGap++; }
                else {
                    if (curGap > 0) { gapRuns.push(curGap); gapLen += curGap; maxGap = Math.max(maxGap, curGap); gapCount++; curGap = 0; }
                    if (r < refSeq.length) { totalCount++; if (q.sequence[qi] === refSeq[r]) matchCount++; }
                }
            }
            if (curGap > 0) { gapRuns.push(curGap); gapLen += curGap; maxGap = Math.max(maxGap, curGap); gapCount++; }
            // 也要统计 ref 有但 query 无的缺失
            const qrySet = new Set(qAlign.refPos.filter(r => r >= 0));
            let delRuns = [], curDel = 0;
            for (let ri = 0; ri < refSeq.length; ri++) {
                if (!qrySet.has(ri)) { curDel++; }
                else { if (curDel > 0) { delRuns.push(curDel); curDel = 0; } }
            }
            if (curDel > 0) delRuns.push(curDel);
            gapCount += delRuns.length;
            gapLen += delRuns.reduce((a, b) => a + b, 0);
            delRuns.forEach(d => maxGap = Math.max(maxGap, d));
        } else {
            // 简单偏移模式
            for (let i = 0; i < q.sequence.length && i + off < refSeq.length; i++) {
                const ri = i + off;
                if (ri >= 0) { totalCount++; if (q.sequence[i] === refSeq[ri]) matchCount++; }
            }
            if (off > 0) { gapCount = 1; gapLen = off; maxGap = off; }
        }

        const pct = totalCount > 0 ? Math.round(matchCount / totalCount * 100) : 0;
        const color = pct > 80 ? 'var(--accent)' : pct > 50 ? '#f59e0b' : 'var(--danger)';
        html += `<div style="margin-bottom:8px;padding:10px;background:var(--bg2);border-radius:6px;border:1px solid var(--border);">`;
        html += `<div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:4px;">`;
        html += `<span style="font-weight:600;color:var(--fg);font-size:13px;">${q.accession}</span>`;
        html += `<span style="color:${color};font-weight:600;">${pct}%</span></div>`;
        html += `<div style="display:flex;gap:12px;font-size:12px;color:var(--fg2);flex-wrap:wrap;">`;
        html += `<span>${t('align.alignedResidues')}: ${totalCount}</span>`;
        html += `<span>${t('align.match')}: ${matchCount}</span>`;
        html += `<span>${t('align.mismatch')}: ${totalCount - matchCount}</span>`;
        html += `<span>${t('align.gap')} ${t('align.regions')}: ${gapCount}</span>`;
        html += `<span>${t('align.maxGap')}: ${maxGap} aa</span>`;
        html += `<span>${t('align.gapTotal')}: ${gapLen} aa</span>`;
        html += `</div></div>`;
    }

    html += `<p style="color:var(--muted);font-size:11px;margin:8px 0 0;">💡 ${t('align.reportHint')}</p>`;

    // ====== 列同步冲突检测 ======
    let conflictCols = 0, totalCols = 0, maxConflict = 0;
    for (const p of proteins) {
        const d = alignmentData[p.accession];
        if (!d || !d.displayPos || d.displayPos.length === 0) continue;
        const colCount = {};
        for (let ci = 0; ci < d.displayPos.length; ci++) {
            const col = d.displayPos[ci];
            if (!colCount[col]) colCount[col] = 0;
            colCount[col]++;
        }
        totalCols = Math.max(totalCols, d.cols || 0);
        for (const col of Object.keys(colCount)) {
            const c = parseInt(col);
            if (colCount[col] > 1) {
                conflictCols++;
                maxConflict = Math.max(maxConflict, colCount[col] - 1);
            }
        }
    }
    if (totalCols > 0) {
        const conflictPct = (conflictCols / totalCols * 100).toFixed(1);
        const isClean = conflictCols === 0;
        html += `<div style="margin-top:12px;padding:10px;background:var(--bg2);border-radius:6px;border:1px solid ${isClean ? 'rgba(34,197,94,0.3)' : 'rgba(239,68,68,0.3)'};">`;
        html += `<div style="display:flex;align-items:center;gap:8px;">`;
        html += `<span style="font-size:16px;">${isClean ? '✅' : '⚠️'}</span>`;
        html += `<span style="font-size:13px;font-weight:600;color:${isClean ? '#22c55e' : '#ef4444'};">${t('align.colSyncQuality')}</span>`;
        if (isClean) {
            html += `<span style="font-size:12px;color:var(--fg2);">${totalCols} ${t('dialog.colsClean')}</span>`;
        } else {
            html += `<span style="font-size:12px;color:var(--fg2);">${totalCols} ${t('dialog.colsConflict')} ${conflictCols} ${t('dialog.conflictCols')}（${conflictPct}%），${t('dialog.mostExtra')} ${maxConflict} ${t('copybar.residues')}</span>`;
            html += `<span style="font-size:11px;color:var(--muted);margin-left:4px;">${t('dialog.suggestRealign')}</span>`;
        }
        html += `</div></div>`;
    }

    html += `</div>`;
    document.getElementById('modal-title').textContent = t('dialog.alignReport');
    document.getElementById('sim-matrix-container').innerHTML = html;
    document.getElementById('modal-overlay').classList.add('open');
    window._activeModalType = 'alignReport';
    window._activeModalTitleKey = 'dialog.alignReport';
}

// ============================================
// 9g. 导出对齐FASTA
// ============================================


