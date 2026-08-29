"""
nwalign.py — Needleman-Wunsch 全局比对核心引擎
移植自 ProteinVisualizer viewer.js 的 computeAlignmentNW()
支持：BLOSUM62 / 仿射 gap / 负分放大 / 迭代精炼权重 / 特征锚点

版本：v1.0 — BAliBASE 评测用（无 DOM / Browser 依赖）
"""

import math

# ====== BLOSUM62 替换矩阵（与 JS 版完全一致） ======
AA62 = 'ARNDCQEGHILKMFPSTWYV'
BLOSUM62 = [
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
]

aa_idx = {aa: i for i, aa in enumerate(AA62)}


def blosum_score(a, b):
    """BLOSUM62 替换得分"""
    ai = aa_idx.get(a)
    bi = aa_idx.get(b)
    if ai is not None and bi is not None:
        if ai >= 20 or bi >= 20:
            raise ValueError(f"Index out of range: ai={ai}, bi={bi} for chars '{a}' (ord={ord(a)}), '{b}' (ord={ord(b)})")
        return BLOSUM62[ai][bi]
    if a == b:
        return 4
    return -4


def score_func(a, b):
    """
    负分放大：不太差的替换(-1,-2)×2，很差的替换(≤-3)×3
    与 JS 版的 score() 完全一致
    """
    s = blosum_score(a, b)
    if s < 0:
        return s * 3 if s <= -3 else s * 2
    return s


