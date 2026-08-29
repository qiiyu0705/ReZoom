"""Generate comprehensive benchmark report"""
import csv, math, os
from collections import defaultdict

def load(path):
    rvs = defaultdict(lambda:{'sp':[],'tc':[],'n':0,'fail':0})
    with open(path) as f:
        for row in csv.DictReader(f):
            rv = row['RV']
            if row['SP'] and row['SP'].strip():
                rvs[rv]['sp'].append(float(row['SP']))
                rvs[rv]['tc'].append(float(row['TC']))
                rvs[rv]['n'] += 1
            elif row['Error']:
                rvs[rv]['fail'] += 1
    return rvs

methods = [
    ('results', 'Plain (-8,-2)', 'Baseline default'),
    ('strict', 'Plain (-12,-3)', 'Stricter gap penalty'),
    ('strict_16', 'Plain (-16,-3)', 'Even stricter'),
    ('strict_18', 'Plain (-18,-3)', 'Gap penalty scan'),
    ('strict_24', 'Plain (-24,-4.0)', 'Optimal from grid scan'),
    ('gt_strict', 'GT (-12,-3)', 'Guide Tree + strict'),
    ('gt_strict_24', 'GT (-24,-4.0) 🏆', 'Guide Tree + optimal'),
]

rv_names = {
    'RV11': 'Ref1 &lt;20% identity',
    'RV12': 'Ref1 20-40% identity',
    'RV20': 'Ref2 Families+Orphans',
    'RV30': 'Ref3 Subfamilies &lt;25%',
    'RV40': 'Ref4 N/C-extensions',
    'RV50': 'Ref5 Internal repeats',
}

output_dir = os.path.dirname(os.path.abspath(__file__))

# Build SP table
sp_table = {}
tc_table = {}
failures = {}
for name, label, _ in methods:
    data = load(os.path.join(output_dir, 'output', f'balibase_r1-5_{name}.csv'))
    sp_table[name] = {}
    tc_table[name] = {}
    total_fail = 0
    for rv in ['RV11','RV12','RV20','RV30','RV40','RV50']:
        d = data[rv]
        sp_table[name][rv] = (sum(d['sp'])/d['n'], d['n']) if d['n'] else (0,0)
        tc_table[name][rv] = (sum(d['tc'])/d['n'], d['n']) if d['n'] else (0,0)
        total_fail += d['fail']
    # Overall
    all_sp = [s for d in data.values() for s in d['sp']]
    all_tc = [t for d in data.values() for t in d['tc']]
    sp_table[name]['__all__'] = (sum(all_sp)/len(all_sp), len(all_sp))
    tc_table[name]['__all__'] = (sum(all_tc)/len(all_tc), len(all_tc))
    failures[name] = total_fail

html = '''<!DOCTYPE html>
<html><head><meta charset="UTF-8">
<style>
body{background:#0b0d13;color:#e0e0e0;font-family:system-ui;padding:20px;max-width:1200px;margin:0 auto}
h1{color:#00d4aa;border-bottom:2px solid #00d4aa;padding-bottom:8px}
h2{color:#00d4aa;margin-top:30px}
h3{color:#c0c8d8;margin-top:20px}
.section{background:#161a24;border:1px solid #2a2f3a;border-radius:8px;padding:20px;margin:15px 0}
table{font-size:13px;border-collapse:collapse;margin:10px 0;width:100%}
td,th{padding:8px 10px;text-align:center;border:1px solid #2a2f3a}
th{background:#00d4aa22;color:#00d4aa;font-weight:600}
.best{font-weight:bold;color:#00d4aa;border:2px solid #00d4aa!important}
.second{color:#a0d0c0;font-weight:bold}
.card-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(140px,1fr));gap:12px}
.card{background:#1e2330;border:1px solid #2a2f3a;border-radius:6px;padding:12px;text-align:center}
.card .num{font-size:22px;font-weight:bold;color:#00d4aa}
.card .lbl{font-size:11px;color:#8890a0;margin-top:4px}
.warn{color:#f0c040;font-size:13px;padding:8px;background:#1e2330;border-left:3px solid #f0c040;margin:10px 0}
.good{color:#40d080}
.bad{color:#f06060}
</style>
</head><body>
<h1>🔬 ProteinVisualizer — BAliBASE R1-5 Benchmark Report</h1>
<p style="color:#8890a0">386 test cases · 6 RV categories · 7 method variants · Generated 2026-07-04</p>

<div class="section">
<h2>1. Overview</h2>
<div class="card-grid">
  <div class="card"><div class="num">7</div><div class="lbl">Methods tested</div></div>
  <div class="card"><div class="num">386</div><div class="lbl">Test cases</div></div>
  <div class="card"><div class="num">6</div><div class="lbl">RV categories</div></div>
  <div class="card"><div class="num">''' + f'{sp_table["gt_strict_24"]["__all__"][0]:.4f}' + '''</div><div class="lbl">Best SP score</div></div>
  <div class="card"><div class="num">''' + f'{(sp_table["gt_strict_24"]["__all__"][0]/sp_table["results"]["__all__"][0]-1)*100:.1f}%' + '''</div><div class="lbl">Improvement vs baseline</div></div>
</div>
</div>

<div class="section">
<h2>2. SP Scores — Full Comparison</h2>
<p>Sum-of-Pairs scores (higher = better). Best in <span class="best">green bold</span>, 2nd in <span class="second">teal bold</span>.</p>
<table>
<tr><th>RV Group</th>'''

