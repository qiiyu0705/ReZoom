// 回归：Phase 3 — G2 撤销入口 / G3 轮次设置化 / i18n 完整性
// 覆盖点：
//   1. getAgentMaxRounds() 的白名单校验与坏值回落（这是"设置化"最容易被玩坏的地方）
//   2. AI 面板撤销按钮存在、默认禁用、随撤销栈深度自动启停，且撤销确实作用于全局 undo 栈
//   3. undo 刻意"不"暴露为 Agent 工具（防止 LLM 自行回滚用户操作）—— 这是设计约束，需要锁住
//   4. 新增 i18n 键 zh/en 双语齐全
const fs = require('fs');
const { JSDOM } = require('jsdom');

const html = fs.readFileSync('build/ReZoom.html', 'utf-8');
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

let pass = 0, fail = 0;
function check(name, cond) {
  if (cond) { console.log('  PASS ' + name); pass++; }
  else { console.log('  FAIL ' + name); fail++; }
}

setTimeout(() => {
  const w = dom.window;
  const d = w.document;

  // ================= G3：轮次设置化 =================
  console.log('\n[G3] Agent 轮次上限设置化');

  check('getAgentMaxRounds 已定义', typeof w.eval('typeof getAgentMaxRounds') === 'string' && w.eval('typeof getAgentMaxRounds') === 'function');
  check('默认值常量 = 10', w.eval('AGENT_MAX_ROUNDS_DEFAULT') === 10);
  check('候选档位 = [5,10,15]', JSON.stringify(w.eval('AGENT_MAX_ROUNDS_OPTIONS')) === '[5,10,15]');

  // 未设置 → 默认 10
  w.localStorage.removeItem('proteinviz-agent-max-rounds');
  check('未设置时回落 10', w.eval('getAgentMaxRounds()') === 10);

  // 三档均可生效
  for (const n of [5, 10, 15]) {
    w.localStorage.setItem('proteinviz-agent-max-rounds', String(n));
    check('设为 ' + n + ' 时生效', w.eval('getAgentMaxRounds()') === n);
  }

  // 坏值一律回落（这才是设置化真正的风险面）
  const badValues = ['0', '-3', '999', 'abc', '', '10.5abc', 'null'];
  let allFellBack = true;
  for (const bad of badValues) {
    w.localStorage.setItem('proteinviz-agent-max-rounds', bad);
    if (w.eval('getAgentMaxRounds()') !== 10) { allFellBack = false; console.log('    坏值未回落: ' + JSON.stringify(bad)); }
  }
  check('全部坏值回落默认 10 (' + badValues.length + ' 例)', allFellBack);

  // 旧常量必须已移除，防止有人改了设置但循环仍读死值
  check('旧死值常量 AGENT_MAX_ROUNDS 已移除', w.eval('typeof AGENT_MAX_ROUNDS') === 'undefined');

  // 循环体确实读的是函数而非死值
  const src = html;
  check('agentLoop 用 getAgentMaxRounds() 取上限', /const maxRounds = getAgentMaxRounds\(\);/.test(src));
  check('循环条件用 maxRounds', /for \(let round = 0; round < maxRounds; round\+\+\)/.test(src));

  // 设置 UI
  w.localStorage.setItem('proteinviz-agent-max-rounds', '15');
  w.eval('openAIKeyModal()');
  const sel = d.getElementById('apikey-max-rounds');
  check('设置弹窗含轮次下拉框', !!sel);
  check('下拉框 3 个选项', !!sel && sel.options.length === 3);
  check('下拉框回显当前值 15', !!sel && sel.value === '15');

  // 改选并保存 → 落盘
  if (sel) {
    sel.value = '5';
    w.eval('saveAIKey()');
    check('保存后 localStorage 更新为 5', w.localStorage.getItem('proteinviz-agent-max-rounds') === '5');
    check('保存后 getAgentMaxRounds() = 5', w.eval('getAgentMaxRounds()') === 5);
  } else { check('保存后 localStorage 更新为 5', false); check('保存后 getAgentMaxRounds() = 5', false); }

  // ================= G2：AI 面板撤销入口 =================
  console.log('\n[G2] AI 面板撤销入口');

  const undoBtn = d.getElementById('ai-undo-btn');
  check('AI 面板存在撤销按钮', !!undoBtn);
  check('按钮调用 undoLastAIAction()', !!undoBtn && undoBtn.getAttribute('onclick') === 'undoLastAIAction()');
  check('undoLastAIAction 已定义', w.eval('typeof undoLastAIAction') === 'function');
  check('按钮带可撤销提示 (data-i18n-title)', !!undoBtn && undoBtn.getAttribute('data-i18n-title') === 'ai.undoTip');

  // 初始栈空 → 禁用
  w.eval('undoStack.length = 0; updateUndoDisplay();');
  check('栈空时按钮禁用', !!undoBtn && undoBtn.disabled === true);
  check('栈空时不显示计数', !!d.getElementById('ai-undo-count') && d.getElementById('ai-undo-count').textContent === '');

  // 压栈 → 自动启用并显示深度（原先 pushUndoState 不刷新指示器，这里同时锁住那个修复）
  w.eval('pushUndoState();');
  check('压栈后按钮自动启用', !!undoBtn && undoBtn.disabled === false);
  check('压栈后显示深度 1', d.getElementById('ai-undo-count').textContent === '1');
  w.eval('pushUndoState();');
  check('再压一次显示深度 2', d.getElementById('ai-undo-count').textContent === '2');

  // 点击撤销 → 消耗全局撤销栈（证明与主撤销共享同一栈，不是另开一套）
  const before = w.eval('undoStack.length');
  w.eval('undoLastAIAction()');
  const after = w.eval('undoStack.length');
  check('撤销消耗全局 undo 栈 (' + before + '→' + after + ')', after === before - 1);
  check('撤销后深度显示同步', d.getElementById('ai-undo-count').textContent === String(after));

  // 设计约束：undo 不得成为 Agent 可调工具
  const reg = w.eval('Object.keys(TOOL_REGISTRY)');
  const undoLike = reg.filter(n => /^(undo|redo)$/i.test(n) || /undo/i.test(n));
  check('undo/redo 未暴露为 Agent 工具（防 LLM 自行回滚）', undoLike.length === 0);

  // ================= i18n =================
  console.log('\n[i18n] 新增键双语完整');
  const keys = ['ai.undo', 'ai.undoTip', 'modal.maxRoundsLabel', 'modal.maxRoundsDefault', 'modal.maxRoundsHint'];
  for (const k of keys) {
    const entry = w.eval('I18N_DICT[' + JSON.stringify(k) + ']');
    check(k + ' zh/en 齐全', !!entry && !!entry.zh && !!entry.en);
  }

  console.log('\nPhase 3 回归完成： PASS=' + pass + ' FAIL=' + fail);
  process.exit(fail ? 1 : 0);
}, 800);
