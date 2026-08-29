// ====== Agent Engine ======
// 依赖：agent-tools.js（TOOL_REGISTRY, buildToolSchemas）, agent-executor.js（parseInlineTools, stripInlineTools, executeTool）
// 功能：Agent 循环核心 — agentLoop()

// G3：轮次上限可在「设置 → API 密钥配置」里调整（5/10/15 三档），存 localStorage。
// H2：默认 10（简单任务已早退，复杂任务给足空间；配合连续相同调用检测避免死循环）
const AGENT_MAX_ROUNDS_DEFAULT = 10;
const AGENT_MAX_ROUNDS_OPTIONS = [5, 10, 15];
const AGENT_MAX_ROUNDS_KEY = 'proteinviz-agent-max-rounds';

/**
 * 读取当前 Agent 轮次上限。
 * 未设置 / 非数字 / 不在白名单内 → 一律回落默认值 10，避免坏值把循环卡死或放飞。
 */
function getAgentMaxRounds() {
    let raw = null;
    try { raw = localStorage.getItem(AGENT_MAX_ROUNDS_KEY); } catch (e) { raw = null; }
    const n = parseInt(raw, 10);
    return AGENT_MAX_ROUNDS_OPTIONS.indexOf(n) >= 0 ? n : AGENT_MAX_ROUNDS_DEFAULT;
}

// ============================================================
// G1：计划模式——两档：'auto'（默认，先展示计划并自动执行）/ 'off'（直接执行）
// 在「设置 → API 密钥配置」里选择。旧值 'confirm' 回落 'auto'。
// 开启后 agentLoop 首轮 system prompt 要求只输出编号计划、不调工具；
// 展示计划后自动续跑（不等待确认）。
// ============================================================
const AGENT_PLAN_MODE_KEY = 'proteinviz-agent-planmode';

/** 读取计划模式（默认 'auto'）。存 localStorage：'off' | 其他（含旧 'confirm'）→ 'auto' */
function getPlanMode() {
    try { return localStorage.getItem(AGENT_PLAN_MODE_KEY) === 'off' ? 'off' : 'auto'; } catch (e) { return 'auto'; }
}

// ============================================================
// 思考模式（Reasoning / Thinking）：默认开启。
// - DeepSeek V4 原生支持：请求体带 thinking:{type:'enabled'} + reasoning_effort:'high'
// - 不支持思考的端点（如 OpenAI 官方 gpt-4o）收到参数可能 400 → 自动降级重试一次
// - 思考模式下工具调用轮次必须回传 reasoning_content，否则 API 400
// ============================================================
const AGENT_THINKING_KEY = 'proteinviz-agent-thinking';

/** 读取思考模式开关（默认开启） */
function getThinkingMode() {
    try { return localStorage.getItem(AGENT_THINKING_KEY) !== 'off'; } catch (e) { return true; }
}

// （三档→两档后，confirm 等待/确认函数已移除：计划模式统一为展示后自动执行）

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
 * @param {Object} [opts] - 可选参数
 * @param {string} [opts.planMode] - G1：'auto'（默认，先出计划再自动执行）| 'off'（直接执行）
 */
