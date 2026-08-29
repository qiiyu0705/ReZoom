// test_primer_ui.js — designPrimer UI 入口端到端测试
// 验证：克隆面板出现"设计引物"区块 → 选目标 → 点击设计 → 结果渲染（F/R 序列/Tm/GC/质量）
// 运行：node tests/test_primer_ui.js（真实浏览器 + UniProt 加载，需联网）
const { chromium } = require('playwright');
const fs = require('fs'), path = require('path');
(async function () {
    var http = require('http');
    var ROOT = path.resolve(__dirname, '..', 'build');
    var server = http.createServer(function (req, res) {
        var f = path.join(ROOT, req.url.split('?')[0] === '/' ? 'ReZoom.html' : req.url.split('?')[0]);
        try { var b = fs.readFileSync(f); res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Access-Control-Allow-Origin': '*' }); res.end(b); }
        catch (e) { res.writeHead(404); res.end('nf'); }
    });
    await new Promise(r => server.listen(0, '127.0.0.1', r));
    var PORT = server.address().port;
    var browser = await chromium.launch({ channel: 'msedge', headless: true, args: ['--disable-web-security'] });
    var ctx = await browser.newContext();
    var page = await ctx.newPage();
    await page.goto('http://127.0.0.1:' + PORT + '/ReZoom.html', { waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(2000);
    await page.evaluate(function () { window.confirm = function () { return true; }; });

    // 加载 O00469 + 创建带 His6 的工作序列（含标签的 DNA 才是有意义的引物目标）
    await page.evaluate(async function () {
        var r = await fetch('https://rest.uniprot.org/uniprotkb/O00469.json');
        var d = await r.json();
        var feats = (d.features || []).map(function (f) { return { type: f.type, start: f.location.start.value, end: f.location.end.value, description: f.description || '', category: f.type === 'Active site' || f.type === 'Binding site' ? 'point' : f.type === 'Disulfide bond' ? 'bridge' : 'region' }; });
        proteins.push({ name: d.proteinDescription.recommendedName.fullName.value, accession: 'O00469', sequence: d.sequence.value, features: feats, _mods: [], _baseFeatures: [] });
        if (window.updateProteinList) window.updateProteinList();
    });
    await page.waitForTimeout(500);
    // 创建带 His6 的工作序列（insertTag 设计：传原始蛋白，工具内部自动找到/创建工作序列）
    await page.evaluate(async function () {
        await window.executeTool({ name: 'createWorkingSeq', id: 's1', arguments: { target: 'O00469' } });
        await window.executeTool({ name: 'insertTag', id: 's2', arguments: { target: 'O00469', tag: 'His6', position: 'N' } });
    });
    await page.waitForTimeout(500);

    // 打开克隆面板
    await page.evaluate(function () { openClonePanel(); });
    await page.waitForTimeout(300);

    // 1. 设计引物 details 存在
    var hasDetails = await page.evaluate(function () {
        return !!document.querySelector('#clone-panel details summary i.fa-print');
    });
    console.log((hasDetails ? '✅' : '❌') + ' 克隆面板含"设计引物"区块');
    if (!hasDetails) { await browser.close(); server.close(); process.exit(1); }

    // 2. 目标下拉包含工作序列（WS）
    var hasWS = await page.evaluate(function () {
        var sel = document.getElementById('primer-target');
        if (!sel) return false;
        return Array.from(sel.options).some(o => o.text.includes('WS'));
    });
    console.log((hasWS ? '✅' : '❌') + ' 目标下拉含工作序列(WS)');

    // 3. 点击设计按钮（默认整条 amplify）
    await page.evaluate(function () { designPrimerUI(); });
    await page.waitForTimeout(200);
    var res = await page.evaluate(function () {
        var box = document.getElementById('primer-result');
        if (!box || box.style.display === 'none') return { shown: false };
        return { shown: true, html: box.innerHTML };
    });
    console.log((res.shown ? '✅' : '❌') + ' 结果区已显示');
    var hasFwd = res.html && res.html.includes('正向引物') || res.html && res.html.includes('Forward');
    var hasSeq = res.html && /[ATCG]{18,30}/.test(res.html.replace(/<[^>]+>/g, ''));
    console.log((hasFwd ? '✅' : '❌') + ' 结果含正向引物标签');
    console.log((hasSeq ? '✅' : '❌') + ' 结果含 18-30nt DNA 序列');

    // 4. 指定区间（100-200 位）
    await page.evaluate(function () {
        document.getElementById('primer-region').value = '100-200';
        designPrimerUI();
    });
    await page.waitForTimeout(200);
    var res2 = await page.evaluate(function () {
        var box = document.getElementById('primer-result');
        return box ? box.innerHTML : '';
    });
    var hasAmplicon = /扩增子|Amplicon/.test(res2) && /bp/.test(res2);
    console.log((hasAmplicon ? '✅' : '❌') + ' 区间模式显示扩增子长度');

    var ok = hasDetails && hasWS && res.shown && hasFwd && hasSeq && hasAmplicon;
    console.log('\n' + (ok ? 'PASS 端到端通过' : 'FAIL'));
    await browser.close();
    server.close();
    process.exit(ok ? 0 : 1);
})().catch(e => { console.error('FATAL', e.message); process.exit(1); });
