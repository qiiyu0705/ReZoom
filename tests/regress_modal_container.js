// 模态框双容器可见性回归测试：覆盖 2026-07-10 修复的 bug
//   症状：先打开「API 密钥」弹窗再关闭，随后点「差异列表 / 比对报告」等弹窗，
//         仍残留显示 API 密钥内容（因为 openAIKeyModal 把 sim-matrix-container 隐藏、
//         把 apikey-container 显示，而 closeModal 此前未复位这两个容器）。
//   修复：closeModal() 在关闭时把 sim-matrix-container 复位为可见、apikey-container 复位为隐藏。
//
// 运行：
//   cd ProteinVisualizer_OpenSource
//   NODE_PATH='C:\Users\14426\.workbuddy\binaries\node\workspace\node_modules' \
//     node tests/regress_modal_container.js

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
    window.ResizeObserver = class { observe() {} unobserve() {} disconnect() {} };
    window.addEventListener('error', e => {
      console.error('WINDOW ERROR:', (e.error && e.error.stack) || e.message);
    });
  }
});

const w = dom.window;
const doc = w.document;

function check(label, cond) {
  console.log((cond ? '  PASS ' : '  FAIL ') + label);
  if (!cond) process.exitCode = 1;
}
function section(t) { console.log('\n=== ' + t + ' ==='); }

section('前提：关键函数可被访问');
check('openAIKeyModal 是函数', typeof w.openAIKeyModal === 'function');
check('closeModal 是函数', typeof w.closeModal === 'function');
const sim = doc.getElementById('sim-matrix-container');
const api = doc.getElementById('apikey-container');
check('sim-matrix-container 存在', !!sim);
check('apikey-container 存在', !!api);

section('打开 API 密钥弹窗应切换双容器');
w.openAIKeyModal();
check('打开后 sim-matrix-container 被隐藏 (display=none)', sim.style.display === 'none');
check('打开后 apikey-container 被显示 (display=block)', api.style.display === 'block');

section('关闭后双容器必须复位（修复核心）');
w.closeModal();
check('关闭后 sim-matrix-container 复位为可见 (display="")', sim.style.display === '');
check('关闭后 apikey-container 复位为隐藏 (display=none)', api.style.display === 'none');

section('连续两轮不残留');
w.openAIKeyModal();
w.closeModal();
check('第二轮关闭后 sim-matrix-container 仍复位', sim.style.display === '');
check('第二轮关闭后 apikey-container 仍隐藏', api.style.display === 'none');

console.log('\nregress_modal_container 完成。');
process.exit(process.exitCode || 0);
