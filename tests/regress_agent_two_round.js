// regress_agent_two_round.js — 两轮 thinking 场景回归（第一轮思考+tool_calls → 第二轮 400/200）
// 场景 1：第二轮 400（thinking 回传被拒）→ 应显示清晰错误（覆盖用户真实场景）
// 场景 2：第二轮 200 → 正常继续（200 路径无二次消费）
const fs = require('fs'), path = require('path');
const { JSDOM } = require('jsdom');
const HTML = fs.readFileSync(path.resolve(__dirname, '..', 'build', 'ReZoom.html'), 'utf-8');

(async function () {
    function mkCtx(){return new Proxy({},{get:function(t,p){if(p==='measureText')return function(){return{width:0};};if(p==='canvas')return{width:0,height:0};return function(){};},set:function(){return true;}});}
    const D = new JSDOM(HTML, { runScripts: 'dangerously', pretendToBeVisual: true, url: 'http://localhost/', beforeParse: function (w) { w.HTMLCanvasElement.prototype.getContext = function () { return mkCtx(); }; w.requestAnimationFrame = function () { return 0; }; w.cancelAnimationFrame = function () {}; } });
    await new Promise(r => D.window.addEventListener('load', r, { once: true }));
    await new Promise(r => setTimeout(r, 1000));
    const W = D.window;

    const enc = new TextEncoder();
    function sse(chunks) {
        return new ReadableStream({ start(c) { for (const ch of chunks) c.enqueue(enc.encode(ch)); c.close(); } });
    }
    // 第一轮：思考 + tool_calls（reasoning_content 流式 + tool_calls 结尾）
    const round1SSE =
        'data: {"choices":[{"delta":{"reasoning_content":"让我想想用户需要什么..."},"finish_reason":null}]}\n\n' +
        'data: {"choices":[{"delta":{"tool_calls":[{"index":0,"id":"call_1","function":{"name":"getCanvasState","arguments":"{}"}}]},"finish_reason":null}]}\n\n' +
        'data: {"choices":[{"delta":{},"finish_reason":"tool_calls"}]}\n\n' +
        'data: [DONE]\n\n';

    let callCount = 0;
    const scenario = { round2Status: 400 };
    W.fetch = async function () {
        callCount++;
        if (callCount === 1) {
            return new Response(sse([round1SSE]), { status: 200, headers: { 'Content-Type': 'text/event-stream' } });
        }
        // 第二轮：按场景返回
        if (scenario.round2Status >= 400) {
            return new Response('{"error":{"message":"invalid reasoning_content format"}}', { status: scenario.round2Status, headers: { 'Content-Type': 'application/json' } });
        }
        const okSSE = 'data: {"choices":[{"delta":{"content":"完成"},"finish_reason":"stop"}]}\n\n' + 'data: [DONE]\n\n';
        return new Response(sse([okSSE]), { status: 200, headers: { 'Content-Type': 'text/event-stream' } });
    };

    async function runAgent() {
        const events = [];
        const gen = W.agentLoop('帮我给PLOD1的工作序列设计一个引物', 'sk-valid-key', 'https://api.deepseek.com/v1', 'deepseek-chat', [], null, { planMode: 'off', thinking: true });
        try {
            while (true) {
                const nxt = await gen.next();
                if (nxt.done) break;
                events.push({ type: nxt.value.type, c: nxt.value.content ? String(nxt.value.content).slice(0, 50) : nxt.value.name || '' });
                if (nxt.value.type === 'error') break;
            }
        } catch (e) { events.push({ type: 'EXCEPTION', c: e.message }); }
        return events;
    }

    console.log('== 场景1：第二轮 400（thinking 回传被拒——用户真实场景最可能）==');
    callCount = 0; scenario.round2Status = 400;
    let ev = await runAgent();
    console.log('事件:', JSON.stringify(ev.map(x => x.type + ':' + x.c)));
    const hasGetReader = JSON.stringify(ev).includes('getReader') || JSON.stringify(ev).includes('not yet locked');
    const hasClearErr = ev.some(x => x.type === 'error' && !/getReader/.test(x.c));
    console.log((hasGetReader ? '❌ 仍有 getReader' : '✅ 无 getReader') + ' | ' + (hasClearErr ? '✅ 有清晰错误' : '❌ 无清晰错误'));
    if (hasGetReader || !hasClearErr) process.exitCode = 1;

    console.log('\n== 场景2：第二轮 200（正常继续）==');
    callCount = 0; scenario.round2Status = 200;
    ev = await runAgent();
    console.log('事件:', JSON.stringify(ev.map(x => x.type + ':' + x.c)));
    const gotText = ev.some(x => x.type === 'text' && x.c.includes('完成'));
    console.log(gotText ? '✅ 第二轮 200 正常流式' : '❌ 第二轮未正常输出');
    if (!gotText) process.exitCode = 1;

    console.log('\n两轮请求数（应为3：第一轮+第二轮=2次fetch，工具执行不发请求）:', callCount);
    process.exit(process.exitCode || 0);
})().catch(e => { console.error('FATAL', e.message); process.exit(1); });
