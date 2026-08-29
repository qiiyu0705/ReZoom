// 回归：G1 — 计划模式（auto 默认）+ 思考模式（默认开启 + 自动降级）
// 覆盖点：
//   1. getPlanMode() 读取：默认 auto、'off' 生效、旧值 confirm 回落 auto
//   2. buildSystemPrompt(planMode) 条件注入「PLAN MODE」段
//   3. agentLoop 计划模式端到端（stub fetch）：
//      - auto：首轮纯计划 → plan 事件（不等待确认）→ 自动续跑并正常结束
//      - 首轮违规调工具（FC）→ 不执行工具、提示重来、仍停留在计划阶段
//      - off 模式 → 无 plan 事件，直接流式文本
//   4. 思考模式（默认开启）：
//      - 请求体带 thinking + reasoning_effort（DeepSeek V4 兼容格式）
//      - 端点不支持 thinking（400 + unknown field）→ 自动去掉参数降级重试并成功
//      - FC 工具调用轮次：assistant 消息回传 reasoning_content
//   5. UI：设置弹窗 plan-mode 两档 + thinking 开关；保存写 localStorage
//   6. 源码锚点：case 'plan' 渲染、auto 提示、agentLoop 传参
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
    w.TextDecoder = globalThis.TextDecoder;
    w.TextEncoder = globalThis.TextEncoder;
    w.ReadableStream = globalThis.ReadableStream;
  }
});

let pass = 0, fail = 0;
function check(name, cond, detail) {
  if (cond) { console.log('  PASS ' + name); pass++; }
  else { console.log('  FAIL ' + name + (detail ? '  [' + detail + ']' : '')); fail++; }
}

// 构造 SSE 流式响应
function sseResponse(chunks) {
  let bodyStr = '';
  for (const c of chunks) {
    if (c === '[DONE]') { bodyStr += 'data: [DONE]\n\n'; continue; }
    bodyStr += 'data: ' + JSON.stringify({ choices: [{ delta: c, finish_reason: c.finish_reason || null }] }) + '\n\n';
  }
  const stream = new ReadableStream({
    start(controller) {
      controller.enqueue(new TextEncoder().encode(bodyStr));
      controller.close();
    }
  });
  return { ok: true, status: 200, statusText: 'OK', body: stream, async text() { return bodyStr; } };
}

