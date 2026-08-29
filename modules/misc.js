// ====== 全局状态变量 ======
// 加载顺序：constants.js 之后，所有功能模块之前

// HTML 转义（防止 XSS）
function escapeHtml(str) {
    if (!str) return '';
    return String(str).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

// 接入号清洗：接入号本就不该含引号/尖括号/& 等符号（见代码审查报告）。
// 仅保留字母、数字及安全标点 . _ - | :，移除所有 HTML 元字符与控制字符，
// 从源头杜绝恶意 FASTA 表头/快照把脚本带进 accession（双保险：渲染层仍 escapeHtml）。
function sanitizeAccession(a) {
    if (a == null) return '';
    return String(a)
        .replace(/[\u0000-\u001F\u007F]/g, '')   // 控制字符
        .replace(/[<>"'&]/g, '')                 // HTML 元字符
        .replace(/\s+/g, ' ')                    // 折叠空白
        .trim()
        .slice(0, 64);
}

// 蛋白名称清洗：保留字母数字、空白与常见安全标点；移除 HTML 元字符与控制字符。
function sanitizeName(n) {
    if (n == null) return '';
    return String(n)
        .replace(/[\u0000-\u001F\u007F]/g, '')
        .replace(/[<>"'&]/g, '')
        .replace(/\s+/g, ' ')
        .trim();
}

// ====== XSS 载荷检测（H-A 入口拦：拒绝含脚本/事件处理器/危险 URI 的特征文本） =====
// 注意：只拦 unambiguously 危险的 XSS 载体（标签/事件/on\w+=/javascript:/data:），
// 不拦裸的 < > & 等字符——否则会误杀真实生物注释（如 "R>K"、"pH < 7"、"A & B"）。
// 渲染层仍对所有特征字段 escapeHtml（双保险），此处只是"门口拒恶意文件"。
const XSS_TAG_RE = /<\s*(script|svg|iframe|object|embed|img|link|style|math|foreignobject|details|summary|audio|video|source|track|meta|frame|frameset|marquee|applet|xml|base|form|textarea)/i;
const XSS_EVT_RE = /\s(on\w+)\s*=/i;
const XSS_URI_RE = /(javascript|vbscript|data)\s*:/i;

function looksLikeXss(str) {
    if (!str || typeof str !== 'string') return false;
    return XSS_TAG_RE.test(str) || XSS_EVT_RE.test(str) || XSS_URI_RE.test(str);
}

// 扫描单个特征的所有文本字段，命中任一即视为可疑载荷
function featureHasXss(f) {
    if (!f || typeof f !== 'object') return false;
    const fields = [
        f.type, f.description, f.featureId, f.replacedWith, f.replacedFrom,
        f.ligand && f.ligand.name, f.ligand && f.ligand.id,
    ];
    for (const s of fields) if (looksLikeXss(s)) return true;
    if (Array.isArray(f.evidences)) {
        for (const ev of f.evidences) {
            if (looksLikeXss(ev && ev.evidenceCode) || looksLikeXss(ev && ev.source) || looksLikeXss(ev && ev.id)) return true;
        }
    }
    if (Array.isArray(f.featureCrossReferences)) {
        for (const ref of f.featureCrossReferences) {
            if (looksLikeXss(ref && ref.database) || looksLikeXss(ref && ref.id)) return true;
        }
    }
    return false;
}

let proteins = [];
let loadedFiles = [];
let aaColoringEnabled = false;
let conservationColoring = false;
let alignmentMatchPcts = {};
let alignmentData = {};           // { accession: { displayPos: [int], cols: int, matchPct: int, offset: int } }
let sequenceAlignment = {};
let conservationMode = 'match'; // 'match' | 'AMAS'
let featureFilter = '';
let featureMatchList = [];
let featureMatchIndex = -1;
let featureJumpCursor = 0;
let seqSelection = { active: false, pIdx: -1, start: -1, end: -1 };
let showActiveRegion = false;
let activeSiteAlignResults = null;
let alignmentState = 'none';  // 'none' | 'auto'
let clickTimer = null; // 双击检测定时器
let workingSeq = null; // AI 上下文中使用的克隆状态对象

// ====== pLDDT ======
let plddtEnabled = false;
let plddtLoading = false;
let _plddtLoadPromise = null; // P3：数据加载完成才 resolve 的 Promise（工具 await 用）

// ====== PDB 映射 ======
let pdbEnabled = false;
let pdbLoading = false;
let _pdbLoadPromise = null; // P3：数据加载完成才 resolve 的 Promise（工具 await 用）

// ====== 隐藏区域（区域比对折叠） ======
// { accession: [[start, end], ...] }  0-based residue index, inclusive
let hiddenRanges = {};

// 判断某残基是否被隐藏
function isHidden(acc, idx) {
    const ranges = hiddenRanges[acc];
    if (!ranges) return false;
    for (const [s, e] of ranges) {
        if (idx >= s && idx <= e) return true;
    }
    return false;
}

// 返回特征区间 [start,end]（1-based 闭区间）中未被隐藏的可见子区间列表（M-13 几何裁剪）
function getVisibleSegments(acc, start, end) {
    const ranges = hiddenRanges[acc];
    if (!ranges || ranges.length === 0) return [[start, end]];
    // 隐藏区间 0-based 闭区间 [s,e] → 1-based [s+1, e+1]
    const hidden1 = ranges.map(([s, e]) => [s + 1, e + 1]);
    let segs = [[start, end]];
    for (const [hs, he] of hidden1) {
        const next = [];
        for (const [a, b] of segs) {
            if (he < a || hs > b) { next.push([a, b]); continue; } // 不重叠
            if (hs > a) next.push([a, hs - 1]);   // 前段
            if (he < b) next.push([he + 1, b]);   // 后段
        }
        segs = next;
    }
    return segs.filter(([a, b]) => b >= a);
}

// ====== 全局空白列（所有蛋白都隐藏的列 → 自动压缩） ======
// 缓存：{ maxCol, empty: Set<number>, reserved: Set<number> }
// reserved 中的列虽然全局空白但保留空间（给 ⋯ 标记）
let _globalEmptyCache = null;

// 计算所有对齐蛋白中同时隐藏的列
function computeGlobalEmptyRanges() {
    const aligned = proteins.filter(p => alignmentData[p.accession]?.displayPos && !p.isWorkingSeq);
    if (aligned.length < 2) { _globalEmptyCache = { maxCol: 0, empty: new Set(), reserved: new Set(), prefix: [0] }; return; }

    // 用 Map 统计每列在所有对齐蛋白中被隐藏的次数（O(N) 而非 O(N×M)）
    const hiddenCounts = new Map(); // col → 隐藏次数
    let maxCol = 0;
    for (const p of aligned) {
        const d = alignmentData[p.accession];
        for (let i = 0; i < d.displayPos.length; i++) {
            const col = d.displayPos[i];
            if (col > maxCol) maxCol = col;
            if (isHidden(p.accession, i)) {
                hiddenCounts.set(col, (hiddenCounts.get(col) || 0) + 1);
            }
        }
    }

    const empty = new Set();
    for (const [col, count] of hiddenCounts) {
        // 该列在所有对齐蛋白中都被隐藏 → 全局空白列
        if (count === aligned.length) {
            empty.add(col);
        }
    }
    // 找出每个空白段的最后 2 列，保留它们的位置给 ⋯
    const reserved = new Set();
    const sorted = [...empty].sort((a, b) => a - b);
    for (let i = 0; i < sorted.length; i++) {
        // 如果下一列不是空白 → 当前列是空白段的结束
        if (!empty.has(sorted[i] + 1)) {
            reserved.add(sorted[i]);
            if (empty.has(sorted[i] - 1)) reserved.add(sorted[i] - 1);
        }
    }
    // 前缀和：prefix[c] = 列 c 之前（不含 c）的非保留空白列数，供 O(1) 查询（M-3）
    const prefix = new Array(maxCol + 2).fill(0);
    let cnt = 0;
    for (let c = 0; c <= maxCol; c++) {
        prefix[c] = cnt;
        if (empty.has(c) && !reserved.has(c)) cnt++;
    }
    _globalEmptyCache = { maxCol, empty, reserved, prefix };
}

// 判断某列是否全局空白（保留列也算空白）
function isGloballyEmpty(col) {
    return _globalEmptyCache?.empty?.has(col) ?? false;
}

// 统计某列之前有多少全局空白列（用于像素偏移，不计保留列）— O(1) 前缀和（M-3）
function countGlobalEmptyBefore(col) {
    const cache = _globalEmptyCache;
    if (!cache?.empty) return 0;
    if (col <= 0) return 0;
    if (col >= cache.prefix.length) return cache.prefix[cache.prefix.length - 1];
    return cache.prefix[col];
}
