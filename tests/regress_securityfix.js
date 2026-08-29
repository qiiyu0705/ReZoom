// 安全修复回归测试：覆盖 2026-07-08 的 5 个修复
//   H-A  入口拦 (looksLikeXss/featureHasXss) + 渲染层 escapeHtml
//   H-B  拖拽快照导入不再崩溃 (importSnapshotData → applySnapshotState)
//   M-C  旧快照 alignmentState:'manual' 白名单归 'none'
//   ①    removeWorkingSeq 清理 alignmentData/hiddenRanges 残留
//
// 运行（首次需本地安装 jsdom 测试依赖）：
//   cd ProteinVisualizer_OpenSource
//   npm install jsdom
//   node regress_securityfix.js

const fs = require('fs');
const path = require('path');
const { JSDOM } = require('jsdom');

const HTML = fs.readFileSync(
  path.join(__dirname, '..', 'build', 'ReZoom.html'), 'utf-8'
);

// canvas 2d context 桩：任何方法返回 no-op，measureText 返回 {width:0}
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
    window.requestAnimationFrame = () => 0;   // 阻止渲染死循环
    window.cancelAnimationFrame = () => {};
    window.ResizeObserver = class { observe() {} unobserve() {} disconnect() {} };
    window.addEventListener('error', e => {
      console.error('WINDOW ERROR:', (e.error && e.error.stack) || e.message);
    });
  }
});

const w = dom.window;

function check(label, cond) {
  console.log((cond ? '  PASS ' : '  FAIL ') + label);
  if (!cond) process.exitCode = 1;
}
function section(t) { console.log('\n=== ' + t + ' ==='); }

const SEQ = 'MKTAYIAKQRQISFVKSHFSRQLEERLGLIEVQAPILSRVGDGTQDNLSGAEKAVQVKVKALPDAVKEK';
const base = {
  version: 1,
  proteins: [{ accession: 'T1', name: 't1', sequence: SEQ }],
  alignmentData: {}, sequenceAlignment: {}, hiddenRanges: {},
};

// 在 window 全局上下文执行，确保能访问顶层 let/function 声明
function ev(expr) { return w.eval(expr); }