async function* agentLoop(userMessage, apiKey, baseUrl, model, history, signal, opts) {
    const toolSchemas = buildToolSchemas();
    const planMode = (window.__ABLATION_PLAN_CONFIRM === false) ? 'off' : ((opts && opts.planMode) === 'off' ? 'off' : 'auto');
    const planActive = planMode === 'auto';
    // 思考模式：默认开启；若端点不支持则本会话内自动降级关闭（不再带 thinking 参数）
    let thinkingOn = getThinkingMode();
    // Bug2 修复：续跑注入的 user 消息必须与原始提问同语言——
    // 否则（如英文提问时注入中文"请按上述计划执行"）模型按"最后一条 user 消息"判断语言，把回答切成中文。
    const userIsChinese = /[\u4e00-\u9fff]/.test(userMessage || '');
    const planConfirmMsg = userIsChinese ? '请按上述计划执行。' : 'Please proceed with the plan as described above.';
    const planViolationMsg = userIsChinese
        ? '你处于计划模式：本轮不允许调用任何工具，请只输出编号计划。'
        : 'You are in plan mode: this turn you must NOT call any tool; output only a numbered plan.';

    // 构建初始消息数组（system prompt 固定不变；plan 模式追加计划指令段）
    const messages = buildMessages(history, userMessage, buildSystemPrompt(planActive));
    let hasExecutedTools = false;
    let _lastToolSig = '';   // H2：上一轮工具调用签名
    let _repeatStreak = 0;   // H2：连续相同调用计数
    let planStage = planActive; // G1：是否处于“等待计划”阶段（首轮纯计划，展示后自动解除）
    const sessionLog = { userMessage, startTime: new Date().toISOString(), rounds: [], planMode, thinking: thinkingOn };
    _agentLog.push(sessionLog);

    // 单次会话内锁定轮次上限：中途改设置不影响正在跑的循环
    const maxRounds = getAgentMaxRounds();
    sessionLog.maxRounds = maxRounds;

    for (let round = 0; round < maxRounds; round++) {
        const roundLog = { round, mode: '', toolCalls: [], textOutput: '', timestamp: new Date().toISOString() };
        sessionLog.rounds.push(roundLog);
        let response = null;
        let networkErr = null;
        // 构建请求并发送；若带思考参数被端点拒绝（400/unknown field），自动去掉参数降级重试一次；
        // 503（服务繁忙）/429（限流）/网络错误：指数退避自动重试（最多 4 次尝试，总等待 ≤ ~10s）。
        for (let attempt = 0; attempt < 4 && !response; attempt++) {
            const body = {
                model: model || 'gpt-4o',
                messages,
                tools: toolSchemas,
                tool_choice: 'auto',
                stream: true
            };
            if (thinkingOn) {
                // DeepSeek V4 思考模式（OpenAI 兼容格式）；不支持时由下方降级逻辑兜底
                body.thinking = { type: 'enabled' };
                body.reasoning_effort = 'high';
            }
            try {
                response = await fetch(baseUrl || 'https://api.openai.com/v1/chat/completions', {
                    method: 'POST',
                    headers: {
                        'Content-Type': 'application/json',
                        'Authorization': 'Bearer ' + apiKey
                    },
                    body: JSON.stringify(body),
                    signal: signal || undefined
                });
                if (!response.ok) {
                    let errBody = '';
                    try { errBody = await response.text(); } catch (e) { /* 忽略 */ }
                    const combined = (response.status + ' ' + errBody).slice(0, 400);
                    // 思考参数被拒 → 降级重试（仅尝试一次，且必须是首个请求带 thinking 的场景）
                    if (thinkingOn && attempt === 0 && /thinking|reasoning_effort|unknown (field|parameter)|unexpected field|not supported|not support|invalid.*parameter/i.test(combined)) {
                        console.warn('[Agent] 当前端点不支持 thinking 参数，已自动降级为普通模式重试。');
                        thinkingOn = false;
                        sessionLog.thinking = false;
                        response = null;
                        continue;
                    }
                    // 503（服务繁忙）/ 429（限流）→ 指数退避自动重试（body 已被 text() 消费，必须置 null 重新请求）
                    if ((response.status === 503 || response.status === 429) && attempt < 3) {
                        const waitMs = [1200, 3000, 6000][attempt] || 6000;
                        console.warn('[Agent] API 服务繁忙/限流 (HTTP ' + response.status + ')，' + (waitMs / 1000) + 's 后自动重试（第 ' + (attempt + 1) + ' 次）。');
                        response = null;
                        await new Promise(r => setTimeout(r, waitMs));
                        continue;
                    }
                    let errMsg = 'API \u8bf7\u6c42\u5931\u8d25';
                    errMsg += ' (' + response.status + '): ' + errBody.slice(0, 300);
                    if (response.status === 401 || response.status === 403) {
                        errMsg += ' — 鉴权失败，请检查 API Key 是否正确（或是否已过期/失效）。';
                    } else if (response.status === 404) {
                        errMsg += ' — 地址不存在，请检查 API Endpoint / 模型名是否正确。';
                    } else if (response.status === 429) {
                        errMsg += ' — 请求被限流 (429)，请检查 API Key 配额或稍后重试。';
                    } else if (response.status === 503) {
                        errMsg += ' — 服务繁忙 (503)，已自动重试仍失败，请稍后重试。';
                    }
                    throw new Error(errMsg);
                }
            } catch (err) {
                if (err.name === 'AbortError') {
                    yield { type: 'error', content: '\u7528\u6237\u53d6\u6d88\u4e86\u8bf7\u6c42' };
                    return;
                }
                if (err && /Failed to fetch|NetworkError|ECONN|fetch failed|getaddrinfo|ENOTFOUND|timeout|net::|aborted/i.test(err.message || '')) {
                    // 网络层错误：可重试（指数退避）；4 次都失败才报错
                    if (attempt < 3) {
                        const waitMs = [1200, 3000, 6000][attempt] || 6000;
                        console.warn('[Agent] 网络错误，' + (waitMs / 1000) + 's 后自动重试（第 ' + (attempt + 1) + ' 次）。');
                        response = null;
                        await new Promise(r => setTimeout(r, waitMs));
                        continue;
                    }
                    networkErr = '\u65e0\u6cd5\u8fde\u63a5\u5230\u670d\u52a1\u5668\uff08' + err.message + '\uff09\u3002\u8bf7\u68c0\u67e5 API Endpoint \u5730\u5740\u662f\u5426\u6b63\u786e\u3001\u7f51\u7edc\u662f\u5426\u53ef\u8fbe\u3002';
                } else {
                    networkErr = err.message || '\u7f51\u7edc\u9519\u8bef';
                }
                // FIX: 必须清空 response——非 200（401/429/5xx）时 body 已被 response.text() 消费并锁定，
                // 若留着这个 response，下方 if(!response) 不成立，会 fall through 到 response.body.getReader()
                // 报 "streams that are not yet locked"（真实原因被掩盖成 getReader 错误）。
                response = null;
                break; // 不可重试的业务/鉴权错误，交外层统一报错
            }
        }
        if (!response) {
            yield { type: 'error', content: networkErr || '\u7f51\u7edc\u9519\u8bef' };
            return;
        }

        // ====== 流式读取：缓冲所有文本，收集 tool_calls ======
        const reader = response.body.getReader();
        const decoder = new TextDecoder();
        let buffer = '';
        let fullContent = '';
        let reasoningContent = ''; // 思考模式：思维链内容（DeepSeek 工具调用轮次必须回传）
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
                            // 始终实时流式输出文本，不抑制 tool_calls 之后到达的文本。
                            // 旧逻辑在 toolCallsAccum 非空时丢弃后续文本，会导致：
                            // 1) 模型若先吐 tool_calls 后吐叙述，叙述文本直接丢失；
                            // 2) 首个事件变成 tool_start，工具日志被挂到气泡最顶（"工具块跑到最上面"）。
                            // G1：plan 阶段抑制流式文本——计划只以 'plan' 事件一次性发出，
                            //     避免计划先以普通段落渲染、再叠加计划卡片导致重复。
                            if (!planStage) yield { type: 'text', content: delta.content };
                        }
                        // 思考模式：累积思维链（reasoning_content），工具调用轮次须随 assistant 消息回传；
                        // 同时以 'reasoning' 事件实时流式输出，UI 可展示可折叠的思考过程。
                        if (delta.reasoning_content) {
                            reasoningContent += delta.reasoning_content;
                            yield { type: 'reasoning', content: delta.reasoning_content };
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

        // ====== G1：计划模式阶段 ======
        // 首轮：模型只允许输出编号计划，禁止调用工具；展示后自动续跑（auto，不再等待确认）。
        if (planStage) {
            const fcToolCalls = finishReason === 'tool_calls' && toolCallsAccum.length > 0;
            const inlineTools = parseInlineTools(fullContent);
            if (fcToolCalls || inlineTools.length > 0) {
                // 违规：本轮不许执行工具——把提示回灌给模型，让它重新只输出计划
                roundLog.mode = 'plan-violation';
                messages.push({ role: 'assistant', content: fullContent || '[违规调用工具，已忽略本轮工具调用]', reasoning_content: reasoningContent || undefined });
                messages.push({ role: 'user', content: planViolationMsg });
                continue; // 下一轮，仍在 planStage
            }
            if (!fullContent.trim()) {
                yield { type: 'error', content: 'Agent 未输出计划内容。' };
                return;
            }
            // 纯文本 = 计划 → 展示后自动续跑（auto）
            roundLog.mode = 'plan';
            roundLog.textOutput = fullContent;
            yield { type: 'plan', content: fullContent, mode: planMode };
            messages.push({ role: 'assistant', content: fullContent, reasoning_content: reasoningContent || undefined });
            messages.push({ role: 'user', content: planConfirmMsg });
            planStage = false;
            continue;
        }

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
                    yield { type: 'tool_result', name: tc.name, success: !result.error, args: tc.arguments, result };
                } catch (err) {
                    toolResults.push({
                        tool_call_id: tc.id,
                        role: 'tool',
                        content: JSON.stringify({ error: err.message })
                    });
                    roundLog.toolCalls.push({ name: tc.name, args: tc.arguments, success: false, error: err.message, duration: Date.now() - tStart });
                    yield { type: 'tool_result', name: tc.name, success: false, error: err.message, args: tc.arguments };
                }
            }

            // 注入 tool 结果到消息历史，进入下一轮
            // 思考模式下：工具调用轮次的 reasoning_content 必须回传，否则 API 返回 400
            messages.push({
                role: 'assistant',
                content: null,
                tool_calls: toolCallsAccum.map(tc => ({
                    id: tc.id,
                    type: 'function',
                    function: { name: tc.name, arguments: tc.args }
                })),
                reasoning_content: thinkingOn && reasoningContent ? reasoningContent : undefined
            });
            messages.push(...toolResults);

            // H2：连续相同工具调用检测（死循环早退；ablation 开关：__ABLATION_REPEAT_DETECT=false 跳过）
            const _sig = toolCalls.map(tc => tc.name + '::' + JSON.stringify(tc.arguments)).join('||');
            if (window.__ABLATION_REPEAT_DETECT !== false) {
                if (_sig && _sig === _lastToolSig) _repeatStreak++; else _repeatStreak = 0;
                _lastToolSig = _sig;
                if (_repeatStreak >= 2) {
                    yield { type: 'error', content: 'Agent 检测到连续相同的工具调用（轮次 ' + (round + 1) + '），可能陷入循环，已提前终止。请调整指令或检查输入数据。' };
                    return;
                }
            }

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
                    yield { type: 'tool_result', name: tool.name, success: !result.error, args: tool.arguments, result };
                } catch (err) {
                    toolSummaries.push('【工具 ' + tool.name + ' 失败】' + err.message);
                    yield { type: 'tool_result', name: tool.name, success: false, error: err.message, args: tool.arguments };
                }
            }
            if (toolSummaries.length > 0) {
                assistantContent += '\n' + toolSummaries.join('\n');
            }
            messages.push({ role: 'assistant', content: assistantContent, reasoning_content: thinkingOn && reasoningContent ? reasoningContent : undefined });

            // H2：连续相同工具调用检测（死循环早退；ablation 开关同 FC 路径）
            const _sig2 = inlineTools.map(t => t.name + '::' + JSON.stringify(t.arguments || {})).join('||');
            if (window.__ABLATION_REPEAT_DETECT !== false) {
                if (_sig2 && _sig2 === _lastToolSig) _repeatStreak++; else _repeatStreak = 0;
                _lastToolSig = _sig2;
                if (_repeatStreak >= 2) {
                    yield { type: 'error', content: 'Agent 检测到连续相同的工具调用（轮次 ' + (round + 1) + '），可能陷入循环，已提前终止。请调整指令或检查输入数据。' };
                    return;
                }
            }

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

        messages.push({ role: 'assistant', content: fullContent || '', reasoning_content: thinkingOn && reasoningContent ? reasoningContent : undefined });
        yield { type: 'done', content: fullContent || '' };
        return;
    }

    // 达到最大轮数
    yield { type: 'error', content: 'Agent \u8fbe\u5230\u6700\u5927\u8f6e\u6570\u9650\u5236 (' + maxRounds + ')\uff0c\u53ef\u80fd\u9677\u5165\u5faa\u73af\uff1b\u53ef\u5728\u300c\u8bbe\u7f6e \u2192 API \u5bc6\u94a5\u914d\u7f6e\u300d\u4e2d\u8c03\u9ad8\u4e0a\u9650' };
}

/**
 * 构建消息数组：system prompt + 历史 + 当前用户消息
 */
function buildMessages(history, userMessage, systemPrompt) {
    const messages = [
        { role: 'system', content: systemPrompt }
    ];

    // H3：完整画布状态已由 buildSystemPrompt() 注入 messages[0] 的
    // "## Current Visualization State (JSON)" 代码块（含 proteins / selection /
    // alignment / viewport 等）。此处不再重复注入弱化摘要，避免重复 token 与信息不一致。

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
