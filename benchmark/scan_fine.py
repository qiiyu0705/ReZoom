"""
精细参数扫描：聚焦 open=-20 到 -28，ratio=5.0 到 6.5
样本量：21 个测试例（各组均匀分布）
"""

import sys, os, time
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from nwalign import read_fasta, align_seqs_to_reference
from baliscore import parse_alignment_xml, calculate_scores

base = os.path.normpath(os.path.join(os.path.dirname(os.path.abspath(__file__)),
                                      '..', 'BALiBASE', 'BAliBASE_R1-5', 'bb3_release'))

cases = [
    ('RV11','BB11001'),('RV11','BB11002'),('RV11','BB11003'),
    ('RV11','BB11004'),('RV11','BBS11001'),('RV11','BBS11002'),
    ('RV12','BB12003'),('RV12','BB12006'),('RV12','BB12020'),
    ('RV12','BBS12001'),('RV12','BBS12002'),
    ('RV20','BB20001'),('RV20','BB20011'),('RV20','BBS20001'),
    ('RV30','BB30006'),('RV30','BB30007'),('RV30','BB30015'),
    ('RV30','BBS30001'),
    ('RV40','BB40001'),('RV40','BB40010'),
    ('RV50','BB50002'),
]

opens = list(range(-20, -29, -1))  # -20 to -28
ratios = [5.0, 5.25, 5.5, 5.75, 6.0, 6.25, 6.5]

out_path = os.path.join(os.path.dirname(os.path.abspath(__file__)),
                        'output', 'param_scan_fine.txt')

total = len(cases) * len(opens) * len(ratios)
print(f'Cases: {len(cases)}, Params: {len(opens)} x {len(ratios)} = {len(opens)*len(ratios)}')
print(f'Total runs: {total}')
print(f'Output: {out_path}')
print()
print('Progress:', flush=True)

results = []
total_start = time.time()
run_count = 0

# 增量写入：每测完一组参数立即写入
header = 'open\textend\tratio\tavg'
for _, name in cases:
    header += f'\t{name}'
header += '\n'

with open(out_path, 'w') as f:
    f.write(f'# Fine scan: {len(cases)} cases, {len(opens)} opens x {len(ratios)} ratios\n')
    f.write(f'open\textend\tratio\tavg')
    for _, name in cases:
        f.write(f'\t{name}')
    f.write('\n')
    f.flush()

    for go in opens:
        for r in ratios:
            ge = round(go / r, 1)
            scores = []
            for rv, name in cases:
                seqs = read_fasta(os.path.join(base, rv, name+'.tfa'))
                ref, cb, _ = parse_alignment_xml(os.path.join(base, rv, name+'.xml'))
                try:
                    a, s = align_seqs_to_reference(seqs, gap_open=go, gap_extend=ge)
                    sp, tc, _ = calculate_scores(ref, cb, dict(a))
                    scores.append(sp)
                except:
                    scores.append(None)
            valid = [s for s in scores if s is not None]
            avg = sum(valid)/len(valid) if valid else 0
            results.append((go, ge, r, avg, scores))
            run_count += 1

            # 增量写入
            line = f'{go}\t{ge:.1f}\t{r:.2f}\t{avg:.4f}'
            for s in scores:
                line += f'\t{s:.4f}' if s is not None else '\t---'
            line += '\n'
            f.write(line)
            f.flush()

            if run_count % 7 == 0:
                elapsed = time.time() - total_start
                pct = run_count / (len(opens)*len(ratios)) * 100
                eta = (elapsed / run_count) * ((len(opens)*len(ratios)) - run_count)
                print(f'  {run_count}/{len(opens)*len(ratios)} params ({pct:.0f}%) - ETA: {eta:.0f}s', flush=True)

elapsed = time.time() - total_start

# 添加总耗时到文件末尾
with open(out_path, 'a') as f:
    f.write(f'# Total time: {elapsed:.0f}s ({elapsed/60:.1f}min)\n')

results.sort(key=lambda x: x[3], reverse=True)
print(f'\nDone! {elapsed:.0f}s')
print(f'\nTop 10:')
print(f'{"open":>6s} {"extend":>8s} {"ratio":>6s} {"avg":>8s}')
print('-' * 30)
for go, ge, r, avg, _ in results[:10]:
    print(f'{go:>6d} {ge:>8.1f} {r:>5.2f}:1 {avg:>8.4f}')
