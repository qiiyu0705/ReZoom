// ====== 框选后快速添加特征 ======
function addFeatureFromSelection() {
    if (seqSelection.pIdx < 0 || seqSelection.pIdx >= proteins.length || seqSelection.start < 0 || seqSelection.end < 0) return;
    const p = proteins[seqSelection.pIdx];
    openFeaturePanel('add');
    // 延迟等待 DOM 生成
    setTimeout(() => {
        const proteinSel = document.getElementById('feat-target-protein');
        const startInput = document.getElementById('feat-start');
        const endInput = document.getElementById('feat-end');
        if (proteinSel) proteinSel.value = p.accession;
        if (startInput) startInput.value = Math.min(seqSelection.start, seqSelection.end) + 1;
        if (endInput) endInput.value = Math.max(seqSelection.start, seqSelection.end) + 1;
        // 触发过滤条件更新
        if (startInput && endInput) {
            startInput.dispatchEvent(new Event('input'));
            endInput.dispatchEvent(new Event('input'));
        }
    }, 50);
}


// ============================================
// 8c. 特征统计面板