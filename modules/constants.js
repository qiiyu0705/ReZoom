// ====== 常量文件：所有全局常量 ======
// 加载顺序：constants.js 必须第一

// ====== 特征分类系统 ======
const KNOWN_POINT_TYPES = new Set([
    'Active site', 'Binding site',
    'Glycosylation', 'Phosphorylation', 'Acetylation', 'Methylation',
    'Hydroxylation', 'Sulfation', 'Ubiquitination', 'Sumoylation',
    'Nitration', 'Oxidation', 'Lipidation', 'Carboxylation',
    'Deamidation', 'ADP-ribosylation', 'Biotinylation', 'Formylation',
    'Farnesylation', 'Geranylgeranylation', 'Myristoylation', 'Palmitoylation',
    'Modified residue', 'Cross-link',
    'N-linked (GlcNAc...) asparagine', 'N-linked glycosylation',
    'O-linked glycosylation', 'S-palmitoylation cysteine',
    'Phosphoserine', 'Phosphothreonine', 'Phosphotyrosine',
    'N6-acetyllysine', 'Omega-N-methylarginine',
]);

const KNOWN_BRIDGE_TYPES = new Set([
    'Disulfide bond', 'Disulfide bridge',
]);

const KNOWN_REGION_TYPES = new Set([
    'Signal', 'Chain', 'Transit peptide', 'Propeptide',
    'Domain', 'Repeat', 'Motif', 'Region',
    'Helix', 'Strand', 'Turn', 'Coiled coil',
    'Transmembrane', 'Intramembrane', 'Topological domain',
    'Zinc finger', 'Signal peptide',
]);

const FEATURE_COLORS = {
    'Signal':           '#a855f7',
    'Chain':            '#64748b',
    'Transit peptide':  '#ec4899',
    'Propeptide':       '#8b5cf6',
    'Domain':           '#06b6d4',
    'Repeat':           '#14b8a6',
    'Motif':            '#f97316',
    'Region':           '#6366f1',
    'Helix':            '#84cc16',
    'Strand':           '#fb923c',
    'Turn':             '#a78bfa',
    'Coiled coil':      '#06b6d4',
    'Transmembrane':    '#6366f1',
    'Intramembrane':    '#8b5cf6',
    'Topological domain':'#14b8a6',
    'Zinc finger':      '#f97316',
    'Signal peptide':   '#a855f7',
    'Active site':      '#ef4444',
    'Binding site':     '#3b82f6',
    'Glycosylation':    '#22c55e',
    'Phosphorylation':  '#eab308',
    'Acetylation':      '#f97316',
    'Methylation':      '#a78bfa',
    'Hydroxylation':    '#fb923c',
    'Modified residue': '#fbbf24',
    'Cross-link':       '#e11d48',
    'Disulfide bond':   '#f59e0b',
    'Disulfide bridge': '#f59e0b',
    'Domain/Region':    '#06b6d4',
    'Other':            '#94a3b8',
};

// ====== 标签库 ======
const TAG_LIBRARY = {
    'His6':      { seq: 'HHHHHH', desc: '6×His 标签（镍柱纯化）' },
    'His8':      { seq: 'HHHHHHHH', desc: '8×His 标签' },
    'StrepII':   { seq: 'WSHPQFEK', desc: 'Strep-tag II（链霉亲和素）' },
    'FLAG':      { seq: 'DYKDDDDK', desc: 'FLAG 标签（免疫检测）' },
    'HA':        { seq: 'YPYDVPDYA', desc: 'HA 标签' },
    'Myc':       { seq: 'EQKLISEEDL', desc: 'c-Myc 标签' },
    'TEVsite':   { seq: 'ENLYFQG', desc: 'TEV 蛋白酶切位点' },
    '3Csite':    { seq: 'LEVLFQGP', desc: 'HRV 3C 蛋白酶切位点' },
    'SUMO':      { seq: 'MSDSEVNQEAKPEVKPEVKPETHINLKVSDGSSEIFFKIKKTTPLRRLMEAFAKRQGKEMDSLRFLYDGIRIQADQTPEDLDMEDNDIIEAHREQIGG', desc: 'SUMO 标签（提高表达/可溶）' },
};

function categorizeFeature(f) {
    if (KNOWN_BRIDGE_TYPES.has(f.type)) return 'bridge';
    if (KNOWN_POINT_TYPES.has(f.type)) return 'point';
    if (KNOWN_REGION_TYPES.has(f.type)) return 'region';
    if (f.start !== f.end) return 'region';
    return 'point';
}

