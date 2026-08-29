"""
baliscore.py — BAliBASE SP/TC 评分引擎（Python 实现）
基于 BAliBASE 官方 bali_score.c 的算法逻辑重实现

SP (Sum-of-Pairs): 每对序列在核心区域正确对齐的比例
TC (Total Column):  所有序列在核心区域完全正确对齐的列比例

参考: Thompson, Plewniak & Poch (1999) Bioinformatics 15:87-88
bali_score 源码: ftp://ftp-igbmc.u-strasbg.fr/pub/BAliBASE/
"""

import re
import xml.etree.ElementTree as ET


def read_msf(filepath):
    """
    读取 GCG MSF 格式的比对文件，返回 {name: aligned_sequence}
    """
    seqs = {}
    current_name = None
    current_seq = []
    in_seq_section = False

    with open(filepath, 'r') as f:
        for line in f:
            line = line.rstrip()
            if not line:
                continue

            # MSF 头部，包含序列名和长度信息
            if line.startswith(' Name:'):
                parts = line.split()
                if len(parts) >= 2:
                    name = parts[1].strip()
                    # 如果是 'ref_1', 'ref_2' 这种占位名，后面从 FASTA 头获取真实名字
                    seqs[name] = ''
                continue

            # 数据段开始标记
            if line.strip() == '//':
                in_seq_section = True
                continue

            if not in_seq_section:
                continue

            # 序列名开头（MSF 格式中每行以序列名开头）
            if len(line) > 10 and not line[0].isspace():
                name = line[:10].strip()
                seq_chunk = line[10:].strip()
                if name:
                    if name not in seqs:
                        seqs[name] = ''
                    seqs[name] += seq_chunk.upper()

    return seqs


def read_fasta_aligned(filepath):
    """
    读取 FASTA 格式的比对文件（所有序列已对齐，长度相同）
    返回 {name: sequence}
    """
    seqs = {}
    current_name = ''
    current_seq = []
    with open(filepath, 'r') as f:
        for line in f:
            line = line.strip()
            if not line:
                continue
            if line.startswith('>'):
                if current_name:
                    seqs[current_name] = ''.join(current_seq)
                current_name = line[1:].split()[0]
                current_seq = []
            else:
                current_seq.append(line.upper())
        if current_name:
            seqs[current_name] = ''.join(current_seq)
    return seqs


def parse_alignment_xml(filepath):
    """
    解析 BAliBASE XML 参考比对文件

    返回:
        ref_seqs: {name: sequence} 参考比对序列（已对齐）
        core_blocks: list of (start_col, end_col) 核心块区域（0-based, inclusive）
        all_names: list of str 序列名列表（按出现顺序）
    """
    tree = ET.parse(filepath)
    root = tree.getroot()

    # 定位 <alignment> 标签
    # XML 可能有 namespace 或嵌套
    aln = root.find('.//alignment')
    if aln is None:
        aln = root

    ref_seqs = {}
    all_names = []
    for seq_elem in aln.findall('sequence'):
        name_elem = seq_elem.find('seq-name')
        data_elem = seq_elem.find('seq-data')
        if name_elem is not None and data_elem is not None:
            name = name_elem.text.strip()
            seq = data_elem.text.strip().upper()
            ref_seqs[name] = seq
            all_names.append(name)

    # 解析 core block
    colsco = aln.find('.//column-score')
    core_columns = []
    if colsco is not None:
        data_elem = colsco.find('colsco-data')
        if data_elem is not None:
            scores = data_elem.text.strip().split()
            # 1 = core block, 0 = gap region, -1 = non-core
            i = 0
            while i < len(scores):
                if scores[i] == '1':
                    start = i
                    while i < len(scores) and scores[i] == '1':
                        i += 1
                    core_columns.append((start, i - 1))
                else:
                    i += 1

    return ref_seqs, core_columns, all_names


