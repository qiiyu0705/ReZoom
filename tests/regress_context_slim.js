// Phase 2 上下文瘦身回归。
//
// 背景：瘦身前 3 条 PLOD 对齐后 system prompt 达 60117 字符（≈18.8K token），
// 其中 alignmentPosition/refPos 两个逐残基数组独占 47461 字符（79%）。
// Phase 2 把它们换成 `aligned` 摘要，并对总残基数 > SEQ_INLINE_MAX_AA(3000) 的场景停止内联序列。
//
// 本回归锁三件事：
//   1) 瘦身确实发生（数组不在 prompt 里、体积落在预算内）；
//   2) 瘦身"无损"——被移出 prompt 的信息仍能经只读工具 100% 取回（复用 PLOD golden 的精确列号）；
//   3) 阈值边界行为正确（3000 内联 / 3001 不内联 + 给出 getSequenceWindow 指引）。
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

let pass = 0, fail = 0;
function check(label, cond) {
  if (cond) { pass++; console.log('  PASS ' + label); }
  else { fail++; console.log('  FAIL ' + label); process.exitCode = 1; }
}

function readFasta(p) {
  return fs.readFileSync(p, 'utf-8').split(/\r?\n/).filter(l => l && !l.startsWith('>')).join('').replace(/\s/g, '').toUpperCase();
}
const DATA = path.join(__dirname, '..', 'sample_data');
const PLOD1 = readFasta(path.join(DATA, 'LH1.fasta')); // Q02809 727 aa
const PLOD2 = readFasta(path.join(DATA, 'LH2.fasta')); // O00469 737 aa
const PLOD3 = readFasta(path.join(DATA, 'LH3.fasta')); // O60568 738 aa

// 预算上限：瘦身前真实场景为 60117 字符。留足余量但能挡住"数组悄悄回归"。
const PROMPT_BUDGET = 20000;

function clearCanvas() {
  w.eval('proteins.length = 0; for (const k of Object.keys(alignmentData)) delete alignmentData[k];');
}