function getFeatureColor(f) {
    // 自定义颜色：仅接受严格 hex（#rgb / #rrggbb），3 位规范化 6 位，防止注入
    if (f && typeof f.color === 'string' && /^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/.test(f.color)) {
        const c = f.color;
        if (c.length === 4) return '#' + c[1] + c[1] + c[2] + c[2] + c[3] + c[3];
        return c;
    }
    if (FEATURE_COLORS[f.type]) return FEATURE_COLORS[f.type];
    const cat = f.category || categorizeFeature(f);
    if (cat === 'region') return FEATURE_COLORS['Domain/Region'];
    if (cat === 'bridge') return FEATURE_COLORS['Disulfide bond'];
    return FEATURE_COLORS['Other'];
}

// ====== AA 着色 ======
const AA_COLOR_MAP = {
    G:'#e8e8e8',A:'#c6eec6',V:'#aedaae',L:'#96c896',I:'#86be86',P:'#bae0a8',
    F:'#d8d0a8',W:'#d8cca0',M:'#b8d4a4',
    S:'#fcc0c0',T:'#faa4a4',C:'#f88484',Y:'#f8a0a0',N:'#f8baba',Q:'#f0acac',
    K:'#a0ccf8',R:'#88bcf0',H:'#b0ccf8',
    D:'#f8e098',E:'#f8d880',
    '*':'#ff6b6b',
};
const AA_GROUP = {
    G:'非极性',A:'非极性',V:'非极性',L:'非极性',I:'非极性',P:'非极性',
    F:'芳香族',W:'芳香族',M:'非极性',
    S:'极性',T:'极性',C:'极性',Y:'极性',N:'极性',Q:'极性',
    K:'正电荷',R:'正电荷',H:'正电荷',
    D:'负电荷',E:'负电荷',
    '*':'终止密码子',
};

// ====== AMAS 理化性质分组（Livingstone & Barton 1993, Jalview） ======
// 10 种性质，每位对应一个 bit (0=Hydrophobic,1=Polar,2=Small,3=Proline,4=Tiny,5=Aliphatic,6=Aromatic,7=Positive,8=Negative,9=Charged)
const AMAS_PROP_BITS = {
    'A': 0b000010101,  // Hydrophobic, Small, Tiny
    'C': 0b000000001,  // Hydrophobic
    'D': 0b110000010,  // Polar, Negative, Charged
    'E': 0b110000010,  // Polar, Negative, Charged
    'F': 0b010000001,  // Hydrophobic, Aromatic
    'G': 0b000010101,  // Hydrophobic, Small, Tiny
    'H': 0b101000010,  // Polar, Positive, Charged
    'I': 0b000100001,  // Hydrophobic, Aliphatic
    'K': 0b101000010,  // Polar, Positive, Charged
    'L': 0b000100001,  // Hydrophobic, Aliphatic
    'M': 0b000000001,  // Hydrophobic
    'N': 0b000000010,  // Polar
    'P': 0b000001100,  // Small, Proline
    'Q': 0b000000010,  // Polar
    'R': 0b101000010,  // Polar, Positive, Charged
    'S': 0b000010110,  // Polar, Small, Tiny
    'T': 0b000000110,  // Polar, Small
    'V': 0b000100001,  // Hydrophobic, Aliphatic
    'W': 0b010000001,  // Hydrophobic, Aromatic
    'Y': 0b010000011,  // Hydrophobic, Polar, Aromatic
    '*': 0,  // 终止密码子（无理化性质）
};
const AMAS_SCORE_MAX = 11; // 11 = 完全相同, 0-10 = 性质交集大小

// ====== 密码子表（反向翻译） ======
const CODON_TABLE = {
    'A': ['GCT','GCC','GCA','GCG'], 'R': ['CGT','CGC','CGA','CGG','AGA','AGG'],
    'N': ['AAT','AAC'], 'D': ['GAT','GAC'], 'C': ['TGT','TGC'],
    'Q': ['CAA','CAG'], 'E': ['GAA','GAG'], 'G': ['GGT','GGC','GGA','GGG'],
    'H': ['CAT','CAC'], 'I': ['ATT','ATC','ATA'], 'L': ['TTA','TTG','CTT','CTC','CTA','CTG'],
    'K': ['AAA','AAG'], 'M': ['ATG'], 'F': ['TTT','TTC'],
    'P': ['CCT','CCC','CCA','CCG'], 'S': ['TCT','TCC','TCA','TCG','AGT','AGC'],
    'T': ['ACT','ACC','ACA','ACG'], 'W': ['TGG'], 'Y': ['TAT','TAC'],
    'V': ['GTT','GTC','GTA','GTG'], 'STOP': ['TAA','TGA','TAG'],
    '*': ['TAA','TGA','TAG'],
};

