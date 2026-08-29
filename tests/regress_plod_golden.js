// Golden 回归（精确版）：复刻用户在浏览器里验证的 PLOD H666/D668 案例的「数据层」。
//
// 使用仓库内真实序列（测试数据/LH1.fasta = PLOD1 Q02809、LH2.fasta = PLOD2 O00469、
// LH3.fasta = PLOD3 O60568），锁定 ReZoom 多序列比对后：
//   - PLOD2 H666 -> 比对列 686，跨 PLOD1/PLOD3 同列映射为 H@656 / H@667
//   - PLOD2 D668 -> 比对列 688，跨 PLOD1/PLOD3 同列映射为 D@658 / D@669
//   - 两列逐列保守性 refIdentity/consensusFreq == 100
// 这把"AI 凭记忆猜跨家族对应"的幻觉口彻底钉死：每次改动若破坏对齐或工具，本用例立刻 FAIL。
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

// 读取仓库内真实 PLOD 家族序列
function readFasta(p) {
  const txt = fs.readFileSync(p, 'utf-8');
  const lines = txt.split(/\r?\n/).filter(l => l && !l.startsWith('>'));
  return lines.join('').replace(/\s/g, '').toUpperCase();
}
const DATA = path.join(__dirname, '..', 'sample_data');
const PLOD1 = readFasta(path.join(DATA, 'LH1.fasta')); // PLOD1_HUMAN  Q02809
const PLOD2 = readFasta(path.join(DATA, 'LH2.fasta')); // PLOD2_HUMAN  O00469
const PLOD3 = readFasta(path.join(DATA, 'LH3.fasta')); // PLOD3_HUMAN  O60568