def compute_pairwise_nw(ref_seq, query_seq, ref_anchors=None, ref_weights=None,
                         gap_open=-8, gap_extend=-2):
    """
    Needleman-Wunsch  pairwise 全局比对

    参数:
        ref_seq:   参考序列 (str)
        query_seq: 查询序列 (str)
        ref_anchors: { 0-based_pos: weight_multiplier } 特征锚点
        ref_weights: list[float] 或 array — 迭代精炼权重
        gap_open:   gap 开放罚分 (默认 -8)
        gap_extend: gap 延伸罚分 (默认 -2)

    返回:
        dict with keys:
            ref_display_pos:  ref 残基 → 比对列
            query_display_pos: query 残基 → 比对列
            ref_pos:          query → ref 映射（-1 = gap）
            match_pct:       相同残基百分比
            cols:            比对总列数
            offset:          query 相对 ref 的偏移
    """
    n, m = len(ref_seq), len(query_seq)
    if n == 0 or m == 0:
        return {
            'ref_display_pos': [], 'query_display_pos': [], 'ref_pos': [],
            'match_pct': 0, 'cols': 0, 'offset': 0
        }

    GAP_OPEN, GAP_EXTEND = gap_open, gap_extend

    # DP 矩阵：M=匹配, I=query gap, D=ref gap
    # 用 list of float 替代 Float64Array
    M = [[0.0] * (m + 1) for _ in range(n + 1)]
    I = [[0.0] * (m + 1) for _ in range(n + 1)]
    D = [[0.0] * (m + 1) for _ in range(n + 1)]
    tbM = [[0] * (m + 1) for _ in range(n + 1)]
    tbI = [[0] * (m + 1) for _ in range(n + 1)]
    tbD = [[0] * (m + 1) for _ in range(n + 1)]

    # 初始化
    NEG_INF = -1e9
    for j in range(1, m + 1):
        I[0][j] = GAP_OPEN + (j - 1) * GAP_EXTEND
        D[0][j] = NEG_INF
        M[0][j] = I[0][j]
        tbI[0][j] = 2
    for i in range(1, n + 1):
        D[i][0] = GAP_OPEN + (i - 1) * GAP_EXTEND
        I[i][0] = NEG_INF
        M[i][0] = D[i][0]
        tbD[i][0] = 1
    M[0][0] = 0
    I[0][0] = NEG_INF
    D[0][0] = NEG_INF

    # 填充 DP
    for i in range(1, n + 1):
        for j in range(1, m + 1):
            s = score_func(ref_seq[i - 1], query_seq[j - 1])

            # 特征锚点加权
            if ref_anchors and ref_anchors.get(i - 1) and s > 0:
                s *= ref_anchors[i - 1]
            # 迭代精炼权重
            if ref_weights is not None:
                s *= ref_weights[i - 1]

            # M: 从 M/I/D 对齐 + match/mismatch
            m_diag = M[i - 1][j - 1] + s
            i_diag = I[i - 1][j - 1] + s
            d_diag = D[i - 1][j - 1] + s
            m_best = max(m_diag, i_diag, d_diag)
            M[i][j] = m_best
            tbM[i][j] = 0 if m_best == m_diag else (1 if m_best == i_diag else 2)

            # I: gap in query
            i_open = M[i - 1][j] + GAP_OPEN
            i_ext = I[i - 1][j] + GAP_EXTEND
            if i_open >= i_ext:
                I[i][j] = i_open
                tbI[i][j] = 0
            else:
                I[i][j] = i_ext
                tbI[i][j] = 1

            # D: gap in ref (insertion in query)
            d_open = M[i][j - 1] + GAP_OPEN
            d_ext = D[i][j - 1] + GAP_EXTEND
            if d_open >= d_ext:
                D[i][j] = d_open
                tbD[i][j] = 0
            else:
                D[i][j] = d_ext
                tbD[i][j] = 1

    # Traceback
    steps = []
    i, j = n, m
    state = 0  # 0=M, 1=I, 2=D
    final_score = max(M[n][m], I[n][m], D[n][m])
    if final_score == I[n][m]:
        state = 1
    elif final_score == D[n][m]:
        state = 2

    while i > 0 or j > 0:
        # 边界安全：当 i==0 或 j==0 时无法继续查表，直接填充剩余 gap
        if i == 0:
            # 参考序列已耗尽，剩余的都是 query 插入（gap in ref / step 2）
            steps.append(2)
            j -= 1
            continue
        if j == 0:
            # query 序列已耗尽，剩余的都是 ref 残基（gap in query / step 1）
            steps.append(1)
            i -= 1
            continue
        if state == 0:
            prev = tbM[i][j]
            steps.append(0)
            i -= 1
            j -= 1
            state = prev
        elif state == 1:
            prev = tbI[i][j]
            steps.append(1)
            i -= 1
            state = 0 if prev == 0 else 1
        else:
            prev = tbD[i][j]
            steps.append(2)
            j -= 1
            state = 0 if prev == 0 else 2

    steps.reverse()

    # 从 traceback 重建映射
    ref_display_pos = []
    query_display_pos = []
    ref_pos = []
    col = 0
    ri, qi = 0, 0
    match_count = 0
    paired_count = 0

    for step in steps:
        if step == 0:  # match/mismatch
            ref_display_pos.append(col)
            query_display_pos.append(col)
            ref_pos.append(ri)
            if ref_seq[ri] == query_seq[qi]:
                match_count += 1
            paired_count += 1
            ri += 1
            qi += 1
            col += 1
        elif step == 1:  # gap in query
            ref_display_pos.append(col)
            ri += 1
            col += 1
        else:  # gap in ref (insertion in query)
            query_display_pos.append(col)
            ref_pos.append(-1)
            qi += 1
            col += 1

    match_pct = round(match_count / paired_count * 100) if paired_count > 0 else 0

    # 计算偏移
    offset = 0
    ri2, qi2 = 0, 0
    for step in steps:
        if step == 0:
            offset = qi2 - ri2
            break
        elif step == 1:
            ri2 += 1
        else:
            qi2 += 1

    return {
        'ref_display_pos': ref_display_pos,
        'query_display_pos': query_display_pos,
        'ref_pos': ref_pos,
        'match_pct': match_pct,
        'cols': col,
        'offset': offset,
        'final_score': final_score,  # NW 总得分，用于参数优化
    }


# ====== 多序列对齐（BAliBASE 评测用） ======

