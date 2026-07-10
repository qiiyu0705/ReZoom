// ====== features.js — 精简版 ======
// 所有通用函数已迁移到 viewer.js（加载顺序靠后，覆盖本文件定义）。
// 此处仅保留 viewer.js 中不存在的独有函数。

// ====== 特征面板目标蛋白选择器辅助 ======
function selectTargetAndRefresh(accession) {
    const sel = document.getElementById('feat-target-protein');
    if (sel) { sel.value = accession; }
    updateFeatWSMsg();
}

