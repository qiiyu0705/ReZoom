"""
Stage 3 全量评测（可切换方法）

用法：
  python stage3_compare.py baseline        # 默认 (-8,-2)
  python stage3_compare.py strict          # 严格 (-12,-3)
  python stage3_compare.py guide_tree      # Guide Tree + 默认参数
  python stage3_compare.py gt_strict       # Guide Tree + 严格参数
  python stage3_compare.py all             # 跑全部四种
"""

import os
import sys
import csv
import time
from collections import defaultdict

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

from nwalign import read_fasta, align_seqs_to_reference, align_seqs_guide_tree
from baliscore import parse_alignment_xml, calculate_scores

RV_NAMES = {
    'RV11': 'Ref1 — <20% identity',
    'RV12': 'Ref1 — 20-40% identity',
    'RV20': 'Ref2 — Families+Orphans',
    'RV30': 'Ref3 — Subfamilies <25%',
    'RV40': 'Ref4 — N/C-extensions',
    'RV50': 'Ref5 — Internal repeats',
}


def run_test(tfa_path, xml_path, method='baseline'):
    """运行单个测试例，method: baseline|strict|guide_tree|gt_strict"""
    test_name = os.path.basename(tfa_path).replace('.tfa', '')
    try:
        sequences = read_fasta(tfa_path)
        if len(sequences) < 2:
            return test_name, None, None, len(sequences), 0, 0, 'less than 2 sequences'

        gap_open, gap_extend = {
            'baseline': (-8, -2),
            'strict': (-12, -3),
            'guide_tree': (-8, -2),
            'gt_strict': (-12, -3),
            'strict_16': (-16, -3),
            'gt_strict_16': (-16, -3),
            'strict_18': (-18, -3),
            'gt_strict_18': (-18, -3),
            'strict_24': (-24, -4.0),
            'gt_strict_24': (-24, -4.0),
        }[method]

        if method in ('guide_tree', 'gt_strict', 'gt_strict_16', 'gt_strict_18', 'gt_strict_24'):
            aligned_seqs, stats = align_seqs_guide_tree(sequences,
                                                         gap_open=gap_open,
                                                         gap_extend=gap_extend)
        else:
            aligned_seqs, stats = align_seqs_to_reference(sequences,
                                                           gap_open=gap_open,
                                                           gap_extend=gap_extend)

        names = [n for n, _ in aligned_seqs]
        seqs = [s for _, s in aligned_seqs]
        test_seqs_dict = dict(aligned_seqs)

        ref_seqs, core_blocks, _ = parse_alignment_xml(xml_path)
        sp, tc, details = calculate_scores(ref_seqs, core_blocks, test_seqs_dict)
        return test_name, sp, tc, len(sequences), stats['total_cols'], details['total_core_cols'], None
    except Exception as e:
        return test_name, None, None, 0, 0, 0, str(e)


METHOD_LABELS = {
    'baseline': 'Baseline (-8,-2)',
    'strict': 'Strict (-12,-3)',
    'guide_tree': 'Guide Tree (-8,-2)',
    'gt_strict': 'Guide Tree (-12,-3)',
    'strict_16': 'Strict (-16,-3)',
    'gt_strict_16': 'Guide Tree (-16,-3)',
    'strict_18': 'Strict (-18,-3)',
    'gt_strict_18': 'Guide Tree (-18,-3)',
    'strict_24': 'Strict (-24,-4)',
    'gt_strict_24': 'Guide Tree (-24,-4.0)',
}