setTimeout(() => {
  try {
    // ================= 场景 1：3 条真实 PLOD 对齐（阈值内，序列仍内联） =================
    console.log('\n--- 场景 1：3 条 PLOD 对齐（2202 aa < 3000 阈值） ---');
    w.addProtein({ accession: 'Q02809', name: 'PLOD1', sequence: PLOD1 });
    w.addProtein({ accession: 'O00469', name: 'PLOD2', sequence: PLOD2 });
    w.addProtein({ accession: 'O60568', name: 'PLOD3', sequence: PLOD3 });
    w.autoAlignSequences();

    setTimeout(async () => {
      try {
        const ctx = w.buildContext();
        const prompt = w.buildSystemPrompt();

        check("对齐已生效（alignmentState === 'auto'）", w.eval('alignmentState') === 'auto');

        // —— 1a 瘦身确实发生 ——
        const hasArr = (ctx.proteins || []).some(p => p.alignmentPosition || p.refPos);
        check('ctx.proteins 不再内联 alignmentPosition / refPos 逐残基数组', !hasArr);
        check('system prompt 不含 "alignmentPosition" 字样', !prompt.includes('alignmentPosition'));
        check('system prompt 体积 < ' + PROMPT_BUDGET + ' 字符（实测 ' + prompt.length + '）', prompt.length < PROMPT_BUDGET);

        // —— 1b 摘要字段正确 ——
        const p2 = (ctx.proteins || []).find(p => p.accession === 'O00469');
        check('PLOD2 携带 aligned 摘要', !!(p2 && p2.aligned));
        check('aligned.columns 为正整数', !!(p2 && p2.aligned && p2.aligned.columns > 0));
        check('aligned.firstColumn / lastColumn 为 1-based 且递增',
          !!(p2 && p2.aligned && p2.aligned.firstColumn >= 1 && p2.aligned.lastColumn > p2.aligned.firstColumn));
        check('aligned.hasRefMapping 反映 refPos 是否存在',
          !!(p2 && p2.aligned && typeof p2.aligned.hasRefMapping === 'boolean'));

        // —— 1c 阈值内序列仍内联（小场景体验不变） ——
        check('2202 aa 时 sequencesInlined === true', ctx.sequencesInlined === true);
        check('2202 aa 时 PLOD2 仍内联 sequence 字段', !!(p2 && p2.sequence && p2.sequence.length === 737));
        check('阈值内不出现 sequenceAccess 指引', ctx.sequenceAccess === undefined);
        check('prompt 使用"序列已内联"表述', prompt.includes('full `sequence` field available above'));

        // —— 1d ★ 瘦身无损：移出 prompt 的信息仍能经工具精确取回 ——
        // 复用 regress_plod_golden 的精确结论：PLOD2 H666 -> 比对列 686
        // executeTool 是 async，且失败时抛异常
        const callTool = async (name, args) => {
          try { return await w.executeTool({ name: name, arguments: args }); }
          catch (e) { console.log('    (工具抛错: ' + (e && e.message) + ')'); return null; }
        };

        const rc = await callTool('getResidueContext', { target: 'O00469', pos: 666 });
        const d = rc && rc.data;
        check('getResidueContext(O00469,666) 成功返回', !!d);
        check('  残基仍为 H', !!(d && d.residue === 'H'));
        check('  比对列仍为 686（与 golden 一致，瘦身无损）', !!(d && d.alignedColumn === 686));
        check('  跨蛋白同列映射仍覆盖 3 条', !!(d && Array.isArray(d.alignedResidues) && d.alignedResidues.length === 3));

        const cs = await callTool('getConservationScore', { start: 686, end: 686 });
        const col = cs && cs.data && cs.data.columns && cs.data.columns[0];
        check('getConservationScore(686,686) 成功返回', !!col);
        check('  列 686 保守性仍为 100%（与 golden 一致）',
          !!(col && (col.identity === 100 || col.consensusFreq === 100 || col.refIdentity === 100)));

        // ================= 场景 2：阈值边界 3000 aa（含）→ 仍内联 =================
        console.log('\n--- 场景 2：阈值边界 3000 aa（含）---');
        clearCanvas();
        w.addProtein({ accession: 'T1', name: 'exact1', sequence: 'A'.repeat(1500) });
        w.addProtein({ accession: 'T2', name: 'exact2', sequence: 'G'.repeat(1500) });
        const ctxB = w.buildContext();
        check('总长恰好 3000 aa 时 sequencesInlined === true', ctxB.sequencesInlined === true);
        check('总长恰好 3000 aa 时 sequence 仍内联',
          (ctxB.proteins || []).every(p => typeof p.sequence === 'string' && p.sequence.length === 1500));

        // ================= 场景 3：越过阈值 3001 aa → 停止内联 =================
        console.log('\n--- 场景 3：越过阈值 3001 aa ---');
        w.addProtein({ accession: 'T3', name: 'onemore', sequence: 'C' });
        const ctxC = w.buildContext();
        const promptC = w.buildSystemPrompt();
        check('总长 3001 aa 时 sequencesInlined === false', ctxC.sequencesInlined === false);
        check('越过阈值后所有蛋白均不内联 sequence',
          (ctxC.proteins || []).every(p => p.sequence === undefined));
        check('越过阈值后仍保留 length 字段（体积小、信息不丢）',
          (ctxC.proteins || []).every(p => typeof p.length === 'number' && p.length > 0));
        check('ctx.sequenceAccess 给出 getSequenceWindow 指引',
          typeof ctxC.sequenceAccess === 'string' && ctxC.sequenceAccess.includes('getSequenceWindow'));
        check('prompt 切换为"序列未内联"表述', promptC.includes('Protein sequences are NOT inlined'));
        check('prompt 明确禁止凭记忆重构序列', promptC.includes('NEVER reconstruct'));

        // 序列虽不在 prompt 里，但工具仍能取回
        const sw = await callTool('getSequenceWindow', { target: 'T1', start: 1, end: 10 });
        check('getSequenceWindow 仍可取回未内联的序列片段',
          !!(sw && sw.data && sw.data.sequence === 'AAAAAAAAAA'));

      } catch (e) {
        console.error('场景执行异常:', e && e.stack || e);
        check('测试主体未抛异常', false);
      }
      console.log('\n上下文瘦身回归完成： PASS=' + pass + ' FAIL=' + fail);
    }, 400);
  } catch (e) {
    console.error('初始化异常:', e && e.stack || e);
    process.exitCode = 1;
  }
}, 300);
