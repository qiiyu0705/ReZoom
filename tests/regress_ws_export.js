// 工作序列 JSON 导出/导入回归：
// 1) exportWorkingSeqJSON 导出为 UniProt 特征形式（primaryAccession + location.value），不再是快照形式
// 2) 自定义颜色 color 导出/导入往返保留（严格 hex 校验，恶意值丢弃）
// 3) 替换标注 replacedWith/replacedFrom 往返保留；insertSeq/tagPos（序列编辑操作）不导出
// 4) saveManualFeatures / loadManualFeatures 的 color 往返
const fs = require('fs');
const path = require('path');
const { JSDOM } = require('jsdom');

const HTML = fs.readFileSync(
  path.join(__dirname, '..', 'build', 'ReZoom.html'), 'utf-8'
);

function makeCtx() {
  return new Proxy({}, {
    get(t, p) {
      if (p === 'measureText') return () => ({ width: 0 });
      if (p === 'canvas') return { width: 0, height: 0 };
      return () => {};
    },
    set() { return true; }
  });
}

const dom = new JSDOM(HTML, {
  runScripts: 'dangerously',
  pretendToBeVisual: true,
  url: 'https://localhost/',
  beforeParse(window) {
    window.HTMLCanvasElement.prototype.getContext = () => makeCtx();
    window.requestAnimationFrame = () => 0;
    window.cancelAnimationFrame = () => {};
    window.ResizeObserver = class { observe(){} unobserve(){} disconnect(){} };
    window.addEventListener('error', e => { console.error('WINDOW ERROR:', e.error && e.error.stack || e.message); });
  }
});

const { window } = dom;

function check(label, cond) {
  console.log((cond ? '  PASS ' : '  FAIL ') + label);
  if (!cond) process.exitCode = 1;
}

