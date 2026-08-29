"""生成精细参数扫描热力图 v2 - 避免f-string冲突"""
import json

opens_list = [-20, -21, -22, -23, -24, -25, -26, -27, -28]
ratios_list = [5.0, 5.25, 5.5, 5.75, 6.0, 6.25, 6.5]

data_map = {}
with open('output/param_scan_fine.txt') as f:
    for line in f:
        if line.startswith('#') or line.startswith('open'):
            continue
        parts = line.strip().split('\t')
        if len(parts) < 4:
            continue
        try:
            go = int(parts[0])
            ge = float(parts[1])
            ratio = float(parts[2])
            avg = float(parts[3])
            data_map[(go, ratio)] = avg
        except:
            pass

vals = list(data_map.values())
max_val = max(vals)
min_val = min(vals)

datapoints = []
for o in opens_list:
    for r in ratios_list:
        v = round(data_map.get((o, r), 0), 4)
        ge = round(o / r, 1)
        datapoints.append((ratios_list.index(r), opens_list.index(o), v, o, ge, r))

# Build simple table HTML
table_rows = []
table_rows.append('<tr><th>gap_open \\ ratio</th>')
for r in ratios_list:
    table_rows.append(f'<th>{r:.1f}:1</th>')
table_rows.append('</tr>')

for o in opens_list:
    table_rows.append(f'<tr><td style="font-weight:bold;background:#1e2330">{o}</td>')
    for r in ratios_list:
        v = round(data_map.get((o, r), 0), 4)
        ge = round(o / r, 1)
        pct = (v - min_val) / (max_val - min_val) if max_val > min_val else 0.5
        r_col = int(255 * (1 - pct))
        g_col = int(200 * pct)
        cls = 'best' if v == max_val else ''
        style = f'background:rgba({r_col},{g_col},50,0.4)'
        table_rows.append(f'<td class="{cls}" style="{style}">{v:.4f}<br><span style="font-size:10px;color:#8890a0">({o},{ge})</span></td>')
    table_rows.append('</tr>')

# Build JS data as simple array of arrays
js_data = []
for x, y, v, o, ge, r in datapoints:
    js_data.append(f'[{x},{y},{v:.6f}]')

html = '''<!DOCTYPE html>
<html><head><meta charset="UTF-8">
<script src="https://cdn.jsdelivr.net/npm/chart.js"></script>
<style>
body{background:#0b0d13;color:#e0e0e0;font-family:system-ui;padding:20px}
h1{color:#00d4aa;border-bottom:2px solid #00d4aa;padding-bottom:8px}
.chart-box{background:#161a24;border:1px solid #2a2f3a;border-radius:8px;padding:20px;margin:20px 0}
table{font-size:13px;border-collapse:collapse;margin:10px 0;width:100%}
td,th{padding:8px 10px;text-align:center;border:1px solid #2a2f3a}
th{background:#00d4aa22;color:#00d4aa;font-weight:600}
.best{font-weight:bold;color:#00d4aa;border:2px solid #00d4aa!important}
.summary-cards{display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:12px;margin:20px 0}
.card{background:#161a24;border:1px solid #2a2f3a;border-radius:8px;padding:16px;text-align:center}
.card .val{font-size:24px;font-weight:bold;color:#00d4aa}
.card .label{font-size:12px;color:#8890a0;margin-top:4px}
</style>
</head><body>
<h1>Fine Scan - Heatmap (21 cases)</h1>
<p>BAliBASE R1-5 / 21 representative cases / gap_open -20 to -28 / ratio 5.0 to 6.5:1</p>

<div class="summary-cards">
  <div class="card"><div class="val">''' + f'{max_val:.4f}' + '''</div><div class="label">Best avg SP</div></div>
  <div class="card"><div class="val">''' + f'{min_val:.4f}' + '''</div><div class="label">Worst avg SP</div></div>
  <div class="card"><div class="val">''' + str(len(datapoints)) + '''</div><div class="label">Combinations</div></div>
</div>

<div class="chart-box">
<canvas id="heatmapChart" height="320"></canvas>
</div>

<h2>Raw Data Table</h2>
<div style="overflow-x:auto">
<table>
''' + '\n'.join(table_rows) + '''
</table>
</div>

<script>
const dataPoints = [''' + ','.join(js_data) + '''];
const opens = ''' + json.dumps(opens_list) + ''';
const ratios = ''' + json.dumps(ratios_list) + ''';
const minV = ''' + f'{min_val:.6f}' + ''', maxV = ''' + f'{max_val:.6f}' + ''';

new Chart(document.getElementById('heatmapChart'), {
  type: 'matrix',
  data: {
    datasets: [{
      label: 'SP Score',
      data: dataPoints.map(function(d) {
        return {x: d[0], y: d[1], v: d[2]};
      }),
      backgroundColor: function(ctx) {
        var v = ctx.raw.v;
        var pct = (v - minV) / (maxV - minV);
        var r = Math.round(255 * (1 - pct));
        var g = Math.round(200 * pct);
        return 'rgba(' + r + ',' + g + ',50,0.8)';
      },
      borderColor: '#2a2f3a',
      borderWidth: 1,
      width: function(ctx) {
        var a = ctx.chart.chartArea || {};
        return (a.right - a.left) / (ratios.length + 1);
      },
      height: function(ctx) {
        var a = ctx.chart.chartArea || {};
        return (a.bottom - a.top) / (opens.length + 1);
      }
    }]
  },
  options: {
    responsive: true,
    plugins: {
      legend: { display: false },
      tooltip: {
        callbacks: {
          label: function(ctx) {
            var d = ctx.raw;
            var o = opens[d.y];
            var r = ratios[d.x];
            var ge = (o / r).toFixed(1);
            return 'open=' + o + ', extend=' + ge + ', ratio=' + r + ':1 - SP: ' + d.v.toFixed(4);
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
        labels: ratios.map(function(r) { return r + ':1'; }),
        title: { display: true, text: 'open/extend ratio', color: '#8890a0' },
        ticks: { color: '#e0e0e0' }
      }
    }
  }
});
</script>
<div style="text-align:center;color:#555;font-size:11px;margin-top:40px">Generated by ProteinVisualizer Benchmark Suite - 2026-07-04</div>
</body></html>'''

with open('output/param_scan_fine_heatmap.html', 'w', encoding='utf-8') as f:
    f.write(html)

print(f'Done: output/param_scan_fine_heatmap.html')
print(f'Best: {max_val:.4f}')
