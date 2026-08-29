"""
Stage 2 — 完整评测管线（单测试例）

流程：
  1. 从 .tfa 读取原始序列
  2. 调用 NW 算法进行多序列对齐
  3. 输出 .msf 格式
  4. 从 .xml 读取参考对齐和核心区域
  5. 计算 SP/TC 分数
  6. 输出详细报告

使用方法：
  python stage2_pipeline.py
"""

import os
import sys

# 将上级目录加入 path
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

from nwalign import read_fasta, align_seqs_to_reference, write_msf
from baliscore import parse_alignment_xml, calculate_scores


def format_msf_header(msf_path, seqs, names, total_cols):
    """生成标准的 MSF 头部（bali_score 兼容格式）"""
    nseq = len(seqs)
    with open(msf_path, 'w') as f:
        f.write('PileUp\n\n')
        f.write(f'   MSF: {total_cols:4d}  Type: P    Check:   0   ..\n\n')
        for i, name in enumerate(names):
            f.write(f' Name: {name:12s}  oo  Len: {total_cols:4d}  Check:   0  Weight:  10.0\n')
        f.write('\n//\n\n')

        block_size = 50
        for start in range(0, total_cols, block_size):
            end = min(start + block_size, total_cols)
            for si in range(nseq):
                name_line = f'{names[si]:12s}'
                chunk = seqs[si][start:end]
                f.write(f'{name_line}{chunk}\n')
            f.write('\n')


def run_single_test(tfa_path, xml_path, output_dir):
    """对单个 BAliBASE 测试例运行完整评测流程"""
    test_name = os.path.basename(tfa_path).replace('.tfa', '')
    print(f'\n{"=" * 60}')
    print(f'  测试例: {test_name}')
    print(f'  {"=" * 60}')

    # 1. 读取原始序列
    sequences = read_fasta(tfa_path)
    print(f'  序列数量: {len(sequences)}')
    for name, seq in sequences:
        print(f'    {name:12s}: {len(seq)} aa')

    # 2. NW 多序列对齐
    print(f'\n  正在对齐...')
    aligned_seqs, stats = align_seqs_to_reference(sequences)
    print(f'  对齐完成: {stats["total_cols"]} 列')
    print(f'  各序列 match%: {[f"{m}%" for m in stats["match_pcts"]]}')

    # 3. 输出 MSF
    os.makedirs(output_dir, exist_ok=True)
    names = [n for n, _ in aligned_seqs]
    seqs_aligned = [s for _, s in aligned_seqs]
    msf_path = os.path.join(output_dir, f'{test_name}_test.msf')
    format_msf_header(msf_path, seqs_aligned, names, stats['total_cols'])
    print(f'  MSF 输出: {msf_path}')

    # 4. 从 XML 读取参考对齐
    print(f'  参考对齐: {os.path.basename(xml_path)}')
    ref_seqs, core_blocks, ref_names = parse_alignment_xml(xml_path)
    print(f'  参考序列: {len(ref_seqs)} 条, 核心块: {len(core_blocks)} 个')

    # 5. 计算 SP/TC 分数
    # 将对齐序列转为 dict 格式
    test_seqs_dict = {}
    for i, name in enumerate(names):
        test_seqs_dict[name] = seqs_aligned[i]
    sp, tc, details = calculate_scores(ref_seqs, core_blocks, test_seqs_dict)

    # 6. 输出报告
    print(f'\n  {"=" * 60}')
    print(f'  📊 评分结果')
    print(f'  {"=" * 60}')
    print(f'  SP 分数 (Sum-of-Pairs):   {sp:.4f}  ({details["correct_pairs"]}/{details["total_pairs"]})')
    print(f'  TC 分数 (Total Column):    {tc:.4f}  ({details["correct_cols"]}/{details["total_core_cols"]})')
    print(f'  核心区域列数:              {details["total_core_cols"]}')
    print(f'  核心块数量:                {details["core_blocks"]}')
    print(f'  参与评分的序列数:          {details["n_sequences"]}')

    return {
        'test_name': test_name,
        'sp': sp,
        'tc': tc,
        'details': details,
        'n_seqs': len(sequences),
        'total_cols': stats['total_cols'],
    }


def main():
    script_dir = os.path.dirname(os.path.abspath(__file__))
    base_dir = os.path.normpath(os.path.join(script_dir, '..', 'BALiBASE',
                                              'BAliBASE_R1-5', 'bb3_release'))

    # 选择测试例：BB11001（RV11, 4条序列, 最小）
    tfa_path = os.path.join(base_dir, 'RV11', 'BB11001.tfa')
    xml_path = os.path.join(base_dir, 'RV11', 'BB11001.xml')

    if not os.path.exists(tfa_path):
        print(f'❌ 找不到 {tfa_path}')
        sys.exit(1)
    if not os.path.exists(xml_path):
        print(f'❌ 找不到 {xml_path}')
        sys.exit(1)

    output_dir = os.path.join(script_dir, 'output')
    result = run_single_test(tfa_path, xml_path, output_dir)

    print(f'\n  Stage 2 完成! 结果摘要:')
    print(f'    SP = {result["sp"]:.4f}  TC = {result["tc"]:.4f}')


if __name__ == '__main__':
    main()