def run_batch(method, base_dir, output_dir):
    label = METHOD_LABELS[method]
    print(f'\n{"=" * 60}')
    print(f'  方法: {label}')
    print(f'  {"=" * 60}')

    test_cases = []
    for rv in ['RV11', 'RV12', 'RV20', 'RV30', 'RV40', 'RV50']:
        rv_dir = os.path.join(base_dir, rv)
        if not os.path.isdir(rv_dir):
            continue
        for f in sorted(os.listdir(rv_dir)):
            if f.endswith('.tfa'):
                base = f[:-4]
                xml_path = os.path.join(rv_dir, base + '.xml')
                if os.path.exists(xml_path):
                    test_cases.append((rv, os.path.join(rv_dir, f), xml_path))

    results = []
    success, failed = 0, 0
    start_time = time.time()
    total = len(test_cases)

    # 读取已有结果（支持断点续跑）
    suffix = method
    csv_path = os.path.join(output_dir, f'balibase_r1-5_{suffix}.csv')
    existing_tests = set()
    completed_count = 0
    if os.path.exists(csv_path):
        with open(csv_path) as f:
            for row in csv.DictReader(f):
                existing_tests.add((row['RV'], row['Test']))
                if row['SP'] and row['SP'].strip():
                    completed_count += 1
        print(f'  🔄 发现已有结果: {completed_count} 例完成, 跳过续跑')
    else:
        # 新建 CSV 写表头
        with open(csv_path, 'w', newline='') as f:
            csv.writer(f).writerow(['RV', 'Test', 'SP', 'TC', 'N_Seqs', 'Aligned_Cols', 'Core_Cols', 'Error'])
            f.flush()

    # 增量 CSV：打开追加模式
    with open(csv_path, 'a', newline='') as csvfile:
        writer = csv.writer(csvfile)
        for idx, (rv, tfa_path, xml_path) in enumerate(test_cases):
            name = os.path.basename(tfa_path).replace('.tfa', '')
            
            # 跳过已有结果
            if (rv, name) in existing_tests:
                continue
            
            t_start = time.time()

            test_name, sp, tc, n_seqs, cols, n_core, err = run_test(tfa_path, xml_path, method)
            elapsed = time.time() - t_start

            if err:
                failed += 1
                results.append((rv, test_name, 0, 0, n_seqs, cols, n_core, err))
                status = '❌'
            else:
                success += 1
                results.append((rv, test_name, sp, tc, n_seqs, cols, n_core, None))
                status = '✅'

            # 增量写入 CSV
            writer.writerow([rv, test_name,
                            f'{sp:.4f}' if sp is not None else '',
                            f'{tc:.4f}' if tc is not None else '',
                            n_seqs, cols, n_core, err or ''])
            csvfile.flush()

            done = success + failed + completed_count
            remaining = total - done
            avg_time = (time.time() - start_time) / max(1, success + failed)
            eta = avg_time * remaining
            sp_str = f'{sp or 0:.4f}'
            print(f'  [{done:3d}/{total}] {rv:5s} {name:12s} SP={sp_str} {status} ({elapsed:.1f}s)', end='')
            if remaining > 0:
                print(f'  ETA: {eta:.0f}s')
            else:
                print()

    print(f'  🎯 完成: {success} 新+{completed_count} 已有 = {success+completed_count}/{total}, 失败: {failed}')

    # 打印摘要
    rv_data = defaultdict(lambda: {'sp': [], 'tc': [], 'count': 0})
    for rv, name, sp, tc, n_seqs, cols, n_core, err in results:
        if err:
            continue
        rv_data[rv]['sp'].append(sp)
        rv_data[rv]['tc'].append(tc)
        rv_data[rv]['count'] += 1

    print(f'\n  ├ {"RV":5s} │ {"例数":>4s} │ {"平均SP":>7s} │ {"平均TC":>7s} │')
    dash = chr(9472)
    print(f'  ├{dash*7}┼{dash*6}┼{dash*9}┼{dash*9}┤')
    for rv in ['RV11', 'RV12', 'RV20', 'RV30', 'RV40', 'RV50']:
        d = rv_data[rv]
        if d['count'] > 0:
            print(f'  │ {rv:5s} │ {d["count"]:>4d} │ {sum(d["sp"])/d["count"]:>7.4f} │ {sum(d["tc"])/d["count"]:>7.4f} │')
    all_sp = [s for d in rv_data.values() for s in d['sp']]
    all_tc = [t for d in rv_data.values() for t in d['tc']]
    print(f'  │ {"总计":5s} │ {len(all_sp):>4d} │ {sum(all_sp)/len(all_sp):>7.4f} │ {sum(all_tc)/len(all_tc):>7.4f} │')

    return results


def main():
    script_dir = os.path.dirname(os.path.abspath(__file__))
    base_dir = os.path.normpath(os.path.join(script_dir, '..', 'BALiBASE',
                                              'BAliBASE_R1-5', 'bb3_release'))
    output_dir = os.path.join(script_dir, 'output')
    os.makedirs(output_dir, exist_ok=True)

    methods = sys.argv[1:] if len(sys.argv) > 1 else ['baseline']
    if 'all' in methods:
        methods = ['baseline', 'strict', 'guide_tree', 'gt_strict']

    summary = []
    for method in methods:
        if method not in METHOD_LABELS:
            print(f'❌ 未知方法: {method}')
            print(f'   可选: baseline, strict, guide_tree, gt_strict, all')
            sys.exit(1)
        run_batch(method, base_dir, output_dir)

    # 全部完成打印对比
    if len(methods) > 1:
        print(f'\n\n{"=" * 60}')
        print(f'  多方法对比汇总')
        print(f'  {"=" * 60}')
        print(f'  {"方法":28s}  {"总SP":>8s}  {"总TC":>8s}')
        print(f'  {"-" * 48}')
        for method in methods:
            csv_path = os.path.join(output_dir, f'balibase_r1-5_{method}.csv')
            if os.path.exists(csv_path):
                with open(csv_path) as f:
                    reader = csv.DictReader(f)
                    sps = [float(r['SP']) for r in reader if r['SP']]
                avg_sp = sum(sps) / len(sps) if sps else 0
                label = METHOD_LABELS[method]
                print(f'  {label:28s}  {avg_sp:>8.4f}')
        print(f'  {"-" * 48}')


if __name__ == '__main__':
    main()