setTimeout(() => {
  try {
    // ---------- H-A：入口拦 ----------
    section('H-A 入口拦 (looksLikeXss / featureHasXss)');
    check('looksLikeXss 全局可用', ev("typeof looksLikeXss === 'function'"));
    check('script 标签被识别', ev("looksLikeXss('<script>alert(1)</script>') === true"));
    check('img onerror 被识别', ev("looksLikeXss('<img src=x onerror=alert(1)>') === true"));
    check('svg/onload 被识别', ev("looksLikeXss('<svg/onload=alert(1)>') === true"));
    check('javascript: URI 被识别', ev("looksLikeXss('javascript:alert(1)') === true"));
    check('data: URI 被识别', ev("looksLikeXss('data:text/html,<script>') === true"));
    check('vbscript: URI 被识别', ev("looksLikeXss('vbscript:msgbox(1)') === true"));
    check('合法 "R>K" 不误杀', ev("looksLikeXss('cleavage after R>K') === false"));
    check('合法 "pH < 7" 不误杀', ev("looksLikeXss('stable at pH < 7') === false"));
    check('合法 "A & B" 不误杀', ev("looksLikeXss('ligand A & B complex') === false"));
    check('合法 "ATP > ADP" 不误杀', ev("looksLikeXss('ATP > ADP ratio') === false"));
    check('featureHasXss 命中恶意描述',
      ev("featureHasXss({type:'Active site', description:'<script>alert(1)</script>'}) === true"));
    check('featureHasXss 命中 ligand.name',
      ev("featureHasXss({type:'Binding', ligand:{name:'<img onerror=x>', id:'X'}}) === true"));
    check('featureHasXss 命中 evidences',
      ev("featureHasXss({type:'Mutagen', evidences:[{evidenceCode:'ECO', source:'<script>', id:'1'}]}) === true"));
    check('featureHasXss 放过合法描述',
      ev("featureHasXss({type:'Binding', description:'binds ligand A & B'}) === false"));

    // ---------- H-A：渲染层 escapeHtml ----------
    section('H-A 渲染层 escapeHtml 转义');
    check('escapeHtml 全局可用', ev("typeof escapeHtml === 'function'"));
    check('escapeHtml 转义 script 标签',
      ev("escapeHtml('<script>alert(1)</script>') === '&lt;script&gt;alert(1)&lt;/script&gt;'"));
    check('escapeHtml 保留 "R>K" 文本',
      ev("escapeHtml('cleavage after R>K').indexOf('>') === -1 && escapeHtml('cleavage after R>K').indexOf('R&gt;K') !== -1"));

    // ---------- H-B：拖拽快照导入不崩溃 ----------
    section('H-B 拖拽快照导入 (applySnapshotState)');
    check('旧函数 importSnapshotData 已彻底移除', ev("typeof importSnapshotData === 'undefined'"));
    let hbOk = true, hbRet;
    try { hbRet = ev('applySnapshotState(' + JSON.stringify(base) + ')'); }
    catch (e) { hbOk = false; console.error('applySnapshotState threw:', e); }
    check('applySnapshotState 调用不抛错 (H-B 修复)', hbOk);
    check('applySnapshotState 返回 true', hbRet === true);
    check('导入后 proteins.length === 1', ev('proteins.length') === 1);
    check('导入后可读取 accession', ev("proteins[0].accession === 'T1'"));

    // ---------- M-C：旧快照 alignmentState 白名单 ----------
    section("M-C alignmentState 白名单 (manual 归 none)");
    ev('applySnapshotState(' + JSON.stringify(Object.assign({}, base, { alignmentState: 'manual' })) + ')');
    check("导入 'manual' → 归 'none'", ev("alignmentState === 'none'"));
    ev('applySnapshotState(' + JSON.stringify(Object.assign({}, base, { alignmentState: 'auto' })) + ')');
    check("导入 'auto' → 保留 'auto'", ev("alignmentState === 'auto'"));
    ev('applySnapshotState(' + JSON.stringify(Object.assign({}, base, { alignmentState: 'none' })) + ')');
    check("导入 'none' → 保留 'none'", ev("alignmentState === 'none'"));

    if (ev("typeof captureState === 'function'")) {
      ev("proteins.length = 0; loadedFiles.length = 0;");
      ev("addProtein({accession:'S1', name:'s1', sequence:'" + SEQ + "'})");
      const capObj = JSON.parse(ev('JSON.stringify(captureState())'));
      capObj.alignmentState = 'manual';
      let mcOk = true;
      try { ev('restoreState(' + JSON.stringify(capObj) + ')'); }
      catch (e) { mcOk = false; console.error('restoreState threw:', e); }
      check('restoreState 调用不抛错', mcOk);
      check("restoreState 'manual' → 归 'none'", ev("alignmentState === 'none'"));
    } else {
      console.log('  SKIP restoreState 路径（captureState 不可用）');
    }

    // ---------- ① removeWorkingSeq 清理 ----------
    section('① removeWorkingSeq 清理 alignmentData/hiddenRanges');
    ev("proteins.length = 0; loadedFiles.length = 0;");
    // 注意：必须带 features:[]（addProtein 正常创建时会设），否则 pushUndoState 内
    // JSON.parse(JSON.stringify(p.features)) 会因 features===undefined 而 JSON.stringify 出
    // 字符串 "undefined" 导致 JSON.parse 崩溃——这是 undo.js 的潜在脆弱点，真实路径不触发。
    ev("proteins.push({accession:'WS1', name:'ws', sequence:'MKT', isWorkingSeq:true, parentAccession:'P1', features:[], _mods:null, _baseFeatures:null, _pendingTags:null});");
    ev("alignmentData['WS1'] = {displayPos:[], refPos:[], cols:0, matchPct:0};");
    ev("hiddenRanges['WS1'] = [[0,1]];");
    check('清理前 alignmentData.WS1 存在', ev("typeof alignmentData['WS1'] !== 'undefined'"));
    check('清理前 hiddenRanges.WS1 存在', ev("typeof hiddenRanges['WS1'] !== 'undefined'"));
    let rwOk = true;
    try { ev("removeWorkingSeq('WS1')"); }
    catch (e) { rwOk = false; console.error('removeWorkingSeq threw:', e); }
    check('removeWorkingSeq 调用不抛错', rwOk);
    check('清理后 alignmentData.WS1 已删除', ev("typeof alignmentData['WS1'] === 'undefined'"));
    check('清理后 hiddenRanges.WS1 已删除', ev("typeof hiddenRanges['WS1'] === 'undefined'"));
    check('清理后 proteins 不含 WS1',
      ev("!proteins.some(function(p){return p.accession==='WS1';})"));

    // ---------- LATENT features:undefined 守卫（undo.js 防御性修复） ----------
    section('LATENT pushUndoState/captureState 对 features:undefined 不崩溃');
    ev("proteins.length = 0; loadedFiles.length = 0;");
    // 模拟未来某入口遗漏了 features 初始化（真实路径不会，但需防御）
    ev("proteins.push({accession:'FEATUND', name:'u', sequence:'MKT', features: undefined});");
    let capOk = true, capMsg = '';
    try {
      const cap = JSON.parse(ev('JSON.stringify(captureState())'));
      capOk = Array.isArray(cap.features['FEATUND']) && cap.features['FEATUND'].length === 0;
    } catch (e) { capOk = false; capMsg = e.message; }
    check('captureState 对 features:undefined 安全返回空数组（不再 JSON.parse("undefined") 崩溃）', capOk, '→ ' + capMsg);
    let pushOk = true, pushMsg = '';
    try { ev('pushUndoState()'); } catch (e) { pushOk = false; pushMsg = e.message; }
    check('pushUndoState 对 features:undefined 不抛错', pushOk, '→ ' + pushMsg);
    ev("proteins = proteins.filter(function(p){return p.accession!=='FEATUND';});");

    console.log('\n安全修复回归测试全部完成。');
  } catch (e) {
    console.error('TEST EXCEPTION:', e.stack || e.message);
    process.exitCode = 1;
  }
}, 600);
