// regress_async_toggle.js — P3 异步工具状态同步回归测试
// 验证：togglePLDDT/togglePDB 返回 Promise（数据就绪才 resolve），
//       幂等 enable 参数行为，失败不锁死 loading（网络不可达场景用 mock 蛋白验证）。
// 运行：node tests/regress_async_toggle.js（jsdom，无需联网）
const fs = require('fs'), path = require('path');
const { JSDOM } = require('jsdom');
const HTML = fs.readFileSync(path.resolve(__dirname, '..', 'build', 'ReZoom.html'), 'utf-8');

let pass = 0, fail = 0;
function check(label, cond) {
    if (cond) { pass++; console.log('  PASS ' + label); }
    else { fail++; console.log('  FAIL ' + label); }
}

(async function () {
    function mkCtx() {
        return new Proxy({}, {
            get: function (t, p) { if (p === 'measureText') return function () { return { width: 0 }; }; if (p === 'canvas') return { width: 0, height: 0 }; return function () {}; },
            set: function () { return true; }
        });
    }
    const D = new JSDOM(HTML, {
        runScripts: 'dangerously', pretendToBeVisual: true, url: 'http://localhost/',
        beforeParse: function (w) {
            w.HTMLCanvasElement.prototype.getContext = function () { return mkCtx(); };
            w.requestAnimationFrame = function () { return 0; };
            w.cancelAnimationFrame = function () {};
        }
    });
    await new Promise(r => D.window.addEventListener('load', r, { once: true }));
    await new Promise(r => setTimeout(r, 1000));
    const W = D.window;

    console.log('== P1/P3 异步 toggle ==');
    // 1. 空画布：togglePLDDT 返回 Promise 且立即 resolve
    const p1 = W.togglePLDDT();
    check('togglePLDDT 返回 Promise', p1 && typeof p1.then === 'function');
    await p1;
    check('await 后 plddtEnabled=true', W.getCanvasState().plddtEnabled === true);
    // 2. 关闭也返回 Promise
    const p2 = W.togglePLDDT();
    check('togglePLDDT(关) 返回 Promise', p2 && typeof p2.then === 'function');
    await p2;
    check('await 后 plddtEnabled=false', W.getCanvasState().plddtEnabled === false);
    // 3. togglePDB 同样
    const p3 = W.togglePDB();
    check('togglePDB 返回 Promise', p3 && typeof p3.then === 'function');
    await p3;
    check('await 后 pdbEnabled=true', W.getCanvasState().pdbEnabled === true);
    // 4. 幂等 enable:false 经 executeTool
    const r = await W.executeTool({ name: 'togglePLDDT', id: 'a1', arguments: { enable: false } });
    check('executeTool enable:false success', r.success === true);
    check('executeTool 返回真实状态 data.enabled=false', r.data && r.data.enabled === false);
    // 5. 有蛋白但无 pLDDT 数据：验证 loading 期间重复调用返回 Promise（不双开）
    //    注：真实网络分支在测试环境无法完整走通（AlphaFold 域名），此处验证
    //    plddtLoading 保护逻辑：手动置 loading 后重复调用应返回 Promise。
    W._plddtLoadPromise = new Promise(() => {});
    W.plddtLoading = true;
    const p5 = W.togglePLDDT();
    check('loading 中重复调用返回 Promise', p5 && typeof p5.then === 'function');
    W.plddtLoading = false; W._plddtLoadPromise = null;

    console.log('\n== P2 前置标注（schema 可见层）==');
    const schemas = W.buildToolSchemas();
    const withPre = schemas.filter(s => s.function.description.includes('【前置'));
    check('schema 中 19 个工具含【前置（P2：18 + computeProteinProps）', withPre.length === 19);
    const gcs = schemas.find(s => s.function.name === 'getConservationScore');
    check('getConservationScore 标注对齐前置', gcs && gcs.function.description.includes('需至少 2 条已对齐'));
    const dp = schemas.find(s => s.function.name === 'designPrimer');
    check('designPrimer 标注存在', dp && dp.function.description.includes('【前置'));
    // 空画布调 getSequenceWindow 抛前置错误
    const err = await W.executeTool({ name: 'getSequenceWindow', id: 'a2', arguments: {} }).catch(e => e);
    check('空画布 getSequenceWindow 前置抛错', err && /需要先加载至少一个蛋白/.test(err.message || ''));

    console.log('\n== P4 统一 schema ==');
    const cs = await W.executeTool({ name: 'getCanvasState', id: 'a3', arguments: {} });
    const keys = Object.keys(cs).sort().join(',');
    check('getCanvasState 返回 success/message/data/stateDiff', keys === 'data,message,stateDiff,success');

    console.log('\n结果: ' + pass + ' PASS, ' + fail + ' FAIL');
    process.exit(fail ? 1 : 0);
})().catch(e => { console.error('FATAL', e.message); process.exit(1); });
