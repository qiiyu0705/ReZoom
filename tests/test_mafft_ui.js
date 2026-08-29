// test_mafft_ui.js — runMafft UI 入口端到端测试（需联网）：点击菜单项 → EBI MAFFT → 画布回填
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
  await new Promise(function (r) { server.listen(0, '127.0.0.1', r); });
  var PORT = server.address().port;
  var browser = await chromium.launch({ channel: 'msedge', headless: true, args: ['--disable-web-security'] });
  var ctx = await browser.newContext();
  var page = await ctx.newPage();
  await page.goto('http://127.0.0.1:' + PORT + '/ReZoom.html', { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(2000);
  await page.evaluate(function () { window.confirm = function () { return true; }; });
  await page.evaluate(async function () {
    var accs = ['O00469', 'Q02809'];
    for (var i = 0; i < accs.length; i++) {
      var acc = accs[i];
      if (!proteins.find(function (p) { return p.accession === acc; })) {
        var r = await fetch('https://rest.uniprot.org/uniprotkb/' + acc + '.json');
        var d = await r.json();
        var feats = (d.features || []).map(function (f) { return { type: f.type, start: f.location.start.value, end: f.location.end.value, description: f.description || '', category: f.type === 'Active site' || f.type === 'Binding site' ? 'point' : f.type === 'Disulfide bond' ? 'bridge' : 'region' }; });
        proteins.push({ name: d.proteinDescription.recommendedName.fullName.value, accession: acc, sequence: d.sequence.value, features: feats, _mods: [], _baseFeatures: [] });
      }
    }
    if (window.updateProteinList) window.updateProteinList();
  });
  await page.waitForTimeout(500);

  // 1. 菜单项存在且文案正确
  var menuText = await page.evaluate(function () {
    var items = Array.prototype.slice.call(document.querySelectorAll('.tb-dropdown-content a span'));
    return items.map(function (s) { return s.textContent; });
  });
  console.log('菜单项含 MAFFT:', menuText.some(function (t) { return t.indexOf('MAFFT') >= 0; }));
  // 2. 模拟点击菜单项
  var clicked = await page.evaluate(function () {
    var a = Array.prototype.slice.call(document.querySelectorAll('.tb-dropdown-content a')).find(function (x) { return x.textContent.indexOf('MAFFT') >= 0; });
    if (!a) return false;
    a.onclick ? a.onclick() : a.click();
    return true;
  });
  console.log('点击触发:', clicked);
  // 3. 等待 EBI 完成（轮询 toast/状态）
  var t0 = Date.now();
  var state = null;
  while (Date.now() - t0 < 120000) {
    state = await page.evaluate(function () {
      return { alignmentState: alignmentState, keys: alignmentData ? Object.keys(alignmentData).length : 0, refCols: alignmentData && alignmentData['O00469'] ? alignmentData['O00469'].cols : 0, toasts: (window.__lastToast || '') };
    }).catch(function () { return null; });
    if (state && state.alignmentState === 'auto' && state.keys === 2) break;
    await page.waitForTimeout(2000);
  }
  console.log('耗时:', ((Date.now() - t0) / 1000).toFixed(1) + 's');
  console.log('画布状态:', JSON.stringify(state));
  var ok = clicked && state && state.alignmentState === 'auto' && state.keys === 2 && state.refCols > 500;
  console.log(ok ? 'PASS UI 端到端通过' : 'FAIL');
  await browser.close();
  server.close();
  process.exit(ok ? 0 : 1);
})().catch(function (e) { console.error('FATAL', e); process.exit(1); });