setTimeout(async () => {
  const w = dom.window;
  const d = w.document;

  // ================= G1-1：模式读取 =================
  console.log('\n[G1] 计划模式 getPlanMode()（默认 auto）');
  check('getPlanMode 已定义', w.eval('typeof getPlanMode') === 'function');
  w.localStorage.removeItem('proteinviz-agent-planmode');
  check('未设置 → 默认 auto', w.eval('getPlanMode()') === 'auto');
  w.localStorage.setItem('proteinviz-agent-planmode', 'off');
  check("设为 'off' → off", w.eval('getPlanMode()') === 'off');
  w.localStorage.setItem('proteinviz-agent-planmode', 'auto');
  check("设为 'auto' → auto", w.eval('getPlanMode()') === 'auto');
  w.localStorage.setItem('proteinviz-agent-planmode', 'confirm');
  check("旧值 'confirm' → 回落 auto", w.eval('getPlanMode()') === 'auto');
  w.localStorage.setItem('proteinviz-agent-planmode', 'yes');
  check("坏值 'yes' → 回落 auto", w.eval('getPlanMode()') === 'auto');
  w.localStorage.setItem('proteinviz-agent-planmode', '1');
  check("旧值 '1' → 回落 auto", w.eval('getPlanMode()') === 'auto');

  // ================= G1-2：思考模式读取 =================
  console.log('\n[G1] 思考模式 getThinkingMode()（默认开启）');
  check('getThinkingMode 已定义', w.eval('typeof getThinkingMode') === 'function');
  w.localStorage.removeItem('proteinviz-agent-thinking');
  check('未设置 → 默认开启', w.eval('getThinkingMode()') === true);
  w.localStorage.setItem('proteinviz-agent-thinking', 'off');
  check("设为 'off' → 关闭", w.eval('getThinkingMode()') === false);
  w.localStorage.setItem('proteinviz-agent-thinking', 'on');
  check("设为 'on' → 开启", w.eval('getThinkingMode()') === true);

  // ================= G1-3：prompt 条件段 =================
  console.log('\n[G1] buildSystemPrompt(planMode) 条件注入');
  const pOn = w.eval('buildSystemPrompt(true)');
  const pOff = w.eval('buildSystemPrompt(false)');
  const pDefault = w.eval('buildSystemPrompt()');
  check('planMode=true → 含 PLAN MODE 指令段', typeof pOn === 'string' && pOn.indexOf('PLAN MODE') >= 0 && pOn.indexOf('Do NOT call any tool in this first response') >= 0);
  check('planMode=false → 不含 PLAN MODE', typeof pOff === 'string' && pOff.indexOf('PLAN MODE') < 0);
  check('缺省参数 → 不含 PLAN MODE', typeof pDefault === 'string' && pDefault.indexOf('PLAN MODE') < 0);

  // ================= G1-4：agentLoop 计划模式端到端 =================
  console.log('\n[G1] agentLoop 计划模式端到端（stub fetch）');

  // 场景 A：auto —— 首轮纯计划 → 不等待确认自动续跑 → done
  {
    const queue = [
      sseResponse([
        { content: '1. 加载 O00469\n2. autoAlign\n3. getConservationScore', finish_reason: 'stop' }
      ]),
      sseResponse([
        { content: '开始执行。', finish_reason: 'stop' }
      ])
    ];
    w.window.fetch = async () => queue.shift() || sseResponse([{ content: '', finish_reason: 'stop' }]);
    const p = w.window.eval(`(async () => {
      const evs = [];
      const gen = agentLoop('分析三个 PLOD', 'k', 'http://x', 'm', [], null, { planMode: 'auto' });
      for await (const ev of gen) evs.push(ev); // 不调用任何确认函数
      return evs.map(e => ({ type: e.type, content: e.content || '', mode: e.mode, success: e.success }));
    })()`);
    const evs = await p;
    const types = evs.map(e => e.type);
    check('场景A：首轮产生 plan 事件', types[0] === 'plan');
    check('场景A：plan 内容为编号计划', types[0] === 'plan' && /1\. 加载/.test(evs[0].content));
    check('场景A：plan 阶段无 tool_start（未执行工具）', types.indexOf('tool_start') < 0);
    check('场景A：不确认也自动续跑并正常 done', types.indexOf('text') >= 0 && types.indexOf('done') === types.length - 1);
    check('场景A：无 error', types.indexOf('error') < 0);
  }

  // 场景 B：首轮违规调工具（FC）→ 不执行、提示重来、仍在计划阶段
  {
    const queue = [
      sseResponse([
        { tool_calls: [{ index: 0, id: 't1', function: { name: 'autoAlign', arguments: '{}' } }], finish_reason: 'tool_calls' }
      ]),
      sseResponse([
        { content: '1. 对齐\n2. 分析', finish_reason: 'stop' }
      ]),
      sseResponse([
        { content: '完成。', finish_reason: 'stop' }
      ])
    ];
    w.window.fetch = async () => queue.shift() || sseResponse([{ content: '', finish_reason: 'stop' }]);
    const p = w.window.eval(`(async () => {
      const evs = [];
      const gen = agentLoop('分析', 'k', 'http://x', 'm', [], null, { planMode: 'auto' });
      for await (const ev of gen) evs.push(ev);
      return evs.map(e => ({ type: e.type, content: e.content || '', success: e.success }));
    })()`);
    const evs = await p;
    const types = evs.map(e => e.type);
    check('场景B：违规轮工具被拦截（无 tool_start）', types.indexOf('tool_start') < 0);
    check('场景B：之后产出 plan 事件', types.indexOf('plan') >= 0);
    check('场景B：自动续跑并正常完成', types.indexOf('done') === types.length - 1 && types.indexOf('error') < 0);
  }

  // 场景 B2（Bug2 修复）：英文提问 → auto 模式注入的续跑消息必须是英文（防模型被带偏成中文回答）
  {
    const queue = [
      sseResponse([{ content: '1. Load O00469\n2. autoAlign', finish_reason: 'stop' }]),
      sseResponse([{ content: 'Done.', finish_reason: 'stop' }])
    ];
    const reqBodies = [];
    w.window.fetch = async (url, opt) => { reqBodies.push(JSON.parse(opt.body)); return queue.shift() || sseResponse([{ content: '', finish_reason: 'stop' }]); };
    const p = w.window.eval(`(async () => {
      const evs = [];
      const gen = agentLoop('Load the three human PLOD enzymes', 'k', 'http://x', 'm', [], null, { planMode: 'auto' });
      for await (const ev of gen) evs.push(ev);
      return evs.map(e => e.type);
    })()`);
    await p;
    const second = reqBodies[1];
    const lastUser = second && second.messages.filter(m => m.role === 'user').pop();
    check('Bug2：英文提问 → 续跑 user 消息为英文', !!lastUser && lastUser.content.indexOf('Please proceed') >= 0, lastUser && lastUser.content);
    check('Bug2：英文提问 → 续跑消息不含中文', !!lastUser && !/[\u4e00-\u9fff]/.test(lastUser.content));
  }

  // 场景 C：off 模式 → 无 plan 事件，直接文本
  {
    const queue = [
      sseResponse([
        { content: '直接回答。', finish_reason: 'stop' }
      ])
    ];
    w.window.fetch = async () => queue.shift() || sseResponse([{ content: '', finish_reason: 'stop' }]);
    const p = w.window.eval(`(async () => {
      const evs = [];
      const gen = agentLoop('你好', 'k', 'http://x', 'm', [], null, { planMode: 'off' });
      for await (const ev of gen) evs.push(ev);
      return evs.map(e => ({ type: e.type, content: e.content || '' }));
    })()`);
    const evs = await p;
    const types = evs.map(e => e.type);
    check('场景C：无 plan 事件', types.indexOf('plan') < 0);
    check('场景C：直接 text + done', types[0] === 'text' && types[types.length - 1] === 'done');
  }

  // ================= G1-5：思考模式端到端 =================
  console.log('\n[G1] 思考模式：请求参数 + 自动降级 + reasoning_content 回传');

  // 场景 D：请求体带 thinking + reasoning_effort
  {
    const queue = [
      sseResponse([{ content: '深度思考后的回答。', finish_reason: 'stop' }])
    ];
    const reqBodies = [];
    w.window.fetch = async (url, opt) => { reqBodies.push(JSON.parse(opt.body)); return queue.shift() || sseResponse([{ content: '', finish_reason: 'stop' }]); };
    const p = w.window.eval(`(async () => {
      const evs = [];
      const gen = agentLoop('分析', 'k', 'http://x', 'm', [], null, { planMode: 'off' });
      for await (const ev of gen) evs.push(ev);
      return evs.map(e => e.type);
    })()`);
    await p;
    check('场景D：请求体带 thinking:{type:enabled}', reqBodies[0] && reqBodies[0].thinking && reqBodies[0].thinking.type === 'enabled');
    check('场景D：请求体带 reasoning_effort=high', reqBodies[0] && reqBodies[0].reasoning_effort === 'high');
  }

  // 场景 E：端点不支持 thinking（400 unknown field）→ 自动降级重试并成功
  {
    let calls = 0;
    const reqBodies = [];
    w.window.fetch = async (url, opt) => {
      calls++;
      reqBodies.push(JSON.parse(opt.body));
      if (calls === 1) {
        return { ok: false, status: 400, text: async () => '{"error":{"message":"unknown field: thinking, not a valid parameter"}}' };
      }
      return sseResponse([{ content: '降级成功。', finish_reason: 'stop' }]);
    };
    const p = w.window.eval(`(async () => {
      const evs = [];
      const gen = agentLoop('分析', 'k', 'http://x', 'm', [], null, { planMode: 'off' });
      for await (const ev of gen) evs.push(ev);
      return evs.map(e => ({ type: e.type, content: e.content || '' }));
    })()`);
    const evs = await p;
    const types = evs.map(e => e.type);
    check('场景E：第一次请求带 thinking（被拒）', calls === 2 && reqBodies[0] && reqBodies[0].thinking);
    check('场景E：降级重试的请求不带 thinking', reqBodies[1] && !reqBodies[1].thinking && !reqBodies[1].reasoning_effort);
    check('场景E：降级后正常完成（text+done）', types[0] === 'text' && types[types.length - 1] === 'done' && types.indexOf('error') < 0);
  }

  // 场景 F：FC 工具调用轮次回传 reasoning_content（DeepSeek 必须）
  {
    const queue = [
      sseResponse([
        { reasoning_content: '我需要先加载数据…', tool_calls: [{ index: 0, id: 't1', function: { name: 'getCanvasState', arguments: '{}' } }], finish_reason: 'tool_calls' }
      ]),
      sseResponse([{ content: '完成。', finish_reason: 'stop' }])
    ];
    const reqBodies = [];
    w.window.fetch = async (url, opt) => { reqBodies.push(JSON.parse(opt.body)); return queue.shift() || sseResponse([{ content: '', finish_reason: 'stop' }]); };
    const p = w.window.eval(`(async () => {
      const evs = [];
      const gen = agentLoop('分析', 'k', 'http://x', 'm', [], null, { planMode: 'off' });
      for await (const ev of gen) evs.push(ev);
      return evs.map(e => ({ type: e.type, content: e.content || '', success: e.success }));
    })()`);
    const evs = await p;
    const types = evs.map(e => e.type);
    check('场景F：FC 工具调用正常执行', types.indexOf('tool_start') >= 0 && types.indexOf('done') === types.length - 1, 'evs=' + types.join(','));
    check('场景F：思考过程以 reasoning 事件流式输出', types.indexOf('reasoning') >= 0);
    // 第二轮请求的 messages 里，assistant（含 tool_calls）带 reasoning_content
    const second = reqBodies[1];
    const asstMsg = second && second.messages.find(m => m.role === 'assistant' && m.tool_calls);
    check('场景F：工具调用轮次回传 reasoning_content', !!asstMsg && typeof asstMsg.reasoning_content === 'string' && asstMsg.reasoning_content.length > 0, asstMsg && JSON.stringify(asstMsg).slice(0, 120));
  }

  // ================= G1-6：UI 设置 =================
  console.log('\n[G1] 设置弹窗：plan-mode 两档 + thinking 开关');
  w.localStorage.removeItem('proteinviz-agent-planmode');
  w.localStorage.removeItem('proteinviz-agent-thinking');
  w.eval('openAIKeyModal()');
  const sel = d.getElementById('apikey-plan-mode');
  check('设置弹窗含 plan-mode 下拉', !!sel);
  check('下拉 2 个选项（auto/off）', !!sel && sel.options.length === 2);
  check('默认选中 auto', !!sel && sel.value === 'auto');
  const thk = d.getElementById('apikey-thinking');
  check('设置弹窗含 thinking 开关', !!thk);
  check('thinking 默认勾选', !!thk && thk.checked === true);
  // 选 off + 关 thinking 并保存
  if (sel) { sel.value = 'off'; w.eval('saveAIKey()'); }
  check('选 off 保存后 localStorage = "off"', w.localStorage.getItem('proteinviz-agent-planmode') === 'off');
  if (thk) { thk.checked = false; w.eval('saveAIKey()'); }
  check('关 thinking 保存后 localStorage = "off"', w.localStorage.getItem('proteinviz-agent-thinking') === 'off');
  check('保存后 getThinkingMode() = false', w.eval('getThinkingMode()') === false);
  // 重开回显
  w.eval('openAIKeyModal()');
  const sel2 = d.getElementById('apikey-plan-mode');
  const thk2 = d.getElementById('apikey-thinking');
  check('重开弹窗回显 plan-mode=off', !!sel2 && sel2.value === 'off');
  check('重开弹窗回显 thinking=未勾选', !!thk2 && thk2.checked === false);

  // ================= G1-7：源码锚点 =================
  console.log('\n[G1] UI 事件接线源码锚点');
  check("index.html 含 case 'plan' 渲染", /case 'plan'/.test(html));
  check('auto 模式自动执行提示存在', html.indexOf('ai.planAutoNote') >= 0);
  check('confirm 按钮接线已移除（三档→两档）', html.indexOf('confirmPlanExecution()') < 0);
  check('agentLoop 调用传 planMode 选项', html.indexOf("{ planMode: getPlanMode() }") >= 0);
  check('plan 阶段抑制流式文本（防重复渲染）', /if \(!planStage\) yield/.test(html));
  check('请求体构建含 thinking 分支', html.indexOf('body.thinking = { type: \'enabled\' }') >= 0);
  check('reasoning_content 流式收集', html.indexOf('delta.reasoning_content') >= 0);
  check('FC 轮次回传 reasoning_content', /reasoning_content: thinkingOn && reasoningContent/.test(html));
  check("index.html 含 case 'reasoning' 渲染思考块", /case 'reasoning'/.test(html));
  check('思考块用可折叠 details（ai-reasoning-block）', html.indexOf('ai-reasoning-block') >= 0 && html.indexOf('<details') >= 0);
  check('思考块默认展开（open=true）', html.indexOf('rb.open = true') >= 0);
  check('Bug1：auto 提示 spinner 回答结束时移除', html.indexOf('planAutoNote.remove()') >= 0);

  // ================= Bug 2：英文提问不因工具中文结果被带偏 =================
  console.log('\n[Bug2] Language 指令前置 + 工具语言不影响回答语言');
  const sp = w.eval('buildSystemPrompt(false)');
  check('Language 段在 prompt 最前（角色说明之前）', typeof sp === 'string' && sp.indexOf('## Language (CRITICAL') >= 0 && sp.indexOf('## Language (CRITICAL') < sp.indexOf('You are a chemical biology assistant'));
  check('Language 段含"工具语言不影响回答"', typeof sp === 'string' && sp.indexOf('their language does NOT determine your reply language') >= 0);
  check('Language 段含"系统注入消息语言忽略，以用户原始问题为准"', typeof sp === 'string' && sp.indexOf('system-injected') >= 0 && sp.indexOf('first user message') >= 0);
  check('旧末尾 Language 段已删除（无重复）', (sp.match(/## Language/g) || []).length === 1);

  // ================= Bug 3：流式输出中切换语言不清空回答 =================
  console.log('\n[Bug3] 语言切换守卫：AI 输出中跳过 renderAIMessages');
  check('toggleLanguage 中 renderAIMessages 有 streaming 守卫', /if \(!\(typeof currentAIController !== 'undefined' && currentAIController\)\)/.test(html));
  check('守卫位于 renderAIMessages() 调用之前', html.indexOf("typeof currentAIController !== 'undefined' && currentAIController") < html.indexOf('renderAIMessages()'));

  console.log('\nG1 计划+思考模式回归完成： PASS=' + pass + ' FAIL=' + fail);
  process.exit(fail ? 1 : 0);
}, 800);