setTimeout(() => {
  const TR = w.eval('TOOL_REGISTRY');
  try {
    check('全局 TOOL_REGISTRY 存在', typeof TR === 'object');
    check('getResidueContext 已注册', !!TR['getResidueContext']);
    check('getConservationScore 已注册', !!TR['getConservationScore']);

    w.addProtein({ accession: 'Q02809', name: 'PLOD1', sequence: PLOD1 });
    w.addProtein({ accession: 'O00469', name: 'PLOD2', sequence: PLOD2 });
    w.addProtein({ accession: 'O60568', name: 'PLOD3', sequence: PLOD3 });
    check('加载 3 条真实 PLOD 序列后 proteins.length == 3', w.eval('proteins.length') === 3);
    check('PLOD2 序列长度 == 737', PLOD2.length === 737);

    let alignErr = null;
    try { w.autoAlignSequences(); } catch (e) { alignErr = e; }
    if (alignErr) { console.error('autoAlignSequences threw:', alignErr.stack || alignErr.message); check('autoAlign 未抛错', false); }

    setTimeout(() => {
      try {
        check("对齐后 alignmentState === 'auto'", w.eval('alignmentState') === 'auto');
        const alignKeys = w.eval("Object.keys(alignmentData).filter(k => k !== 'cols' && k !== 'matchPct')");
        check('比对数据覆盖 3 条序列', alignKeys.length === 3);

        // —— H666：复刻用户案例「PLOD2 H666 -> 比对列 686」 ——
        const h = TR['getResidueContext'].execute({ target: 'PLOD2', pos: 666 });
        Promise.resolve(h).then(rh => {
          check('PLOD2 pos666 残基 == H', rh.data.residue === 'H');
          check('H666 比对列 == 686（精确锁定）', rh.data.alignedColumn === 686);
          check('H666 跨三条序列同列对应（alignedResidues==3）', rh.data.alignedResidues.length === 3);
          check('H666 三条序列残基全为 H（100% 保守）', rh.data.alignedResidues.every(x => x.residue === 'H'));
          // 跨家族映射须与用户案例中标注的残基号一致
          const byAcc = Object.fromEntries(rh.data.alignedResidues.map(x => [x.accession, x]));
          check('H666 PLOD1 映射 @656 = H', byAcc['Q02809'] && byAcc['Q02809'].pos === 656 && byAcc['Q02809'].residue === 'H');
          check('H666 PLOD3 映射 @667 = H', byAcc['O60568'] && byAcc['O60568'].pos === 667 && byAcc['O60568'].residue === 'H');

          const csH = TR['getConservationScore'].execute({ start: 686, end: 686 });
          Promise.resolve(csH).then(ch => {
            const col = ch.data.columns.find(c => c.col === 686);
            check('H666 列 686 refIdentity == 100', col && col.refIdentity === 100);
            check('H666 列 686 consensusFreq == 100', col && col.consensusFreq === 100);

            // —— D668：复刻用户案例「PLOD2 D668 -> 比对列 688」 ——
            const d = TR['getResidueContext'].execute({ target: 'PLOD2', pos: 668 });
            Promise.resolve(d).then(rd => {
              check('PLOD2 pos668 残基 == D', rd.data.residue === 'D');
              check('D668 比对列 == 688（精确锁定）', rd.data.alignedColumn === 688);
              check('D668 跨三条序列同列对应（alignedResidues==3）', rd.data.alignedResidues.length === 3);
              check('D668 三条序列残基全为 D（100% 保守）', rd.data.alignedResidues.every(x => x.residue === 'D'));
              const byAccD = Object.fromEntries(rd.data.alignedResidues.map(x => [x.accession, x]));
              check('D668 PLOD1 映射 @658 = D', byAccD['Q02809'] && byAccD['Q02809'].pos === 658 && byAccD['Q02809'].residue === 'D');
              check('D668 PLOD3 映射 @669 = D', byAccD['O60568'] && byAccD['O60568'].pos === 669 && byAccD['O60568'].residue === 'D');

              const csD = TR['getConservationScore'].execute({ start: 688, end: 688 });
              Promise.resolve(csD).then(cd => {
                const colD = cd.data.columns.find(c => c.col === 688);
                check('D668 列 688 refIdentity == 100', colD && colD.refIdentity === 100);
                check('D668 列 688 consensusFreq == 100', colD && colD.consensusFreq === 100);

                // —— H667：复刻用户案例「HHD 三联体模体，H667 同样 100% 保守」 ——
                const hm = TR['getResidueContext'].execute({ target: 'PLOD2', pos: 667 });
                Promise.resolve(hm).then(rm => {
                  check('H667 比对列 == 687（精确锁定）', rm.data.alignedColumn === 687);
                  check('H667 残基 == H', rm.data.residue === 'H');
                  const csM = TR['getConservationScore'].execute({ start: 687, end: 687 });
                  Promise.resolve(csM).then(cm => {
                    const colM = cm.data.columns.find(c => c.col === 687);
                    check('H667 列 687 refIdentity == 100', colM && colM.refIdentity === 100);

                    // 结论等价于用户案例："H666 与 D668 在序列保守性上不分伯仲，均为 100% 保守"
                    const both100 = col.refIdentity === 100 && colD.refIdentity === 100;
                    check('结论：H666 与 D668 均为 100% 保守（复刻用户案例）', both100);
                    check('结论：HHD 三联体（666-668）逐列均 100% 保守', col.refIdentity === 100 && colM.refIdentity === 100 && colD.refIdentity === 100);

                    // —— LH 域扩展 golden（2026-07-31 第二次真人评测新增）——
                    // 复刻用户「PLOD LH 域分析」案例中经核对确认正确的数据层结论：
                    // 2OG-Fe(II) 加氧酶催化四联体的另外两个位点 + LH 结构域比对边界。
                    (async () => {
                      try {
                        // H718（第二个 Fe 配位 His）与 R728（2OG 锚定 Arg）
                        const extra = [
                          { pos: 718, col: 738, aa: 'H', p1: 708, p3: 719, tag: 'Fe 配位 His2' },
                          { pos: 728, col: 748, aa: 'R', p1: 718, p3: 729, tag: '2OG 锚定 Arg' },
                        ];
                        for (const x of extra) {
                          const r = await TR['getResidueContext'].execute({ target: 'PLOD2', pos: x.pos });
                          const by = Object.fromEntries((r.data.alignedResidues || []).map(y => [y.accession, y]));
                          check(x.tag + '：PLOD2 pos' + x.pos + ' 残基 == ' + x.aa, r.data.residue === x.aa);
                          check(x.tag + '：比对列 == ' + x.col + '（精确锁定）', r.data.alignedColumn === x.col);
                          check(x.tag + '：PLOD1 映射 @' + x.p1 + ' = ' + x.aa,
                            by['Q02809'] && by['Q02809'].pos === x.p1 && by['Q02809'].residue === x.aa);
                          check(x.tag + '：PLOD3 映射 @' + x.p3 + ' = ' + x.aa,
                            by['O60568'] && by['O60568'].pos === x.p3 && by['O60568'].residue === x.aa);
                          const csX = await TR['getConservationScore'].execute({ start: x.col, end: x.col });
                          const cx = csX.data.columns.find(c => c.col === x.col);
                          check(x.tag + '：列 ' + x.col + ' refIdentity == 100', cx && cx.refIdentity === 100);
                        }

                        // LH 结构域比对边界：三条序列的域起止残基应映射到同一对列（559 / 757）
                        const bounds = [
                          { acc: 'Q02809', s: 531, e: 727 },
                          { acc: 'O00469', s: 541, e: 737 },
                          { acc: 'O60568', s: 541, e: 738 },
                        ];
                        for (const b of bounds) {
                          const rs = await TR['getResidueContext'].execute({ target: b.acc, pos: b.s });
                          const re = await TR['getResidueContext'].execute({ target: b.acc, pos: b.e });
                          check('LH 域起点 ' + b.acc + ' pos' + b.s + ' = K 且落在列 559',
                            rs.data.residue === 'K' && rs.data.alignedColumn === 559);
                          check('LH 域终点 ' + b.acc + ' pos' + b.e + ' = P 且落在列 757',
                            re.data.residue === 'P' && re.data.alignedColumn === 757);
                        }

                        // —— indel / 编号偏移 golden（2026-07-31 第三次真人评测新增）——
                        // 背景：AI 声称「比对列 670 PLOD2 有插入、列 575 PLOD3 有插入」，
                        // 首次人工核查误判为幻觉，根因是核查脚本直接读 alignmentData.displayPos（0-based），
                        // 而 getResidueContext/getConservationScore 报告的 alignedColumn 是 1-based。
                        // 【列号口径约定】displayPos[i] 为 0-based；工具对外报告的列号 = displayPos + 1。
                        // 本组断言把这两个真实 indel 及其导致的编号偏移钉死，防止对齐算法回归时静默改变。
                        const dpOf = acc => w.eval('alignmentData[' + JSON.stringify(acc) + '].displayPos');
                        const SEQS = { Q02809: PLOD1, O00469: PLOD2, O60568: PLOD3 };
                        const colTable = {}; // acc -> { 报告列号: {res,pos} }
                        for (const a of ['Q02809', 'O00469', 'O60568']) {
                          const dp = dpOf(a); colTable[a] = {};
                          for (let i = 0; i < dp.length; i++) {
                            const c = dp[i];
                            if (c === undefined || c === null || c < 0) continue;
                            colTable[a][c + 1] = { res: SEQS[a][i], pos: i + 1 }; // +1 = 对齐工具口径
                          }
                        }
                        const at = (acc, col) => colTable[acc][col] || null;

                        // 口径自检：若将来工具改为 0-based，这条会先炸，提示上面的换算失效
                        check('列号口径：displayPos+1 == getResidueContext 报告列（H666→686）',
                          at('O00469', 686) && at('O00469', 686).pos === 666 && at('O00469', 686).res === 'H');

                        // indel A：列 670 仅 PLOD2 有残基（N650）——PLOD2 特有插入
                        check('indel：列 670 PLOD2 == N650（特有插入）',
                          at('O00469', 670) && at('O00469', 670).res === 'N' && at('O00469', 670).pos === 650);
                        check('indel：列 670 PLOD1/PLOD3 均为空位',
                          !at('Q02809', 670) && !at('O60568', 670));

                        // indel B：列 575 仅 PLOD3 有残基（G557）——PLOD3 特有插入
                        check('indel：列 575 PLOD3 == G557（特有插入）',
                          at('O60568', 575) && at('O60568', 575).res === 'G' && at('O60568', 575).pos === 557);
                        check('indel：列 575 PLOD1/PLOD2 均为空位',
                          !at('Q02809', 575) && !at('O00469', 575));

                        // 糖基化位点共列：列 716 = PLOD1 N686 / PLOD2 N696 / PLOD3 D697
                        check('列 716：PLOD1 == N686', at('Q02809', 716) && at('Q02809', 716).res === 'N' && at('Q02809', 716).pos === 686);
                        check('列 716：PLOD2 == N696（与 PLOD1 共列保守）', at('O00469', 716) && at('O00469', 716).res === 'N' && at('O00469', 716).pos === 696);
                        check('列 716：PLOD3 == D697（该位点已丢失）', at('O60568', 716) && at('O60568', 716).res === 'D' && at('O60568', 716).pos === 697);

                        // 编号偏移：PLOD2−PLOD1 恒为 +10（列 665 缺失与列 670 插入互相抵消）
                        const off21 = [405, 518, 619, 686, 720, 750].map(c => {
                          const a = at('Q02809', c), b = at('O00469', c);
                          return (a && b) ? b.pos - a.pos : null;
                        });
                        check('编号偏移：PLOD2 − PLOD1 在全长恒为 +10', off21.every(v => v === 10));

                        // 编号偏移：PLOD3−PLOD1 跨列 575 由 +10 变 +11（该插入的直接后果）
                        const d570 = at('O60568', 570).pos - at('Q02809', 570).pos;
                        const d576 = at('O60568', 576).pos - at('Q02809', 576).pos;
                        check('编号偏移：PLOD3 − PLOD1 在列 575 之前 == +10', d570 === 10);
                        check('编号偏移：PLOD3 − PLOD1 在列 575 之后 == +11（列 575 插入所致）', d576 === 11);

                        // 保守区块：这几段是「高度保守」而非「100% 保守」——防止再被描述为全块 100%
                        const blockSpec = [
                          { s: 580, e: 598, n100: 13 },
                          { s: 686, e: 693, n100: 7 },
                          { s: 707, e: 717, n100: 9 },
                          { s: 730, e: 757, n100: 22 },
                        ];
                        for (const b of blockSpec) {
                          const csB = await TR['getConservationScore'].execute({ start: b.s, end: b.e });
                          const n = csB.data.columns.filter(c => c.refIdentity === 100).length;
                          check('区块 ' + b.s + '-' + b.e + ' 的 100% 保守列数 == ' + b.n100 + '（非全块 100%）',
                            n === b.n100 && n < csB.data.columns.length);
                        }

                        // —— 区块统计 golden：平均 identity 与非 100% 列集合（AI 第三轮自我修正的数值，实测吻合）——
                        const blockStats = [
                          { s: 580, e: 598, avg: 86.0, bad: [585, 589, 590, 591, 593, 594] },
                          { s: 686, e: 693, avg: 95.9, bad: [689] },
                          { s: 707, e: 717, avg: 94.0, bad: [711, 716] },
                          { s: 730, e: 757, avg: 91.7, bad: [737, 743, 744, 745, 751, 755] },
                        ];
                        for (const b of blockStats) {
                          const r = await TR['getConservationScore'].execute({ start: b.s, end: b.e });
                          const cs = r.data.columns;
                          const avg = cs.reduce((a, c) => a + c.refIdentity, 0) / cs.length;
                          check('区块 ' + b.s + '-' + b.e + ' 平均 refIdentity ≈ ' + b.avg + '%',
                            Math.abs(avg - b.avg) < 0.1);
                          const nonFull = cs.filter(c => c.refIdentity !== 100).map(c => c.col);
                          check('区块 ' + b.s + '-' + b.e + ' 非 100% 列集合 == [' + b.bad.join(',') + ']',
                            nonFull.length === b.bad.length && nonFull.every((c, i) => c === b.bad[i]));
                        }

                        // 参考串抄写 golden：列 580-598 的 PLOD1 参考串首字母是 P 不是 T
                        // （AI 两轮都把它抄成 TCPDVYWFPIFTEVACDELVEE —— 首字母错 + 多出 VEE 尾巴）
                        let refStr580 = '';
                        for (let c = 580; c <= 598; c++) { const x = at('Q02809', c); refStr580 += x ? x.res : '-'; }
                        check('列 580-598 的 PLOD1 参考串 == PCPDVYWFPIFTEVACDEL（19 列，非 TCPDV…VEE）',
                          refStr580 === 'PCPDVYWFPIFTEVACDEL');

                        // LH 域整体统计与真实的连续 100% 区段
                        const lhCols = [];
                        for (let s = 559; s <= 757; s += 200) {
                          const r = await TR['getConservationScore'].execute({ start: s, end: Math.min(s + 199, 757) });
                          lhCols.push(...r.data.columns);
                        }
                        const lhAvg = lhCols.reduce((a, c) => a + c.refIdentity, 0) / lhCols.length;
                        const lhFull = lhCols.filter(c => c.refIdentity === 100).length;
                        check('LH 域 559-757 共 199 列', lhCols.length === 199);
                        check('LH 域平均 refIdentity ≈ 78.3%（显著高于全长 matchPct 60-61%）', Math.abs(lhAvg - 78.3) < 0.1);
                        check('LH 域 100% 保守列 == 110/199', lhFull === 110);

                        const runs = [];
                        let cur = null;
                        for (const c of lhCols) {
                          if (c.refIdentity === 100) { if (!cur) cur = { s: c.col, e: c.col }; else cur.e = c.col; }
                          else { if (cur) runs.push(cur); cur = null; }
                        }
                        if (cur) runs.push(cur);
                        const longest = runs.reduce((m, r) => (r.e - r.s > m.e - m.s ? r : m), runs[0]);
                        check('LH 域内连续 100% 区段共 44 段', runs.length === 44);
                        check('最长连续 100% 区段 == 列 620-627（8 列，GGYENVPT）',
                          longest.s === 620 && longest.e === 627);
                        let longestStr = '';
                        for (let c = 620; c <= 627; c++) { const x = at('Q02809', c); longestStr += x ? x.res : '-'; }
                        check('最长 100% 区段序列 == GGYENVPT', longestStr === 'GGYENVPT');

                        // —— 2026-08-01 实测锚点扩展（AI 第二次实测回答，全部答对，固化防回归）——
                        // AI 声明：PLOD3 二聚化区结合位点 N676 对应列 695（PLOD1 N665 / PLOD2 N675），100% 保守 Asn
                        const n676 = await TR['getResidueContext'].execute({ target: 'O60568', pos: 676 });
                        check('PLOD3 pos676 比对列 == 695', n676.data.alignedColumn === 695);
                        check('PLOD3 N676 残基 == N', n676.data.residue === 'N');
                        const byAccN = Object.fromEntries(n676.data.alignedResidues.map(x => [x.accession, x]));
                        check('列 695 PLOD1 对应 @665 = N', byAccN['Q02809'] && byAccN['Q02809'].pos === 665 && byAccN['Q02809'].residue === 'N');
                        check('列 695 PLOD2 对应 @675 = N', byAccN['O00469'] && byAccN['O00469'].pos === 675 && byAccN['O00469'].residue === 'N');
                        // AI 声明：催化域内 100% 保守残基——列 710/717 两个 Cys、列 730 His、列 723-726 "RKG W" 片段
                        for (const [c, aa] of [[710, 'C'], [717, 'C'], [730, 'H']]) {
                          const rc = await TR['getConservationScore'].execute({ start: c, end: c });
                          const colX = rc.data.columns[0];
                          check('列 ' + c + ' refIdentity == 100（AI 声明）', colX.refIdentity === 100);
                          check('列 ' + c + ' 参考残基 == ' + aa, colX.refResidue === aa);
                        }
                        let rkgw = '';
                        for (let c = 723; c <= 726; c++) { const x = at('Q02809', c); rkgw += x ? x.res : '-'; }
                        check('列 723-726 参考串 == RKGW（AI 声明的 "RKG W" 片段）', rkgw === 'RKGW');
                        // 新分段均值（AI 声明 69/74/71/72/83/93，实测吻合）
                        const segAvgs = [
                          { s: 1, e: 100, avg: 69 }, { s: 101, e: 300, avg: 74 }, { s: 301, e: 500, avg: 71 },
                          { s: 501, e: 664, avg: 72 }, { s: 665, e: 748, avg: 83 }, { s: 749, e: 757, avg: 93 }
                        ];
                        for (const sg of segAvgs) {
                          const r = await TR['getConservationScore'].execute({ start: sg.s, end: sg.e });
                          const v = r.data.columns.filter(c => c.refResidue != null);
                          const avg = v.reduce((a, c) => a + c.refIdentity, 0) / v.length;
                          check('分段 ' + sg.s + '-' + sg.e + ' 均值 ≈ ' + sg.avg + '%（AI 声明，实测 ' + avg.toFixed(1) + '）',
                            Math.abs(avg - sg.avg) < 1.0);
                        }

                        console.log('\nPLOD golden 回归测试完成（精确版：真实 PLOD1/2/3 序列 + LH 域 + indel/偏移 + 区块统计扩展 + 实测锚点）。');
                      } catch (e) {
                        console.error('LH 扩展断言异常:', e.stack || e.message);
                        process.exitCode = 1;
                      }
                    })();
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
    }, 200);
  } catch (e) {
    console.error('TEST EXCEPTION:', e.stack || e.message);
    process.exitCode = 1;
  }
}, 600);