def read_fasta(filepath):
    """读取 FASTA / .tfa 文件，返回 [(name, sequence), ...]"""
    sequences = []
    current_name = ''
    current_seq = []
    with open(filepath, 'r') as f:
        for line in f:
            line = line.strip()
            if not line:
                continue
            if line.startswith('>'):
                if current_name:
                    sequences.append((current_name, ''.join(current_seq)))
                current_name = line[1:].split()[0]  # 取第一个 token 作为 name
                current_seq = []
            else:
                current_seq.append(line.upper())
    if current_name:
        sequences.append((current_name, ''.join(current_seq)))
    return sequences


def parse_fasta_with_gaps(filepath):
    """读取含 gap 的 FASTA 对齐文件，返回 (names, seqs_with_gaps)"""
    names = []
    seqs = []
    current_name = None
    current_seq = []
    with open(filepath) as f:
        for line in f:
            line = line.strip()
            if not line:
                continue
            if line.startswith('>'):
                if current_name:
                    names.append(current_name)
                    seqs.append(''.join(current_seq))
                current_name = line[1:].split()[0]
                current_seq = []
            else:
                current_seq.append(line.upper())
    if current_name:
        names.append(current_name)
        seqs.append(''.join(current_seq))
    return names, seqs


def write_msf(filepath, seqs_aligned, names):
    """
    以 GCG MSF 格式输出比对结果

    参数:
        filepath: 输出路径
        seqs_aligned: list of strings (已对齐的序列，长度一致)
        names: list of str (序列名称)
    """
    nseq = len(seqs_aligned)
    if nseq == 0:
        return
    alen = len(seqs_aligned[0])

    with open(filepath, 'w') as f:
        f.write('PileUp\n\n')
        f.write(f'   MSF: {alen:4d}  Type: P    Check:   0   ..\n\n')
        f.write(' Name: ref_1            oo  Len:')
        f.write(f'{alen:4d}  Check:   0  Weight:  10.0\n')
        f.write(' Name: ref_2            oo  Len:')
        f.write(f'{alen:4d}  Check:   0  Weight:  10.0\n')
        f.write('\n//\n\n')

        # 每行 50 个字符
        block_size = 50
        for start in range(0, alen, block_size):
            end = min(start + block_size, alen)
            for si in range(nseq):
                name_line = f'{names[si]:10s}'
                chunk = seqs_aligned[si][start:end]
                # 用 '.' 替代 gap 字符（部分格式需要）
                f.write(f'{name_line} {chunk}\n')
            f.write('\n')


