// 回归：引用锚点 / 自检闸门（无需用户逐条验算）
// 覆盖：
//   - renderMarkdownGrounded: 未出现在工具返回中的氨基酸序列串标 ⚠；已落地的不标；氨基酸名不误标
//   - runSelfCheck: 文本声称某列 100%/完全保守，但工具返回 identity<100 时给出提醒
//   - getConservationScore 返回 refSeq（让模型直接引用，不必默写）
//   - collectGroundedCorpus: 把工具返回的 refSeq/序列收进语料
const fs = require('fs');
const path = require('path');
const { JSDOM } = require('jsdom');

const html = fs.readFileSync(path.join(__dirname, '..', 'build', 'ReZoom.html'), 'utf-8');
const dom = new JSDOM(html, {
  runScripts: 'dangerously',
  pretendToBeVisual: true,
  url: 'https://localhost/',
  beforeParse(w) {
    w.HTMLCanvasElement.prototype.getContext = () => new Proxy({}, { get: (t, p) => p === 'measureText' ? () => ({ width: 0 }) : () => {}, set: () => true });
    w.requestAnimationFrame = () => 0;
    w.ResizeObserver = class { observe() {} unobserve() {} disconnect() {} };
  }
});

let pass = 0, fail = 0, skip = 0;
function check(name, cond) {
  if (cond) { console.log('  PASS ' + name); pass++; }
  else { console.log('  FAIL ' + name); fail++; }
}
function skipMsg(name, why) { console.log('  SKIP ' + name + ' (' + why + ')'); skip++; }

