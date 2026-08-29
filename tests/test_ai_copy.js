// test_ai_copy.js — 验证 AI 气泡复制按钮复制各自内容（修复前：全复制最后一条）
// 运行：node tests/test_ai_copy.js（jsdom 或 Playwright；用 Playwright 模拟点击）
const { chromium } = require('playwright');
const path = require('path');
(async function () {
    var browser = await chromium.launch({ channel: 'msedge', headless: true });
    var page = await browser.newPage();
    var fileUrl = 'file:///' + path.resolve(__dirname, '..', 'build', 'ReZoom.html').replace(/\\/g, '/');
    await page.goto(fileUrl, { waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(1500);

    // stub clipboard 捕获写入（defineProperty 强覆盖，headless 下 navigator.clipboard 可能是只读属性）
    await page.evaluate(function () {
        window.__copied = [];
        Object.defineProperty(navigator, 'clipboard', {
            configurable: true,
            value: { writeText: function (t) { window.__copied.push(t); return Promise.resolve(); } }
        });
        // 注入两条历史消息（第一条 vs 第二条）
        aiHistory.length = 0;
        aiHistory.push({ role: 'user', content: '用户问题' });
        aiHistory.push({ role: 'assistant', content: '第一条回答 AAA' });
        aiHistory.push({ role: 'user', content: '第二个问题' });
        aiHistory.push({ role: 'assistant', content: '第二条回答 BBB' });
        renderAIMessages();
    });
    await page.waitForTimeout(300);

    // 找所有 AI 气泡的复制按钮（第 1 条和第 2 条 assistant）
    var btns = await page.evaluate(function () {
        var els = document.querySelectorAll('.ai-msg:not(.user) .ai-msg-footer button');
        return Array.from(els).map(function (b) { return b.getAttribute('onclick'); });
    });
    console.log('复制按钮 onclick:', JSON.stringify(btns));
    var ok1 = btns.length === 2 && btns[0].includes('copyAIMsg(1)') && btns[1].includes('copyAIMsg(3)');
    console.log(ok1 ? '✅ 两个按钮分别绑定索引 1 和 3' : '❌ 按钮绑定错误');

    // 点击第一个按钮 → 应复制第一条
    await page.evaluate(function () { copyAIMsg(1); });
    await page.waitForTimeout(200);
    var c1 = await page.evaluate(function () { return window.__copied.slice(); });
    console.log('点第 1 个按钮复制内容:', JSON.stringify(c1));
    var ok2 = c1.length === 1 && c1[0] === '第一条回答 AAA';
    console.log(ok2 ? '✅ 复制的是第一条' : '❌ 复制内容错误: ' + JSON.stringify(c1));

    // 点击第二个按钮 → 应复制第二条
    await page.evaluate(function () { window.__copied.length = 0; copyAIMsg(3); });
    await page.waitForTimeout(200);
    var c2 = await page.evaluate(function () { return window.__copied.slice(); });
    console.log('点第 2 个按钮复制内容:', JSON.stringify(c2));
    var ok3 = c2.length === 1 && c2[0] === '第二条回答 BBB';
    console.log(ok3 ? '✅ 复制的是第二条' : '❌ 复制内容错误');

    // 越界保护
    await page.evaluate(function () { window.__copied.length = 0; copyAIMsg(99); copyAIMsg(-1); });
    await page.waitForTimeout(100);
    var c3 = await page.evaluate(function () { return window.__copied.length; });
    console.log(c3 === 0 ? '✅ 越界索引不复制' : '❌ 越界索引有副作用');

    var ok = ok1 && ok2 && ok3 && c3 === 0;
    console.log('\n' + (ok ? 'PASS 复制按钮修复验证通过' : 'FAIL'));
    await browser.close();
    process.exit(ok ? 0 : 1);
})().catch(e => { console.error('FATAL', e.message); process.exit(1); });
