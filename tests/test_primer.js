// test_primer.js — designPrimer 端到端测试（需联网 UniProt）
// 真实流程：O00469 → 工作序列 → His6(N) → FLAG(C) → aa149 突变 → 设计引物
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

  // 1. 加载 O00469
  await page.evaluate(async function () {
    var r = await fetch('https://rest.uniprot.org/uniprotkb/O00469.json');
    var d = await r.json();
    var feats = (d.features || []).map(function (f) { return { type: f.type, start: f.location.start.value, end: f.location.end.value, description: f.description || '', category: f.type === 'Active site' || f.type === 'Binding site' ? 'point' : f.type === 'Disulfide bond' ? 'bridge' : 'region' }; });
    proteins.push({ name: d.proteinDescription.recommendedName.fullName.value, accession: 'O00469', sequence: d.sequence.value, features: feats, _mods: [], _baseFeatures: [] });
    if (window.updateProteinList) window.updateProteinList();
  });
  await page.waitForTimeout(500);

  // 2. 建工作序列 + His6 + FLAG + aa149 突变（走真实工具）
  await page.evaluate(async function () {
    await window.executeTool({ name: 'createWorkingSeq', id: 's1', arguments: { target: 'O00469' } });
  });
  await page.waitForTimeout(400);
  await page.evaluate(async function () {
    await window.executeTool({ name: 'insertTag', id: 's2', arguments: { target: 'O00469', tag: 'His6', position: 'N' } });
  });
  await page.waitForTimeout(400);
  await page.evaluate(async function () {
    await window.executeTool({ name: 'insertTag', id: 's3', arguments: { target: 'O00469', tag: 'FLAG', position: 'C' } });
  });
  await page.waitForTimeout(400);
  await page.evaluate(async function () {
    await window.executeTool({ name: 'replaceResidue', id: 's4', arguments: { target: 'O00469', position: 149, newAA: 'S' } });
  });
  await page.waitForTimeout(400);

  var ws = await page.evaluate(function () {
    var w = proteins.find(function (p) { return p.accession && p.accession.indexOf('_mut') >= 0; });
    return w ? { acc: w.accession, len: w.sequence.length, mods: (w._mods || []).map(function (m) { return { type: m.type, pos: m.pos, to: m.replacedWith }; }) } : null;
  });
  console.log('工作序列:', JSON.stringify(ws));
  if (!ws) { console.log('FAIL 工作序列未创建'); process.exit(1); }

  // 3. amplify 引物（region 100-300）
  var amp = await page.evaluate(function () {
    var w = proteins.find(function (p) { return p.accession && p.accession.indexOf('_mut') >= 0; });
    return window.designPrimer({ target: w.accession, region: '100-300', mode: 'amplify' });
  });
  console.log('\n=== amplify (100-300) ===');
  if (amp.error) { console.log('FAIL', amp.error); process.exit(1); }
  console.log('  F=' + amp.forward.seq + ' (' + amp.forward.len + 'nt Tm' + amp.forward.tm + ' GC' + amp.forward.gc + '%)');
  console.log('  R=' + amp.reverse.seq + ' (' + amp.reverse.len + 'nt Tm' + amp.reverse.tm + ')');
  console.log('  产物 ' + amp.ampliconLen + 'bp, 质量 ' + (amp.quality.ok ? 'OK' : '有警告') + ': ' + amp.quality.warnings.slice(0, 2).join('; '));
  // 校验：引物确实在真实 DNA 上
  var ampCheck = await page.evaluate(function (A) {
    var w = proteins.find(function (p) { return p.accession && p.accession.indexOf('_mut') >= 0; });
    var gd = window.getProteinDna(w);
    var rc = function (s) { var m = { A: 'T', T: 'A', G: 'C', C: 'G' }; var o = ''; for (var i = s.length - 1; i >= 0; i--) o += m[s[i]] || s[i]; return o; };
    return { fwdOk: gd.dna.indexOf(A.fwd) >= 0, revOk: gd.dna.indexOf(rc(A.rev)) >= 0, dnaLen: gd.dna.length };
  }, { fwd: amp.forward.seq, rev: amp.reverse.seq });
  console.log('  引物在 DNA 上: F=' + ampCheck.fwdOk + ' R=' + ampCheck.revOk + ' (DNA ' + ampCheck.dnaLen + 'bp)');

  // 4. mutagenesis 引物
  var mut = await page.evaluate(function () {
    var w = proteins.find(function (p) { return p.accession && p.accession.indexOf('_mut') >= 0; });
    return window.designPrimer({ target: w.accession, mode: 'mutagenesis' });
  });
  console.log('\n=== mutagenesis ===');
  if (mut.error) { console.log('FAIL', mut.error); process.exit(1); }
  mut.mutations.forEach(function (m) {
    console.log('  aa' + m.aaPos + ' ' + (m.aaFrom || '?') + '→' + m.aaTo + ' (' + m.codonFrom + '→' + m.codonTo + ')');
    console.log('    F=' + m.forward.seq + ' (' + m.forward.len + 'nt Tm' + m.forward.tm + ')');
    console.log('    R=' + m.reverse.seq);
    console.log('    质量: ' + (m.quality.ok ? 'OK' : '警告 ' + m.quality.warnings.slice(0, 3).join('; ')));
  });

  var m0 = mut.mutations[0];
  var mutOk = m0 && m0.forward.seq.indexOf(m0.codonTo) >= 0 && m0.forward.len >= 25 && m0.forward.len <= 45
    && m0.quality.warnings.some(function (w) { return w.indexOf('Tm') >= 0; }) === (m0.forward.tm < 62);
  var ok = amp && amp.forward.seq && ampCheck.fwdOk && ampCheck.revOk && mutOk;
  console.log('\n' + (ok ? 'PASS 端到端通过' : 'FAIL'));
  await browser.close();
  server.close();
  process.exit(ok ? 0 : 1);
})().catch(function (e) { console.error('FATAL', e); process.exit(1); });
