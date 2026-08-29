// ====== Agent Executor ======
// 依赖：agent-tools.js（TOOL_REGISTRY）, ai-assistant.js（buildContext）
// 功能：解析器（双通道）+ 执行器

// ============================================================
// 0. H1 画布状态快照（内部函数，不注册为 agent tool → 不增工具数）
//    用于动作类工具执行前后对比，生成 state diff 附到工具返回值，
//    让 Agent 确认“操作是否生效”。未来 J 层可将其包装为只读 tool。
// ============================================================
function getCanvasState() {
    const snap = {
        proteins: [],
        alignment: 'none',
        featureCount: 0,
        selection: null,
        workingSeq: false,
        loadedFiles: 0,
        hiddenRanges: 0,
        aaColoringEnabled: false,
        conservationColoring: false,
        conservationMode: 'match',
        showActiveRegion: false,
        plddtEnabled: false,
        pdbEnabled: false
    };
    const plist = (typeof proteins !== 'undefined') ? proteins : [];
    snap.proteins = plist.map(p => ({ name: p.name || '', acc: p.accession || '', len: (p.sequence || '').length }));
    snap.featureCount = plist.reduce((s, p) => s + ((p.features || []).length), 0);
    if (typeof alignmentData !== 'undefined' && alignmentData) {
        const keys = Object.keys(alignmentData).filter(k => k !== 'cols' && k !== 'matchPct');
        if (keys.length >= 2) snap.alignment = 'auto';
    }
    if (typeof seqSelection !== 'undefined' && seqSelection && seqSelection.pIdx >= 0 && seqSelection.start >= 0) {
        snap.selection = { pIdx: seqSelection.pIdx, start: seqSelection.start + 1, end: seqSelection.end + 1 };
    }
    if (typeof workingSeq !== 'undefined' && workingSeq) snap.workingSeq = true;
    if (typeof loadedFiles !== 'undefined' && loadedFiles) snap.loadedFiles = (loadedFiles.length || 0);
    if (typeof hiddenRanges !== 'undefined' && hiddenRanges) snap.hiddenRanges = Object.keys(hiddenRanges).length;
    if (typeof aaColoringEnabled !== 'undefined') snap.aaColoringEnabled = !!aaColoringEnabled;
    if (typeof conservationColoring !== 'undefined') snap.conservationColoring = !!conservationColoring;
    if (typeof conservationMode !== 'undefined') snap.conservationMode = conservationMode;
    if (typeof showActiveRegion !== 'undefined') snap.showActiveRegion = !!showActiveRegion;
    if (typeof plddtEnabled !== 'undefined') snap.plddtEnabled = !!plddtEnabled;
    if (typeof pdbEnabled !== 'undefined') snap.pdbEnabled = !!pdbEnabled;
    return snap;
}

function diffStates(before, after) {
    const d = {};
    const bSet = new Set(before.proteins.map(p => p.acc || p.name));
    const aSet = new Set(after.proteins.map(p => p.acc || p.name));
    const added = after.proteins.filter(p => (p.acc || p.name) && !bSet.has(p.acc || p.name)).map(p => p.name || p.acc);
    const removed = before.proteins.filter(p => (p.acc || p.name) && !aSet.has(p.acc || p.name)).map(p => p.name || p.acc);
    if (added.length) d.proteinsAdded = added;
    if (removed.length) d.proteinsRemoved = removed;
    if (before.alignment !== after.alignment) d.alignment = { from: before.alignment, to: after.alignment };
    if (after.featureCount !== before.featureCount) d.featureCountDelta = after.featureCount - before.featureCount;
    if (JSON.stringify(before.selection) !== JSON.stringify(after.selection)) d.selection = { from: before.selection, to: after.selection };
    if (before.workingSeq !== after.workingSeq) d.workingSeq = after.workingSeq;
    if (before.loadedFiles !== after.loadedFiles) d.loadedFilesDelta = after.loadedFiles - before.loadedFiles;
    if (before.hiddenRanges !== after.hiddenRanges) d.hiddenRangesDelta = after.hiddenRanges - before.hiddenRanges;
    if (before.aaColoringEnabled !== after.aaColoringEnabled) d.aaColoring = { from: before.aaColoringEnabled, to: after.aaColoringEnabled };
    if (before.conservationColoring !== after.conservationColoring) d.conservationColoring = { from: before.conservationColoring, to: after.conservationColoring };
    if (before.conservationMode !== after.conservationMode) d.conservationMode = { from: before.conservationMode, to: after.conservationMode };
    if (before.showActiveRegion !== after.showActiveRegion) d.showActiveRegion = { from: before.showActiveRegion, to: after.showActiveRegion };
    if (before.plddtEnabled !== after.plddtEnabled) d.plddt = { from: before.plddtEnabled, to: after.plddtEnabled };
    if (before.pdbEnabled !== after.pdbEnabled) d.pdb = { from: before.pdbEnabled, to: after.pdbEnabled };
    return d;
}

