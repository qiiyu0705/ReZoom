const fs = require('fs');
const path = require('path');
const { JSDOM } = require('jsdom');

const HTML = fs.readFileSync(
  path.join(__dirname, '..', 'build', 'ReZoom.html'), 'utf-8'
);

// canvas 2d context stub：任何方法都返回 no-op，任何属性读取返回 0/空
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
    window.ResizeObserver = class { observe(){} unobserve(){} disconnect(){} };
    window.addEventListener('error', e => { console.error('WINDOW ERROR:', e.error && e.error.stack || e.message); });
  }
});

const { window } = dom;

function check(label, cond) {
  console.log((cond ? '  PASS ' : '  FAIL ') + label);
  if (!cond) process.exitCode = 1;
}

// 等脚本初始化（DOMContentLoaded + load）
setTimeout(() => {
  try {
    const w = window;
    check('全局 addProtein 存在', typeof w.addProtein === 'function');
    check('全局 autoAlignSequences 存在', typeof w.autoAlignSequences === 'function');
    check('全局 undo/redo/resetAlignment 存在',
      typeof w.undo === 'function' && typeof w.redo === 'function' && typeof w.resetAlignment === 'function');

    const s1 = 'MKTAYIAKQRQISFVKSHFSRQLEERLGLIEVQAPILSRVGDGTQDNLSGAEKAVQVKVKALPDAVKEK';
    const s2 = 'MKTAYIAKQRQISFVKSHFSRQLEERLGLIEVQAPILSRVGDGTQDNLSGAEKAVQVKVKALPDAVKEK';
    w.addProtein({ accession: 'SEQ1', name: 'seq1', sequence: s1 });
    w.addProtein({ accession: 'SEQ2', name: 'seq2', sequence: s2 });
    check('添加两条序列后 proteins.length == 2', w.eval('proteins.length') === 2);

    // 运行 BioMSA 自动比对（内部用 setTimeout 延迟执行，需二次等待）
    let alignErr = null;
    try { w.autoAlignSequences(); } catch (e) { alignErr = e; }
    if (alignErr) console.error('autoAlignSequences threw:', alignErr.stack || alignErr.message);

    setTimeout(() => {
      const st = w.eval('alignmentState');
      check("自动比对后 alignmentState === 'auto' (不再是 'manual')", st === 'auto');
      const aligned = w.eval('Object.keys(alignmentData).length');
      check('比对数据已生成 (alignmentData 含条目)', aligned >= 2);

      // 手动模式相关符号应已彻底移除（运行时不应有这些变量）
      const hasManual = w.eval("typeof selectedGapPos !== 'undefined' || typeof featSelection !== 'undefined' || typeof insertGap !== 'undefined'");
      check('运行时不残留 manual 模式符号 (selectedGapPos/featSelection/insertGap)', hasManual === false);

      // 撤销 / 重做 不应抛错，且不应把状态推回 manual
      w.undo();
      check("undo 后 alignmentState 不为 'manual'", w.eval('alignmentState') !== 'manual');
      w.redo();
      check("redo 后 alignmentState 不为 'manual'", w.eval('alignmentState') !== 'manual');

      // 重置对齐
      w.resetAlignment();
      check("resetAlignment 后 alignmentState === 'none'", w.eval('alignmentState') === 'none');

      // 导出概览（export.js 曾引用 manual 标签）不应抛错
      let exportOk = true;
      try { w.eval('typeof exportOverview === "function" ? exportOverview() : null'); } catch (e) { exportOk = false; console.error('export error:', e.message); }
      check('exportOverview 调用不抛错', exportOk);

      console.log('\n回归测试完成。');
    }, 120);
  } catch (e) {
    console.error('TEST EXCEPTION:', e.stack || e.message);
    process.exitCode = 1;
  }
}, 600);
