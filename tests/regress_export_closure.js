// 回归：导出 PNG「应用缺失/截断」真正闭合（Feature 1）
// 旧行为：勾选后仅做删除线标记，位置不压缩 → 导出图里被删残基仍占位、序列断开。
// 新行为：buildClosureMap 生成位置偏移，_residueToX 把后续残基整体左移，导出序列连续。
// 同时验证：无义间隔区的 gap 列是「本行私有列」，必须最后加、不参与闭合与全局空列压缩。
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

const { window } = dom;
let passed = 0, failed = 0;
function check(label, cond) {
  if (cond) { passed++; console.log('  PASS ' + label); }
  else { failed++; console.log('  FAIL ' + label); process.exitCode = 1; }
}

const SEQ = 'MKTAYIAKQRQISFVKSHFSRQLEERLGLIEVQAPILSRVGDGTQDNLSGAEKAVQVKVKALPDAVKEK';
const N = SEQ.length;      // 69 aa
const DEL_LEN = 6;         // 缺失 20-25（1-based）
const TRUNC_FROM = 60;     // 截断自第 60 位到序列末尾

setTimeout(() => {
  try {
    const w = window;

    console.log('\n[0] 前置');
    check('buildClosureMap 存在', typeof w.buildClosureMap === 'function');
    check('viewer 已初始化', w.eval('typeof viewer') === 'object');

    w.addProtein({ accession: 'C1', name: 'c1', sequence: SEQ });
    // 手动缺失 20-25（1-based，共 6 残基）
    w.eval(`{
      const p = proteins.find(x => x.accession === 'C1');
      p.features.push({ type: '缺失', start: 20, end: 25, description: 'del 20-25',
                        featureId: 'del-1', category: 'region', manual: true });
    }`);

    // ── 1. buildClosureMap 语义 ─────────────────────────
    console.log('\n[1] 闭合映射');
    const cm = w.eval(`(() => {
      const p = proteins.find(x => x.accession === 'C1');
      const { delSet, off } = buildClosureMap(p);
      return { size: delSet.size, off18: off[18], off19: off[19], off25: off[25], offLast: off[off.length-1] };
    })()`);
    check('delSet 收录 6 个被删残基', cm.size === 6);
    check('缺失区之前残基偏移为 0（idx 18 == 第 19 位）', cm.off18 === 0);
    check('缺失区首残基偏移仍为 0（idx 19 == 第 20 位）', cm.off19 === 0);
    check('缺失区之后残基偏移为 6（idx 25 == 第 26 位）', cm.off25 === 6);
    check('末残基偏移为 6（整体左移一个缺失区宽度）', cm.offLast === 6);

    // ── 2. _residueToX：勾选前后位置差 = 6 列 ────────────
    console.log('\n[2] 位置闭合生效');
    const xs = w.eval(`(() => {
      const p = proteins.find(x => x.accession === 'C1');
      viewer._exportApplyDel = false;
      viewer.render();
      const before26 = viewer._residueToX(p, 25);
      const before10 = viewer._residueToX(p, 9);
      viewer._exportApplyDel = true;
      viewer.render();
      const after26 = viewer._residueToX(p, 25);
      const after10 = viewer._residueToX(p, 9);
      viewer._exportApplyDel = false;
      viewer.render();
      return { before26, after26, before10, after10, ppr: viewer.ppr };
    })()`);
    check('未勾选时不压缩（基线）', Number.isFinite(xs.before26));
    check('勾选后缺失区之后的残基左移恰好 6 列',
      Math.abs((xs.before26 - xs.after26) - 6 * xs.ppr) < 1e-6);
    check('勾选后缺失区之前的残基位置不变',
      Math.abs(xs.before10 - xs.after10) < 1e-6);

    // ── 3. 导出序列连续性：相邻保留残基间距 == 1 列 ────────
    console.log('\n[3] 导出序列连续');
    const cont = w.eval(`(() => {
      const p = proteins.find(x => x.accession === 'C1');
      viewer._exportApplyDel = true;
      viewer.render();
      const { delSet } = buildClosureMap(p);
      const kept = [];
      for (let i = 0; i < p.sequence.length; i++) if (!delSet.has(i)) kept.push(i);
      let maxGap = 0, minGap = Infinity;
      for (let k = 1; k < kept.length; k++) {
        const d = viewer._residueToX(p, kept[k]) - viewer._residueToX(p, kept[k-1]);
        if (d > maxGap) maxGap = d;
        if (d < minGap) minGap = d;
      }
      viewer._exportApplyDel = false;
      viewer.render();
      return { maxGap, minGap, ppr: viewer.ppr, keptLen: kept.length };
    })()`);
    check('保留残基数 == ' + N + ' - 6 == ' + (N - DEL_LEN), cont.keptLen === N - DEL_LEN);
    check('相邻保留残基间距恒为 1 列（无空洞）',
      Math.abs(cont.maxGap - cont.ppr) < 1e-6 && Math.abs(cont.minGap - cont.ppr) < 1e-6);

    // ── 4. 截断：末尾整段移除同样闭合 ────────────────────
    console.log('\n[4] 截断闭合');
    const truncLen = N - TRUNC_FROM + 1;   // 截断自 60 到末尾
    const trunc = w.eval(`(() => {
      const p = proteins.find(x => x.accession === 'C1');
      p.features.push({ type: '截断', start: ${TRUNC_FROM}, end: p.sequence.length, description: 'trunc',
                        featureId: 'tr-1', category: 'region', manual: true });
      const { delSet, off } = buildClosureMap(p);
      let kept = 0;
      for (let i = 0; i < p.sequence.length; i++) if (!delSet.has(i)) kept++;
      return { size: delSet.size, offLastKept: off[${TRUNC_FROM} - 2], kept };
    })()`);
    check('缺失 ' + DEL_LEN + ' + 截断 ' + truncLen + ' == ' + (DEL_LEN + truncLen) + ' 个残基进入 delSet',
      trunc.size === DEL_LEN + truncLen);
    check('最后一个保留残基（第 ' + (TRUNC_FROM - 1) + ' 位）左移 ' + DEL_LEN + ' 列',
      trunc.offLastKept === DEL_LEN);
    check('导出剩余残基数 == ' + (N - DEL_LEN - truncLen), trunc.kept === N - DEL_LEN - truncLen);

    // ── 5. gap 与闭合正交：无义 gap 列不被闭合吃掉 ─────────
    // 无义标签已在 v1.1 剥离（见 rebuild.py INCLUDE_NONSENSE），仅启用时无义子项运行。
    if (window.REZOOM_HAS_NONSENSE) {
      console.log('\n[5] gap 与闭合正交');
      const orth = w.eval(`(() => {
        proteins.push({
          accession: 'C1_mut', name: 'c1 (mut)', sequence: proteins[0].sequence,
          features: [], isWorkingSeq: true, parentAccession: 'C1',
          _mods: [{ type: 'nonsense', pos: 40, val: '', featureId: 'ns-1',
                    isNonsense: true, nonsenseDNA: 'ATGATGATG' }],
          _baseFeatures: [{ type: '缺失', start: 20, end: 25, featureId: 'del-1',
                            category: 'region', manual: true }]
        });
        const p = proteins.find(x => x.accession === 'C1_mut');
        recomputeWorkingFeatures(p);
        viewer._exportApplyDel = true;
        viewer.render();
        const gapCols = p._nonsenseGaps[0].cols;               // 9/3 = 3
        const anchor = p._nonsenseGaps[0].afterResidue;        // 39
        const xBefore = viewer._residueToX(p, anchor);
        const xAfter  = viewer._residueToX(p, anchor + 1);
        viewer._exportApplyDel = false;
        viewer.render();
        return { gapCols, anchor, delta: xAfter - xBefore, ppr: viewer.ppr };
      })()`);
      check('gap 宽度 == 9bp/3 == 3 列', Math.abs(orth.gapCols - 3) < 1e-9);
      check('gap 锚点 afterResidue == 39', orth.anchor === 39);
      check('gap 两侧残基间距 == (1 + 3) 列（闭合开启时 gap 仍撑开）',
        Math.abs(orth.delta - 4 * orth.ppr) < 1e-6);
    } else {
      console.log('\n[5] 跳过（无义标签已在 v1.1 剥离）');
    }

    // ── 6. Bug 1 修复：导出「应用缺失/截断」应铺满整条闭合序列（非仅视口）────
    console.log('\n[6] 导出整条连续（闭合列数）');
    check('exportClosedColumnExtent 存在', typeof w.exportClosedColumnExtent === 'function');
    const ext = w.eval(`(() => {
      // 仅缺失（用全新蛋白，避免 C1 在 [4] 已叠加截断干扰）
      const a = {
        accession: 'C1_delonly', name: 'delonly', sequence: proteins[0].sequence,
        features: [], isWorkingSeq: true, parentAccession: 'C1',
        _mods: [],
        _baseFeatures: [{ type: '缺失', start: 20, end: 25, featureId: 'del-y', category: 'region', manual: true }]
      };
      proteins.push(a); recomputeWorkingFeatures(a);
      return exportClosedColumnExtent(a);           // 仅缺失 6 个
    })()`);
    check('仅缺失：闭合列数 == N - 6 == ' + (N - DEL_LEN), ext === N - DEL_LEN);
    check('闭合列数 < 原始序列长（说明被压缩，无末端留白）', ext < N);
    if (window.REZOOM_HAS_NONSENSE) {
      const e2 = w.eval(`(() => {
        const ws = {
          accession: 'C1_ext', name: 'ext', sequence: proteins[0].sequence,
          features: [], isWorkingSeq: true, parentAccession: 'C1',
          _mods: [{ type: 'nonsense', pos: 40, val: '', featureId: 'ns-x', isNonsense: true, nonsenseDNA: 'ATGATGATG' }],
          _baseFeatures: [{ type: '缺失', start: 20, end: 25, featureId: 'del-x', category: 'region', manual: true }]
        };
        proteins.push(ws);
        recomputeWorkingFeatures(ws);
        return exportClosedColumnExtent(ws);          // 缺失 6 + 无义 9bp(3列)
      })()`);
      check('缺失 + 无义间隔：闭合列数 == N - 6 + 3 == ' + (N - DEL_LEN + 3), e2 === N - DEL_LEN + 3);
    } else {
      console.log('[6] 无义间隔子项跳过（无义标签已在 v1.1 剥离）');
    }

    console.log('\n结果: ' + passed + ' passed, ' + failed + ' failed');
    if (failed > 0) process.exitCode = 1;
  } catch (e) {
    console.error('测试异常:', e.stack || e.message);
    process.exitCode = 1;
  }
}, 1200);
