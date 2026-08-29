"""生成精细参数扫描热力图"""
import json

opens_list = [-20, -21, -22, -23, -24, -25, -26, -27, -28]
ratios_list = [5.0, 5.25, 5.5, 5.75, 6.0, 6.25, 6.5]

data_map = {}
with open('output/param_scan_fine.txt') as f:
    for line in f:
        if line.startswith('#') or line.startswith('open'):
            continue
        parts = line.strip().split('\t')
        if len(parts) < 11:
            continue
        go = int(parts[0])
        r = float(parts[1])
        avg = float(parts[-1])
        data_map[(go, r)] = avg

max_val = max(data_map.values())
min_val = min(data_map.values())

datapoints = []
for o in opens_list:
    for r in ratios_list:
        v = round(data_map.get((o, r), 0), 4)
        ge = round(o / r, 1)
        datapoints.append({
            'x': ratios_list.index(r),
            'y': opens_list.index(o),
            'v': v,
            'go': o,
            'ge': ge,
            'ratio': r
        })

html = f'''<!DOCTYPE html>
<html><head><meta charset="UTF-8">
<script src="https://cdn.jsdelivr.net/npm/chart.js"></script>
<style>
body{{background:#0b0d13;color:#e0e0e0;font-family:system-ui;padding:20px}}
h1{{color:#00d4aa;border-bottom:2px solid #00d4aa;padding-bottom:8px}}
.chart-box{{background:#161a24;border:1px solid #2a2f3a;border-radius:8px;padding:20px;margin:20px 0}}
table{{font-size:13px;border-collapse:collapse;margin:10px 0;width:100%}}
td,th{{padding:8px 10px;text-align:center;border:1px solid #2a2f3a}}
th{{background:#00d4aa22;color:#00d4aa;font-weight:600}}
.best{{font-weight:bold;color:#00d4aa;border:2px solid #00d4aa!important}}
.summary-cards{{display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:12px;margin:20px 0}}
.card{{background:#161a24;border:1px solid #2a2f3a;border-radius:8px;padding:16px;text-align:center}}
.card .val{{font-size:24px;font-weight:bold;color:#00d4aa}}
.card .label{{font-size:12px;color:#8890a0;margin-top:4px}}
</style>
</head><body>
<h1>Fine Scan — Heatmap (21 cases)</h1>
<p>BAliBASE R1-5 · 21 representative cases · gap_open -20 to -28 · ratio 5.0 to 6.5:1</p>

<div class="summary-cards">
  <div class="card"><div class="val">{max_val:.4f}</div><div class="label">Best avg SP</div></div>
  <div class="card"><div class="val">{min_val:.4f}</div><div class="label">Worst avg SP</div></div>
  <div class="card"><div class="val">{len(datapoints)}</div><div class="label">Combinations tested</div></div>
</div>

<div class="chart-box">
<canvas id="heatmapChart" height="320"></canvas>
</div>

<h2 style="margin-top:30px">Raw Data Table</h2>
<div style="overflow-x:auto">
<table>
<tr><th>gap_open \\\\ ratio</th>'''
for r in ratios_list:
    html += f'<th>{r:.1f}:1</th>'
html += '</tr>\n'

for o in opens_list:
    html += f'<tr><td style="font-weight:bold;background:#1e2330">{o}</td>'
    for r in ratios_list:
        v = round(data_map.get((o, r), 0), 4)
        ge = round(o / r, 1)
        is_best = v == max_val
        pct = (v - min_val) / (max_val - min_val) if max_val > min_val else 0.5
        r_col = int(255 * (1 - pct))
        g_col = int(200 * pct)
        cls = 'best' if is_best else ''
        style = f'background:rgba({r_col},{g_col},50,0.4)'
        html += f'<td class="{cls}" style="{style}">{v:.4f}<br><span style="font-size:10px;color:#8890a0">({o},{ge})</span></td>'
    html += '</tr>\n'

html += '''</table>
</div>

<script>
const points = ''' + json.dumps(datapoints) + ''';

const ctx = document.getElementById('heatmapChart').getContext('2d');
const opens = ''' + json.dumps(opens_list) + ''';
const ratios = ''' + json.dumps(ratios_list) + ''';

const minV = ''' + str(min_val) + ''', maxV = ''' + str(max_val) + ''';

new Chart(ctx, {
  type: 'matrix',
  data: {
    datasets: [{
      label: 'SP Score',
      data: points,
      backgroundColor(ctx) {
        const v = ctx.raw.v;
        const pct = (v - minV) / (maxV - minV);
        const r = Math.round(255 * (1 - pct));
        const g = Math.round(200 * pct);
        return `rgba(${r},${g},50,0.8)`;
      },
      borderColor: '#2a2f3a',
      borderWidth: 1,
      width(ctx) {
        const a = ctx.chart.chartArea || {};
        return (a.right - a.left) / ratios.length - 4;
      },
      height(ctx) {
        const a = ctx.chart.chartArea || {};
        return (a.bottom - a.top) / opens.length - 4;
      }
    }]
  },
  options: {
    responsive: true,
    plugins: {
      legend: { display: false },
      tooltip: {
        callbacks: {
          label(ctx) {
            const d = ctx.raw;
            return `open=${d.go}, extend=${d.ge}, ratio=${d.ratio}:1 — SP: ${d.v}`;
          }
        }
      }
    },
    scales: {
      y: {
        type: 'category',
        labels: opens.map(String),
        title: { display: true, text: 'gap_open', color: '#8890a0' },
        ticks: { color: '#e0e0e0' },
        reverse: true
      },
      x: {
        type: 'category',
        labels: ratios.map(r => r + ':1'),
        title: { display: true, text: 'open/extend ratio', color: '#8890a0' },
        ticks: { color: '#e0e0e0' }
      }
    }
  }
});
</script>
<div style="text-align:center;color:#555;font-size:11px;margin-top:40px">Generated by ProteinVisualizer Benchmark Suite · 2026-07-04 · Fine scan (21 cases)</div>
</body></html>'''

with open('output/param_scan_fine_heatmap.html', 'w', encoding='utf-8') as f:
    f.write(html)

print(f'Done: output/param_scan_fine_heatmap.html')
print(f'Best: {max_val:.4f} at open={datapoints[[d["v"] for d in datapoints].index(max_val)]["go"]}')
