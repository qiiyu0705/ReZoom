"""
Stage 1 验证脚本 — 移植正确性验证

使用 BB11001（4 条序列）验证 Python NW 与 JS 版结果一致。

输出：
  1. 控制台打印每对序列的 pairwise 比对详情
  2. 生成 BB11001_aligned.msf（Python 版本的多序列对齐结果）
  3. 生成 BB11001_aligned.fasta（FASTA 格式，可直接拖入 ProteinVisualizer）
  4. 对比统计摘要

使用方法：
  python stage1_verify.py

你可以用 ProteinVisualizer 加载 BB11001.tfa 然后点"自动对齐"，
再对比这里输出的 MSF/FASTA 文件，看结果是否一致。
"""

import os
import sys

# 将上级目录加入 path 以便导入 nwalign
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

from nwalign import (
    read_fasta, compute_pairwise_nw, align_seqs_to_reference, write_msf
)


def print_pairwise_alignment(ref_name, ref_seq, q_name, q_seq, result):
    """以易读格式打印 pairwise 比对结果"""
    rdp = result['ref_display_pos']
    qdp = result['query_display_pos']
    rp = result['ref_pos']

    # 构建比对字符串
    total_cols = result['cols']
    ref_aligned = ['-'] * total_cols
    qry_aligned = ['-'] * total_cols
    mid_row = [' '] * total_cols

    # 填充 ref
    for ri, col in enumerate(rdp):
        ref_aligned[col] = ref_seq[ri]

    # 填充 query
    for qi, col in enumerate(qdp):
        qry_aligned[col] = q_seq[qi]

    # 匹配标记
    for col in range(total_cols):
        if ref_aligned[col] != '-' and qry_aligned[col] != '-':
            if ref_aligned[col] == qry_aligned[col]:
                mid_row[col] = '|'
            elif blosum_score(ref_aligned[col], qry_aligned[col]) > 0:
                mid_row[col] = ':'
            elif blosum_score(ref_aligned[col], qry_aligned[col]) == 0:
                mid_row[col] = '.'
            else:
                mid_row[col] = ' '

    ref_str = ''.join(ref_aligned)
    qry_str = ''.join(qry_aligned)
    mid_str = ''.join(mid_row)

    # 分行打印（每行 60 列）
    block = 60
    print(f"\n  {ref_name} vs {q_name}  (match={result['match_pct']}%, cols={total_cols})")
    print(f"  {'=' * 60}")
    for start in range(0, total_cols, block):
        end = min(start + block, total_cols)
        print(f"  ref:  {ref_str[start:end]}")
        print(f"       {mid_str[start:end]}")
        print(f"  qry:  {qry_str[start:end]}")
        print()


def compare_with_reference(aligned_seqs, ref_msf_path):
    """
    简单比较我们的对齐结果与 BAliBASE 参考 MSF 的列数差异
    （精确的 SP/TC 计算由 Stage 2 的 bali_score 完成）
    """
    print(f"\n  {'=' * 60}")
    print(f"  📊 与 BAliBASE 参考对比")
    print(f"  {'=' * 60}")

    ref_seqs = read_fasta(ref_msf_path.replace('.msf', '.tfa'))
    print(f"  参考测试例:    {os.path.basename(ref_msf_path)}")
    print(f"  序列数量:      {len(aligned_seqs)}")
    print(f"  对齐列数:      {len(aligned_seqs[0][1])}")
    print(f"  各序列长度一致: {'✅' if len(set(len(s) for _, s in aligned_seqs)) == 1 else '❌'}")

    for name, seq in aligned_seqs:
        gap_count = seq.count('-')
        print(f"  {name:12s}: {len(seq)} 列 (gap: {gap_count})")

    print(f"\n  💡 下一步: 打开 ProteinVisualizer，加载 {ref_msf_path.replace('.msf', '.tfa')}")
    print(f"     点自动对齐后，将结果与此处输出的 MSF 文件对比")
    print(f"     Stage 2 将用 bali_score 精确计算 SP/TC 分数\n")


def main():
    print("=" * 60)
    print("  Stage 1 — NW 移植正确性验证")
    print("  测试例: BB11001 (RV11, 4条 HMG-box 蛋白)")
    print("=" * 60)

    # 路径
    script_dir = os.path.dirname(os.path.abspath(__file__))
    tfa_path = os.path.join(script_dir, '..', 'BALiBASE', 'BAliBASE_R1-5',
                            'bb3_release', 'RV11', 'BB11001.tfa')
    tfa_path = os.path.normpath(tfa_path)

    if not os.path.exists(tfa_path):
        print(f"\n❌ 找不到 {tfa_path}")
        print("请确认 BAliBASE 文件已解压到正确位置。")
        sys.exit(1)

    # 读取序列
    sequences = read_fasta(tfa_path)
    print(f"\n  读取 {len(sequences)} 条序列:")
    for name, seq in sequences:
        print(f"    {name:12s}: {len(seq)} aa")

    # ---- 1. Pairwise 比对验证 ----
    print(f"\n\n  {'=' * 60}")
    print(f"  1. Pairwise NW 比对（参考: {sequences[0][0]}）")
    print(f"  {'=' * 60}")

    ref_name, ref_seq = sequences[0]
    for idx in range(1, len(sequences)):
        q_name, q_seq = sequences[idx]
        result = compute_pairwise_nw(ref_seq, q_seq)
        print_pairwise_alignment(ref_name, ref_seq, q_name, q_seq, result)

    # ---- 2. 多序列对齐 ----
    print(f"\n  {'=' * 60}")
    print(f"  2. 多序列对齐（两轮迭代精炼）")
    print(f"  {'=' * 60}")

    aligned_seqs, stats = align_seqs_to_reference(sequences)
    print(f"\n  总列数: {stats['total_cols']}")
    print(f"  各序列 match%: {stats['match_pcts']}")

    # 输出 MSF
    output_dir = os.path.join(script_dir, 'output')
    os.makedirs(output_dir, exist_ok=True)

    msf_path = os.path.join(output_dir, 'BB11001_aligned.msf')
    names = [n for n, _ in aligned_seqs]
    seqs = [s for _, s in aligned_seqs]
    write_msf(msf_path, seqs, names)

    # 同时输出 FASTA（方便拖入 ProteinVisualizer 直接查看）
    fasta_path = os.path.join(output_dir, 'BB11001_aligned.fasta')
    with open(fasta_path, 'w') as f:
        for name, seq in aligned_seqs:
            f.write(f'>{name}\n')
            for s in range(0, len(seq), 80):
                f.write(seq[s:s+80] + '\n')

    print(f"\n  📄 输出文件:")
    print(f"     {msf_path}")
    print(f"     {fasta_path}")
    print(f"     打开 ProteinVisualizer，把 BB11001_aligned.fasta 拖进去即可查看")

    # ---- 3. 与 BAliBASE 参考简单对比 ----
    ref_msf_path = os.path.join(script_dir, '..', 'BALiBASE', 'BAliBASE_R1-5',
                                'bb3_release', 'RV11', 'BB11001.msf')
    ref_msf_path = os.path.normpath(ref_msf_path)
    compare_with_reference(aligned_seqs, ref_msf_path)


def blosum_score(a, b):
    """本地引用用于显示"""
    from nwalign import blosum_score as bs
    return bs(a, b)


if __name__ == '__main__':
    main()
