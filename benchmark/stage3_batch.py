"""
Stage 3 — BAliBASE R1-5 全量评测

遍历所有测试例，执行 NW 对齐 + SP/TC 评分，
输出 CSV 汇总 + HTML 可视化报告。

使用方法：
  python stage3_batch.py
"""

import os
import sys
import csv
import time

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

from nwalign import read_fasta, align_seqs_to_reference
from baliscore import parse_alignment_xml, calculate_scores


# RV 分组名称映射
RV_NAMES = {
    'RV11': 'Ref1 — <20% identity',
    'RV12': 'Ref1 — 20-40% identity',
    'RV20': 'Ref2 — Families+Orphans',
    'RV30': 'Ref3 — Subfamilies <25%',
    'RV40': 'Ref4 — N/C-extensions',
    'RV50': 'Ref5 — Internal repeats',
}

# 估计各 RV 序列长度特征（用于运行时估算）
MAX_SEQ_LEN = {
    'RV11': 300, 'RV12': 300, 'RV20': 500,
    'RV30': 500, 'RV40': 500, 'RV50': 500,
}


def run_test(tfa_path, xml_path):
    """运行单个测试例，返回 (test_name, sp, tc, n_seqs, total_cols, n_core_cols, error)"""
    test_name = os.path.basename(tfa_path).replace('.tfa', '')

    try:
        # 1. 读取序列
        sequences = read_fasta(tfa_path)
        if len(sequences) < 2:
            return test_name, None, None, len(sequences), 0, 0, 'less than 2 sequences'

        # 2. NW 对齐
        aligned_seqs, stats = align_seqs_to_reference(sequences)
        names = [n for n, _ in aligned_seqs]
        seqs = [s for _, s in aligned_seqs]
        test_seqs_dict = dict(aligned_seqs)

        # 3. 解析参考 XML
        ref_seqs, core_blocks, ref_names = parse_alignment_xml(xml_path)

        # 4. 评分
        sp, tc, details = calculate_scores(ref_seqs, core_blocks, test_seqs_dict)

        return test_name, sp, tc, len(sequences), stats['total_cols'], details['total_core_cols'], None

    except Exception as e:
        return test_name, None, None, 0, 0, 0, str(e)