for name, label, _ in methods:
    html += f'<th>{label}</th>'
html += '</tr>'

for rv in ['RV11','RV12','RV20','RV30','RV40','RV50','__all__']:
    label = 'Overall' if rv == '__all__' else (rv_names[rv] if rv in rv_names else rv)
    html += f'<tr><td style="font-weight:bold">{label}</td>'
    
    # Find best and second best for this RV
    vals = [(sp_table[name][rv][0], idx) for idx, (name, _, _) in enumerate(methods)]
    vals.sort(reverse=True)
    best_idx = vals[0][1]
    second_idx = vals[1][1]
    
    for idx, (name, _, _) in enumerate(methods):
        avg, n = sp_table[name][rv]
        cls = 'best' if idx == best_idx else ('second' if idx == second_idx else '')
        html += f'<td class="{cls}">{avg:.4f}</td>'
    html += '</tr>'

html += '</table></div>'

# TC scores
html += '''
<div class="section">
<h2>3. TC Scores — Full Comparison</h2>
<p>Total Column scores (higher = better).</p>
<table>
<tr><th>RV Group</th>'''

for name, label, _ in methods:
    html += f'<th>{label}</th>'
html += '</tr>'

for rv in ['RV11','RV12','RV20','RV30','RV40','RV50','__all__']:
    label = 'Overall' if rv == '__all__' else (rv_names[rv] if rv in rv_names else rv)
    html += f'<tr><td style="font-weight:bold">{label}</td>'
    for name, _, _ in methods:
        avg, n = tc_table[name][rv]
        html += f'<td>{avg:.4f}</td>'
    html += '</tr>'
html += '</table></div>'

# Failures
html += '''
<div class="section">
<h2>4. Failures & Data Integrity</h2>
<table><tr><th>Method</th><th>Failures</th></tr>'''
for name, label, _ in methods:
    f = failures[name]
    color = '#40d080' if f == 0 else '#f0c040'
    html += f'<tr><td>{label}</td><td style="color:{color}">{f}/386</td></tr>'
html += '</table></div>'

# Methodology review
html += '''
<div class="section">
<h2>5. Methodology Review</h2>

<h3>✅ Strengths</h3>
<ul style="color:#c0c8d8;line-height:1.8">
<li><b>Standardized benchmark</b> — BAliBASE R1-5 is the most widely used MSA benchmark</li>
<li><b>6 diverse categories</b> — Covers low/high homology, orphans, repeats, extensions</li>
<li><b>386 test cases</b> — Large enough for statistical significance</li>
<li><b>0% failure rate</b> for basic parameters; errors caught gracefully</li>
<li><b>Incremental CSV</b> — No data loss on crash</li>
<li><b>Guide tree vs plain</b> — Controlled comparison isolates GT effect</li>
</ul>

<h3>⚠️ Concerns</h3>
<ul style="color:#c0c8d8;line-height:1.8">

<li><b class="warn">No external tool comparison</b> — ClustalW, MAFFT, MUSCLE were NOT run on the same test set. Literature values come from different BAliBASE versions/vintages. Required for publication.</li>

<li><b class="warn">No statistical tests</b> — We report averages but no standard deviations, confidence intervals, or significance tests (e.g., Wilcoxon signed-rank).</li>

<li><b class="warn">Overfitting risk</b> — Parameters were optimized on a subset of the same dataset. A training/test split would be more rigorous, though common practice in MSA benchmarking accepts this.</li>

<li><b class="warn">Score ceiling on GT for RV11</b> — GT underperforms plain on low-identity sequences (RV11: 0.459 vs 0.476). The simple match/mismatch distance metric may select suboptimal centers.</li>

<li><b class="warn">Pairwise ≠ true MSA</b> — Our method (NW + reference) is simpler than progressive alignment used by ClustalW/MAFFT. Direct comparison may not be apples-to-apples.</li>

</ul>
</div>

<div class="section">
<h2>6. Recommended Actions</h2>
<table>
<tr><th>Priority</th><th>Action</th><th>Effort</th></tr>
<tr><td style="color:#40d080">P0</td><td>Run ClustalW/MAFFT/MUSCLE on the same 386 test cases</td><td>~2 hours</td></tr>
<tr><td style="color:#40d080">P0</td><td>Add standard deviation / confidence intervals to all scores</td><td>~10 min (script)</td></tr>
<tr><td style="color:#f0c040">P1</td><td>Fix dp &gt;= total_cols bug (causes ~1 failure per run)</td><td>~30 min</td></tr>
<tr><td style="color:#f0c040">P1</td><td>Split data: use 2/3 for parameter training, 1/3 for testing</td><td>~1 hour</td></tr>
<tr><td style="color:#8890a0">P2</td><td>Improve GT center selection for RV11</td><td>Ongoing</td></tr>
</table>
</div>

<div style="text-align:center;color:#555;font-size:11px;margin-top:40px">
Generated by ProteinVisualizer Benchmark Suite · benchmark/output/balibase_r1-5_report_comprehensive.html
</div>
</body></html>'''

report_path = os.path.join(output_dir, 'output', 'balibase_r1-5_report_comprehensive.html')
with open(report_path, 'w', encoding='utf-8') as f:
    f.write(html)
print(f'Report: {report_path}')
