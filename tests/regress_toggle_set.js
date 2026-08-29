// regress_toggle_set.js — 回归：toggle 工具 set 语义（幂等）与 UI toggle 兼容性
// 验证：① enable:true x2 恒 true；② enable:false x2 恒 false；③ 无参仍 toggle；④ schema 含新参数
// 运行：node tests/regress_toggle_set.js
const fs = require('fs'), path = require('path'), { JSDOM } = require('jsdom');
const HTML = fs.readFileSync(path.resolve(__dirname, '..', 'build', 'ReZoom.html'), 'utf-8');
let passed = 0, failed = 0;
function check(name, cond) {
    if (cond) { passed++; console.log('  PASS ' + name); }
    else { failed++; console.log('  FAIL ' + name); }
}
(async function () {
    function mkCtx() {
        return new Proxy({}, {
            get: function (t, p) {
                if (p === 'measureText') return function () { return { width: 0 }; };
                if (p === 'canvas') return { width: 0, height: 0 };
                return function () {};
            },
            set: function () { return true; }
        });
    }
    const D = new JSDOM(HTML, { runScripts: 'dangerously', pretendToBeVisual: true, url: 'http://localhost/',
        beforeParse: w => { w.HTMLCanvasElement.prototype.getContext = () => mkCtx(); w.requestAnimationFrame = () => 0; w.cancelAnimationFrame = () => {}; } });
    await new Promise(r => D.window.addEventListener('load', r, { once: true }));
    await new Promise(r => setTimeout(r, 800));
    const W = D.window;
    const st = () => W.getCanvasState();

    console.log('=== toggle set 语义回归 ===');
    // ① enable:true 幂等
    await W.executeTool({ name: 'toggleAAColoring', id: 't1', arguments: { enable: true } });
    const s1 = st().aaColoringEnabled;
    await W.executeTool({ name: 'toggleAAColoring', id: 't2', arguments: { enable: true } });
    const s2 = st().aaColoringEnabled;
    check('enable:true 幂等（恒开）', s1 === true && s2 === true);
    // ② enable:false 幂等
    await W.executeTool({ name: 'toggleAAColoring', id: 't3', arguments: { enable: false } });
    await W.executeTool({ name: 'toggleAAColoring', id: 't4', arguments: { enable: false } });
    check('enable:false 幂等（恒关）', st().aaColoringEnabled === false);
    // ③ 无参保持 toggle
    await W.executeTool({ name: 'toggleAAColoring', id: 't5', arguments: {} });
    const s3 = st().aaColoringEnabled;
    await W.executeTool({ name: 'toggleAAColoring', id: 't6', arguments: {} });
    const s4 = st().aaColoringEnabled;
    check('无参仍是 toggle（UI 兼容）', s3 !== s4);
    // ④ 关→enable:true→开
    await W.executeTool({ name: 'toggleAAColoring', id: 't7', arguments: { enable: false } });
    const r8 = await W.executeTool({ name: 'toggleAAColoring', id: 't8', arguments: { enable: true } });
    check('关→enable:true→开', st().aaColoringEnabled === true && r8.data && r8.data.enabled === true);
    // ⑤ schema 含新参数
    const schemas = W.buildToolSchemas();
    const has = (n, p) => { const s = schemas.find(x => x.function.name === n); return !!(s && s.function.parameters && s.function.parameters.properties && s.function.parameters.properties[p]); };
    check('schema: toggleAAColoring.enable', has('toggleAAColoring', 'enable'));
    check('schema: togglePLDDT.enable', has('togglePLDDT', 'enable'));
    check('schema: togglePDB.enable', has('togglePDB', 'enable'));
    check('schema: toggleConservationColoring.enable', has('toggleConservationColoring', 'enable'));
    check('schema: toggleTheme.theme', has('toggleTheme', 'theme'));
    check('schema: toggleLanguage.lang', has('toggleLanguage', 'lang'));
    check('schema: toggleConservationMode.mode', has('toggleConservationMode', 'mode'));

    console.log('\n=== 结果: ' + passed + ' PASS, ' + failed + ' FAIL ===');
    process.exit(failed ? 1 : 0);
})().catch(e => { console.error('FATAL', e.message); process.exit(1); });
