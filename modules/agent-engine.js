// ====== Agent Engine ======
// 依赖：agent-tools.js（TOOL_REGISTRY, buildToolSchemas）, agent-executor.js（parseInlineTools, stripInlineTools, executeTool）
// 功能：Agent 循环核心 — agentLoop()

const AGENT_MAX_ROUNDS = 5; // 防止无限循环
let _agentLog = []; // Agent 操作日志，用于调试导出

/**
 * 重置 Agent 日志
 */
function resetAgentLog() { _agentLog = []; }

/**
 * 获取 Agent 日志
 */
function getAgentLog() { return _agentLog; }

/**
 * Agent 主循环生成器
 *
 * 生成的事件类型:
 * - { type: 'text', content: string } — 流式文本片段
 * - { type: 'tool_start', count: number } — 开始执行工具
 * - { type: 'tool_result', name: string, success: boolean, error?: string } — 单个工具完成
 * - { type: 'tool_end' } — 本轮所有工具执行完毕
 * - { type: 'done' } — Agent 完成回复
 * - { type: 'error', content: string } — 错误
 *
 * @param {string} userMessage - 用户消息
 * @param {string} apiKey - API Key
 * @param {string} baseUrl - API 端点
 * @param {string} model - 模型名称
 * @param {Array} history - 对话历史
 * @param {AbortSignal} signal - 取消信号
 */
