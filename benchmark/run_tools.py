"""
Benchmark external MSA tools (ClustalW2, MAFFT) on BAliBASE R1-5
Compare with our NW algorithms

Usage:
    python run_tools.py [methods]

Methods: clustalw, mafft, all (default)
"""

import sys, os, csv, time, subprocess, tempfile, shutil
from collections import defaultdict

# Add benchmark dir to path
bench_dir = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, bench_dir)

from nwalign import read_fasta, parse_fasta_with_gaps
from baliscore import calculate_scores
from stage3_compare import parse_alignment_xml  # reuse BAliBASE XML parser

# Tool paths
CLUSTALW = r'D:\ClustalW2\clustalw2.exe'
MAFFT_BAT = r'D:\MAFFT\mafft-win\mafft.bat'

BASE_DIR = os.path.normpath(os.path.join(bench_dir, '..', 'BALiBASE', 'BAliBASE_R1-5', 'bb3_release'))
OUTPUT_DIR = os.path.join(bench_dir, 'output')
os.makedirs(OUTPUT_DIR, exist_ok=True)


def score_alignments(seq_names, aligned_seq_strings, ref_seqs, core_blocks):
    """Score aligned sequences against reference"""
    aligned_dict = dict(zip(seq_names, aligned_seq_strings))
    return calculate_scores(ref_seqs, core_blocks, aligned_dict)


def run_clustalw(fasta_path):
    """Run ClustalW2, return (names, aligned_seqs)"""
    out_path = fasta_path + '.clustalw.aln'
    try:
        subprocess.run(
            [CLUSTALW, '-infile=' + fasta_path, '-outfile=' + out_path,
             '-output=fasta', '-type=protein', '-quicktree'],
            stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
            timeout=3600)
        if os.path.exists(out_path):
            names, seqs = parse_fasta_with_gaps(out_path)
            if os.path.exists(out_path):
                os.remove(out_path)
            return names, seqs
    except subprocess.TimeoutExpired:
        print(f'    ⚠ ClustalW timeout on {os.path.basename(fasta_path)}', flush=True)
    except Exception as e:
        print(f'    ⚠ ClustalW error: {e}', flush=True)
    finally:
        if os.path.exists(out_path):
            os.remove(out_path)
    return [], []


def run_mafft(fasta_path):
    """Run MAFFT (L-INS-i), return (names, aligned_seqs)"""
    out_path = fasta_path + '.mafft.aln'
    try:
        subprocess.run(
            ['cmd.exe', '/C', MAFFT_BAT, '--localpair', '--thread', '-1',
             '--out', out_path, fasta_path],
            stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
            timeout=3600
        )
        if os.path.exists(out_path):
            names, seqs = parse_fasta_with_gaps(out_path)
            os.remove(out_path)
            return names, seqs
    except Exception as e:
        print(f'    ⚠ MAFFT error/ timeout: {e}', flush=True)
    finally:
        if os.path.exists(out_path):
            os.remove(out_path)
    return [], []


def load_ref_xml(xml_path):
    """Parse reference XML"""
    with open(xml_path) as f:
        content = f.read()
    return parse_alignment_xml(xml_path)


def build_test_cases():
    """Build list of test cases from BAliBASE directory"""
    cases = []
    for rv in ['RV11', 'RV12', 'RV20', 'RV30', 'RV40', 'RV50']:
        rv_dir = os.path.join(BASE_DIR, rv)
        if not os.path.isdir(rv_dir):
            continue
        for f in sorted(os.listdir(rv_dir)):
            if f.endswith('.tfa'):
                base = f[:-4]
                xml_path = os.path.join(rv_dir, base + '.xml')
                if os.path.exists(xml_path):
                    cases.append((rv, os.path.join(rv_dir, f), xml_path))
    return cases


TOOL_RUNNERS = {
    'clustalw': run_clustalw,
    'mafft': run_mafft,
}

TOOL_LABELS = {
    'clustalw': 'ClustalW 2.1',
    'mafft': 'MAFFT (L-INS-i)',
}

def main():
    if len(sys.argv) > 1 and sys.argv[1] != 'all':
        tools = [t for t in sys.argv[1:] if t in TOOL_RUNNERS]
    else:
        tools = list(TOOL_RUNNERS.keys())

    test_cases = build_test_cases()
    total = len(test_cases)
    print(f'Test cases: {total}\n')

    for tool in tools:
        label = TOOL_LABELS[tool]
        runner = TOOL_RUNNERS[tool]
        csv_path = os.path.join(OUTPUT_DIR, f'balibase_r1-5_{tool}.csv')

        # Resume support - skip only successful runs
        existing = set()
        if os.path.exists(csv_path):
            with open(csv_path) as f:
                for row in csv.DictReader(f):
                    if row['SP'] and row['SP'].strip():
                        existing.add((row['RV'], row['Test']))
            print(f'  🔄 {label}: found {len(existing)} completed, resuming')

        print(f'\n{"="*60}')
        print(f'  {label}')
        print(f'  {"="*60}')

        success, failed = 0, 0
        start_time = time.time()

        # Write header if new
        if not os.path.exists(csv_path):
            with open(csv_path, 'w', newline='') as f:
                csv.writer(f).writerow(['RV', 'Test', 'SP', 'TC', 'N_Seqs', 'Aligned_Cols', 'Core_Cols', 'Error'])

        for idx, (rv, tfa_path, xml_path) in enumerate(test_cases):
            name = os.path.basename(tfa_path).replace('.tfa', '')

            # Skip completed
            if (rv, name) in existing:
                continue

            done = success + failed + len(existing)
            t_start = time.time()
            err = None
            sp = tc = None

            try:
                ref_seqs, core_blocks, _ = parse_alignment_xml(xml_path)
                n_seqs = len(ref_seqs)

                aligned_names, aligned_seqs = runner(tfa_path)
                if not aligned_names:
                    err = 'tool returned no alignment'
                else:
                    core_len = sum(len(b) for b in core_blocks) if core_blocks else 0
                    aln_len = len(aligned_seqs[0]) if aligned_seqs else 0
                    sp, tc, details = score_alignments(
                        aligned_names, aligned_seqs, ref_seqs, core_blocks)
            except Exception as e:
                err = str(e)

            elapsed = time.time() - t_start

            # Append to CSV
            with open(csv_path, 'a', newline='') as f:
                w = csv.writer(f)
                w.writerow([rv, name,
                           f'{sp:.4f}' if sp is not None else '',
                           f'{tc:.4f}' if tc is not None else '',
                           len(ref_seqs) if sp else 0,
                           len(aligned_seqs[0]) if aligned_seqs and sp else 0,
                           core_len if core_blocks and sp else 0,
                           err or ''])

            if err:
                failed += 1
            else:
                success += 1

            remaining = total - (done + 1)
            eta = (time.time() - start_time) / max(1, success + failed) * remaining
            sp_str = f'{sp:.4f}' if sp else '---'
            status = '✅' if not err else '❌'
            print(f'  [{done+1:3d}/{total}] {rv:5s} {name:12s} SP={sp_str} {status} ({elapsed:.1f}s)  ETA:{eta:.0f}s', flush=True)

        elapsed = time.time() - start_time
        print(f'\n  ✅ {label}: {success}/{total-succeeded} new, {len(existing)} cached, {failed} errors, {elapsed:.0f}s')


if __name__ == '__main__':
    main()