def align_seqs_to_reference(sequences, gap_open=-8, gap_extend=-2,
                              ref_anchors=None):
    """
    多序列对齐：以第一条序列为参考，其余逐条 NW 对齐，
    然后列同步（与 JS 版 _runAlign 逻辑一致）

    参数:
        sequences: [(name, seq), ...]
        gap_open: gap 开放罚分
        gap_extend: gap 延伸罚分
        ref_anchors: 可选的特征锚点

    返回:
        aligned: [(name, aligned_seq), ...]
        stats: { 'match_pcts': [...], 'total_cols': int }
    """
    if len(sequences) < 2:
        return [(n, s) for n, s in sequences], {'match_pcts': [], 'total_cols': len(sequences[0][1]) if sequences else 0}

    ref_name, ref_seq = sequences[0]
    names = [n for n, _ in sequences]

    # ---- Round 1 ----
    results = []
    for idx in range(1, len(sequences)):
        q_name, q_seq = sequences[idx]
        res = compute_pairwise_nw(ref_seq, q_seq, ref_anchors=ref_anchors,
                                   gap_open=gap_open, gap_extend=gap_extend)
        results.append(res)

    # 扩展 ref display_pos：统计最大插入数
    extra_cols = [0] * len(ref_seq)
    for res in results:
        prev_ri = -1
        ins_count = 0
        for ri in res['ref_pos']:
            if ri >= 0:
                if ins_count > 0 and prev_ri >= 0:
                    for r in range(prev_ri, min(ri, len(ref_seq))):
                        extra_cols[r] = max(extra_cols[r], ins_count)
                prev_ri = ri
                ins_count = 0
            else:
                ins_count += 1

    ref_dp_ext = []
    shift = 0
    for ri in range(len(ref_seq)):
        ref_dp_ext.append(ri + shift)
        shift += extra_cols[ri]

    # 列同步（Round 1）
    all_query_dp = []
    for res in results:
        rp = res['ref_pos']
        new_dp = [0] * len(rp)
        # 对齐残基固定到 ref 原始索引
        for qi, ri in enumerate(rp):
            if ri >= 0 and ri < len(ref_dp_ext):
                new_dp[qi] = ref_dp_ext[ri]
        # 插入残基均匀插空
        for qi, ri in enumerate(rp):
            if ri >= 0:
                continue
            left_qi = qi - 1
            while left_qi >= 0 and rp[left_qi] < 0:
                left_qi -= 1
            right_qi = qi + 1
            while right_qi < len(rp) and rp[right_qi] < 0:
                right_qi += 1
            if left_qi >= 0 and right_qi < len(rp):
                left_col = new_dp[left_qi]
                right_col = new_dp[right_qi]
                ins_cnt = right_qi - left_qi - 1
                if ins_cnt > 0 and right_col - left_col > ins_cnt:
                    step = (right_col - left_col) / (ins_cnt + 1)
                    new_dp[qi] = round(left_col + step * (qi - left_qi))
                else:
                    new_dp[qi] = round(left_col + (right_col - left_col) * (qi - left_qi) / (right_qi - left_qi + 1))
            elif left_qi >= 0:
                new_dp[qi] = new_dp[left_qi] + (qi - left_qi)
            elif right_qi < len(rp):
                new_dp[qi] = new_dp[right_qi] - (right_qi - qi)
            else:
                new_dp[qi] = 0
        all_query_dp.append(new_dp)

    # ---- 迭代精炼权重 ----
    iter_weights = [1.0] * len(ref_seq)
    for ri in range(len(ref_seq)):
        scores = []
        for res_seq_idx, res in enumerate(results):
            qi = -1
            for t, r in enumerate(res['ref_pos']):
                if r == ri:
                    qi = t
                    break
            if qi is not None and qi >= 0:
                q_seq = sequences[res_seq_idx + 1][1]
                if qi < len(q_seq):
                    s = blosum_score(ref_seq[ri], q_seq[qi])
                    scores.append(s)
        if scores:
            avg = sum(scores) / len(scores)
            iter_weights[ri] = max(0.5, min(3.0, (avg + 4) / 4))
        else:
            iter_weights[ri] = 1.0

    # ---- Round 2: 使用迭代权重重新比对 ----
    results2 = []
    for idx in range(1, len(sequences)):
        q_name, q_seq = sequences[idx]
        res = compute_pairwise_nw(ref_seq, q_seq, ref_anchors=ref_anchors,
                                   ref_weights=iter_weights,
                                   gap_open=gap_open, gap_extend=gap_extend)
        results2.append(res)

    # 扩展 ref display_pos（Round 2）
    extra_cols2 = [0] * len(ref_seq)
    for res in results2:
        prev_ri = -1
        ins_count = 0
        for ri in res['ref_pos']:
            if ri >= 0:
                if ins_count > 0 and prev_ri >= 0:
                    for r in range(prev_ri, min(ri, len(ref_seq))):
                        extra_cols2[r] = max(extra_cols2[r], ins_count)
                prev_ri = ri
                ins_count = 0
            else:
                ins_count += 1

    ref_dp_final = []
    shift = 0
    for ri in range(len(ref_seq)):
        ref_dp_final.append(ri + shift)
        shift += extra_cols2[ri]
    total_cols = ref_dp_final[-1] + 1 if ref_dp_final else 0

    # 列同步（Round 2）
    match_pcts = []
    aligned_seqs = []
    ref_columns = {}  # ref_dp_final[ri] = dp; 逆映射
    for ri, dp in enumerate(ref_dp_final):
        ref_columns[dp] = ri

    # ref 序列
    ref_aligned = ['-'] * total_cols
    for ri, dp in enumerate(ref_dp_final):
        ref_aligned[dp] = ref_seq[ri]
    aligned_seqs.append((names[0], ''.join(ref_aligned)))

    for seq_idx, res in enumerate(results2):
        rp = res['ref_pos']
        new_dp = [0] * len(rp)
        for qi, ri in enumerate(rp):
            if ri >= 0 and ri < len(ref_dp_final):
                new_dp[qi] = ref_dp_final[ri]

        for qi, ri in enumerate(rp):
            if ri >= 0:
                continue
            left_qi = qi - 1
            while left_qi >= 0 and rp[left_qi] < 0:
                left_qi -= 1
            right_qi = qi + 1
            while right_qi < len(rp) and rp[right_qi] < 0:
                right_qi += 1
            if left_qi >= 0 and right_qi < len(rp):
                left_col = new_dp[left_qi]
                right_col = new_dp[right_qi]
                ins_cnt = right_qi - left_qi - 1
                if ins_cnt > 0 and right_col - left_col > ins_cnt:
                    step_ = (right_col - left_col) / (ins_cnt + 1)
                    new_dp[qi] = round(left_col + step_ * (qi - left_qi))
                else:
                    new_dp[qi] = round(left_col + (right_col - left_col) * (qi - left_qi) / (right_qi - left_qi + 1))
            elif left_qi >= 0:
                new_dp[qi] = new_dp[left_qi] + (qi - left_qi)
            elif right_qi < len(rp):
                new_dp[qi] = new_dp[right_qi] - (right_qi - qi)
            else:
                new_dp[qi] = 0

        # 用 new_dp 构建对齐序列
        q_seq = sequences[seq_idx + 1][1]
        q_aligned = ['-'] * total_cols
        match_count = 0
        paired_count = 0
        for qi, dp in enumerate(new_dp):
            if dp < total_cols:
                q_aligned[dp] = q_seq[qi]
                if dp < len(ref_aligned):
                    paired_count += 1
                    if ref_aligned[dp] == q_seq[qi]:
                        match_count += 1
        aligned_seqs.append((names[seq_idx + 1], ''.join(q_aligned)))
        match_pcts.append(round(match_count / paired_count * 100) if paired_count > 0 else 0)

    return aligned_seqs, {
        'match_pcts': match_pcts,
        'total_cols': total_cols,
    }


