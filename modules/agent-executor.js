// ====== Agent Executor ======
// 依赖：agent-tools.js（TOOL_REGISTRY）, ai-assistant.js（buildContext）
// 功能：解析器（双通道）+ 执行器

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
        const result = await tool.execute(toolCall.arguments || {});
        return result;
    } catch (err) {
        // 仅当本工具执行期间确实压入了快照（即它是突变类、且可能已部分修改）才回滚，
        // 避免回滚到用户此前的无关状态。
        if (typeof undo === 'function' && (typeof getUndoDepth === 'function') && getUndoDepth() > depthBefore) {
            try { undo(); } catch (e) { /* 静默失败 */ }
        }
        throw err;
    } finally {
        // 执行后刷新上下文（异步，不阻塞返回）
        if (typeof buildContext === 'function') {
            try { buildContext(); } catch (e) { console.warn('[Agent] 上下文刷新失败:', e); }
        }
    }
}
