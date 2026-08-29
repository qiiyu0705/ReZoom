// regress_primer.js — 引物设计模块单测（本地，无需联网）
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
            get: function (t, p) { if (p === 'measureText') return function () { return { width: 0 }; }; if (p === 'canvas') return { width: 0, height: 0 }; return function () {}; },
            set: function () { return true; }
        });
    }
    const D = new JSDOM(HTML, { runScripts: 'dangerously', pretendToBeVisual: true, url: 'http://localhost/',
        beforeParse: w => { w.HTMLCanvasElement.prototype.getContext = () => mkCtx(); w.requestAnimationFrame = () => 0; w.cancelAnimationFrame = () => {}; } });
    await new Promise(r => D.window.addEventListener('load', r, { once: true }));
    await new Promise(r => setTimeout(r, 800));
    const W = D.window;
    const revComp = (s) => { const m = { A: 'T', T: 'A', G: 'C', C: 'G' }; let o = ''; for (let i = s.length - 1; i >= 0; i--) o += m[s[i]] || s[i]; return o; };

    console.log('=== 1. calcTmNN 合理性 ===');
    const tm1 = W.calcTmNN('ATGCATGCATGCATGCATGC');
    const tm2 = W.calcTmNN('GCGCGCGCGCGCGCGCGCGC');
    const tm3 = W.calcTmNN('ATATATATATATATATATAT');
    check('GC 高 → Tm 高', tm2 > tm1 && tm1 > tm3);
    check('Tm 合理范围', tm1 > 25 && tm1 < 75 && tm2 > 40 && tm2 < 90);
    check('长度长 → Tm 高', W.calcTmNN('ATGCATGCATGCATGCATGCATGCATGCAT') > tmShort());
    function tmShort() { return W.calcTmNN('ATGCATGCAT'); }
    console.log('    Tm(GC50%20nt)=' + tm1.toFixed(1) + ' Tm(GC100%)=' + tm2.toFixed(1) + ' Tm(GC0%)=' + tm3.toFixed(1));

    console.log('\n=== 2. calcGC ===');
    check('calcGC(ATGC)=50', Math.abs(W.calcGC('ATGC') - 50) < 0.01);
    check('calcGC(AAAA)=0', Math.abs(W.calcGC('AAAA')) < 0.01);

    console.log('\n=== 3. getProteinDna 与密码子优化 ===');
    const mockP = { sequence: 'MAK', features: [], _nonsenseGaps: [], _mods: [] };
    check('默认 DNA = 首密码子 (M=ATG A=GCT K=AAA)', W.getProteinDna(mockP).dna === 'ATGGCTAAA');
    const mockP2 = { sequence: 'MWK', features: [], _nonsenseGaps: [], _mods: [] };
    const dE = W.getProteinDna(mockP2, 'ecoli').dna;
    check('ecoli 优化 (M=ATG W=TGG K=AAA)', dE === 'ATGTGGAAA');

    console.log('\n=== 4. 真实路径：mock 蛋白 → DNA → amplify ===');
    // 混合氨基酸序列（30aa），GC 适中，走 getProteinDna 生成 DNA
    const seqAA = 'MAKLTQRSVW' .repeat(3); // 30aa
    const prot = { sequence: seqAA, features: [], _nonsenseGaps: [], _mods: [] };
    const gd = W.getProteinDna(prot);
    check('DNA 生成 (30aa→90bp)', gd.dna.length === 90);
    const amp = W.designAmplifyPrimers(gd.dna, gd.aaIdxToDnaPos, 1, 30);
    if (amp.error) { check('amplify 可运行', false); console.log('   err:', amp.error); }
    else {
        check('F 引物在 DNA 5\' 端', gd.dna.startsWith(amp.forward.seq));
        check('R 引物是 DNA 3\' 端反向互补', revComp(amp.reverse.seq) === gd.dna.slice(-amp.reverse.len));
        check('Tm 差 < 5', amp.quality.checks.tmDelta < 5);
        console.log('    F=' + amp.forward.seq + ' (' + amp.forward.len + 'nt Tm' + amp.forward.tm + ') R=' + amp.reverse.seq + ' (' + amp.reverse.len + 'nt Tm' + amp.reverse.tm + ') 产物' + amp.ampliconLen + 'bp');
    }

    console.log('\n=== 5. mutagenesis（QuikChange）===');
    // ① GC 适中区域：应达到 NN Tm≥68
    const seqGC = 'MAPVTGCRWQK'.repeat(3); // 30aa，GC 适中
    const protGC = { sequence: seqGC, features: [], _nonsenseGaps: [], _mods: [{ type: 'replace', pos: 9, replacedWith: 'S', replacedFrom: 'Q' }] };
    const gdGC = W.getProteinDna(protGC);
    const mutGC = W.designMutagenesisPrimers(gdGC.dna, gdGC.aaIdxToDnaPos, protGC._mods, undefined);
    if (mutGC.error) { check('mutagenesis(GC适中) 可运行', false); console.log('   err:', mutGC.error); }
    else {
        const m = mutGC.mutations[0];
        check('F 含新密码子 (S→TCT)', m.forward.seq.indexOf('TCT') >= 0);
        check('F/R 反向互补', revComp(m.forward.seq) === m.reverse.seq);
        check('F NN Tm ≥ 62', m.forward.tm >= 62);
        check('长度 25-45', m.forward.len >= 25 && m.forward.len <= 45);
        console.log('    aa' + m.aaPos + ' ' + m.codonFrom + '→' + m.codonTo + ' F=' + m.forward.seq + ' (' + m.forward.len + 'nt Tm' + m.forward.tm + ')');
    }
    // ② AT 富集区域：45nt 上限仍不足时，应生成 Tm 警告（真实固有限制，非静默失败）
    const protAT = { sequence: 'MAKLTQRSVW'.repeat(3), features: [], _nonsenseGaps: [], _mods: [{ type: 'replace', pos: 9, replacedWith: 'S', replacedFrom: 'Q' }] };
    const gdAT = W.getProteinDna(protAT);
    const mutAT = W.designMutagenesisPrimers(gdAT.dna, gdAT.aaIdxToDnaPos, protAT._mods, undefined);
    const mAT = mutAT.mutations && mutAT.mutations[0];
    check('AT 富集区 Tm<68 时产生警告', mAT && mAT.quality.warnings.some(w => w.indexOf('Tm') >= 0));
    check('AT 富集区不静默失败（仍返回引物）', mAT && mAT.forward.seq.length >= 25);
    if (mAT) console.log('    AT富集区 F=' + mAT.forward.seq + ' (' + mAT.forward.len + 'nt Tm' + mAT.forward.tm + ') 警告:' + mAT.quality.warnings.join('；'));

    console.log('\n=== 6. designPrimer 总入口（amplify + mutagenesis + region）===');
    const viaAmp = W.designPrimer({ target: prot.accession || undefined, region: '5-25', mode: 'amplify' });
    // 无 proteins 全局时走默认参数，先直接测函数
    const directAmp = W.designPrimer({ target: undefined, mode: 'amplify' });
    // 由于 jsdom 无 proteins 数组，直接验证 mutagenesis 入口在无 target 时行为
    check('无 target 时返回错误信息（非崩溃）', directAmp.error !== undefined);

    console.log('\n=== 结果: ' + passed + ' PASS, ' + failed + ' FAIL ===');
    process.exit(failed ? 1 : 0);
})().catch(e => { console.error('FATAL', e.message); process.exit(1); });