def calculate_scores(ref_seqs, core_blocks, test_seqs):
    """
    计算 SP 和 TC 分数

    参数:
        ref_seqs:  {name: aligned_seq} 参考比对
        core_blocks: [(start, end)] 核心块列区间 (0-based, inclusive)
        test_seqs:  {name: aligned_seq} 待评估比对

    返回:
        sp_score: float (0-1)
        tc_score: float (0-1)
        details: dict with breakdown
    """
    # 获取共同的序列名（交集）
    common_names = [n for n in ref_seqs if n in test_seqs]

    if len(common_names) < 2:
        return 0.0, 0.0, {'error': 'not enough common sequences'}

    # 为每条 test 序列构建一个 "参考比对列 → test 比对列" 的映射
    # 方法：对于 test 序列中的每个残基（非gap），找到它对应的参考比对列
    test_col_map = {}  # {name: {ref_col: test_col}}
    for name in common_names:
        test_seq = test_seqs[name]
        ref_seq = ref_seqs[name]

        # 找到 test 序列中每个非gap残基在 test 中对应的列位置
        # key=残基序号(从0开始), value=test对齐列位置
        test_col_for_idx = {}
        tcol = 0
        for i, c in enumerate(test_seq):
            if c != '-':
                test_col_for_idx[tcol] = i
                tcol += 1

        # 找到 ref 序列中每个非gap残基在 ref 中对应的列位置
        ref_idx_for_col = {}  # {ref_column: residue_index_in_ref_sequence}
        total_cols = len(ref_seq)
        for col in range(total_cols):
            if ref_seq[col] != '-':
                # 计算这是 ref 序列的第几个非gap残基
                idx = sum(1 for c in ref_seq[:col] if c != '-')
                ref_idx_for_col[col] = idx

        # 现在构建 ref_col → test_col 映射
        # 对于 ref 中每个列 col，如果有一个非gap残基，找到这个残基在 test 中对应的列
        test_ref_map = {}
        for col in range(total_cols):
            if ref_seq[col] != '-':
                # 这个 ref 残基在原始序列中的索引
                ri = ref_idx_for_col[col]
                # 同样位置（相同索引）的残基在 test 中的列
                if ri in test_col_for_idx:
                    test_ref_map[col] = test_col_for_idx[ri]

        test_col_map[name] = test_ref_map

    # 计算 SP 和 TC
    total_pairs = 0
    correct_pairs = 0
    total_core_cols = 0
    correct_cols = 0

    for start_col, end_col in core_blocks:
        for col in range(start_col, end_col + 1):
            # 检查该列是否是纯 gap（所有序列都是 gap）——不计入评分
            has_residue = False
            for name in common_names:
                if col < len(ref_seqs[name]):
                    if ref_seqs[name][col] != '-':
                        has_residue = True
                        break
            if not has_residue:
                # 跳过全 gap 列（实际上 core block 不应该有全 gap 列）
                continue

            total_core_cols += 1

            # 获取该列所有非 gap 的序列
            residues = []  # [(name, ref_residue), ...]
            for name in common_names:
                if col < len(ref_seqs[name]) and ref_seqs[name][col] != '-':
                    residues.append((name, ref_seqs[name][col]))

            # 计算 SP 分数：所有 pair
            col_pairs = 0
            col_correct = 0
            for i in range(len(residues)):
                for j in range(i + 1, len(residues)):
                    ni = residues[i][0]
                    nj = residues[j][0]
                    col_pairs += 1

                    # 检查这两个残基在 test 中是否在同一列
                    ti = test_col_map[ni].get(col)
                    tj = test_col_map[nj].get(col)

                    if ti is not None and tj is not None and ti == tj:
                        col_correct += 1

            total_pairs += col_pairs
            correct_pairs += col_correct

            # 检查 TC：该列所有 pair 都正确
            if col_pairs > 0 and col_correct == col_pairs:
                correct_cols += 1

    sp_score = correct_pairs / total_pairs if total_pairs > 0 else 0.0
    tc_score = correct_cols / total_core_cols if total_core_cols > 0 else 0.0

    details = {
        'total_pairs': total_pairs,
        'correct_pairs': correct_pairs,
        'total_core_cols': total_core_cols,
        'correct_cols': correct_cols,
        'n_sequences': len(common_names),
        'core_blocks': len(core_blocks),
    }

    return sp_score, tc_score, details
