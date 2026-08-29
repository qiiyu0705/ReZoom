// 回归：L1 工具调用透明化（持久、可读、默认折叠的 .ai-tool-block 渲染）。
// 每次工具调用由 renderToolCall 直接往气泡/包裹层追加一个独立 .ai-tool-block，
// 而非单一的 .ai-tool-log 容器——这样块会按“调用发生的位置”穿插在文本间，
// 不会像旧容器那样固定在首次 tool_start 处堆到气泡顶部。
// 断言：块含工具名 + 关键参数 + 结果摘要 + 可展开 JSON；Query 与 Action 不同色条；失败态正确。
const fs = require('fs');
const path = require('path');
const { JSDOM } = require('jsdom');

const HTML = fs.readFileSync(path.join(__dirname, '..', 'build', 'ReZoom.html'), 'utf-8');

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
const { window: w } = dom;

function check(label, cond) {
  console.log((cond ? '  PASS ' : '  FAIL ') + label);
  if (!cond) process.exitCode = 1;
}

setTimeout(() => {
  try {
    check('renderToolCall 是 window 上的函数', typeof w.renderToolCall === 'function');
    check('ensureToolLog 是 window 上的函数（签名兼容）', typeof w.ensureToolLog === 'function');

    // 建一个模拟的 ai-msg 包裹层
    const wrap = w.document.createElement('div');
    wrap.id = 'ai-reply-transparency-test';
    w.document.body.appendChild(wrap);

    // 1) Query 工具事件（getResidueContext），带 args + result
    w.renderToolCall('ai-reply-transparency-test', {
      name: 'getResidueContext',
      success: true,
      args: { target: 'PLOD2', pos: 666 },
      result: { success: true, message: '已查询 PLOD2 第666位：残基 H，比对列 686', data: { alignedColumn: 686 } }
    });

    const blocks = wrap.querySelectorAll('.ai-tool-block');
    check('包裹层下生成了 .ai-tool-block 块', blocks.length >= 1);
    const qBlock = blocks[0];
    check('块包含工具名 getResidueContext', qBlock && qBlock.innerHTML.indexOf('getResidueContext') >= 0);
    check('块包含参数 target=PLOD2', qBlock && qBlock.innerHTML.indexOf('target=') >= 0 && qBlock.innerHTML.indexOf('PLOD2') >= 0);
    check('块包含参数 pos=666', qBlock && qBlock.innerHTML.indexOf('pos=666') >= 0);
    check('块包含结果摘要（已查询…比对列 686）', qBlock && qBlock.innerHTML.indexOf('比对列 686') >= 0);
    check('块包含可展开 JSON（<pre>）', qBlock && qBlock.querySelector('pre') !== null);
    check('JSON 详情含 alignedColumn 字段', qBlock && qBlock.querySelector('pre') && qBlock.querySelector('pre').textContent.indexOf('alignedColumn') >= 0);
    check('Query 工具块使用 accent 色条（var(--accent)）', qBlock && qBlock.style.cssText.indexOf('var(--accent)') >= 0);

    // 2) Action 工具事件（hideRegion，非 get* 开头）
    w.renderToolCall('ai-reply-transparency-test', {
      name: 'hideRegion',
      success: true,
      args: { start: 20, end: 30 },
      result: { success: true, message: '已隐藏 20-30 区段' }
    });
    const blocks2 = wrap.querySelectorAll('.ai-tool-block');
    const aBlock = blocks2[1];
    check('第二次调用追加了第二个块（未被合并进单一日志容器）', blocks2.length === 2);
    check('Action 工具块使用 warn 色条（var(--warn)）', aBlock && aBlock.style.cssText.indexOf('var(--warn)') >= 0);

    // 3) 失败事件
    w.renderToolCall('ai-reply-transparency-test', {
      name: 'getConservationScore',
      success: false,
      error: 'boom: 超出上限',
      args: { start: 1, end: 999 }
    });
    const blocks3 = wrap.querySelectorAll('.ai-tool-block');
    const fBlock = blocks3[2];
    check('失败块摘要含错误信息 boom', fBlock && fBlock.textContent.indexOf('boom') >= 0);

    // 4) 三次调用 → 三个独立块（验证不再是“单一容器重复 appendChild 到固定位置”）
    check('三次调用共生成 3 个独立 .ai-tool-block', blocks3.length === 3);

    // 5) 真实气泡嵌套（布局修复核心）：构造 icon + .ai-msg-bubble 的 .ai-msg 结构，
    //    渲染工具调用后断言块落在“气泡内部”，而非与气泡并排的 flex 兄弟节点。
    const msg = w.document.createElement('div');
    msg.className = 'ai-msg';
    msg.id = 'ai-reply-nested-test';
    const icon = w.document.createElement('div');
    icon.className = 'ai-msg-icon';
    const bubbleEl = w.document.createElement('div');
    bubbleEl.className = 'ai-msg-bubble';
    bubbleEl.innerHTML = '<p>我先查一下位点保守性。</p>';
    msg.appendChild(icon);
    msg.appendChild(bubbleEl);
    w.document.body.appendChild(msg);

    w.renderToolCall('ai-reply-nested-test', {
      name: 'getConservationScore',
      success: true,
      args: { start: 680, end: 682 },
      result: { success: true, message: '两列均 100% 保守' }
    });

    const nestedBlock = bubbleEl.querySelector('.ai-tool-block');
    check('工具块落在气泡内部（.ai-msg-bubble 内）', !!nestedBlock);
    check('工具块不是与气泡并排的 flex 兄弟节点（.ai-msg 仍只有 icon + bubble 两个子节点）',
      msg.children.length === 2 && msg.children[0] === icon && msg.children[1] === bubbleEl);
    check('气泡内含文本段与工具块（中间断开效果）',
      bubbleEl.querySelector('p') !== null && bubbleEl.querySelector('.ai-tool-block') !== null);
    check('嵌套气泡内工具块带工具名', nestedBlock && nestedBlock.innerHTML.indexOf('getConservationScore') >= 0);

    console.log('\nL1 工具调用透明化回归完成。');
  } catch (e) {
    console.error('TEST EXCEPTION:', e.stack || e.message);
    process.exitCode = 1;
  }
}, 600);
