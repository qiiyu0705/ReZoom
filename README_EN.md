# ReZoom (璃朱 ReZoom)

A protein-sequence visualization browser designed for chemical-biology researchers. Supports multiple-sequence alignment, automatic UniProt fetching, feature annotation browsing, pLDDT confidence curves, PDB structure mapping, BLAST analysis, physicochemical conservation analysis, molecular-cloning tooling, autonomous AI-Agent operation, and publication-grade export.

*中文文档 / Chinese documentation: [README.md](README.md)*

[![License: MIT](https://img.shields.io/badge/License-MIT-green.svg)](LICENSE)
[![Language: Vanilla JS / HTML](https://img.shields.io/badge/Language-Vanilla%20JS%20%2F%20HTML-blue.svg)](index.html)
[![Platform: Browser](https://img.shields.io/badge/Platform-Browser-ff69b4.svg)](build/ReZoom.html)
[![i18n: 中文 / EN](https://img.shields.io/badge/i18n-中文%20%2F%20EN-orange.svg)](README.md)

## 📸 Screenshot

![ReZoom main interface](docs/screenshot_en.png)

> Main-interface screenshot: the initial state after opening the single-file build `build/ReZoom.html`. Once you import data, you can inspect sequences, features, and alignments.

---

## 📦 Quick Start

Download the single-file [`build/ReZoom.html`](build/ReZoom.html) and **open it directly in your browser by double-clicking** — no server, no install, works offline.

### 🤖 Get Started with AI (Recommended)

The right-hand AI panel lets you drive the canvas with **natural language**. For example (only a few samples):

| Say "help me…" | It will automatically |
|----------------|----------------------|
| `load O00469` | search UniProt and load the sequence |
| `align all sequences` | BioMSA progressive multiple-sequence alignment |
| `turn on amino-acid coloring` | AA chemical-property coloring |
| `show pLDDT` | AlphaFold confidence curve |
| `hide positions 200 to 600` | collapse the specified range |
| `reverse translate` | compute the DNA sequence |
| `export report` | generate a full analysis report |

- **Multi-step workflows** are supported: `"load O00469 and Q02809, align, then hide 200–600"`.
- The AI can call **26 tools** in total (see the *🤖 AI Agent Architecture* section below), covering loading, alignment, coloring, analysis, cloning, folding, and export — **please use and stress-test the AI alignment a lot, and share your real-world experience with us!**
- First-time use requires an API Key entered under **Settings ▸ AI Assistant Configuration**.

### Loading Data

**Option 1: Search a UniProt Accession (recommended)**
1. Type an accession (e.g. `Q02809`) into the sidebar search box and press Enter.
2. FASTA sequence + UniProt JSON features are downloaded automatically.
3. Batch input is supported: `Q02809, O00469, O60568`.

**Option 2: Drag & drop local files**
1. Drag FASTA (`.fasta`/`.fa`) and UniProt JSON feature files (`.json`) onto the canvas area.
2. Or click the paperclip icon 📎 in the sidebar to choose files.

---

## 🎯 Feature Overview

### Visualization

| Feature | Description |
|---------|-------------|
| Multi-sequence tracks | Infinite canvas, zoom/pan/minimap |
| Region features | Color bars (Domain, Chain, Disulfide, etc.) |
| Point features | Triangle/diamond markers (Active site, Glycosylation, etc.) |
| Bridge features | Arc between two points (Disulfide bond) |
| Amino-acid coloring | By chemical-property class |
| Conservation coloring | Identity / AMAS physicochemical |
| Alignment heatmap | Smoothed sliding-window display |
| Box-select sequence | Shift+drag, with a bottom toolbar for actions |
| **Region folding** | Hide irrelevant ranges while preserving alignment-column positions |

### Global Alignment

- **BioMSA** progressive multiple-sequence alignment (pure JS / MIT, © 2021 Paul Pillot, [npm: biomsa](https://www.npmjs.com/package/biomsa) / 24 KB)
  - Tree-guided progressive + profile–profile alignment strategy
  - BLOSUM62 substitution matrix + diagonal heuristic acceleration
  - BAliBASE R1–5 benchmark **SP = 0.7212** (386 cases; higher Sum-of-Pairs is better — below MAFFT's **0.8518**). As a pure front-end JS engine this is a reasonable result, and there is headroom for improvement via AI / parameter tuning — please use the AI alignment often and share your test results.
- Fallback: Needleman–Wunsch + affine gap penalty + feature-anchor weighting.
- **Alignment mode**: performed automatically by BioMSA (supports global/local alignment and "reset alignment"). The manual gap insert/delete editing mode is no longer provided; for local fine-tuning use the "region folding" feature instead.

### Molecular Cloning

1. Create a working sequence → add substitution / deletion / tag.
2. Reverse translate → codon highlight → DNA export.
3. Extended tags: His6 / FLAG / GST / MBP / StrepII / SUMO, etc.
4. **Inline tag display**: a working sequence's N-terminal / internal / C-terminal tags are rendered inline as new columns in the alignment view, making insertion sites easy to verify at a glance.
5. **Deletion / truncation marker mode**: residues are marked with strikethrough and kept in place (positions preserved); residues are only actually removed when reverse-translation has "apply deletion/truncation" checked.

### Export

| Feature | Format | Description |
|---------|--------|-------------|
| Publication-grade PNG | `.png` | White background + legend + adjustable DPI (1×–6×), compact mode and element toggles (pLDDT / PDB / features / heatmap / minimap) |
| Interactive snapshot | `.json` | Full-state save/restore, supports drag-in |
| Full analysis report | `.html` | Sequences / features / alignment / AI chat all included |
| Aligned FASTA | `.fasta` | Gapped multi-sequence FASTA |

### Chinese / English Switching

- The toolbar "中/EN" button switches all UI text synchronously.
- Preference is auto-saved to `localStorage`.
- When switching language, already-open dialogs re-render into the new language immediately, while your typed input and checkbox states are preserved (input-type dialogs refresh statically via `data-i18n` to avoid overwriting form content).

### Dark / Light Theme

- Dark: background `#0b0d13` + teal `#00d4aa`.
- Light: background `#f5f6fa` + deep blue `#1a5bbf`.

---

## ⌨️ Keyboard & Mouse

| Action | Effect |
|--------|--------|
| Scroll wheel | Pan horizontally |
| Ctrl + scroll | Zoom |
| Mouse drag | Pan the view |
| Shift + drag | Box-select a region |
| Click a selected region | Bottom action bar (copy / local align / add feature / hide) |
| Click ⋯ | Bottom action bar (expand hidden regions) |
| Ctrl+Z / Ctrl+Shift+Z | Undo / redo |

---

## 🤖 AI Agent Architecture

### Workflow

```
User input → Agent loop (max 5 rounds)
  ├─ Build messages (system prompt + canvas state + history)
  ├─ API call (Function Calling)
  ├─ Execute 1~N tools → inject results → continue
  └─ Synthesize summary → reply to user
```

### 26 Callable Tools

| Category | Tool | Description |
|----------|------|-------------|
| Data fetch | `fetchUniProt` | Load sequence + features |
| | `togglePLDDT` / `togglePDB` | Structural data |
| | `runBlast` | UniProt homology search |
| Alignment | `autoAlign` / `localAlign` / `resetAlignment` | Global / local alignment |
| Coloring | `toggleAAColoring` / `toggleConservationColoring` | |
| | `toggleConservationMode` | Identity / AMAS |
| Analysis | `showDiffTable` / `showAlignmentReport` | |
| | `showFeatureStats` / `showSimilarityMatrix` | |
| | `searchPubMed` | PubMed literature search |
| Cloning | `createWorkingSeq` / `reverseTranslate` | |
| | `insertTag` / `replaceResidue` / `deleteRegion` | |
| Folding | `hideRegion` / `showRegion` | Region hide / show |
| View | `toggleTheme` / `exportPNG` | |
| | `toggleLanguage` | Chinese / English switch |
| Debug | `exportAgentLog` | Call log |

---

## 🐛 Known Issues

- Under the `file://` protocol, browsers do not support `crypto.subtle` (does not affect core functionality).
- **PDB secondary-structure mapping**: relies on the SIFTS API to map PDB residues onto UniProt coordinates; when the API is unavailable it degrades gracefully, and the secondary-structure display may then be inaccurate.
- **Hidden regions vs. global alignment / pLDDT interaction**: after several sequences each hide different ranges and are re-aligned, the intersecting ranges may leave gaps — this is a design limitation of display-layer compression, not a crash.

---

## 🔒 Security

This tool reads local files, downloads JSON from UniProt, loads snapshots (`.json`), and supports natural-language AI operations. To defend against malicious / tampered files or crafted feature-injection scripts (**stored XSS**), it uses defense in depth:

1. **Entry-point interception**: when loading snapshots, parsing UniProt features, or manually adding features (form or file), it scans feature text fields (`type` / `description` / `featureId` / `ligand` / `evidences`, etc.) for script payloads (`<script`, `<svg onload>`, `on\w+=` event handlers, `javascript:` / `data:` / `vbscript:`, etc.). A match rejects the import and alerts the user.
2. **Render escaping**: every piece of feature information is passed through `escapeHtml` before being inserted into page HTML, so even if interception is bypassed it will not execute.

> Entry-point interception only targets **explicitly dangerous** script payloads and will **not** falsely flag real biological annotations that contain `<`, `>`, `&` (e.g. `R>K`, `pH<7`, `A&B`).

⚠️ **The AI API Key is stored in plaintext in the browser's `localStorage`.** Do not configure it on public / shared devices (the Settings screen already warns about this).

---

## ⚠️ Disclaimer

⚠️ This tool is intended for **research and educational purposes only**. It must **not** be used for clinical diagnosis, medical decision-making, or any health-related judgment. All multiple-sequence alignments, feature annotations, structure mappings, and AI-generated results are for reference only; please verify against the original literature and experimental data before use.

---

## 💬 Feedback / Bug Reports

This project is still **under active development** — any usage feedback, bug reports, or feature suggestions are welcome; every one of them helps make the tool better!

- **In-app feedback entry**: click "Settings ▸ Feedback / Suggestions" in the top-right corner, which opens the feedback page automatically.
- **GitHub Issues (recommended)**: open an Issue in the repository to report a bug or propose a feature.

> ⚠️ The feedback page and Issue link currently point to placeholder addresses and will be updated to the real ones after the project is set up on GitHub.

---

## 🚧 Roadmap

This project is still **under active development**; the following directions are planned / in progress — vote or add the features you most want in an Issue:

- **Overlay feature names on exported PNG**: the publication-grade PNG currently marks features with color blocks / short lines; the next step is to overlay feature names (Domain names, Disulfide, tag labels, etc.) as text annotations on the image.
- **Open custom stop-codon tags**: complete reverse-translation pass-through and amino-acid position skipping, and open up custom ATGC stop-codon tags.
- **True position-closing for "apply deletion/truncation" PNG export**: currently checking "apply deletion/truncation" only marks but does not perform position-closing compression; we plan to implement position-closing after residue removal so the exported sequence is continuous.
- **AI preset workflows**: for longer multi-step tasks (e.g. mutation analysis), provide a carefully crafted prompt template so the AI Agent can complete the steps more efficiently and autonomously.

---

## 📚 Citation

If this tool helps your research, please cite it in your publication:

```bibtex
@software{He2026ReZoom,
  author    = {He, Qiyu and He, Qizhen},
  title     = {ReZoom: Protein Sequence Visualization Browser},
  year      = {2026},
  publisher = {GitHub},
  url       = {https://github.com/qiiyu0705/ReZoom},
  note      = {MIT License}
}
```


---

## 🔧 Technical Architecture

### File Structure

```
ProteinVisualizer_OpenSource/
├── index.html                   ← dev mode, loads 16 JS modules (styles inlined in <style>)
├── lib/
│   └── biomsa.js                ← BioMSA progressive-alignment library (© 2021 Paul Pillot, MIT; full license header in file)
├── modules/
│   ├── i18n.js                  ← internationalization engine (400+ keys)
│   ├── constants.js             ← constants, feature types, AA coloring, codon table
│   ├── misc.js                  ← globals, hiddenRanges, escapeHtml, looksLikeXss/featureHasXss (XSS guard), computeGlobalEmptyRanges
│   ├── undo.js                  ← undo / redo
│   ├── features.js              ← feature-selection logic
│   ├── features-ui.js           ← box-select add-feature UI
│   ├── clone.js                 ← molecular cloning, working sequences, reverse translation, DNA export
│   ├── fetch.js                 ← data fetching (UniProt/PDB/SIFTS/Blast), file drag-in, list rendering
│   ├── alignment.js             ← aligned-FASTA export
│   ├── export.js                ← export features
│   ├── biomsa-align.js          ← BioMSA adapter
│   ├── viewer.js                ← ProteinViewer main class (render engine + feature management + Smith-Waterman)
│   ├── agent-tools.js           ← tool registry (26 tools)
│   ├── agent-executor.js        ← tool parser + executor
│   ├── agent-engine.js          ← Agent-loop core
│   └── ai-assistant.js          ← AI context, system prompt
├── build/
│   └── ReZoom.html   ← single-file release (≈ 607 KB / 11,368 lines)
├── rebuild.py                   ← build script (supports lib/*.js)
└── README.md
```

### Load Order (⚠️ Critical)

```
lib/biomsa.js → i18n.js → constants.js → misc.js → undo.js → features.js →
features-ui.js → clone.js → fetch.js → alignment.js →
export.js → biomsa-align.js → viewer.js →
agent-tools.js → agent-executor.js → agent-engine.js → ai-assistant.js
```

---

## 🧪 Development & Testing

### Build the Single File

```bash
# Build the single file from modules
python3 rebuild.py
```

### Regression Tests

The project ships two **jsdom headless regression scripts** (no browser needed; they load `build/ReZoom.html` and run assertions automatically):

| Script | Coverage |
|--------|----------|
| `regress_manual.js` | Core regression after the manual-alignment mode was removed: dual-sequence auto-align, undo/redo/reset/export |
| `regress_securityfix.js` | Security-fix regression (35 assertions total): XSS entry-point block + render escaping, drag-in snapshot import, alignmentState whitelist, removeWorkingSeq residue cleanup, undo-snapshot `features:undefined` guard |
| `regress_modal_container.js` | Modal-container residue regression (11 assertions): the API-Key dialog closes cleanly and resets its containers, avoiding a stale dialog reopening. |

Run (install the `jsdom` test dependency locally the first time):

```bash
cd ProteinVisualizer_OpenSource
npm install jsdom     # first time only: install headless test dependency
node tests/regress_securityfix.js
```

Pass when every line prints `PASS` and the exit code is `0`. Runtime noise such as `WINDOW ERROR: viewer.markDirty` is harmless headless-environment noise and does not affect assertion results.

### Sample Data (`sample_data/`)

`sample_data/` contains a batch of hand-tested FASTA / feature JSON covering normal and edge cases, ready to drag into the app:

| File | Description |
|------|-------------|
| `standard.fasta` / `standard_2.fasta` | standard normal sequences |
| `multi_sequence.fasta` | multiple sequences (load several entries at once) |
| `large_10mb.fasta` | large-file stress test (≈ 10 MB) |
| `invalid_aa.fasta` | contains illegal amino-acid characters (robustness test) |
| `empty.fasta` | empty file |
| `blank_lines.fasta` | contains blank lines |
| `encoding_error.fasta` | encoding error |
| `missing_header.fasta` | missing FASTA header line |
| `L*.fasta` / `Z-LH2b.fasta` | sample protein sequences |
| `L*_ActiveSite.json` / `L*_PTM.json` / `ZLH1_ActiveSite_*.json` | corresponding active-site / PTM annotations, including two deliberately malformed samples: `_no_seqnum` (missing sequence number), `_wrong_pos` (out-of-range position) |

> The repository also ships `test_data/` (UniProt standard sequences such as P11532, Q5VST9) and `test_fixtures/` (security cases such as XSS and special accessions).

---

## 👥 Authors

- **He Qiyu** —— design and primary development of the tool.
- **He Qizhen** —— co-author, who assisted with extensive bug testing and feature validation; the tool's stability owes much to his repeated trials and feedback.

## 🙏 Acknowledgements

- Thanks to **He Qizhen** for his heavy investment in the testing and validation phase, which made the tool stable and reliable.

---

## 📄 License

This project is released under the **MIT License**.

- Main project license: [`LICENSE`](LICENSE) (Copyright © 2026 He Qiyu, He Qizhen, The University of Hong Kong)
- Third-party dependency licenses (BioMSA, etc.): [`THIRD-PARTY-NOTICES.md`](THIRD-PARTY-NOTICES.md)

⚠️ The alignment engine **BioMSA** is a third-party MIT-licensed library owned by Paul Pillot (npm: `biomsa`, bundled in `lib/biomsa.js`); its copyright and license notice are in `THIRD-PARTY-NOTICES.md` and distributed with this project.
⚠️ **BALiBASE** is a third-party academic benchmark dataset governed by independent terms of use and is **not redistributed** with this repository; the `benchmark/` evaluation scripts are the project's own code and are published with the repository — obtain the data from the official source and place it locally to reproduce the results.
