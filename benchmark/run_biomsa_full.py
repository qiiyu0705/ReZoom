"""
Full BAliBASE benchmark for BioMSA
Calls Node.js BioMSA for each test case, scores with Python, incremental CSV
"""

import sys, os, csv, time, subprocess, json, tempfile
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

from nwalign import read_fasta
from baliscore import calculate_scores, parse_alignment_xml

BENCH_DIR = os.path.dirname(os.path.abspath(__file__))
BASE_DIR = os.path.normpath(os.path.join(BENCH_DIR, '..', 'BALiBASE', 'BAliBASE_R1-5', 'bb3_release'))
OUTPUT_DIR = os.path.join(BENCH_DIR, 'output')
NODE = r'C:\Users\14426\.workbuddy\binaries\node\versions\22.22.2\node.exe'
BIOMSA_JS = os.path.join(BENCH_DIR, 'biomsa.js')
os.makedirs(OUTPUT_DIR, exist_ok=True)

# Wrapper script that runs BioMSA from Node.js
BIOMSA_RUNNER = os.path.join(BENCH_DIR, '_run_biomsa_one.js')

# Create the Node.js runner script
with open(BIOMSA_RUNNER, 'w') as f:
    f.write(r'''const biomsa = require('./biomsa.js');
const fs = require('fs');
const input = JSON.parse(fs.readFileSync(process.argv[2], 'utf-8'));
const seqs = input.seqs;
biomsa.align(seqs, {type:'amino'}).then(r => {
    const result = {};
    for (let i = 0; i < input.names.length && i < r.length; i++) {
        result[input.names[i]] = r[i];
    }
    fs.writeFileSync(process.argv[3], JSON.stringify(result));
}).catch(e => {
    fs.writeFileSync(process.argv[3], JSON.stringify({error: e.message || String(e)}));
});
''')

def align_biomsa(seqs, names):
    """Run BioMSA via Node.js, return dict of name->aligned_seq or None on error"""
    tmp_in = tempfile.mktemp(suffix='.json')
    tmp_out = tempfile.mktemp(suffix='.json')
    try:
        with open(tmp_in, 'w') as f:
            json.dump({'seqs': seqs, 'names': names}, f)
        subprocess.run(
            [NODE, BIOMSA_RUNNER, tmp_in, tmp_out],
            capture_output=True, timeout=120
        )
        if os.path.exists(tmp_out):
            with open(tmp_out) as f:
                result = json.load(f)
            if 'error' in result:
                return None, result['error']
            return result, None
        return None, 'no output file'
    except subprocess.TimeoutExpired:
        return None, 'timeout'
    except Exception as e:
        return None, str(e)
    finally:
        for p in [tmp_in, tmp_out]:
            if os.path.exists(p):
                os.remove(p)


def main():
    test_cases = []
    for rv in ['RV11', 'RV12', 'RV20', 'RV30', 'RV40', 'RV50']:
        rv_dir = os.path.join(BASE_DIR, rv)
        if not os.path.isdir(rv_dir):
            continue
        for f in sorted(os.listdir(rv_dir)):
            if f.endswith('.tfa'):
                base = f[:-4]
                xml_path = os.path.join(rv_dir, base + '.xml')
                if os.path.exists(xml_path):
                    test_cases.append((rv, os.path.join(rv_dir, f), xml_path))

    total = len(test_cases)
    print(f'Test cases: {total}')
    
    csv_path = os.path.join(OUTPUT_DIR, 'balibase_r1-5_biomsa.csv')
    done = set()
    if os.path.exists(csv_path):
        with open(csv_path) as f:
            for row in csv.DictReader(f):
                if row['SP'] and row['SP'].strip():
                    done.add((row['RV'], row['Test']))
        print(f'Resuming: {len(done)} completed')

    success, failed = 0, 0
    start_time = time.time()
    
    for idx, (rv, tfa_path, xml_path) in enumerate(test_cases):
        name = os.path.basename(tfa_path).replace('.tfa', '')
        if (rv, name) in done:
            continue
        
        t_start = time.time()
        err = None
        sp = tc = None
        
        try:
            ref_seqs, core_blocks, _ = parse_alignment_xml(xml_path)
            ref_names = list(ref_seqs.keys())
            
            # Read FASTA
            raw_seqs = read_fasta(tfa_path)
            seq_names = [n for n, _ in raw_seqs]
            seq_strs = [s for _, s in raw_seqs]
            
            if len(seq_strs) < 2:
                err = 'too few sequences'
            else:
                aligned, err = align_biomsa(seq_strs, seq_names)
                if aligned:
                    # Align ref sequences to the same length
                    aln_len = len(next(iter(aligned.values())))
                    for k in ref_seqs:
                        if len(ref_seqs[k]) < aln_len:
                            ref_seqs[k] = ref_seqs[k] + '-' * (aln_len - len(ref_seqs[k]))
                    
                    sp, tc, _ = calculate_scores(ref_seqs, core_blocks, aligned)
        except Exception as e:
            err = str(e)
        
        elapsed = time.time() - t_start
        done_count = success + failed + len(done)
        remaining = total - done_count
        eta = (time.time() - start_time) / max(1, success + failed) * remaining
        
        with open(csv_path, 'a', newline='') as f:
            w = csv.writer(f)
            if os.path.getsize(csv_path) == 0:
                w.writerow(['RV', 'Test', 'SP', 'TC', 'N_Seqs', 'Aligned_Cols', 'Core_Cols', 'Error'])
            w.writerow([rv, name,
                       f'{sp:.4f}' if sp is not None else '',
                       f'{tc:.4f}' if tc is not None else '',
                       len(ref_seqs) if sp else 0,
                       0, 0,
                       err or ''])
        
        if err:
            failed += 1
        else:
            success += 1
        
        sp_str = f'{sp:.4f}' if sp else '---'
        status = '✅' if not err else '❌'
        print(f'[{done_count+1:3d}/{total}] {rv:5s} {name:12s} SP={sp_str} {status} ({elapsed:.1f}s)', flush=True)
    
    elapsed = time.time() - start_time
    print(f'\nDone! {success} new + {len(done)} cached = {success+len(done)}/{total}, failed: {failed}, {elapsed:.0f}s ({elapsed/60:.1f}min)')
    
    # Cleanup
    if os.path.exists(BIOMSA_RUNNER):
        os.remove(BIOMSA_RUNNER)


if __name__ == '__main__':
    main()