# ====== 自适应优化（v2: 基于 2 轮 NW 总分的评估） ======

# 精简参数网格：聚焦有希望的严格区间
OPTIM_GRID = [
    {'open': -8,  'extend': -2, 'label': '默认'},
    {'open': -10, 'extend': -2, 'label': '严格'},
    {'open': -12, 'extend': -3, 'label': '超严格'},
    {'open': -10, 'extend': -3, 'label': '开缝/延长皆严'},
    {'open': -14, 'extend': -2, 'label': '非常严格'},
]


def evaluate_alignment_score(aligned_seqs):
    """
    评估对齐质量：所有 pairwise BLOSUM 得分之和
    得分越高 = 对齐越保守 = 质量越好
    """
    names = [n for n, _ in aligned_seqs]
    seqs = dict(aligned_seqs)
    total_cols = len(aligned_seqs[0][1])
    total_score = 0
    n_pairs = 0

    for col in range(total_cols):
        residues = []
        for name in names:
            c = seqs[name][col]
            if c != '-':
                residues.append(c)
        # 对该列所有 pair 求 BLOSUM 分
        for i in range(len(residues)):
            for j in range(i + 1, len(residues)):
                total_score += blosum_score(residues[i], residues[j])
                n_pairs += 1

    return total_score / max(1, n_pairs)


def optimize_gap_parameters_v2(sequences):
    """
    自适应优化 v2：用 2 轮 NW 跑 5 组参数，选平均 BLOSUM 分最高的

    返回: (gap_open, gap_extend, label, score)
    """
    best_score = -float('inf')
    best_params = (-8, -2, '默认', 0)

    for param in OPTIM_GRID:
        try:
            aligned, stats = align_seqs_to_reference(
                sequences, gap_open=param['open'], gap_extend=param['extend'])
            score = evaluate_alignment_score(aligned)
            if score > best_score:
                best_score = score
                best_params = (param['open'], param['extend'], param['label'], score)
        except Exception:
            continue

    return best_params


