const fs = require('fs');
const path = require('path');
const { JSDOM } = require('jsdom');

const html = fs.readFileSync(path.join(__dirname, '..', 'build', 'ReZoom.html'), 'utf8');
const dom = new JSDOM(html, { runScripts: 'outside-only', url: 'https://localhost/', pretendToBeVisual: true });
const { window } = dom;

// stubs
window.HTMLCanvasElement.prototype.getContext = function () {
  return new Proxy({}, { get: (t, p) => (typeof p === 'string' ? () => {} : undefined) });
};
window.requestAnimationFrame = (cb) => setTimeout(() => cb(Date.now()), 0);
window.localStorage = (() => { const m = {}; return { getItem: k => (k in m ? m[k] : null), setItem: (k, v) => { m[k] = String(v); }, removeItem: k => { delete m[k]; } }; })();
window.showToast = () => {};
window.confirm = () => true;

// expose globals for eval
const w = window;

(async () => {
  // 注入脚本后手动触发解析：抓取 build 内联 <script>
  const scripts = [...dom.window.document.querySelectorAll('script')].map(s => s.textContent).filter(Boolean);
  for (const code of scripts) {
    try { window.eval(code); } catch (e) { /* 部分脚本依赖 DOM 事件，忽略 */ }
  }
  // 加载 FASTA
  const fasta = '>P12345 Test protein\nMKTAYIAKQRG' + 'SGVYYPD' + 'VK\n>P67890 Another\nMKTAYIAKQRG' + 'AAAAAA' + 'VK\n';
  let loaded = 0;
  try {
    window.eval(`(${addProtein.toString()})`); // not needed
  } catch (e) {}
  // 直接用全局 addProtein
  try {
    window.addProtein({ accession: 'P12345', name: 'Test', sequence: 'MKTAYIAKQRGSGVYYPDVK', features: [] });
    window.addProtein({ accession: 'P67890', name: 'Another', sequence: 'MKTAYIAKQRGAAAAAAVK', features: [] });
    loaded = window.eval('proteins.length');
  } catch (e) {
    console.log('LOAD ERR', e.message);
  }
  console.log('proteins.length =', loaded);

  // 克隆面板
  let cloneLen = -1;
  try {
    window.eval('if (typeof openClonePanel === "function") openClonePanel()');
    const el = window.document.getElementById('clone-panel');
    cloneLen = el ? el.innerHTML.length : -1;
  } catch (e) { console.log('CLONE ERR', e.message); }
  console.log('clone-panel innerHTML length =', cloneLen);

  // 撤销深度探针（M-6 依赖）
  let hasProbe = false;
  try { hasProbe = (typeof window.getUndoDepth === 'function'); } catch (e) {}
  console.log('getUndoDepth available =', hasProbe);

  // 创建克隆 + 撤销（M-1 + M-6 路径）
  let wsOk = false, undoOk = false;
  try {
    window.eval('if (typeof promptCreateWorkingSequence==="function") promptCreateWorkingSequence(proteins[0])');
    wsOk = window.eval('proteins.some(p=>p.isWorkingSeq)');
    if (typeof window.undo === 'function') { window.undo(); undoOk = !window.eval('proteins.some(p=>p.isWorkingSeq)'); }
  } catch (e) { console.log('WS ERR', e.message); }
  console.log('workingSeq created =', wsOk, '| undo reverted =', undoOk);
  process.exit(0); // jsdom 的 pretendToBeVisual rAF 循环会挂住事件循环，主动退出
})();
