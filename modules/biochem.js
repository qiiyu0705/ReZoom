// biochem.js — 蛋白基础理化性质纯函数库（确定性计算，不依赖 LLM）
// 2026-08-05 新增（H 组评测驱动：确定性计算应从模型记忆迁移到平台函数）。
// 方法与数据来源（均已对照官方文档核实）：
//   MW       ：ExPASy FindMod 平均同位素残基质量表 + 一个水分子（18.01524 Da）
//   pI       ：Bjellqvist et al. 1993/1994 pKa 表（immobilised pH gradient, 9.8M urea 环境），
//              N 端 pKa 按首残基特异值，Henderson-Hasselbalch 二分搜索（0-14，精度 0.01）
//   ε280     ：Pace/Edelhoch 法（ExPASy ProtParam 现行）：Trp×5500 + Tyr×1490 + Cys(半胱氨酸对)×125
//   GRAVY    ：Kyte & Doolittle 1982 疏水性表均值
// ⚠️ 所有值为【纯氨基酸】计算：不含任何翻译后修饰（磷酸化/糖基化/乙酰化等）、不含二硫键修正、不含配体/金属离子。

// ── 平均同位素残基质量（Da，ExPASy FindMod）──
const AA_MASS = {
  A: 71.0788, R: 156.1875, N: 114.1038, D: 115.0886, C: 103.1388,
  E: 129.1155, Q: 128.1307, G: 57.0519,  H: 137.1411, I: 113.1594,
  L: 113.1594, K: 128.1741, M: 131.1926, F: 147.1766, P: 97.1167,
  S: 87.0782,  T: 101.1051, W: 186.2132, Y: 163.1760, V: 99.1326
};
const MASS_H2O = 18.01524; // 平均同位素质量的一个水分子

// ── Bjellqvist pKa（Bjellqvist et al. 1993/1994，ExPASy Compute pI/Mw 同源）──
// 键名：CT=C 端 α-羧基；CYS=Cys 侧链（硫醇，pKa 9.0）——注意 C 端与 Cys 必须用不同键名，避免 'C' 冲突。
const PKA_BJELLQVIST = { CT: 3.55, D: 4.05, E: 4.45, H: 5.98, CYS: 9.0, Y: 10.0, K: 10.0, R: 12.0 };
// N 端 α-氨基 pKa（Bjellqvist 1994 报告的首残基特异值；其他残基用平均 7.50）
const PKA_NTERM = { A: 7.59, E: 7.70, G: 7.50, M: 7.00, P: 8.36, S: 6.93, T: 6.82, V: 7.44 };
const PKA_NTERM_DEFAULT = 7.50;

// ── Kyte-Doolittle 疏水性（GRAVY）──
const HYDRO = {
  I: 4.5, V: 4.2, L: 3.8, F: 2.8, C: 2.5, M: 1.9, A: 1.8,
  G: -0.4, T: -0.7, S: -0.8, W: -0.9, Y: -1.3, P: -1.6,
  H: -3.2, D: -3.5, E: -3.5, Q: -3.5, N: -3.5, K: -3.9, R: -4.5
};

// 只接受标准 20 种氨基酸；非法字符返回其位置（1-based），供调用方决定跳过/报错
function findInvalidAA(seq) {
  for (let i = 0; i < seq.length; i++) {
    if (!AA_MASS[seq[i]]) return i + 1;
  }
  return 0;
}

// 分子量（Da）：Σ 残基平均同位素质量 + 一个水分子
function computeMW(seq) {
  let m = MASS_H2O;
  for (let i = 0; i < seq.length; i++) m += AA_MASS[seq[i]] || 0;
  return m;
}