def align_seqs_adaptive_v2(sequences):
    """
    自适应对齐 v2：用 optimize_gap_parameters_v2 选出最佳参数后跑 2 轮 NW

    返回: (aligned, stats, params)
    """
    best_open, best_extend, label, _ = optimize_gap_parameters_v2(sequences)
    aligned, stats = align_seqs_to_reference(sequences,
                                              gap_open=best_open,
                                              gap_extend=best_extend)
    stats['gap_open'] = best_open
    stats['gap_extend'] = best_extend
    stats['gap_label'] = label
    return aligned, stats, (best_open, best_extend, label)


# ====== Guide Tree 渐进式对齐 ======

def compute_pairwise_identity(seq1, seq2):
    """快速 pairwise 一致性计算（简化版 NW，仅用于 GT 排序）"""
    # 限制最长 500aa 以防超长序列
    s1 = seq1[:500]; s2 = seq2[:500]
    n, m = len(s1), len(s2)
    # 简单 DP：match=1, mismatch=-1, gap=-2
    dp = [[0]*(m+1) for _ in range(n+1)]
    for j in range(1,m+1): dp[0][j] = -2*j
    for i in range(1,n+1): dp[i][0] = -2*i
    for i in range(1,n+1):
        for j in range(1,m+1):
            s = 1 if s1[i-1]==s2[j-1] else -1
            dp[i][j] = max(dp[i-1][j-1]+s, dp[i-1][j]-2, dp[i][j-1]-2)
    # 回溯计数 matches
    i,j=n,m; matches=0; alen=0
    while i>0 or j>0:
        if i>0 and j>0 and dp[i][j]==dp[i-1][j-1]+(1 if s1[i-1]==s2[j-1] else -1):
            alen+=1
            if s1[i-1]==s2[j-1]: matches+=1
            i-=1; j-=1
        elif i>0 and dp[i][j]==dp[i-1][j]-2:
            alen+=1; i-=1
        else:
            alen+=1; j-=1
    return matches/max(1,alen)


def build_guide_tree(sequences):
    """
    构建 guide tree（基于 UPGMA 的序列顺序）

    参数:
        sequences: [(name, seq), ...]

    返回:
        ordered_indices: list of int — 按渐进式对齐顺序排列的序列索引
        (第一个是对齐的参考，后续依次加入)
    """
    n = len(sequences)
    if n <= 2:
        return list(range(n))

    # 1. 计算所有 pairwise 距离矩阵（1 - identity）
    dist = [[0.0] * n for _ in range(n)]
    for i in range(n):
        for j in range(i + 1, n):
            dist[i][j] = 1.0 - compute_pairwise_identity(sequences[i][1], sequences[j][1])
            dist[j][i] = dist[i][j]

    # 2. 找中心序列（到其他序列总距离最小）
    total_dist = [sum(dist[i]) for i in range(n)]
    center = min(range(n), key=lambda i: total_dist[i])

    # 3. 按到中心的距离排序（近→远）
    order = sorted([i for i in range(n) if i != center],
                   key=lambda i: dist[center][i])

    return [center] + order


def align_seqs_guide_tree(sequences, gap_open=-8, gap_extend=-2):
    """
    Guide tree 渐进式对齐

    1. 计算 pairwise 距离矩阵
    2. 找中心序列（到其他序列总距离最小）
    3. 按到中心的距离从近到远排列
    4. 以中心序列为参考，一次性 2 轮 NW 对齐

    （GT 仅影响参考选取和顺序，不做 O(n²) 逐次重建）
    """
    if len(sequences) < 2:
        return [(n, s) for n, s in sequences], \
               {'match_pcts': [], 'total_cols': len(sequences[0][1]) if sequences else 0}

    order = build_guide_tree(sequences)
    ordered_seqs = [sequences[i] for i in order]
    return align_seqs_to_reference(ordered_seqs, gap_open=gap_open, gap_extend=gap_extend)