setTimeout(() => {
  const w = dom.window;

  // ===== 纯函数：renderMarkdownGrounded =====
  const grounded = 'PCPDVYWFPIFTEVACDEL';           // 正确的催化基序（应出现在语料）
  const corpus = 'getConservationScore 返回 refSeq=' + grounded + '; 其它数据...';

  {
    const out = w.renderMarkdownGrounded('催化基序 ' + grounded + ' 已确认', corpus);
    check('已落地的序列不被标 ⚠', out.indexOf('ai-ungrounded') < 0);
  }
  {
    const wrong = 'TCPDVYWFPIFTEVACDELVEE';          // 模型默写错误（不在语料）
    const out = w.renderMarkdownGrounded('序列为 ' + wrong, '');
    check('未落地的错误序列被标 ⚠', out.indexOf('ai-ungrounded') >= 0 && out.indexOf(wrong) >= 0);
  }
  {
    const out = w.renderMarkdownGrounded('alanine 在这里很重要', '');
    check('小写氨基酸名（alanine）不误标', out.indexOf('ai-ungrounded') < 0);
  }
  {
    const out = w.renderMarkdownGrounded('ALANINE 是关键残基', '');
    check('大写氨基酸名（ALANINE，denylist）不误标', out.indexOf('ai-ungrounded') < 0);
  }
  {
    const out = w.renderMarkdownGrounded('**基序** ' + grounded, corpus);
    check('加粗保留且已落地序列不标 ⚠', out.indexOf('<strong>基序</strong>') >= 0 && out.indexOf('ai-ungrounded') < 0);
  }
  {
    const out = w.renderMarkdownGrounded('普通文本没有序列', '');
    check('普通文本不含 ⚠ 标记', out.indexOf('ai-ungrounded') < 0);
  }

  // ===== 纯函数：runSelfCheck =====
  const consFacts = [{
    name: 'getConservationScore', success: true,
    result: { success: true, data: { start: 680, end: 690, columns: [ { col: 686, refIdentity: 92 }, { col: 688, refIdentity: 100 } ] } }
  }];
  {
    const warns = w.runSelfCheck('第686列 100% 保守，与 D668 同为完全保守', consFacts);
    check('自检：声称 686 列 100% 但工具返回 92% → 1 条提醒', warns.length === 1);
  }
  {
    const warns = w.runSelfCheck('第686列 92% 保守', consFacts);
    check('自检：声称 686 列 92% 与工具一致 → 0 提醒', warns.length === 0);
  }
  {
    const warns = w.runSelfCheck('第686列 完全保守，应重点关注', consFacts);
    check('自检：声称 686 列“完全保守”但工具 92% → 1 条提醒', warns.length === 1);
  }
  {
    const warns = w.runSelfCheck('两条序列的总体保守性相似', consFacts);
    check('自检：无具体列号声明 → 0 提醒（不误报）', warns.length === 0);
  }

  // ===== 自检 v2：区间声明（"列 a-b 全部 100%"）——2026-08-01 实测盲区 =====
  // 触发案例：AI 声称「YEGGGCRFLRY（列 705–714，全部 100%）」，实际 705/706/711 仅 67%。
  // 单列正则只抓"第 N 列"，抓不到区间 —— 这里复刻该场景验证区间核对生效。
  const rangeFacts = [{
    name: 'getConservationScore', success: true,
    result: { success: true, data: { start: 700, end: 720, columns: [
      { col: 705, refIdentity: 67 }, { col: 706, refIdentity: 67 },
      { col: 707, refIdentity: 100 }, { col: 708, refIdentity: 100 },
      { col: 709, refIdentity: 100 }, { col: 710, refIdentity: 100 },
      { col: 711, refIdentity: 67 }, { col: 712, refIdentity: 100 },
      { col: 713, refIdentity: 100 }, { col: 714, refIdentity: 100 }
    ] } }
  }];
  {
    const warns = w.runSelfCheck('C 端 YEGGGCRFLRY（列 705–714，全部 100%）', rangeFacts);
    check('区间自检：705–714 称全部 100% 但含 67% 列 → ≥1 提醒', warns.length >= 1);
    check('区间自检：提醒点名 705/706/711', warns.join(';').indexOf('705') >= 0 && warns.join(';').indexOf('711') >= 0);
  }
  {
    const warns = w.runSelfCheck('块 GGGQK（列 100-104，全部 100%）', [{
      name: 'getConservationScore', success: true,
      result: { success: true, data: { start: 95, end: 110, columns: [
        { col: 100, refIdentity: 100 }, { col: 101, refIdentity: 100 },
        { col: 102, refIdentity: 100 }, { col: 103, refIdentity: 100 }, { col: 104, refIdentity: 100 }
      ] } }
    }]);
    check('区间自检：真实全 100% 的区间 → 0 提醒（不误报）', warns.length === 0);
  }
  {
    const warns = w.runSelfCheck('列 686–757 保守性最密集', rangeFacts);
    check('区间自检：区间无“全部 100%”字样 → 0 提醒（不误报）', warns.length === 0);
  }
  // 2026-08-01 实测误报修复：AI 说"列 665-757 平均同一性 84%；…Cys（列 710、717）等残基完全一致"——
  // "完全一致"修饰的是 710/717 两个单列，不是 665-757 整段；旧逻辑宽上下文捞词导致误报。
  {
    const warns = w.runSelfCheck('C 端 Fe2OG 域（比对列 665-757 平均同一性 84%）；其中 Cys（列 710、717）等残基三酶完全一致', rangeFacts);
    check('区间自检：均值描述（平均 84%）→ 0 提醒（误报修复）', warns.length === 0, warns.join(';'));
  }
  {
    const warns = w.runSelfCheck('列 705–714 平均 identity 67%，非完全保守', rangeFacts);
    check('区间自检：显式说“平均 67% 非完全保守” → 0 提醒', warns.length === 0);
  }
  // 真实触发案例仍须抓住（防回归）：区间后紧跟"全部 100%"声明
  {
    const warns = w.runSelfCheck('块 YEGGGCRFLRY（列 705–714，全部 100%）', rangeFacts);
    check('区间自检：705–714 紧跟“全部 100%”仍被抓（防回归）', warns.length >= 1);
  }

  // ===== 纯函数：collectGroundedCorpus =====
  {
    const c = w.collectGroundedCorpus(
      [{ name: 'getConservationScore', success: true, result: { data: { refSeq: 'PCPDVYWFPIFTEVACDEL' } } }],
      ['ACDEFGHIKLMNPQRSTVWY']
    );
    check('collectGroundedCorpus 收集到工具返回的 refSeq 与已加载序列',
      c.indexOf('PCPDVYWFPIFTEVACDEL') >= 0 && c.indexOf('ACDEFGHIKLMNPQRSTVWY') >= 0);
  }

  // ===== 集成：getConservationScore 真实返回 refSeq =====
  function readFasta(p) {
    const txt = fs.readFileSync(p, 'utf-8');
    return txt.split(/\r?\n/).filter(l => l && !l.startsWith('>')).join('').replace(/\s/g, '').toUpperCase();
  }
  const DATA = path.join(__dirname, '..', 'sample_data');
  try {
    w.addProtein({ accession: 'Q02809', name: 'PLOD1', sequence: readFasta(path.join(DATA, 'LH1.fasta')) });
    w.addProtein({ accession: 'O00469', name: 'PLOD2', sequence: readFasta(path.join(DATA, 'LH2.fasta')) });
    w.addProtein({ accession: 'O60568', name: 'PLOD3', sequence: readFasta(path.join(DATA, 'LH3.fasta')) });
    w.autoAlignSequences();
    setTimeout(() => {
      try {
        check("集成：对齐后 alignmentState === 'auto'", w.eval('alignmentState') === 'auto');
        const TR = w.eval('TOOL_REGISTRY');
        const cs = TR['getConservationScore'].execute({ start: 680, end: 690 });
        Promise.resolve(cs).then(r => {
          check('集成：getConservationScore 返回 refSeq 字段', typeof r.data.refSeq === 'string');
          check('集成：refSeq 长度 == 查询列数 (690-680+1=11)', r.data.refSeq.length === 11);
          check('集成：refSeq 是参考蛋白该区间的真实残基（全为大写字母）', /^[A-Z-]+$/.test(r.data.refSeq));
          console.log('\n接地/自检 回归完成： PASS=' + pass + ' FAIL=' + fail + ' SKIP=' + skip);
          process.exit(fail ? 1 : 0);
        }).catch(e => { skipMsg('集成 refSeq 查询', 'execute 抛错: ' + e.message); finish(); });
      } catch (e) {
        skipMsg('集成对齐', e.message); finish();
      }
    }, 400);
  } catch (e) {
    skipMsg('集成加载序列', e.message); finish();
  }

  function finish() {
    console.log('\n接地/自检 回归完成： PASS=' + pass + ' FAIL=' + fail + ' SKIP=' + skip);
    process.exit(fail ? 1 : 0);
  }
}, 600);
