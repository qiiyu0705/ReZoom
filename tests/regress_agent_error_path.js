// regress_agent_error_path.js — 非 200 响应错误路径回归测试
// 保护：agentLoop 在 401/429/5xx 时必须 yield 清晰错误，
//       不得 fall through 到 response.body.getReader() 报 "not yet locked"。
// 用 mock fetch 模拟各种非 200 响应（无需联网、无需 key）。
const fs = require('fs'), path = require('path');
const { JSDOM } = require('jsdom');
const HTML = fs.readFileSync(path.resolve(__dirname, '..', 'build', 'ReZoom.html'), 'utf-8');

let pass = 0, fail = 0;
function check(label, cond) {
    if (cond) { pass++; console.log('  PASS ' + label); }
    else { fail++; console.log('  FAIL ' + label); }
}

(async function () {
    function mkCtx() {
        return new Proxy({}, {
            get: function (t, p) { if (p === 'measureText') return function () { return { width: 0 }; }; if (p === 'canvas') return { width: 0, height: 0 }; return function () {}; },
            set: function () { return true; }
        });
    }
    // mock fetch：可控响应（status + body）
    const scenario = { status: 200, body: '', failTimes: 0 }; // failTimes>0：前 N 次返回 503
    let fetchCall = 0;
    const mockFetch = async function () {
        fetchCall++;
        if (scenario.failTimes > 0) {
            if (fetchCall <= scenario.failTimes) {
                return new Response('{"error":{"message":"Service is too busy"}}', { status: 503, headers: { 'Content-Type': 'application/json' } });
            }
            scenario.failTimes = 0; // 成功后重置
        }
        if (scenario.status >= 400) {
            // 非 200：返回可读 body 的 Response（body 会被 agent-engine 的 response.text() 消费）
            const r = new Response(scenario.body, { status: scenario.status, headers: { 'Content-Type': 'application/json' } });
            return r;
        }
        // 200：返回 SSE 流（'data: [DONE]' 立即结束）
        const enc = new TextEncoder();
        const stream = new ReadableStream({
            start(controller) {
                controller.enqueue(enc.encode('data: {"choices":[{"delta":{"content":"ok"},"finish_reason":"stop"}]}\n\n'));
                controller.enqueue(enc.encode('data: [DONE]\n\n'));
                controller.close();
            }
        });
        return new Response(stream, { status: 200, headers: { 'Content-Type': 'text/event-stream' } });
    };
    // jsdom 页面内无 fetch，必须挂到 window 上（agent-engine 用的是页面全局 fetch）
    const realFetch = global.fetch;

    const D = new JSDOM(HTML, {
        runScripts: 'dangerously', pretendToBeVisual: true, url: 'http://localhost/',
        beforeParse: function (w) {
            w.HTMLCanvasElement.prototype.getContext = function () { return mkCtx(); };
            w.requestAnimationFrame = function () { return 0; };
            w.cancelAnimationFrame = function () {};
        }
    });
    await new Promise(r => D.window.addEventListener('load', r, { once: true }));
    await new Promise(r => setTimeout(r, 1000));
    const W = D.window;
    W.fetch = mockFetch; // 页面内 fetch 指向 mock（agent-engine 用 window.fetch）
    global.fetch = mockFetch; // Node 侧兜底

    async function runAgent() {
        const events = [];
        const gen = W.agentLoop('测试', 'sk-test', 'https://api.deepseek.com/v1', 'deepseek-chat', [], null, { planMode: 'off', thinking: false });
        try {
            while (true) {
                const nxt = await gen.next();
                if (nxt.done) break;
                events.push(nxt.value);
                if (nxt.value.type === 'error') break;
            }
        } catch (e) {
            events.push({ type: 'EXCEPTION', content: e.message });
        }
        return events;
    }

    console.log('== 401 鉴权失败 ==');
    scenario.status = 401; scenario.body = '{"error":{"message":"Authentication Fails"}}';
    let ev = await runAgent();
    check('yield 清晰错误（非 EXCEPTION）', ev[0] && ev[0].type === 'error');
    check('错误含 401/鉴权', /401/.test(ev[0].content) || /鉴权/.test(ev[0].content));
    check('无 getReader 字样', !/getReader|not yet locked/.test(JSON.stringify(ev)));

    console.log('== 429 限流 ==');
    scenario.status = 429; scenario.body = '{"error":{"message":"Rate limit"}}';
    ev = await runAgent();
    check('yield 错误含 429/限流', ev[0] && ev[0].type === 'error' && /429|限流/.test(ev[0].content));

    console.log('== 500 服务器错误 ==');
    scenario.status = 500; scenario.body = '{"error":{"message":"Internal"}}';
    ev = await runAgent();
    check('yield 错误（非 EXCEPTION）', ev[0] && ev[0].type === 'error');
    check('无 getReader 字样', !/getReader|not yet locked/.test(JSON.stringify(ev)));

    console.log('== 200 正常路径 ==');
    scenario.status = 200;
    ev = await runAgent();
    check('200 正常流式输出 text', ev.some(x => x.type === 'text' && x.content === 'ok'));

    console.log('== 503 退避重试（第一次 503 → 自动重试 → 第二次 200）==');
    scenario.status = 200; scenario.failTimes = 1; fetchCall = 0;
    ev = await runAgent();
    check('503 重试后成功输出 text', ev.some(x => x.type === 'text' && x.content === 'ok'));
    check('503 触发了 2 次 fetch（重试）', fetchCall >= 2);

    console.log('== 401 不重试（只 1 次 fetch 立即报错）==');
    scenario.status = 401; scenario.body = '{"error":{"message":"Authentication Fails"}}'; scenario.failTimes = 0; fetchCall = 0;
    ev = await runAgent();
    check('401 只请求 1 次', fetchCall === 1);
    check('401 立即清晰错误', ev[0] && ev[0].type === 'error' && /401|鉴权/.test(ev[0].content));

    global.fetch = realFetch;
    console.log('\n结果: ' + pass + ' PASS, ' + fail + ' FAIL');
    process.exit(fail ? 1 : 0);
})().catch(e => { console.error('FATAL', e.message); process.exit(1); });