// 某 pH 下的净电荷（Bjellqvist pKa，Henderson-Hasselbalch）
// 正值基团（K/R/H/N端）：protonated 分数 = 1/(1+10^(pH-pKa)) → +电荷
// 负值基团（D/E/C/Y/C端）：deprotonated 分数 = 1/(1+10^(pKa-pH)) → -电荷
function netCharge(seq, pH) {
  let q = 0;
  const nPka = PKA_NTERM[seq[0]] || PKA_NTERM_DEFAULT;
  q += 1 / (1 + Math.pow(10, pH - nPka));            // N 端（正）
  q -= 1 / (1 + Math.pow(10, PKA_BJELLQVIST.CT - pH)); // C 端（负）
  for (let i = 0; i < seq.length; i++) {
    const aa = seq[i];
    if (aa === 'K' || aa === 'R' || aa === 'H') q += 1 / (1 + Math.pow(10, pH - PKA_BJELLQVIST[aa]));
    else if (aa === 'D' || aa === 'E' || aa === 'Y') q -= 1 / (1 + Math.pow(10, PKA_BJELLQVIST[aa] - pH));
    else if (aa === 'C') q -= 1 / (1 + Math.pow(10, PKA_BJELLQVIST.CYS - pH)); // Cys 硫醇（负）
  }
  return q;
}

// 等电点 pI：二分搜索 pH∈[0,14] 使净电荷 = 0（精度 0.01）
function computePI(seq) {
  let lo = 0, hi = 14;
  for (let i = 0; i < 60; i++) {
    const mid = (lo + hi) / 2;
    if (netCharge(seq, mid) > 0) lo = mid; else hi = mid;
  }
  return Math.round((lo + hi) / 2 * 100) / 100;
}

// 摩尔消光系数 ε280（M⁻¹·cm⁻¹，Pace/Edelhoch，ExPASy 现行）：
// 按"全部 Cys 视为半胱氨酸对"（half cystines）计：每对 +125
// 返回 { total, perTrp: 5500, perTyr: 1490, perCysPair: 125, cysPairs } 便于展示与解释
function computeExtinction(seq) {
  let trp = 0, tyr = 0, cys = 0;
  for (let i = 0; i < seq.length; i++) {
    if (seq[i] === 'W') trp++;
    else if (seq[i] === 'Y') tyr++;
    else if (seq[i] === 'C') cys++;
  }
  const cysPairs = Math.floor(cys / 2);
  const total = trp * 5500 + tyr * 1490 + cysPairs * 125;
  return { total, trp, tyr, cys, cysPairs };
}

// GRAVY：Kyte-Doolittle 疏水性均值
function computeGRAVY(seq) {
  if (!seq.length) return 0;
  let s = 0;
  for (let i = 0; i < seq.length; i++) s += HYDRO[seq[i]] || 0;
  return Math.round(s / seq.length * 100) / 100;
}

// 组合入口：seq 须为纯标准 20 氨基酸单字母串
// 返回 { length, mw, pI, extinction280, extinctionReduced, gravy, note }
function computeProteinProps(seq) {
  const bad = findInvalidAA(seq);
  if (bad) throw new Error('序列包含非法字符（位置 ' + bad + '）：仅支持标准 20 种氨基酸单字母');
  const ext = computeExtinction(seq);
  return {
    length: seq.length,
    mw: Math.round(computeMW(seq) * 100) / 100,
    pI: computePI(seq),
    extinction280: ext.total,
    extinctionReduced: trpYrOnly(seq), // 全部 Cys 还原时的 ε（无二硫键贡献）
    gravy: computeGRAVY(seq),
    note: '纯氨基酸计算（平均残基质量 + 水分子；不含 PTM/糖基化/二硫键修正；pI 为 Bjellqvist pKa 估算；ε280 按 half-cystine 计）'
  };
}
function trpYrOnly(seq) {
  let trp = 0, tyr = 0;
  for (let i = 0; i < seq.length; i++) { if (seq[i] === 'W') trp++; else if (seq[i] === 'Y') tyr++; }
  return trp * 5500 + tyr * 1490;
}

// 供 agent 工具/UI 共用
if (typeof window !== 'undefined') {
  window.BIOCHEM = { computeProteinProps, computeMW, computePI, computeExtinction, computeGRAVY, AA_MASS, PKA_BJELLQVIST, PKA_NTERM, HYDRO };
}