def generate_html_report(results, output_path):
    """生成带柱状图的 HTML 报告"""
    # 按 RV 分组统计
    rv_groups = {}
    for r, name, sp, tc, n_seqs, cols, n_core, err in results:
        if r not in rv_groups:
            rv_groups[r] = {'name': name, 'tests': [], 'sp_list': [], 'tc_list': []}
        if err is None:
            rv_groups[r]['tests'].append((r, name, sp, tc, n_seqs, cols, n_core))
            rv_groups[r]['sp_list'].append(sp)
            rv_groups[r]['tc_list'].append(tc)

    # 计算各 RV 平均值
    rv_stats = {}
    for r, g in rv_groups.items():
        if g['sp_list']:
            avg_sp = sum(g['sp_list']) / len(g['sp_list'])
            avg_tc = sum(g['tc_list']) / len(g['tc_list'])
        else:
            avg_sp, avg_tc = 0, 0
        rv_stats[r] = {
            'name': RV_NAMES.get(r, r),
            'count': len(g['tests']),
            'avg_sp': avg_sp,
            'avg_tc': avg_tc,
        }

    # 生成 HTML
    html = '''<!DOCTYPE html>
<html lang="zh-CN">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>BAliBASE R1-5 评测报告 — ProteinVisualizer NW</title>
<script src="https://cdn.jsdelivr.net/npm/chart.js"></script>
<style>
  body { font-family: 'Segoe UI', system-ui, sans-serif; background: #0b0d13; color: #e0e0e0; margin: 0; padding: 20px; }
  h1 { color: #00d4aa; border-bottom: 2px solid #00d4aa; padding-bottom: 8px; }
  h2 { color: #00d4aa; margin-top: 30px; }
  .summary { display: grid; grid-template-columns: repeat(auto-fit, minmax(200px, 1fr)); gap: 12px; margin: 20px 0; }
  .card { background: #161a24; border: 1px solid #2a2f3a; border-radius: 8px; padding: 16px; text-align: center; }
  .card .value { font-size: 28px; font-weight: bold; color: #00d4aa; }
  .card .label { font-size: 12px; color: #8890a0; margin-top: 4px; }
  .chart-container { background: #161a24; border: 1px solid #2a2f3a; border-radius: 8px; padding: 16px; margin: 20px 0; }
  table { width: 100%; border-collapse: collapse; margin: 20px 0; font-size: 13px; }
  th { background: #00d4aa; color: #0b0d13; padding: 8px 10px; text-align: right; font-weight: 600; }
  th:first-child { text-align: left; }
  td { padding: 6px 10px; border-bottom: 1px solid #2a2f3a; text-align: right; }
  td:first-child { text-align: left; }
  tr:hover { background: #1e2330; }
  .sp-bar { display: inline-block; height: 14px; background: #00d4aa; border-radius: 3px; min-width: 4px; }
  .tc-bar { display: inline-block; height: 14px; background: #6366f1; border-radius: 3px; min-width: 4px; }
  .error { color: #ef4444; }
  .success { color: #22c55e; }
  .footer { text-align: center; color: #555; font-size: 11px; margin-top: 40px; }
</style>
</head>
<body>
<h1>🧬 BAliBASE R1-5 基准评测</h1>
<p>ProteinVisualizer Needleman-Wunsch 对齐算法 · ''' + time.strftime('%Y-%m-%d %H:%M') + '''</p>
<div class="summary">
  <div class="card"><div class="value">''' + str(sum(1 for _,_,sp,_,_,_,_,e in results if e is None)) + '''</div><div class="label">成功用例</div></div>
  <div class="card"><div class="value">''' + str(sum(1 for _,_,_,_,_,_,_,e in results if e is not None)) + '''</div><div class="label">失败用例</div></div>
  <div class="card"><div class="value">''' + f"{sum(r['avg_sp']*r['count'] for r in rv_stats.values()) / max(1, sum(r['count'] for r in rv_stats.values())):.4f}" + '''</div><div class="label">总体平均 SP</div></div>
  <div class="card"><div class="value">''' + f"{sum(r['avg_tc']*r['count'] for r in rv_stats.values()) / max(1, sum(r['count'] for r in rv_stats.values())):.4f}" + '''</div><div class="label">总体平均 TC</div></div>
</div>

<h2>各 RV 分组平均分数</h2>
<div class="chart-container">
<canvas id="rvChart"></canvas>
</div>

<table>
<tr><th>分组</th><th>描述</th><th>用例数</th><th>平均 SP</th><th>平均 TC</th></tr>
'''
    for r in ['RV11', 'RV12', 'RV20', 'RV30', 'RV40', 'RV50']:
        if r in rv_stats:
            s = rv_stats[r]
            html += f'<tr><td>{r}</td><td>{s["name"]}</td><td>{s["count"]}</td><td>{s["avg_sp"]:.4f}</td><td>{s["avg_tc"]:.4f}</td></tr>\n'

    html += '''</table>

<h2>逐用例详情</h2>
<table>
<tr><th>用例</th><th>RV</th><th>SP</th><th>SP 柱</th><th>TC</th><th>TC 柱</th><th>序列数</th><th>对齐列数</th></tr>
'''
    for r, name, sp, tc, n_seqs, cols, n_core, err in results:
        if err:
            html += f'<tr><td>{name}</td><td>{r}</td><td colspan="6" class="error">❌ {err}</td></tr>\n'
        else:
            sp_pct = int(sp * 100)
            tc_pct = int(tc * 100)
            html += f'<tr><td>{name}</td><td>{r}</td><td>{sp:.4f}</td><td><span class="sp-bar" style="width:{sp_pct}px"></span></td><td>{tc:.4f}</td><td><span class="tc-bar" style="width:{tc_pct}px"></span></td><td>{n_seqs}</td><td>{cols}</td></tr>\n'

    html += '''</table>

<script>
new Chart(document.getElementById('rvChart'), {
  type: 'bar',
  data: {
    labels: ['''
    for r in ['RV11', 'RV12', 'RV20', 'RV30', 'RV40', 'RV50']:
        if r in rv_stats:
            s = rv_stats[r]
            html += f'"{r} ({s["count"]}例)",'

    html += '''],
    datasets: [{
      label: 'SP (Sum-of-Pairs)',
      data: ['''
    for r in ['RV11', 'RV12', 'RV20', 'RV30', 'RV40', 'RV50']:
        if r in rv_stats:
            html += f'{rv_stats[r]["avg_sp"]:.4f},'
    html += '''],
      backgroundColor: '#00d4aa80',
      borderColor: '#00d4aa',
      borderWidth: 2,
    }, {
      label: 'TC (Total Column)',
      data: ['''
    for r in ['RV11', 'RV12', 'RV20', 'RV30', 'RV40', 'RV50']:
        if r in rv_stats:
            html += f'{rv_stats[r]["avg_tc"]:.4f},'
    html += '''],
      backgroundColor: '#6366f180',
      borderColor: '#6366f1',
      borderWidth: 2,
    }]
  },
  options: {
    responsive: true,
    plugins: {
      legend: { labels: { color: '#e0e0e0' } }
    },
    scales: {
      y: { beginAtZero: true, max: 1, ticks: { color: '#8890a0' } },
      x: { ticks: { color: '#8890a0' } }
    }
  }
});
</script>
<div class="footer">Generated by ProteinVisualizer Benchmark Suite · baliscore.py (BAliBASE scoring algorithm reimplementation)</div>
</body>
</html>'''

    with open(output_path, 'w', encoding='utf-8') as f:
        f.write(html)
    print(f'  HTML 报告: {output_path}')