async function* agentLoop(userMessage, apiKey, baseUrl, model, history, signal) {
    const toolSchemas = buildToolSchemas();

    // 构建初始消息数组（system prompt 固定不变）
    const messages = buildMessages(history, userMessage, buildSystemPrompt());
    let hasExecutedTools = false;
    const sessionLog = { userMessage, startTime: new Date().toISOString(), rounds: [] };
    _agentLog.push(sessionLog);

    for (let round = 0; round < AGENT_MAX_ROUNDS; round++) {
        const roundLog = { round, mode: '', toolCalls: [], textOutput: '', timestamp: new Date().toISOString() };
        sessionLog.rounds.push(roundLog);
        let response;
        try {
            response = await fetch(baseUrl || 'https://api.openai.com/v1/chat/completions', {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    'Authorization': 'Bearer ' + apiKey
                },
                body: JSON.stringify({
                    model: model || 'gpt-4o',
                    messages,
                    tools: toolSchemas,
                    tool_choice: 'auto',
                    stream: true
                }),
                signal: signal || undefined
            });

            if (!response.ok) {
                let errMsg = 'API \u8bf7\u6c42\u5931\u8d25';
                try {
                    const errBody = await response.text();
                    errMsg += ' (' + response.status + '): ' + errBody.slice(0, 300);
                } catch {
                    errMsg += ' (' + response.status + ' ' + response.statusText + ')';
                }
                if (response.status === 401 || response.status === 403) {
                    errMsg += ' — 鉴权失败，请检查 API Key 是否正确（或是否已过期/失效）。';
                } else if (response.status === 404) {
                    errMsg += ' — 地址不存在，请检查 API Endpoint / 模型名是否正确。';
                } else if (response.status === 429) {
                    errMsg += ' — 请求被限流 (429)，请检查 API Key 配额或稍后重试。';
                }
                throw new Error(errMsg);
            }
        } catch (err) {
            if (err.name === 'AbortError') {
                yield { type: 'error', content: '\u7528\u6237\u53d6\u6d88\u4e86\u8bf7\u6c42' };
            } else {
                let msg = err.message || '\u7f51\u7edc\u9519\u8bef';
                // 网络层错误（非 HTTP 状态）通常是 Endpoint/连接问题
                if (/Failed to fetch|NetworkError|ECONN|fetch failed|getaddrinfo|ENOTFOUND|timeout|net::|aborted/i.test(msg)) {
                    msg = '\u65e0\u6cd5\u8fde\u63a5\u5230\u670d\u52a1\u5668\uff08' + msg + '\uff09\u3002\u8bf7\u68c0\u67e5 API Endpoint \u5730\u5740\u662f\u5426\u6b63\u786e\u3001\u7f51\u7edc\u662f\u5426\u53ef\u8fbe\u3002';
                }
                yield { type: 'error', content: msg };
            }
            return;
        }

        // ====== 流式读取：缓冲所有文本，收集 tool_calls ======
        const reader = response.body.getReader();
        const decoder = new TextDecoder();
        let buffer = '';
        let fullContent = '';
        let toolCallsAccum = [];
        let finishReason = 'stop';

        try {
            while (true) {
                const { done, value } = await reader.read();
                if (done) break;

                buffer += decoder.decode(value, { stream: true });
                const lines = buffer.split('\n');
                buffer = lines.pop() || '';

                for (const line of lines) {
                    if (!line.startsWith('data: ')) continue;
                    const data = line.slice(6).trim();
                    if (data === '[DONE]') break;

                    try {
                        const parsed = JSON.parse(data);
                        const delta = parsed.choices?.[0]?.delta || {};
                        finishReason = parsed.choices?.[0]?.finish_reason || finishReason;

                        // 缓冲文本内容（用于 fallback 检测）
                        if (delta.content) {
                            fullContent += delta.content;
                            // 如果尚未发现 tool_calls，直接流式输出文本
                            // （FC 模式下 delta.content 为 null，不会进这个分支）
                            if (toolCallsAccum.length === 0) {
                                yield { type: 'text', content: delta.content };
                            }
                        }

                        // 工具调用（Function Calling 模式）
                        if (delta.tool_calls) {
                            for (const tc of delta.tool_calls) {
                                const idx = tc.index;
                                if (!toolCallsAccum[idx]) {
                                    toolCallsAccum[idx] = { id: '', name: '', args: '' };
                                }
                                if (tc.id) toolCallsAccum[idx].id = tc.id;
                                if (tc.function?.name) toolCallsAccum[idx].name = tc.function.name;
                                if (tc.function?.arguments) toolCallsAccum[idx].args += tc.function.arguments;
                            }
                        }
                    } catch (e) {
                        // 跳过格式异常的 SSE 行
                    }
                }
            }
        } catch (err) {
            if (err.name === 'AbortError') {
                yield { type: 'error', content: '\u7528\u6237\u53d6\u6d88\u4e86\u8bf7\u6c42' };
            } else {
                yield { type: 'error', content: '\u6d41\u5f0f\u8bfb\u53d6\u5931\u8d25: ' + err.message };
            }
            return;
        }

        // ====== 判断模式并分发事件 ======
        roundLog.mode = finishReason === 'tool_calls' && toolCallsAccum.length > 0 ? 'FC' : (parseInlineTools(fullContent).length > 0 ? 'fallback' : 'text');

        // 方案 A：Function Calling 模式
        if (finishReason === 'tool_calls' && toolCallsAccum.length > 0) {
            // FC 模式下 fullContent 是空的（delta.content = null），无需发出 text
            const toolCalls = toolCallsAccum.map(tc => {
                let parsedArgs = {};
                if (tc.args) {
                    try { parsedArgs = JSON.parse(tc.args); }
                    catch (e) {
                        console.warn('[Agent] FC 参数解析失败:', tc.name, tc.args);
                    }
                }
                return { id: tc.id, name: tc.name, arguments: parsedArgs };
            });

            yield { type: 'tool_start', count: toolCalls.length };

            const toolResults = [];
            for (const tc of toolCalls) {
                const tStart = Date.now();
                try {
                    const result = await executeTool({ name: tc.name, id: tc.id, arguments: tc.arguments });
                    toolResults.push({
                        tool_call_id: tc.id,
                        role: 'tool',
                        content: JSON.stringify(result)
                    });
                    roundLog.toolCalls.push({ name: tc.name, args: tc.arguments, success: true, result, duration: Date.now() - tStart });
                    hasExecutedTools = true;
                    yield { type: 'tool_result', name: tc.name, success: !result.error };
                } catch (err) {
                    toolResults.push({
                        tool_call_id: tc.id,
                        role: 'tool',
                        content: JSON.stringify({ error: err.message })
                    });
                    roundLog.toolCalls.push({ name: tc.name, args: tc.arguments, success: false, error: err.message, duration: Date.now() - tStart });
                    yield { type: 'tool_result', name: tc.name, success: false, error: err.message };
                }
            }

            // 注入 tool 结果到消息历史，进入下一轮
            messages.push({
                role: 'assistant',
                content: null,
                tool_calls: toolCallsAccum.map(tc => ({
                    id: tc.id,
                    type: 'function',
                    function: { name: tc.name, arguments: tc.args }
                }))
            });
            messages.push(...toolResults);

            yield { type: 'tool_end' };
            continue; // 下一轮循环（允许继续调工具或输出文本）
        }

        // 方案 B：文本指令模式（fallback）
        const inlineTools = parseInlineTools(fullContent);
        if (inlineTools.length > 0) {
            const cleanText = stripInlineTools(fullContent);

            // 先发出清理后的文本
            if (cleanText) {
                yield { type: 'text', content: cleanText };
            }

            yield { type: 'tool_start', count: inlineTools.length };

            // 保存 AI 文本 + 工具结果到历史（M-7：文本 fallback 模式下不回灌 'tool' 角色消息，
            // 否则下一轮请求报 "messages with role 'tool' must be a response to a 'tool_call'"。
            // 改为把工具结果并入 assistant 文本，保证对话历史合法且上下文完整。）
            let assistantContent = cleanText || '[Executing tools...]';
            const toolSummaries = [];
            for (const tool of inlineTools) {
                try {
                    const result = await executeTool(tool);
                    hasExecutedTools = true;
                    toolSummaries.push('【工具 ' + tool.name + ' 结果】' + (result?.message || JSON.stringify(result)));
                    yield { type: 'tool_result', name: tool.name, success: !result.error };
                } catch (err) {
                    toolSummaries.push('【工具 ' + tool.name + ' 失败】' + err.message);
                    yield { type: 'tool_result', name: tool.name, success: false, error: err.message };
                }
            }
            if (toolSummaries.length > 0) {
                assistantContent += '\n' + toolSummaries.join('\n');
            }
            messages.push({ role: 'assistant', content: assistantContent });

            yield { type: 'tool_end' };
            continue; // 下一轮循环（允许继续调工具或输出文本）
        }

        // 方案 C：纯文本回复 → 结束（文本已在流式读取时实时发出）
        // 但如果文本为空且执行过工具，合成摘要
        if (fullContent) roundLog.textOutput = fullContent;
        if (!fullContent && hasExecutedTools) {
            const toolNames = [];
            for (const m of messages) {
                if (m.role === 'tool' && m.content) {
                    try {
                        const data = JSON.parse(m.content);
                        if (data.message) toolNames.push(data.message);
                        else if (data.error) toolNames.push('[错误] ' + data.error);
                    } catch (e) { /* skip */ }
                }
            }
            fullContent = '操作已完成。';
            if (toolNames.length > 0) fullContent += ' ' + toolNames.join('；');
            yield { type: 'text', content: fullContent };
        }

        messages.push({ role: 'assistant', content: fullContent || '' });
        yield { type: 'done', content: fullContent || '' };
        return;
    }

    // 达到最大轮数
    yield { type: 'error', content: 'Agent \u8fbe\u5230\u6700\u5927\u8f6e\u6570\u9650\u5236 (' + AGENT_MAX_ROUNDS + ')\uff0c\u53ef\u80fd\u9677\u5165\u5faa\u73af' };
}