// ====== BLOSUM62 替换矩阵（与 NW 对齐代码校准过的版本） ======
const AA62 = 'ARNDCQEGHILKMFPSTWYV';
const BLOSUM62 = [
    [4,-1,-2,-2,0,-1,-1,0,-2,-1,-1,-1,-1,-2,-1,1,0,-3,-2,0],
    [-1,5,0,-2,-3,1,0,-2,0,-3,-2,2,-1,-3,-2,-1,-1,-3,-2,-3],
    [-2,0,6,1,-3,0,0,0,1,-3,-3,0,-2,-3,-2,1,0,-4,-2,-3],
    [-2,-2,1,6,-3,0,2,-1,-1,-3,-4,-1,-3,-3,-1,0,-1,-4,-3,-3],
    [0,-3,-3,-3,9,-3,-4,-3,-3,-1,-1,-3,-1,-2,-3,-1,-1,-2,-2,-1],
    [-1,1,0,0,-3,5,2,-2,0,-3,-2,1,0,-3,-1,0,-1,-2,-1,-2],
    [-1,0,0,2,-4,2,5,-2,0,-3,-3,1,-2,-3,-1,0,-1,-3,-2,-2],
    [0,-2,0,-1,-3,-2,-2,6,-2,-4,-4,-2,-3,-3,-2,0,-2,-2,-3,-3],
    [-2,0,1,-1,-3,0,0,-2,8,-3,-3,-1,-2,-1,-2,-1,-2,-2,2,-3],
    [-1,-3,-3,-3,-1,-3,-3,-4,-3,4,2,-3,1,0,-3,-2,-1,-3,-1,3],
    [-1,-2,-3,-4,-1,-2,-3,-4,-3,2,4,-2,2,0,-3,-2,-1,-2,-1,1],
    [-1,2,0,-1,-3,1,1,-2,-1,-3,-2,5,-1,-3,-1,0,-1,-3,-2,-2],
    [-1,-1,-2,-3,-1,0,-2,-3,-2,1,2,-1,5,0,-2,-1,-1,-1,-1,1],
    [-2,-3,-3,-3,-2,-3,-3,-3,-1,0,0,-3,0,6,-4,-2,-2,1,3,-1],
    [-1,-2,-2,-1,-3,-1,-1,-2,-2,-3,-3,-1,-2,-4,7,-1,-1,-4,-3,-2],
    [1,-1,1,0,-1,0,0,0,-1,-2,-2,0,-1,-2,-1,4,1,-3,-2,-2],
    [0,-1,0,-1,-1,-1,-1,-2,-2,-1,-1,-1,-1,-2,-1,1,5,-2,-2,0],
    [-3,-3,-4,-4,-2,-2,-3,-2,-2,-3,-2,-3,-1,1,-4,-3,-2,11,2,-3],
    [-2,-2,-2,-3,-2,-1,-2,-3,2,-1,-1,-2,-1,3,-3,-2,-2,2,7,-1],
    [0,-3,-3,-3,-1,-2,-2,-3,-3,3,1,-2,1,-1,-2,-2,0,-3,-1,4],
];
const aaIdx = {};
for (let i = 0; i < AA62.length; i++) aaIdx[AA62[i]] = i;

// ====== 布局常量 ======
const TL = {
    HEADER_H:   30,
    REGION_H:   28,
    MARKER_H:   28,
    SEQ_H:      26,
    POS_H:      20,
    MINIMAP_H:  12,    // 窄滚动条高度，不随序列数增长
    PLDDT_H:    28,
    PDB_H:      34,
    PAD:        8,
    // 蛋白轨道之间的留白。两轨道内容之间的实际空白 = GAP + PAD * 2；
    // 分割线画在这段空白的正中（见 ProteinViewer._renderTrackSeparator）。
    // 注意：导出 PNG 的 compact 模式会把它临时压到 8，此时分割线自动不绘制（间隔太窄会显得拥挤）。
    GAP:        34,
    LEFT_MARGIN: 40,
};