def main():
    script_dir = os.path.dirname(os.path.abspath(__file__))
    base_dir = os.path.normpath(os.path.join(script_dir, '..', 'BALiBASE',
                                              'BAliBASE_R1-5', 'bb3_release'))
    output_dir = os.path.join(script_dir, 'output')
    os.makedirs(output_dir, exist_ok=True)

    # 收集所有测试例
    test_cases = []  # [(rv_name, tfa_path, xml_path)]
    for rv in ['RV11', 'RV12', 'RV20', 'RV30', 'RV40', 'RV50']:
        rv_dir = os.path.join(base_dir, rv)
        if not os.path.isdir(rv_dir):
            continue
        for f in sorted(os.listdir(rv_dir)):
            if f.endswith('.tfa'):
                base = f[:-4]
                xml_path = os.path.join(rv_dir, base + '.xml')
                if os.path.exists(xml_path):
                    tfa_path = os.path.join(rv_dir, f)
                    # 跳过 BBS（截断版本），只跑 BB（全长版本）
                    # 实际 BBS 也有对应的 XML，要不要跑？
                    test_cases.append((rv, tfa_path, xml_path))
                else:
                    # 可能缺 XML，跳过
                    pass

    total = len(test_cases)
    print(f'总共 {total} 个测试例')
    print()

    results = []  # [(rv, name, sp, tc, n_seqs, cols, n_core, error)]
    success = 0
    failed = 0
    start_time = time.time()

    for idx, (rv, tfa_path, xml_path) in enumerate(test_cases):
        name = os.path.basename(tfa_path).replace('.tfa', '')
        t_start = time.time()

        test_name, sp, tc, n_seqs, cols, n_core, err = run_test(tfa_path, xml_path)
        elapsed = time.time() - t_start

        if err:
            status = '❌'
            failed += 1
            results.append((rv, test_name, 0, 0, n_seqs, cols, n_core, err))
        else:
            status = '✅'
            success += 1
            results.append((rv, test_name, sp, tc, n_seqs, cols, n_core, None))

        # 进度显示
        remaining = total - idx - 1
        avg_time = (time.time() - start_time) / (idx + 1)
        eta = avg_time * remaining
        print(f'  [{idx+1:3d}/{total}] {rv:5s} {name:12s} SP={sp or 0:.4f} TC={tc or 0:.4f} {status} ({elapsed:.1f}s)', end='')
        if idx < total - 1:
            print(f'  ETA: {eta:.0f}s')
        else:
            print()

    elapsed = time.time() - start_time
    print(f'\n{"=" * 60}')
    print(f'  R1-5 评测完成！')
    print(f'  总耗时: {elapsed:.0f}s ({elapsed/60:.1f}min)')
    print(f'  成功: {success}, 失败: {failed}')

    # 输出 CSV
    csv_path = os.path.join(output_dir, 'balibase_r1-5_results.csv')
    with open(csv_path, 'w', newline='') as f:
        writer = csv.writer(f)
        writer.writerow(['RV', 'Test', 'SP', 'TC', 'N_Seqs', 'Aligned_Cols', 'Core_Cols', 'Error'])
        for r, name, sp, tc, n_seqs, cols, n_core, err in results:
            writer.writerow([r, name, f'{sp:.4f}' if sp is not None else '', f'{tc:.4f}' if tc is not None else '',
                             n_seqs, cols, n_core, err or ''])
    print(f'  CSV 结果: {csv_path}')

    # 生成 HTML 报告
    html_path = os.path.join(output_dir, 'balibase_r1-5_report.html')
    generate_html_report(results, html_path)

    # 打印摘要
    print(f'\n  各 RV 平均分数:')
    rv_data = {}
    for r, name, sp, tc, n_seqs, cols, n_core, err in results:
        if err:
            continue
        if r not in rv_data:
            rv_data[r] = {'sp': [], 'tc': [], 'count': 0}
        rv_data[r]['sp'].append(sp)
        rv_data[r]['tc'].append(tc)
        rv_data[r]['count'] += 1

    for r in ['RV11', 'RV12', 'RV20', 'RV30', 'RV40', 'RV50']:
        if r in rv_data:
            d = rv_data[r]
            avg_sp = sum(d['sp']) / len(d['sp'])
            avg_tc = sum(d['tc']) / len(d['tc'])
            print(f'    {r:5s} ({RV_NAMES.get(r, "")}):  SP={avg_sp:.4f}  TC={avg_tc:.4f}  ({d["count"]} 例)')


if __name__ == '__main__':
    main()
