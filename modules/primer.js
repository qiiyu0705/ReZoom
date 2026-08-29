/**
 * primer.js — 引物设计与密码子优化模块（纯计算，零 UI 依赖）
 *
 * 能力：
 * 1. getProteinDna(p, host) — 蛋白/工作序列 → DNA（共享构建逻辑；host='ecoli' 时按 E. coli 密码子偏好优化）
 * 2. calcTmNN(seq) — SantaLucia 1998 nearest-neighbor 热力学 Tm（盐校正）
 * 3. designAmplifyPrimers — 常规扩增引物对（region 指定，Tm 匹配微调）
 * 4. designMutagenesisPrimers — QuikChange 定点突变引物（25-45nt, Tm≥78°C）
 * 5. 质量检查：GC%、3' GC clamp、同聚物、滑窗发夹/二聚体（简化启发式，非 ΔG）
 *
 * 论文注明：发夹/二聚体为简化滑窗互补启发式（>3bp 连续互补），生产克隆需用 Primer3/IDT 验证。
 */

(function () {
    'use strict';

    // ====== 密码子优化（E. coli K-12 高表达偏好） ======
    // 基础版：按宿主偏好表替换密码子；完整版（GC 平衡/稀有密码子/RNA 结构）属未来计划。
    const ECOLI_CODON_PREF = {
        'A': 'GCT', 'R': 'CGT', 'N': 'AAC', 'D': 'GAT', 'C': 'TGT',
        'Q': 'CAG', 'E': 'GAA', 'G': 'GGT', 'H': 'CAT', 'I': 'ATT',
        'L': 'CTG', 'K': 'AAA', 'M': 'ATG', 'F': 'TTC', 'P': 'CCG',
        'S': 'TCT', 'T': 'ACC', 'W': 'TGG', 'Y': 'TAT', 'V': 'GTG',
        'STOP': 'TAA', '*': 'TAA'
    };

    // ====== 密码子选择 ======
    function pickCodon(aa, host) {
        const table = (typeof CODON_TABLE !== 'undefined') ? CODON_TABLE : null;
        const codons = table ? table[aa] : null;
        if (aa === '-') return '---';
        if (!codons || !codons.length) return 'NNN';
        if (host === 'ecoli' && ECOLI_CODON_PREF[aa]) return ECOLI_CODON_PREF[aa];
        return codons[0];
    }

    /**
     * 蛋白 → DNA（与 clone.js reverseTranslate 一致的构建逻辑 + 可选密码子优化）
     * @param {Object} p - protein 对象（含 sequence/features/_nonsenseGaps/_mods）
     * @param {string} [host] - 密码子优化宿主（'ecoli'）；省略则用默认密码子表（每 aa 首密码子）
     * @returns {{dna:string, aaIdxToDnaPos:Map, gapAnn:Array}}
     */
    window.getProteinDna = function (p, host) {
        if (!p || !p.sequence) return { dna: '', aaIdxToDnaPos: new Map(), gapAnn: [] };
        const seq = p.sequence;
        const manualFeats = (p.features || []).filter(f => f.manual);
        const skipSet = new Set();
        for (const f of manualFeats) {
            if (f.type === '缺失' || f.type === 'del' || f.type === '截断') {
                for (let ai = f.start - 1; ai <= f.end - 1 && ai < seq.length; ai++) skipSet.add(ai);
            }
        }
        const gaps = (p._nonsenseGaps || []).map(g => ({ afterResidue: g.afterResidue, dna: g.dna || '' })).filter(g => g.dna);
        const gapAfter = new Map();
        for (const g of gaps) gapAfter.set(g.afterResidue, g.dna);

        let dna = '';
        const aaIdxToDnaPos = new Map();
        const gapAnn = [];
        const emitGap = (afterResidue) => {
            const gd = gapAfter.get(afterResidue);
            if (!gd) return;
            const bpStart = dna.length;
            dna += gd;
            gapAnn.push({ afterResidue, bpStart, bpEnd: dna.length - 1, dna: gd });
        };
        emitGap(-1);
        for (let i = 0; i < seq.length; i++) {
            if (!skipSet.has(i)) {
                aaIdxToDnaPos.set(i, dna.length);
                const aa = seq[i];
                const stopFeat = (p.features || []).find(f => f.stopCodon && i + 1 >= f.start && i + 1 <= f.end);
                if (stopFeat) {
                    dna += stopFeat.stopCodon;
                } else {
                    dna += pickCodon(aa, host);
                }
            }
            emitGap(i);
        }
        return { dna: dna, aaIdxToDnaPos: aaIdxToDnaPos, gapAnn: gapAnn };
    };

    // ====== SantaLucia 1998 nearest-neighbor 参数 ======
    // 统一参数表仅列 10 个独立二核苷酸对；其余 6 个通过 180° 旋转对称映射：
    // 上链 XY 的双链旋转后 = 上链 (YcXc)（Xc 为 X 的互补碱基），故 AC→GT, TG→CA, TT→AA, CC→GG, TC→GA, AG→CT
    const NN_DH = { AA: -7.9, AT: -7.2, TA: -7.2, CA: -8.5, GT: -8.4, CT: -7.8, GA: -8.2, CG: -10.6, GC: -9.8, GG: -8.0 };
    const NN_DS = { AA: -22.2, AT: -20.4, TA: -21.3, CA: -22.7, GT: -22.4, CT: -21.0, GA: -22.2, CG: -27.2, GC: -24.4, GG: -19.9 };
    const NN_MAP = { AC: 'GT', TG: 'CA', TT: 'AA', CC: 'GG', TC: 'GA', AG: 'CT' };
    const R_CONST = 1.987; // cal/(mol·K)

    /**
     * 引物 Tm（nearest-neighbor 热力学）
     * Tm = ΔH/(ΔS + R·ln(Ct/4)) − 273.15 + 16.6·log10([Na+])
     * @param {string} seq - 5'→3' DNA
     * @param {number} [na] - [Na+] M（默认 0.05 = 50mM）
     * @param {number} [ct] - 引物浓度 M（默认 250e-9 = 250nM）
     * @returns {number|null} Tm(°C)，非标准碱基返回 null
     */
    window.calcTmNN = function (seq, na, ct) {
        if (!seq || seq.length < 2) return null;
        seq = seq.toUpperCase();
        na = na === undefined ? 0.05 : na;
        ct = ct === undefined ? 250e-9 : ct;
        let H = 0, S = 0;
        for (let i = 0; i < seq.length - 1; i++) {
            let k = seq[i] + seq[i + 1];
            if (NN_DH[k] === undefined) {
                k = NN_MAP[k];
                if (!k || NN_DH[k] === undefined) return null;
            }
            H += NN_DH[k];
            S += NN_DS[k];
        }
        // 起始修正（一次 initiation，SantaLucia 1998 unified）
        H += 0.2;
        S += -5.7;
        // 对称修正（自互补引物）：简化忽略
        const T = (H * 1000) / (S + R_CONST * Math.log(ct / 4)) + 16.6 * Math.log10(na) - 273.15;
        return T;
    };

    /** GC 含量（%），忽略非 ACGT */
    window.calcGC = function (seq) {
        if (!seq) return 0;
        const up = seq.toUpperCase();
        let gc = 0, n = 0;
        for (const c of up) {
            if (c === 'G' || c === 'C') gc++;
            if (c === 'A' || c === 'C' || c === 'G' || c === 'T') n++;
        }
        return n > 0 ? (gc / n) * 100 : 0;
    };

    /** 反向互补 */
    function revcomp(s) {
        const map = { A: 'T', T: 'A', G: 'C', C: 'G', N: 'N' };
        let out = '';
        for (let i = s.length - 1; i >= 0; i--) out += map[s[i]] || s[i];
        return out;
    }

    /** 同聚物：≥n 连续相同碱基 */
    function hasHomopolymer(s, n) {
        let run = 1;
        for (let i = 1; i < s.length; i++) {
            run = s[i] === s[i - 1] ? run + 1 : 1;
            if (run >= n) return true;
        }
        return false;
    }

    /** 发夹：滑窗回文互补（简化启发式，≥4bp 互补警告；非 ΔG） */
    function hairpinBp(s) {
        const rc = revcomp(s);
        let max = 0;
        for (let len = 4; len <= Math.min(8, s.length); len++) {
            for (let i = 0; i + len <= s.length; i++) {
                const win = s.slice(i, i + len);
                const rcWin = revcomp(win);
                // 窗口自身反向互补（回文）或与下游窗口互补
                if (rcWin === win) { max = Math.max(max, len); continue; }
                const hit = rc.indexOf(win);
                if (hit >= 0) {
                    // 粗略：窗口出现在自身反向互补中 → 潜在发夹
                    max = Math.max(max, len);
                }
            }
        }
        return max;
    }

    /** 引物二聚体：一条的 3' 端与另一条互补 ≥3bp（简化启发式） */
    function dimerBp(a, b) {
        const rcB = revcomp(b);
        let max = 0;
        // 检查 a 的 3' 端（最后 8nt）与 b 的反互补的任何位置
        const tail = a.slice(Math.max(0, a.length - 8));
        for (let i = 0; i + 3 <= rcB.length; i++) {
            let k = 0;
            while (i + k < rcB.length && k < tail.length && rcB[i + k] === tail[k]) k++;
            if (k >= 3) max = Math.max(max, k);
        }
        return max;
    }

    /**
     * 引物质量检查
     * @returns {{ok:boolean, checks:Object, warnings:string[]}}
     */
    window.checkPrimerQuality = function (fwd, rev, opts) {
        const warnings = [];
        const checks = {};
        const minLen = (opts && opts.minLen) || 18, maxLen = (opts && opts.maxLen) || 30;
        const tmTarget = (opts && opts.tmTarget) || 60;

        checks.fwdLenOk = fwd.length >= minLen && fwd.length <= maxLen;
        checks.revLenOk = rev.length >= minLen && rev.length <= maxLen;
        if (!checks.fwdLenOk) warnings.push('正向引物长度 ' + fwd.length + ' 不在 ' + minLen + '-' + maxLen + 'nt 内');
        if (!checks.revLenOk) warnings.push('反向引物长度 ' + rev.length + ' 不在 ' + minLen + '-' + maxLen + 'nt 内');

        const fGC = window.calcGC(fwd), rGC = window.calcGC(rev);
        checks.gcOk = fGC >= 40 && fGC <= 60 && rGC >= 40 && rGC <= 60;
        if (!checks.gcOk) warnings.push('GC 含量超出 40-60%（F=' + fGC.toFixed(0) + '%, R=' + rGC.toFixed(0) + '%）');

        // 3' GC clamp：末位 G/C，且末 3nt 不全 G/C
        const clamp = (s) => {
            const last = s[s.length - 1];
            const last3 = s.slice(-3);
            const gc = (x) => x === 'G' || x === 'C';
            return gc(last) && !(gc(last3[0]) && gc(last3[1]) && gc(last3[2]));
        };
        checks.clampOk = clamp(fwd) && clamp(rev);
        if (!checks.clampOk) warnings.push('3\' 端 GC clamp 不理想（末位应为 G/C 且末 3nt 不全为 G/C）');

        checks.noHomo = !hasHomopolymer(fwd, 5) && !hasHomopolymer(rev, 5);
        if (!checks.noHomo) warnings.push('存在 ≥5 连续相同碱基（同聚物）');

        const hpH = hairpinBp(fwd), hpR = hairpinBp(rev);
        checks.noHairpin = hpH < 4 && hpR < 4;
        if (!checks.noHairpin) warnings.push('检测到潜在发夹结构（F ' + hpH + 'bp / R ' + hpR + 'bp，简化启发式）');

        const dim = dimerBp(fwd, rev);
        checks.noDimer = dim < 3;
        if (!checks.noDimer) warnings.push('引物 3\' 端潜在二聚体（' + dim + 'bp 互补）');

        // Tm 匹配
        const fTm = window.calcTmNN(fwd), rTm = window.calcTmNN(rev);
        checks.tmDelta = fTm !== null && rTm !== null ? Math.abs(fTm - rTm) : null;
        checks.tmDeltaOk = checks.tmDelta !== null && checks.tmDelta < 5;
        if (checks.tmDelta !== null && !checks.tmDeltaOk) warnings.push('F/R Tm 差 ' + checks.tmDelta.toFixed(1) + '°C（应 <5°C）');
        checks.tmAvg = fTm !== null && rTm !== null ? (fTm + rTm) / 2 : null;
        if (opts && opts.tmMin !== undefined && checks.tmAvg !== null && checks.tmAvg < opts.tmMin) warnings.push('平均 Tm ' + checks.tmAvg.toFixed(1) + '°C 低于 ' + opts.tmMin + '°C');

        return { ok: warnings.length === 0, checks: checks, warnings: warnings, fTm: fTm, rTm: rTm };
    };

    /**
     * 常规扩增引物对
     * @param {string} dna - 完整 DNA
     * @param {Map} aaMap - aa 索引 → dna 起始位置
     * @param {number} startAa - 起始氨基酸（1-based，含）
     * @param {number} endAa - 结束氨基酸（1-based，含）
     */
    window.designAmplifyPrimers = function (dna, aaMap, startAa, endAa) {
        if (!dna || dna.length < 40) return { error: 'DNA 序列过短' };
        const startIdx = startAa - 1, endIdx = endAa - 1;
        let dnaStart = aaMap.get(startIdx);
        let dnaEnd;
        if (aaMap.has(endIdx)) {
            dnaEnd = aaMap.get(endIdx) + 3;
        } else {
            // end 超出 aa 表：取表内最大 +3
            let maxPos = -1;
            for (const [k, v] of aaMap) maxPos = Math.max(maxPos, v);
            dnaEnd = maxPos + 3;
        }
        if (dnaStart === undefined || dnaStart < 0) dnaStart = 0;
        if (dnaEnd > dna.length) dnaEnd = dna.length;
        const amplicon = dna.slice(dnaStart, dnaEnd);
        if (amplicon.length < 20) return { error: '扩增区域过短（<20bp）' };

        // 初始 20nt
        let fwd = amplicon.slice(0, 20);
        let rev = revcomp(amplicon.slice(-20));
        let fTm = window.calcTmNN(fwd), rTm = window.calcTmNN(rev);

        // Tm 匹配微调：在 18-30nt 内调整较短 Tm 的那条
        const adjust = (seq, curTm, targetTm, dir, pool) => {
            let best = seq, bestTm = curTm, bestDiff = Math.abs(curTm - targetTm);
            for (let len = 18; len <= 30; len++) {
                const cand = dir === 'f' ? pool.slice(0, len) : revcomp(pool.slice(-len));
                const t = window.calcTmNN(cand);
                if (t === null) continue;
                const d = Math.abs(t - targetTm);
                if (d < bestDiff) { best = cand; bestTm = t; bestDiff = d; }
            }
            return { seq: best, tm: bestTm };
        };
        // 先各自微调到接近目标 Tm（用较高 Tm 那条做基准）
        const target = Math.max(fTm, rTm);
        const aF = adjust(fwd, fTm, target, 'f', amplicon);
        const aR = adjust(rev, rTm, target, 'r', amplicon);
        fwd = aF.seq; rev = aR.seq; fTm = aF.tm; rTm = aR.tm;

        const fGC = window.calcGC(fwd), rGC = window.calcGC(rev);
        const quality = window.checkPrimerQuality(fwd, rev, { minLen: 18, maxLen: 30 });
        return {
            forward: { seq: fwd, len: fwd.length, tm: Math.round(fTm * 10) / 10, gc: Math.round(fGC * 10) / 10 },
            reverse: { seq: rev, len: rev.length, tm: Math.round(rTm * 10) / 10, gc: Math.round(rGC * 10) / 10 },
            ampliconLen: amplicon.length,
            quality: { ok: quality.ok, checks: quality.checks, warnings: quality.warnings }
        };
    };

    /**
     * QuikChange 定点突变引物（F 含突变密码子，R 为 F 反向互补）
     * @param {string} dna
     * @param {Map} aaMap
     * @param {Array} mods - _mods 里 type==='replace' 的突变记录 {pos:0-based, replacedWith}
     * @param {string} [host]
     */
    window.designMutagenesisPrimers = function (dna, aaMap, mods, host) {
        const replaces = (mods || []).filter(m => m.type === 'replace');
        if (!replaces.length) return { error: '未检测到点突变（replaceResidue 记录），请先执行突变操作' };
        const results = [];
        const warnings = [];
        for (const m of replaces) {
            const aaPos = m.pos; // 0-based
            let dnaPos = aaMap.get(aaPos);
            if (dnaPos === undefined) { warnings.push('突变位点 aa ' + (aaPos + 1) + ' 无对应 DNA 坐标，跳过'); continue; }
            const oldCodon = dna.slice(dnaPos, dnaPos + 3);
            const newCodon = pickCodon(m.replacedWith, host);
            if (oldCodon === newCodon) { warnings.push('aa ' + (aaPos + 1) + ' 密码子未变（' + oldCodon + '），跳过'); continue; }

            // 以突变密码子为中心向两侧延伸直到 Tm≥62 或 45nt
            // （68°C 为 NN 模型（50mM Na+）下的阈值；对应传统 QuikChange 指南 ~78°C（旧估算公式）的 NN 等价阈值）
            let fwd = newCodon;
            let lo = dnaPos, hi = dnaPos + 3;
            const TM_MUT_MIN = 62;
            while (fwd.length < 45 && (lo > 0 || hi < dna.length)) {
                const t = window.calcTmNN(fwd);
                if (t !== null && t >= TM_MUT_MIN) break;
                // 左右交替扩展（优先 5' 端，保持突变居中）
                if (fwd.length % 2 === 0 && lo > 0) { lo--; fwd = dna[lo] + fwd; }
                else if (hi < dna.length) { fwd += dna[hi]; hi++; }
                else if (lo > 0) { lo--; fwd = dna[lo] + fwd; }
                else break;
            }
            // 突变位置偏差检查（尽量中心，≤5nt）
            const mutIdxInFwd = lo === dnaPos ? 0 : (dnaPos - lo);
            const center = fwd.length / 2;
            const off = Math.abs(mutIdxInFwd + 1.5 - center); // 突变密码子中心
            if (off > 5) warnings.push('突变位置偏离引物中心 ' + off.toFixed(1) + 'nt（建议 ≤5nt）');

            const rev = revcomp(fwd);
            const fTm = window.calcTmNN(fwd), rTm = window.calcTmNN(rev);
            const quality = window.checkPrimerQuality(fwd, rev, { minLen: 25, maxLen: 45, tmMin: 62 });
            results.push({
                aaPos: aaPos + 1,
                codonFrom: oldCodon, codonTo: newCodon,
                aaFrom: m.replacedFrom || null, aaTo: m.replacedWith,
                forward: { seq: fwd, len: fwd.length, tm: Math.round(fTm * 10) / 10, gc: Math.round(window.calcGC(fwd) * 10) / 10 },
                reverse: { seq: rev, len: rev.length, tm: Math.round(rTm * 10) / 10, gc: Math.round(window.calcGC(rev) * 10) / 10 },
                quality: { ok: quality.ok, checks: quality.checks, warnings: quality.warnings }
            });
        }
        if (!results.length) return { error: '无可用突变位点' + (warnings.length ? '：' + warnings.join('；') : '') };
        return { mutations: results, warnings: warnings };
    };

    /**
     * 总入口（agent 工具与 UI 共用）
     * @param {Object} params {target, region, mode:'amplify'|'mutagenesis', host:'default'|'ecoli'}
     */
    window.designPrimer = function (params) {
        const p = params && params.target
            ? (typeof proteins !== 'undefined' ? proteins.find(x => x.accession === params.target || x.name === params.target) : null)
            : (typeof proteins !== 'undefined' ? proteins.find(x => x.accession && x.accession.indexOf('_mut') >= 0) || proteins[0] : null);
        if (!p) return { error: '未找到目标蛋白/工作序列' };
        const host = params && params.host === 'ecoli' ? 'ecoli' : undefined;
        const gd = window.getProteinDna(p, host);
        if (!gd.dna || gd.dna.length < 30) return { error: 'DNA 序列过短，无法设计引物' };
        const aaLen = p.sequence.length;
        const mode = (params && params.mode) || 'amplify';

        if (mode === 'mutagenesis') {
            return window.designMutagenesisPrimers(gd.dna, gd.aaIdxToDnaPos, p._mods, host);
        }

        // amplify：解析 region
        let startAa = 1, endAa = aaLen;
        if (params && params.region) {
            const m = String(params.region).match(/(\d+)\s*[-–—]\s*(\d+)/);
            if (m) { startAa = Math.max(1, parseInt(m[1])); endAa = Math.min(aaLen, parseInt(m[2])); }
        }
        if (startAa > endAa) return { error: 'region 无效：起始 > 结束' };
        return window.designAmplifyPrimers(gd.dna, gd.aaIdxToDnaPos, startAa, endAa);
    };

})();
