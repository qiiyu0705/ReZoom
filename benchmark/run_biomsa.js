/**
 * Benchmark BioMSA on BAliBASE R1-5
 * Usage: node run_biomsa.js
 */
const fs = require('fs');
const path = require('path');
const biomsa = require('../lib/biomsa.js'); // 复用仓库唯一的 biomsa 库（lib/biomsa.js），避免 benchmark/ 再存一份冗余副本

const BASE = path.normalize(path.join(__dirname, '..', 'BALiBASE', 'BAliBASE_R1-5', 'bb3_release'));
const CSV = path.join(__dirname, 'output', 'balibase_r1-5_biomsa.csv');

// PAUPER MSF parser - super simple, just count '..' pairs for core blocks
function parseXml(xmlPath) {
    const xml = fs.readFileSync(xmlPath, 'utf-8');
    
    // Extract reference sequences from MSF block
    const msfMatch = xml.match(/<msf-block>([\s\S]*?)<\/msf-block>/);
    if (!msfMatch) return {refSeqs: {}, coreBlocks: []};
    
    const msfLines = msfMatch[1].split('\n');
    const refSeqs = {};
    let currentName = null;
    const seqParts = {};
    
    for (const line of msfLines) {
        const trimmed = line.trim();
        if (trimmed.startsWith('CLUSTAL') || trimmed.startsWith('MSF') || trimmed.startsWith('Name:')) continue;
        if (trimmed.startsWith('//')) break;
        if (trimmed === '') continue;
        
        // MSF format: name  sequence...
        const parts = trimmed.split(/\s+/);
        if (parts.length >= 2 && /^[A-Za-z]/.test(parts[0]) && /^[A-Za-z\-\.]/.test(parts[1])) {
            const name = parts[0];
            const seq = parts.slice(1).join('').replace(/\./g, '-');
            if (!seqParts[name]) seqParts[name] = [];
            seqParts[name].push(seq);
        }
    }
    
    for (const [name, parts] of Object.entries(seqParts)) {
        refSeqs[name] = parts.join('');
    }
    
    // Extract core blocks from RSF section
    const rsfMatch = xml.match(/<rsf-block>([\s\S]*?)<\/rsf-block>/);
    const coreBlocks = [];
    if (rsfMatch) {
        for (const line of rsfMatch[1].split('\n')) {
            const m = line.match(/^\s*(\d+)\s+(\d+)\s+(\d+)/);
            if (m) {
                coreBlocks.push([parseInt(m[2]), parseInt(m[3])]);
            }
        }
    }
    
    return {refSeqs, coreBlocks};
}

function calculateSP(refSeqs, coreBlocks, aligned) {
    const refNames = Object.keys(refSeqs);
    const refLen = refSeqs[refNames[0]].length;
    
    // Build position mapping for each query sequence
    const seqs = {};
    for (const [name, seq] of Object.entries(aligned)) {
        seqs[name] = seq;
    }
    
    let totalPairs = 0;
    let matchPairs = 0;
    
    // For each core block column
    for (const [start, end] of coreBlocks) {
        for (let col = start; col <= end && col < refLen; col++) {
            const refChars = {};
            for (const name of refNames) {
                const ch = refSeqs[name][col];
                if (!ch || ch === '-') continue;
                refChars[name] = ch;
            }
            
            // Compare all pairs of sequences that have a residue at this column
            const seqNames = Object.keys(refChars);
            for (let i = 0; i < seqNames.length; i++) {
                for (let j = i + 1; j < seqNames.length; j++) {
                    const ni = seqNames[i];
                    const nj = seqNames[j];
                    totalPairs++;
                    // Find aligned char at position col
                    const qi = seqs[ni] ? seqs[ni][col] || '-' : '-';
                    const qj = seqs[nj] ? seqs[nj][col] || '-' : '-';
                    if (refChars[ni] === refChars[nj] && qi === qj) {
                        matchPairs++;
                    }
                }
            }
        }
    }
    
    return totalPairs > 0 ? matchPairs / totalPairs : 0;
}

async function run() {
    const testCases = [];
    for (const rv of ['RV11', 'RV12', 'RV20', 'RV30', 'RV40', 'RV50']) {
        const rvDir = path.join(BASE, rv);
        if (!fs.existsSync(rvDir)) continue;
        for (const f of fs.readdirSync(rvDir).sort()) {
            if (f.endsWith('.tfa')) {
                const base = f.slice(0, -4);
                const xmlPath = path.join(rvDir, base + '.xml');
                if (fs.existsSync(xmlPath)) {
                    const tfaPath = path.join(rvDir, f);
                    const fasta = fs.readFileSync(tfaPath, 'utf-8');
                    const seqs = [];
                    let cur = '';
                    for (const line of fasta.split('\n')) {
                        if (line.startsWith('>') && cur) { seqs.push(cur); cur = ''; }
                        else if (!line.startsWith('>') && line.trim()) cur += line.trim();
                    }
                    if (cur) seqs.push(cur);
                    testCases.push({rv, name: base, seqs, xmlPath});
                }
            }
        }
    }
    
    console.log(`Test cases: ${testCases.length}`);
    
    // Check resume
    const done = new Set();
    if (fs.existsSync(CSV)) {
        const lines = fs.readFileSync(CSV, 'utf-8').split('\n').filter(l => l.trim());
        for (let i = 1; i < lines.length; i++) {
            const parts = lines[i].split(',');
            if (parts[0] && parts[1]) done.add(parts[0] + ':' + parts[1]);
        }
        console.log(`Resuming: ${done.size} completed`);
    }
    
    let success = 0, failed = 0;
    const startTime = Date.now();
    
    for (let i = 0; i < testCases.length; i++) {
        const {rv, name, seqs, xmlPath} = testCases[i];
        const key = rv + ':' + name;
        
        if (done.has(key)) continue;
        
        const t0 = Date.now();
        let sp = 0;
        let err = '';
        
        try {
            const {refSeqs, coreBlocks} = parseXml(xmlPath);
            if (Object.keys(refSeqs).length === 0) {
                err = 'no ref seqs parsed';
            } else if (seqs.length < 2) {
                err = 'too few sequences';
            } else {
                const result = await biomsa.align(seqs, {type:'amino', gapopen:-24, gapextend:-4});
                const aligned = {};
                const refNames = Object.keys(refSeqs);
                for (let j = 0; j < refNames.length && j < result.length; j++) {
                    aligned[refNames[j]] = result[j];
                }
                sp = calculateSP(refSeqs, coreBlocks, aligned);
            }
        } catch (e) {
            err = e.message || String(e);
        }
        
        const elapsed = ((Date.now() - t0) / 1000).toFixed(1);
        
        // Write CSV incrementally
        const line = `${rv},${name},${sp.toFixed(4)},,${seqs.length},${err ? 0 : 0},,${err}`;
        fs.appendFileSync(CSV, line + '\n');
        
        if (err) {
            failed++;
            console.log(`[${i+1}/${testCases.length}] ${rv} ${name} ❌ ${err} (${elapsed}s)`);
        } else {
            success++;
            console.log(`[${i+1}/${testCases.length}] ${rv} ${name} SP=${sp.toFixed(4)} ✅ (${elapsed}s)`);
        }
    }
    
    const elapsed = ((Date.now() - startTime) / 1000 / 60).toFixed(1);
    console.log(`\nDone! ${success + done.size}/${testCases.length} (${success} new + ${done.size} cached), failed: ${failed}, ${elapsed}min`);
}

run().catch(e => console.error('Fatal:', e));