setTimeout(() => {
  try {
    const w = window;
    check('全局 exportWorkingSeqJSON 存在', typeof w.exportWorkingSeqJSON === 'function');
    check('全局 parseUniProtJSON 存在', typeof w.parseUniProtJSON === 'function');
    check('全局 loadManualFeatures 存在', typeof w.loadManualFeatures === 'function');
    check('全局 saveManualFeatures 存在', typeof w.saveManualFeatures === 'function');

    // 捕获 downloadText 输出
    w.eval('window.__dl = null; downloadText = function (text, name) { window.__dl = { text: text, name: name }; };');

    // 添加蛋白 + 手动特征（一个带 color、一个不带、一个替换标注）
    w.eval(`
      window.addProtein({
        accession: 'TESTWS',
        name: 'Test WS',
        sequence: 'MKTAYIAKQRQISFVKSHFSRQLEERLGLIEVQAPILSRVGDGTQDNLSGAEKAVQVKVKALPDAVKEKMKTA',
        features: [
          { type: 'Custom tag', start: 5, end: 12, description: 'my custom tag', manual: true, color: '#ff8800' },
          { type: 'Domain', start: 20, end: 40, description: 'plain domain', manual: true },
          { type: '替换', start: 30, end: 30, description: 'K30R test', manual: true, replacedWith: 'R', replacedFrom: 'K' }
        ]
      });
    `);

    // 导出工作序列 JSON
    w.exportWorkingSeqJSON('TESTWS');
    const dl = w.eval('window.__dl');
    check('downloadText 被调用且文件名为 TESTWS.json', !!dl && dl.name === 'TESTWS.json');
    const exported = JSON.parse(dl.text);

    check('导出为 UniProt 特征形式（primaryAccession）', exported.primaryAccession === 'TESTWS');
    check('导出不再是快照形式（无 format 字段）', exported.format === undefined);
    check('entryType 标注来源', typeof exported.entryType === 'string' && exported.entryType.length > 0);
    check('features 数量 === 3', Array.isArray(exported.features) && exported.features.length === 3);

    const f0 = exported.features.find(f => f.type === 'Custom tag');
    check('特征使用 UniProt location.value 结构', !!f0 && !!f0.location && f0.location.start.value === 5 && f0.location.end.value === 12);
    check('自定义颜色 color 已导出', f0.color === '#ff8800');
    const f1 = exported.features.find(f => f.type === 'Domain');
    check('无颜色特征不写 color 字段', !!f1 && f1.color === undefined);
    const f2 = exported.features.find(f => f.type === '替换');
    check('替换标注 replacedWith/replacedFrom 已导出', !!f2 && f2.replacedWith === 'R' && f2.replacedFrom === 'K');
    check('不导出 insertSeq/tagPos（序列编辑操作非注释）', f2.insertSeq === undefined && f2.tagPos === undefined);

    // 回路：parseUniProtJSON 解析导出文件 → color 保留
    const round = w.parseUniProtJSON(dl.text);
    check('parseUniProtJSON 解析导出文件成功', !!round && round.accession === 'TESTWS');
    const rf0 = round.features.find(f => f.type === 'Custom tag');
    check('回路：自定义颜色经 parseUniProtJSON 保留', !!rf0 && rf0.color === '#ff8800');
    check('回路：location.value → start/end 正确', rf0.start === 5 && rf0.end === 12);
    const rf2 = round.features.find(f => f.type === '替换');
    check('回路：替换标注保留', !!rf2 && rf2.replacedWith === 'R');

    // 恶意 color 被丢弃
    const evil = w.parseUniProtJSON(JSON.stringify({
      primaryAccession: 'EVIL',
      features: [{ type: 'Domain', location: { start: { value: 1 }, end: { value: 5 } }, color: '<script>alert(1)</script>' }]
    }));
    check('恶意 color（非 hex）被丢弃', !!evil && evil.features[0].color === '');

    // 导入后挂到新蛋白上，color 随特征保留（用不同 accession 避开 addProtein 的去重）
    w.eval(`window.addProtein({ accession: 'TESTWS2', features: ${JSON.stringify(round.features)} });`);
    const onProtein = w.eval(`(proteins.find(p => p.accession === 'TESTWS2').features.find(f => f.type === 'Custom tag') || {}).color`);
    check('导入后蛋白特征携带 color', onProtein === '#ff8800');

    // saveManualFeatures：手动特征快照导出带 color（stub URL.createObjectURL 捕获 blob 内容）
    w.eval(`
      window.__dl2 = null;
      window.URL.createObjectURL = function (blob) {
        const fr = new window.FileReader();
        fr.onload = () => { window.__dl2 = { text: fr.result }; };
        fr.readAsText(blob);
        return 'blob:fake';
      };
      window.URL.revokeObjectURL = function () {};
    `);
    w.saveManualFeatures();
  } catch (e) {
    console.error('FATAL:', e);
    process.exitCode = 1;
  }

  // FileReader 异步读 blob —— 延迟后再检查
  setTimeout(() => {
    try {
      const w = window;
      const dl2 = w.eval('window.__dl2');
      check('saveManualFeatures 触发下载', !!dl2 && !!dl2.text);
      if (dl2 && dl2.text) {
        const mf = JSON.parse(dl2.text);
        const mf0 = (mf.manualFeatures || []).find(x => x.type === 'Custom tag');
        check('手动特征快照导出携带 color', !!mf0 && mf0.color === '#ff8800');
      }

      // loadManualFeatures：导入读回 color
      w.eval(`window.addProtein({ accession: 'MFTGT', name: 'mf target', sequence: 'MKTAYIAKQRQISFVKSHFSRQLEERLGLIEVQAPILSRVGDGTQDNLSGAEKAVQVKVKALPDAVKEKMKTA' });`);
      const mfJson = JSON.stringify({ manualFeatures: [{ accession: 'MFTGT', type: 'Custom tag', start: 5, end: 12, description: 'colored', category: 'other', color: '#00ff88' }] });
      check('loadManualFeatures 解析成功', w.loadManualFeatures(mfJson) === true);
      const mfColor = w.eval(`(proteins.find(p => p.accession === 'MFTGT').features.find(f => f.type === 'Custom tag') || {}).color`);
      check('loadManualFeatures 回读 color', mfColor === '#00ff88');
      // 恶意 color 不进入
      const mfJsonEvil = JSON.stringify({ manualFeatures: [{ accession: 'MFTGT', type: 'Evil color', start: 1, end: 2, description: 'x', color: 'javascript:alert(1)' }] });
      w.loadManualFeatures(mfJsonEvil);
      const evilF = w.eval(`proteins.find(p => p.accession === 'MFTGT').features.find(f => f.type === 'Evil color')`);
      check('loadManualFeatures 恶意 color 被忽略', !!evilF && evilF.color === undefined);

      // ---- 快照导入（修复 startsWith('{"version":') 判定盲区：pretty 美化格式此前永远掉进 UniProt 分支）----
      w.eval(`
        window.__snapObj = { version: 1, proteins: [ {accession:'SNAP1',name:'S1',sequence:'MKTAYIAKQRQISFVKSHFSRQLEERLGLIEVQAPILSRVGDGTQDNLSGAEKAVQVKVKALPDAVKEKMKTA',features:[]}, {accession:'SNAP2',name:'S2',sequence:'MKTAYIAKQRQISFVKSHFSRQLEERLGLIEVQAPILSRVGDGTQDNLSGAEKAVQVKVKALPDAVKEKMKTA',features:[]} ], alignmentData: {}, sequenceAlignment: {}, alignmentState: 'none' };
        window.__snapPretty = JSON.stringify(window.__snapObj, null, 2);
        window.__snapCompact = JSON.stringify(window.__snapObj);
      `);
      const fPretty = new w.File([w.eval('window.__snapPretty')], 'snap.json', { type: 'application/json' });
      w.handleFiles([fPretty]);

      console.log('工作序列 JSON 导出/导入回归测试完成。');
    } catch (e) {
      console.error('FATAL:', e);
      process.exitCode = 1;
    }
  }, 600);

  // 快照经 FileReader 异步读取 —— 延迟检查 pretty 导入结果，再触发压缩格式导入
  setTimeout(() => {
    try {
      const w = window;
      check('快照导入（pretty 美化格式）：proteins 恢复为 2 条', w.eval('proteins.length') === 2);
      check('快照导入（pretty）：accession 正确', w.eval('proteins[0].accession') === 'SNAP1' && w.eval('proteins[1].accession') === 'SNAP2');
      const fCompact = new w.File([w.eval('window.__snapCompact')], 'snap2.json', { type: 'application/json' });
      w.handleFiles([fCompact]);
    } catch (e) {
      console.error('FATAL:', e);
      process.exitCode = 1;
    }
  }, 900);

  setTimeout(() => {
    try {
      const w = window;
      check('快照导入（压缩格式）：proteins 恢复为 2 条', w.eval('proteins.length') === 2);
      check('快照导入（压缩格式）：accession 正确', w.eval('proteins[0].accession') === 'SNAP1');
      console.log('快照导入回归完成（pretty + 压缩）。');
    } catch (e) {
      console.error('FATAL:', e);
      process.exitCode = 1;
    }
  }, 1200);
}, 300);
