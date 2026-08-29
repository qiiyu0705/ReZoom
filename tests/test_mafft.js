// test_mafft.js — runMafft 工具端到端测试（需联网访问 EBI MAFFT 服务）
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
  console.log('mafftAlign 存在:', await page.evaluate(function () { return typeof window.mafftAlign; }));
  var t0 = Date.now();
  var res = await page.evaluate(async function () {
    return await window.executeTool({ name: 'runMafft', id: 'test', arguments: {} });
  });
  console.log('耗时:', ((Date.now() - t0) / 1000).toFixed(1) + 's');
  console.log('success:', res.success);
  console.log('message:', res.message);
  console.log('data:', JSON.stringify(res.data));
  var state = await page.evaluate(function () {
    return { alignmentState: alignmentState, keys: alignmentData ? Object.keys(alignmentData).length : 0, refCols: alignmentData && alignmentData['O00469'] ? alignmentData['O00469'].cols : 0 };
  });
  console.log('画布状态:', JSON.stringify(state));
  var ok = res.success && res.data.engine === 'EBI-MAFFT' && res.data.alignedColumns > 500 && state.alignmentState === 'auto' && state.keys === 2;
  console.log(ok ? 'PASS 端到端通过' : 'FAIL');
  await browser.close();
  server.close();
  process.exit(ok ? 0 : 1);
})().catch(function (e) { console.error('FATAL', e); process.exit(1); });
