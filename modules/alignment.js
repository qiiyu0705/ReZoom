// ============================================
function exportAlignedFASTA() {
    if (proteins.length < 2 || !alignmentData[proteins[0].accession]?.displayPos) {
        showToast(t('toast.alignFirst'), 'warn');
        return;
    }
    const refDP = alignmentData[proteins[0].accession].displayPos;
    let nCols = refDP.reduce((m, v) => v > m ? v : m, 0) + 1;
    for (let pi = 1; pi < proteins.length; pi++) {
        const d = alignmentData[proteins[pi].accession];
        if (d && d.cols > nCols) nCols = d.cols;
    }

    let fasta = '';
    for (const p of proteins) {
        fasta += '>' + (p.name || p.accession) + '\n';
        const d = alignmentData[p.accession];
        if (d && d.displayPos) {
            const row = [];
            for (let c = 0; c < nCols; c++) {
                const ri = d.displayPos.indexOf(c);
                row.push(ri >= 0 ? p.sequence[ri] : '-');
            }
            const seq = row.join('');
            for (let s = 0; s < seq.length; s += 80) {
                fasta += seq.substring(s, s + 80) + '\n';
            }
        } else {
            for (let s = 0; s < p.sequence.length; s += 80) {
                fasta += p.sequence.substring(s, s + 80) + '\n';
            }
        }
    }

    const blob = new Blob([fasta], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = proteins[0].accession + '_aligned.fasta';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    showToast(t('toast.alignExport'), 'success');
}
