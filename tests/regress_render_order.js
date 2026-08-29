// 回归：AI 气泡渲染顺序 + 流式 Markdown（加粗/斜体跨 chunk 不失效）
// 复刻 sendAIMessage 消费端逻辑（来自 index.html），用真实页面里的 renderToolCall/ensureToolLog/renderMarkdown。
// 关键：每个工具调用由 renderToolCall 直接往气泡追加一个独立 .ai-tool-block，
// 配合 text 事件“工具结果后 currentTextP 置空→另起 <p>”，块会按调用位置穿插，
// 不会像旧版 .ai-tool-log 容器那样固定在首次 tool_start 处堆到气泡顶部。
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

  function newBubble() {
    const msgs = d.getElementById('ai-messages');
    const wrap = d.createElement('div');
    wrap.className = 'ai-msg';
    wrap.id = 'ai-reply-' + Math.random().toString(36).slice(2);
    const bubble = d.createElement('div');
    bubble.className = 'ai-msg-bubble';
    bubble.innerHTML = '<p class="ai-streaming"><i class="fas fa-spinner fa-pulse"></i> thinking</p><div class="ai-stop-inline"><button>stop</button></div>';
    wrap.appendChild(bubble);
    msgs.appendChild(wrap);
    return { wrap, bubble, id: wrap.id };
  }

  // 复刻消费端（与 index.html 一致）
  function makeConsumer(bubble, id) {
    let currentTextP = null;
    return {
      text(content) {
        if (!currentTextP || !bubble.contains(currentTextP)) {
          const sp = bubble.querySelector('.ai-streaming'); if (sp) sp.remove();
          const st = bubble.querySelector('.ai-stop-inline'); if (st) st.remove();
          currentTextP = d.createElement('p');
          currentTextP.style.margin = '0';
          currentTextP._raw = '';
          bubble.appendChild(currentTextP);
        }
        currentTextP._raw += content;
        currentTextP.innerHTML = w.renderMarkdown(currentTextP._raw);
      },
      toolStart() { w.ensureToolLog(id); },
      toolResult(ev) { w.renderToolCall(id, ev); currentTextP = null; }
    };
  }

  function childSummary(bubble) {
    return Array.from(bubble.children).map(c => {
      if (c.classList && c.classList.contains('ai-tool-block')) {
        const nameSpan = c.querySelector('div > span:nth-child(2)');
        const full = nameSpan ? nameSpan.textContent : '?';
        const nameOnly = full.split('(')[0]; // 工具名（去掉 "(args)" 尾巴）
        return 'T(' + nameOnly + ')';
      }
      return 'P';
    });
  }

  // ===== 场景 1：文本先于工具（用户这次回答的结构）=====
  // 期望：工具块穿插在文字之间，且不在最顶部。
  {
    const { bubble, id } = newBubble();
    const c = makeConsumer(bubble, id);
    c.text('当前画布上的三条序列尚未对齐。我先执行全局比对，再查询保守性。\n');
    c.toolStart();
    c.toolResult({ name: 'autoAlign', success: true, args: {}, result: { success: true, message: '已自动对齐' } });
    c.text('两者保守性完全相同——都是100% 完全保守。\n');
    c.toolStart();
    c.toolResult({ name: 'getResidueContext', success: true, args: { target: 'O00469', pos: 666 }, result: { success: true, message: '已查询', data: { alignedColumn: 680 } } });
    c.text('## 结论\n**H666** 与 **D668** 均为 100% 保守。\n');
    const order = childSummary(bubble);
    console.log('\n[场景1] 子节点顺序:', order.join(' '));
    check('场景1：工具块不在最顶部（首节点是文本段）', order[0] === 'P');
    check('场景1：两个工具块穿插在文本之间（P T(autoAlign) P T(getResidueContext) P）', order.join(' ').indexOf('P T(autoAlign) P T(getResidueContext) P') >= 0);
    check('场景1：共 3 段文本 + 2 个工具块', order.filter(x => x === 'P').length === 3 && order.filter(x => x.startsWith('T(')).length === 2);
  }

  // ===== 场景 1b：工具先于正文（模型“先想后答”）=====
  // 期望：先调的工具有序堆在顶部（它们确实先发生），正文在下方，而非正文被压到顶部、工具堆底。
  {
    const { bubble, id } = newBubble();
    const c = makeConsumer(bubble, id);
    c.toolStart();
    c.toolResult({ name: 'autoAlign', success: true, args: {}, result: { success: true, message: '已自动对齐' } });
    c.toolStart();
    c.toolResult({ name: 'getConservationScore', success: true, args: { start: 680, end: 682 }, result: { success: true, message: '两列均 100%' } });
    c.text('已对齐并查完保守性：H666 与 D668 均 100% 保守。\n');
    const order = childSummary(bubble);
    console.log('[场景1b] 子节点顺序:', order.join(' '));
    check('场景1b：工具先于正文时，两个块按发生顺序居顶、正文在最后', order.join(' ').indexOf('T(autoAlign) T(getConservationScore) P') >= 0);
    check('场景1b：工具块之间没有多余文本段', order.filter(x => x === 'P').length === 1);
  }

  // ===== 场景 2：加粗被拆到两个流式 chunk（真实 API 必然发生）=====
  {
    const { bubble } = newBubble();
    const c = makeConsumer(bubble, 'ai-reply-x');
    // 模拟流式：先来 "**保守"，再来 "性** 很重要"
    c.text('**保守');
    c.text('性** 很重要');
    const strongs = bubble.querySelectorAll('strong');
    console.log('[场景2] <strong> 数量:', strongs.length, '内容:', strongs.length ? JSON.stringify(strongs[0].textContent) : '');
    check('场景2：跨 chunk 的 **粗体** 最终正确加粗', strongs.length === 1 && strongs[0].textContent === '保守性');
    check('场景2：可见文本无残留 ** 字面量', !bubble.textContent.includes('**'));
  }

  // ===== 场景 3：斜体跨 chunk =====
  {
    const { bubble } = newBubble();
    const c = makeConsumer(bubble, 'ai-reply-y');
    c.text('*斜');
    c.text('体* 文本');
    const ems = bubble.querySelectorAll('em');
    check('场景3：跨 chunk 的 *斜体* 正确渲染', ems.length === 1 && ems[0].textContent === '斜体');
  }

  // ===== 场景 4：溢出防护（Bug 1 真因回防）=====
  // 气泡是 .ai-msg 的 flex item，默认 min-width:auto 不可收缩；工具块里的长函数签名（无空格）
  // 会把气泡撑破 content box → padding-right 失效 → 气泡贴到滚动条并被 overflow-x:hidden 裁掉。
  // jsdom 不做布局，只能断言“防溢出声明必须存在”，防止将来被误删。
  {
    const css = Array.from(d.querySelectorAll('style')).map(s => s.textContent).join('\n');
    const bubbleRule = (css.match(/\.ai-msg-bubble\{[^}]*\}/) || [''])[0];
    const msgRule = (css.match(/\.ai-msg\{[^}]*\}/) || [''])[0];
    const listRule = (css.match(/#ai-messages\{[^}]*\}/) || [''])[0];
    check('场景4：.ai-msg-bubble 有 min-width:0（可收缩，不撑破容器）', /min-width:\s*0/.test(bubbleRule));
    check('场景4：.ai-msg-bubble 有 overflow-wrap:anywhere（长无空格串可断行）', /overflow-wrap:\s*anywhere/.test(bubbleRule));
    check('场景4：.ai-msg 保留右侧留白 padding-right', /padding-right:\s*\d+px/.test(msgRule));
    check('场景4：#ai-messages 有 scrollbar-gutter:stable（滚动条独立占槽）', /scrollbar-gutter:\s*stable/.test(listRule));

    // 工具块自身也不得溢出
    const { bubble, id } = newBubble();
    const c = makeConsumer(bubble, id);
    c.toolResult({ name: 'getResidueContext', success: true, args: { proteinId: 'sp|O00469|PLOD2_HUMAN_very_long_identifier', position: 666 }, result: { success: true, message: 'ok' } });
    const blk = bubble.querySelector('.ai-tool-block');
    const nameSpan = blk && blk.querySelector('div > span:nth-child(2)');
    check('场景4：.ai-tool-block 限宽 max-width:100%', !!blk && /max-width:\s*100%/.test(blk.getAttribute('style') || ''));
    check('场景4：工具名/参数 span 可收缩且可断行', !!nameSpan &&
      /min-width:\s*0/.test(nameSpan.getAttribute('style') || '') &&
      /overflow-wrap:\s*anywhere/.test(nameSpan.getAttribute('style') || ''));
  }

  console.log('\n渲染顺序/Markdown 回归完成： PASS=' + pass + ' FAIL=' + fail);
  process.exit(fail ? 1 : 0);
}, 600);