// ============================================================
// 1. 文本指令通道 - 解析 [TOOL: {...}] 格式
// ============================================================
function parseInlineTools(text) {
    if (!text) return [];
    // 匹配 [TOOL: {"name":"xxx","arguments":{...}}] 格式
    // 用保守匹配：先定位 [TOOL: 开头，再定位第一个 ] 为止
    const tools = [];
    let searchStart = 0;
    while (true) {
        const startIdx = text.indexOf('[TOOL:', searchStart);
        if (startIdx === -1) break;
        const endIdx = text.indexOf(']', startIdx);
        if (endIdx === -1) break;
        const raw = text.slice(startIdx + 6, endIdx).trim();
        try {
            const parsed = JSON.parse(raw);
            if (parsed && parsed.name) {
                tools.push(parsed);
            }
        } catch (e) {
            console.warn('[Agent] 文本指令解析失败，跳过:', raw.slice(0, 100));
        }
        searchStart = endIdx + 1;
    }
    return tools;
}

/**
 * 从文本中移除所有 [TOOL: ...] 指令，返回纯文本
 */
function stripInlineTools(text) {
    if (!text) return '';
    // 移除 [TOOL: 开始到下一个 ] 为止的所有内容
    return text.replace(/\[TOOL:[^\]]*\]/g, '').trim();
}

// ============================================================
// 3. 工具前置条件检查
// ============================================================
function checkPrerequisites(tool) {
    if (tool.prerequisite && !tool.prerequisite()) {
        throw new Error(tool.prerequisiteMsg || `前置条件不满足: ${tool.name}`);
    }
    return true;
}

// ============================================================
// 4. 执行单个工具
// ============================================================
async function executeTool(toolCall) {
    // ablation 开关：__ABLATION_QUERY_TOOLS=false 时拦截只读 Query 工具（schema 移除 + executor 拦截，双保险）
    const _QUERY_NAMES = ['getCanvasState','getResidueContext','getFeaturesInRange','getConservationScore','getSequenceWindow'];
    if (window.__ABLATION_QUERY_TOOLS === false && _QUERY_NAMES.indexOf(toolCall.name) >= 0) {
        return { success: false, error: '当前配置下该只读查询工具不可用（ablation 模式）' };
    }
    const tool = TOOL_REGISTRY[toolCall.name];
    if (!tool) {
        // 尝试大小写不敏感匹配
        const matched = Object.values(TOOL_REGISTRY).find(
            t => t.name.toLowerCase() === toolCall.name.toLowerCase()
        );
        if (matched) {
            return executeTool({ ...toolCall, name: matched.name });
        }
        throw new Error(`未知工具: ${toolCall.name}`);
    }

    // 前置检查
    checkPrerequisites(tool);

    // M-6：撤销快照由各工具自行决定（突变类工具内部已调用 pushUndoState），
    // executor 不再统一压栈，避免「一次突变压两份快照需按两次撤销」且只读工具污染撤销栈。
    const depthBefore = (typeof getUndoDepth === 'function') ? getUndoDepth() : 0;

    try {
        // H1：执行前抓取画布状态快照（ablation 开关：window.__ABLATION_STATEDIFF 可设为 false 关掉这段）
        const _before = (window.__ABLATION_STATEDIFF !== false && typeof getCanvasState === 'function') ? getCanvasState() : null;
        const result = await tool.execute(toolCall.arguments || {});
        // H1：执行后对比快照，附加 state diff 让 Agent 确认操作是否生效
        if (_before && typeof getCanvasState === 'function') {
            const _after = getCanvasState();
            const _diff = diffStates(_before, _after);
            if (result && typeof result === 'object' && !Array.isArray(result)) {
                result.stateDiff = _diff;
            } else if (typeof result === 'string') {
                return { message: result, stateDiff: _diff };
            }
        }
        return result;
    } catch (err) {
        // 仅当本工具执行期间确实压入了快照（即它是突变类、且可能已部分修改）才回滚，
        // 避免回滚到用户此前的无关状态。
        if (typeof undo === 'function' && (typeof getUndoDepth === 'function') && getUndoDepth() > depthBefore) {
            try { undo(); } catch (e) { /* 静默失败 */ }
        }
        throw err;
    }
}
