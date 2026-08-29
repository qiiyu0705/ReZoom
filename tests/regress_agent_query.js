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

const { window: w } = dom;

function check(label, cond) {
  console.log((cond ? '  PASS ' : '  FAIL ') + label);
  if (!cond) process.exitCode = 1;
}

const NEW_TOOLS = ['getCanvasState', 'getResidueContext', 'getFeaturesInRange', 'getConservationScore', 'getSequenceWindow', 'computeProteinProps'];

setTimeout(() => {
  const TR = w.eval('TOOL_REGISTRY'); // 模块作用域 const，未挂 window，须经全局 eval 间接取用
  try {
    check('全局 TOOL_REGISTRY 存在', typeof TR === 'object');
    // v1.1：动作类 32（含 runMafft / designPrimer / removeTag）+ 只读 6（含 computeProteinProps）= 38
    check('工具总数 === 38（32 既有 + 6 只读，含 runMafft/designPrimer/removeTag/computeProteinProps）', Object.keys(TR).length === 38);
    for (const name of NEW_TOOLS) {
      const t = TR[name];
      check('注册新工具: ' + name, !!t);
      check('  └ description 含 [READ-ONLY]: ' + name, !!(t && t.description && t.description.startsWith('[READ-ONLY]')));
    }

    const s1 = 'MKTAYIAKQRQISFVKSHFSRQLEERLGLIEVQAPILSRVGDGTQDNLSGAEKAVQVKVKALPDAVKEK';
    const s2 = 'MKTAYIAKQRQISFVKSHFSRQLEERLGLIEVQAPILSRVGDGTQDNLSGAEKAVQVKVKALPDAVKEK';
    w.addProtein({ accession: 'SEQ1', name: 'seq1', sequence: s1 });
    w.addProtein({ accession: 'SEQ2', name: 'seq2', sequence: s2 });
    check('添加两条序列后 proteins.length == 2', w.eval('proteins.length') === 2);

    // —— 未对齐时 getResidueContext：alignedColumn 应为 null ——
    const pre = TR['getResidueContext'].execute({ target: 'SEQ1', pos: 10 });
    Promise.resolve(pre).then(r => {
      check('未对齐时 getResidueContext.alignedColumn === null', r.data.alignedColumn === null);
      check('未对齐时 alignedResidues 为空（无比对）', Array.isArray(r.data.alignedResidues) && r.data.alignedResidues.length === 0);
      check('未对齐时仍返回本残基身份', r.data.residue === s1[9]);

      // 运行对齐
      let alignErr = null;
      try { w.autoAlignSequences(); } catch (e) { alignErr = e; }
      if (alignErr) console.error('autoAlignSequences threw:', alignErr.stack || alignErr.message);

      setTimeout(() => {
        try {
          check("对齐后 alignmentState === 'auto'", w.eval('alignmentState') === 'auto');
          check('比对数据已生成', w.eval('Object.keys(alignmentData).length') >= 2);

          // —— getResidueContext（已对齐）——
          const rc = TR['getResidueContext'].execute({ target: 'SEQ1', pos: 10 });
          Promise.resolve(rc).then(r2 => {
            check('对齐后返回正确残基', r2.data.residue === s1[9]);
            check('对齐后 alignedColumn 非空（1-based）', typeof r2.data.alignedColumn === 'number' && r2.data.alignedColumn >= 1);
            check('alignedResidues 覆盖全部已对齐蛋白（=2）', r2.data.alignedResidues.length === 2);
            check('跨家族对应含 SEQ2 同列残基', r2.data.alignedResidues.some(x => x.accession === 'SEQ2' && x.residue === s2[9]));

            // —— getConservationScore：完全相同序列 → 每列 identity 100 ——
            const cs = TR['getConservationScore'].execute({ start: 1, end: 8 });
            Promise.resolve(cs).then(c => {
              check('getConservationScore 返回 8 列', c.data.columns.length === 8);
              check('完全相同序列每列 refIdentity == 100', c.data.columns.every(col => col.refIdentity === 100));
              check('完全相同序列每列 consensusFreq == 100', c.data.columns.every(col => col.consensusFreq === 100));
              check('getConservationScore 返回 avgIdentity == 100', c.data.meanIdentity === 100);

              // 超 200 列上限 → 安全拒绝
              const big = TR['getConservationScore'].execute({ start: 1, end: 300 }).catch(e => ({ _thrown: e.message }));
              Promise.resolve(big).then(b => {
                const bigOk = (b && b.error) || (b && b._thrown);
                check('getConservationScore 超 200 列被安全拒绝', !!bigOk);

                // —— getFeaturesInRange ——
                // 直接向 SEQ1 注入一个特征（避开克隆面板工作序列依赖），供区间过滤断言使用
                w.eval("proteins.find(p=>p.accession==='SEQ1').features.push({ type:'testFeat', start:5, end:12, description:'regression-injected', category:'region' });");
                const fr = TR['getFeaturesInRange'].execute({ target: 'SEQ1', start: 1, end: 20 });
                Promise.resolve(fr).then(f => {
                    check('getFeaturesInRange 区间相交过滤到 testFeat', f.data.count >= 1 && f.data.features.some(x => x.type === 'testFeat'));
                    // 越界 → 安全拒绝
                    const oob = TR['getFeaturesInRange'].execute({ target: 'SEQ1', start: 1, end: 99999 }).catch(e => ({ _thrown: e.message }));
                    Promise.resolve(oob).then(o => {
                      const oobOk = (o && o.error) || (o && o._thrown);
                      check('getFeaturesInRange 越界被安全拒绝', !!oobOk);

                      // —— 撤销隔离：连续 3 次查询工具不应改变撤销深度 ——
                      const depthBefore = (typeof w.getUndoDepth === 'function') ? w.getUndoDepth() : -1;
                      Promise.all([
                        TR['getCanvasState'].execute({}),
                        TR['getResidueContext'].execute({ target: 'SEQ1', pos: 3 }),
                        TR['getSequenceWindow'].execute({ target: 'SEQ1', start: 1, end: 10 })
                      ]).then(() => {
                        const depthAfter = (typeof w.getUndoDepth === 'function') ? w.getUndoDepth() : -1;
                        check('3 次查询工具后撤销深度不变', depthBefore === depthAfter);

                        // —— stateDiff：查询工具为空对象；动作工具(hideRegion)非空 ——
                        w.executeTool({ name: 'getCanvasState', arguments: {} }).then(q => {
                          check('查询工具结果的 stateDiff 为空对象', q.stateDiff && Object.keys(q.stateDiff).length === 0);
                          w.executeTool({ name: 'hideRegion', arguments: { start: 20, end: 30 } }).then(h => {
                            check('动作工具(hideRegion)结果的 stateDiff 非空', h.stateDiff && Object.keys(h.stateDiff).length > 0);

                            // —— system prompt 分组 + 文案 ——
                            const prompt = w.buildSystemPrompt();
                            check('system prompt 含 "Query Tools" 段', prompt.indexOf('Query Tools') >= 0);
                            check('system prompt 含 "Action Tools" 段', prompt.indexOf('Action Tools') >= 0);
                            check('system prompt 不再声称 "updates each round"', prompt.indexOf('updates each round') < 0);
                            check('system prompt 含新工具 getConservationScore', prompt.indexOf('getConservationScore') >= 0);
                            check('buildContext 不再暴露 perColumnScoresAvailable', prompt.indexOf('perColumnScoresAvailable') < 0);

                            console.log('\nAgent 查询工具回归测试完成。');
                          });
                        });
                      });
                    });
                  });
              });
            });
          });
        } catch (e) {
          console.error('INNER TEST EXCEPTION:', e.stack || e.message);
          process.exitCode = 1;
        }
      }, 150);
    });
  } catch (e) {
    console.error('TEST EXCEPTION:', e.stack || e.message);
    process.exitCode = 1;
  }
}, 600);