/**
 * 构建消息数组：system prompt + 历史 + 当前用户消息
 */
function buildMessages(history, userMessage, systemPrompt) {
    const messages = [
        { role: 'system', content: systemPrompt }
    ];

    // 注入实时画布状态（system 级别）
    if (typeof buildContext === 'function') {
        const stateInfo = buildContext();
        const proteinCount = stateInfo.proteins?.length || 0;
        const proteinNames = stateInfo.proteins?.map(p => p.name || p.accession).filter(Boolean).join(', ') || '无';
        messages.push({
            role: 'system',
            content: '[实时画布状态] 当前加载 ' + proteinCount + ' 个蛋白: ' + proteinNames
                + (stateInfo.alignment ? '，已对齐' : '')
                + '。此信息为当前真实状态。'
        });
    }

    // 仅注入当前页面会话内的历史（刷新页面前的旧历史只存档，不作为上下文）
    if (history && Array.isArray(history) && history.length > 0) {
        const sessionFrom = (typeof aiSessionStartIdx !== 'undefined' && aiSessionStartIdx > 0) ? aiSessionStartIdx : 0;
        const sessionHistory = history.slice(sessionFrom);
        // 同一会话内至少有一个完整轮次（user + assistant）才注入
        const hasCompleteTurn = sessionHistory.filter(m => m.role === 'user' || m.role === 'assistant').length >= 2;
        if (hasCompleteTurn) {
            for (const m of sessionHistory) {
                if (m.role === 'user' || m.role === 'assistant') {
                    messages.push({ role: m.role, content: m.content });
                }
            }
        }
    }

    messages.push({ role: 'user', content: userMessage });
    return messages;
}
