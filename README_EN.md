# ReZoom (璃朱 ReZoom) — v1.1

A protein-sequence visualization browser designed for chemical-biology researchers. Supports multiple-sequence alignment, automatic UniProt fetching, feature annotation browsing, pLDDT confidence curves, PDB structure mapping, BLAST analysis, physicochemical conservation analysis, molecular-cloning tooling, autonomous AI-Agent operation, **traceable analysis**, and publication-grade export.

> **What's new in v1.1**: the AI Agent grew from 26 to **38 tools** (six of them read-only Query tools that enforce a "query first, then answer" discipline); new **plan mode** and **thinking mode**, **context slimming**, **tool-call transparency** and fully bilingual tool messages; plus a **verification loop** that traces every AI conclusion back to a real data read (see *🤖 AI Agent Architecture* below). **Nonsense tags (custom ATGC) are stripped in this release** and remain under development.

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
- The AI can call **38 tools** in total (see the *🤖 AI Agent Architecture* section below), covering loading, alignment, coloring, analysis, cloning, folding, and export — **please use and stress-test the AI alignment a lot, and share your real-world experience with us!**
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
6. **Primer design**: the "🧬 Design Primers" block in the cloning panel — `amplify` mode generates forward/reverse primer pairs from an amino-acid range, while `mutagenesis` mode detects mutation sites on the working sequence and produces QuikChange-style overlapping primers. Tm uses the **SantaLucia nearest-neighbor thermodynamic model** (not a Wallace estimate), with QC heuristics covering GC% 40–60, 3′ GC clamp, hairpins and primer dimers.
7. **Physicochemical properties**: the "⚖️ Properties" block computes molecular weight, theoretical pI, ε280 and GRAVY deterministically (pure local functions, no network), calibrated to match ExPASy ProtParam exactly (pI 9.36 / 6.33, MW 16238.65 / 43653.18, and so on). Values describe the plain amino-acid sequence and do **not** include corrections for PTMs, glycosylation or disulfide bonds.
8. **Removing tags**: either the cloning panel's "Delete tag" action or the Agent tool `removeTag` removes an inserted tag or custom sequence — the sequence and all downstream coordinates roll back automatically.

> Note: v1.1 does **not** support "nonsense tags" (custom ATGC). That feature was stripped from this release and remains under development. All other cloning tags (His6, FLAG, etc.) are unaffected.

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
User input → Agent loop (max N rounds, default 10)
  ├─ Build messages (system prompt + canvas state + history)
  ├─ API call (Function Calling)
  ├─ Execute 1~N tools → inject results → continue
  └─ Synthesize summary → reply to user
```

### 38 Callable Tools

**Read-Only Query Tools (6, all local, no network)**

| Tool | Description | Network |
|------|-------------|---------|
| `getCanvasState` | Lightweight canvas snapshot (protein count / alignment / features / selection / working seq / hidden ranges) | No |
| `getResidueContext` | Single-residue identity / chemistry group / features / cross-family column correspondence | No |
| `getFeaturesInRange` | All features within a residue range | No |
| `getConservationScore` | Per-column conservation (identity% / majority / per-protein residues / AMAS score 0–1), ≤200 columns | No |
| `getSequenceWindow` | Sequence window (optional flank), ≤500 residues | No |
| `computeProteinProps` | Deterministic physicochemical properties (MW / theoretical pI / ε280 / GRAVY); working sequence takes precedence, a residue range may be given; pure local functions, zero network | No |

**Action Tools (32, modify the canvas)**

| Category | Tool | Description |
|----------|------|-------------|
| Data fetch | `fetchUniProt` | Load sequence + features |
| | `togglePLDDT` / `togglePDB` | Structural data |
| | `runBlast` | UniProt homology search |
| | `searchPubMed` | PubMed literature search (esummary metadata by default; escalates to efetch for abstracts) |
| Alignment | `autoAlign` / `localAlign` / `resetAlignment` | Global / local alignment |
| | `runMafft` | EBI online MAFFT high-quality alignment (requires internet) |
| Coloring | `toggleAAColoring` / `toggleConservationColoring` | |
| | `toggleConservationMode` | Identity / AMAS |
| Analysis | `showDiffTable` / `showAlignmentReport` | |
| | `showFeatureStats` / `showSimilarityMatrix` | |
| Cloning | `createWorkingSeq` / `reverseTranslate` | |
| | `insertTag` / `replaceResidue` / `deleteRegion` | |
| | `designPrimer` | Primer design (`amplify` / `mutagenesis`, nearest-neighbor Tm) |
| | `removeTag` | Remove an inserted tag or custom sequence; coordinates roll back automatically |
| Folding | `hideRegion` / `showRegion` | Region hide / show |
| View | `toggleTheme` / `exportPNG` | |
| | `toggleLanguage` | Chinese / English switch |
| Debug | `exportAgentLog` | Call log |
| Data editing | `addCustomFeature` / `addCustomLabel` / `removeProtein` | |

> **Network dependency**: only four action tools need internet — `fetchUniProt` / `runBlast` / `searchPubMed` / `runMafft` (endpoints: `rest.uniprot.org`, `ebi.ac.uk` + `rest.uniprot.org`, `eutils.ncbi.nlm.nih.gov`, `ebi.ac.uk`). Everything else is local: double-click `build/ReZoom.html` and use it offline.

#### `searchPubMed`: two retrieval depths

PubMed search runs on NCBI E-utilities in two tiers — **lightweight by default, deeper on demand** — to save request quota while still giving access to actual paper content when it matters:

| `detail` | Endpoints | Returns | When to use |
|---|---|---|---|
| `summary` (**default**) | `esearch` + `esummary` | Title / authors / journal / year / DOI (**no abstract**) | "Which papers exist?", building a reference list, citation checks |
| `full` | the above + `efetch` (`retmode=xml`) | Adds the **abstract** of each hit (structured sections such as BACKGROUND / METHODS are preserved) | "What does this paper say?", core conclusions, methods |

Escalation is the AI's call: **when you ask about a paper's actual content — conclusions, methods, findings — or explicitly request detail, it sets `detail="full"` and fetches abstracts via `efetch` on its own**, with no need to remind it each time. You can also just say "show me the abstracts" to trigger it. If `efetch` fails, the tool degrades gracefully to metadata only and says so in its return message, so the search itself never fails.

### Verification Loop: Why AI Conclusions Are Trustworthy

The biggest risk in using LLMs for scientific analysis isn't wrong answers — it's answers that **sound right**: confident tone, clean formatting, fabricated numbers. ReZoom doesn't solve this by asking the LLM to "please don't hallucinate." **Verification is enforced at the executor level in code — independent of whether the LLM follows prompt instructions.**

#### Code-Level Enforcement (Does Not Rely on LLM Cooperation)

| Mechanism | Implementation Layer | What It Prevents |
|-----------|---------------------|------------------|
| **Forced stateDiff injection** | `agent-executor.js` captures a canvas snapshot before and after every tool call, computes a diff, and **directly attaches it to the return value** — the LLM cannot skip or fabricate it | The model thinking an action succeeded when nothing changed; hallucinating effects |
| **Auto-rollback on failure** | `agent-executor.js` detects tool exceptions with an advanced undo stack and automatically calls `undo()` to revert — even if the LLM ignores the error, state stays clean | A partially failed operation leaving corrupted state |
| **Repeat-call auto-abort** | `agent-engine.js` terminates the loop immediately when two consecutive rounds produce identical tool call signatures — no reliance on the LLM "noticing" the loop | The LLM getting stuck repeating the same tool call |
| **plan gate** (`auto` level) | In `auto` mode the Agent's first round emits plan text only — **tools are blocked** at that point; execution then continues automatically. The gate lives in code, not in the prompt | The LLM acting on complex / irreversible tasks without ever showing its plan |

#### Prompt-Layer Guidance (Supplementary Division of Labor)

- **"Query first, then answer" rule**: all 6 `get*` Query tools carry `[READ-ONLY]` labels; the system prompt enforces a hard rule — conservation, cross-family residue correspondence, interval features, physicochemical properties and similar analyses **must pull data via Query tools before answering**.
- **Identity check (VERIFY) rule**: after loading a protein, the Agent cross-checks the request against **name / species / length** — if any of the three differs, the accession is treated as wrong and reporting the loaded protein's data under the requested protein's name is forbidden. **Family-similar names must be distinguished by their exact suffix** (THBS1 vs THBS2, COL1A1 vs COL4A1, and so on; silently renaming a loaded protein in the answer is forbidden). Unrecognized or failed accessions must be stated plainly and never fabricated. **Functional, disease or literature claims asserted by the user must be verified by search first**; if no support is found, they are marked `[unverified]`.
- **Context slimming (inverse grounding)**: per-residue alignment mapping arrays have been removed from the prompt (~78% token savings). The model literally does not have that data in its context — to answer, it must call a Query tool. For proteins exceeding 3000 aa, sequences themselves are also excluded from the prompt.
- **Tool call transparency**: every tool call renders inline in the chat as a collapsible block, **interleaved at its actual position in the conversation flow**. Open it to see the full JSON — parameters, return value, and `stateDiff`. Cyan left border = Query (read-only), amber = Action (modifies canvas).
- **Self-check prompt**: the prompt guides the LLM to call `getCanvasState` after actions to verify `stateDiff` — but even if the LLM skips this, `stateDiff` is already attached to the return value.
- **Undo belongs to the user**: the AI panel has an `↩ Undo` button sharing the **same undo stack as the main UI**. `undo` is **deliberately NOT exposed as an Agent tool** — rollback authority stays with you; the LLM cannot unilaterally reverse your manual operations.

> **Core design principle**: "What the LLM *can* do" is determined by the tool registry. "What the LLM *cannot refuse* to do" is enforced by the executor layer. "What the LLM *cannot lie about having done*" is recorded by the stateDiff facts. The three layers are independent and do not depend on each other.

The verification loop is locked by regression tests, the most directly relevant being:

| Test | What It Guards |
|------|---------------|
| `regress_plod_golden` | Exact conclusions from real PLOD1/2/3 sequences: H666 → column 686, per-column identity 100%. Any change = failure |
| `regress_context_slim` | Slimming is lossless — info removed from prompt can be retrieved verbatim through tools |
| `regress_tool_transparency` | Call logs must carry parameters, return values, and `stateDiff` — enforced at output format level, not via prompt |
| `regress_render_order` | Tool blocks interleave at call position, not stacked at top |
| `regress_phase3` | Undo shares global stack; `undo` must not appear in the tool registry |
| `regress_agent_query` | All 6 Query tools: parameter validation, return format, boundary behavior — the forced data pipeline is intact |
| `regress_grounding` | Self-check gate — residue coordinates claimed must fall within real ranges; reference sequences return unmodified |
| `regress_plan_confirm` | Plan mode has two levels (`off` / `auto`; the legacy `confirm` value falls back to `auto`) plus thinking-mode degradation — the plan gate is enforced in code, not cosmetic |

### AI Settings

Under "Settings → API Key Configuration":

| Item | Description |
|------|-------------|
| API Key / Endpoint / Model | Any OpenAI-Chat-Completions-compatible endpoint |
| Clear key on exit | When checked, key is stored in memory only (not localStorage) — for public computers |
| **Plan Mode** | `off` (default, execute directly) / `auto` (show plan, auto-continue) / `confirm` (show plan + wait for user click); `auto` balances transparency and flow, `confirm` for complex / teaching scenarios |
| **Thinking Mode** | On by default; request body automatically carries `thinking` parameter; falls back gracefully on unsupported endpoints |
| **Agent Max Rounds** | 5 / 10 / 15, default 10. Maximum consecutive tool-calling rounds per message; invalid values fall back to 10 |

---

## 🐛 Known Issues

- Under the `file://` protocol, browsers do not support `crypto.subtle` (does not affect core functionality).
- **PDB secondary-structure mapping**: relies on the SIFTS API to map PDB residues onto UniProt coordinates; when the API is unavailable it degrades gracefully, and the secondary-structure display may then be inaccurate.
- **Hidden regions vs. global alignment / pLDDT interaction**: after several sequences each hide different ranges and are re-aligned, the intersecting ranges may leave gaps — this is a design limitation of display-layer compression, not a crash.
- **Nonsense tags (custom ATGC)**: stripped in v1.1. The "🧬 Nonsense tag" entry in the feature dropdown produces nothing; attempting to select it reports "stripped in v1.1 (under development)".

---

## 🔒 Security

This tool reads local files, downloads JSON from UniProt, loads snapshots (`.json`), and supports natural-language AI operations. To defend against malicious / tampered files or crafted feature-injection scripts (**stored XSS**), it uses defense in depth:

1. **Entry-point interception**: when loading snapshots, parsing UniProt features, or manually adding features (form or file), it scans feature text fields (`type` / `description` / `featureId` / `ligand` / `evidences`, etc.) for script payloads (`<script`, `<svg onload>`, `on\w+=` event handlers, `javascript:` / `data:` / `vbscript:`, etc.). A match rejects the import and alerts the user.
2. **Render escaping**: every piece of feature information is passed through `escapeHtml` before being inserted into page HTML, so even if interception is bypassed it will not execute.
3. **Snapshot serialization whitelist**: exporting a snapshot fully serializes `_mods` / `_baseFeatures` under a type-and-coordinate whitelist, adds a `modHasXss()` script scan, and migrates legacy models; the import path runs the same validation, so crafted data can neither execute scripts nor silently drop your edits.

> Entry-point interception only targets **explicitly dangerous** script payloads and will **not** falsely flag real biological annotations that contain `<`, `>`, `&` (e.g. `R>K`, `pH<7`, `A&B`).

⚠️ **The AI API Key is stored in plaintext in the browser's `localStorage`** (unless you enable "clear key on exit"). Do not configure it on public / shared devices (the Settings screen already warns about this).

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
├── index.html                   ← dev mode, loads 26 JS files (1 lib + 25 modules); styles inlined in <style>
├── lib/
│   └── biomsa.js                ← BioMSA progressive-alignment library (© 2021 Paul Pillot, MIT; full license header in file)
├── modules/
│   ├── i18n.js                  ← internationalization engine (400+ keys) + global L() bilingual helper
│   ├── constants.js             ← constants, feature types, AA coloring, codon table
│   ├── misc.js                  ← globals, hiddenRanges, escapeHtml, looksLikeXss/featureHasXss/modHasXss (XSS guard), computeGlobalEmptyRanges
│   ├── undo.js                  ← undo / redo
│   ├── features.js              ← feature-selection logic
│   ├── features-ui.js           ← box-select add-feature UI
│   ├── clone.js                 ← molecular cloning, working sequences, reverse translation (gap-based), DNA export
│   ├── fetch.js                 ← data fetching (UniProt/PDB/SIFTS/Blast), file drag-in, list rendering
│   ├── alignment.js             ← aligned-FASTA export
│   ├── export.js                ← export features + snapshot serialization and whitelist validation
│   ├── biomsa-align.js          ← BioMSA adapter
│   ├── mafft-align.js           ← EBI MAFFT REST wrapper (online high-quality alignment)
│   ├── primer.js                ← nearest-neighbour Tm / primer QC + biochemical pure functions
│   ├── biochem.js               ← physicochemical property functions (MW / pI / ε280 / GRAVY)
│   ├── viewer.js                ← ProteinViewer main class (render engine + feature management + Smith-Waterman + closure compression)
│   ├── viewer-features.js       ← feature interaction (incl. bilingual messages)
│   ├── viewer-alignment.js      ← alignment-related views
│   ├── viewer-export.js         ← publication-grade PNG export (whole sequence / viewport range)
│   ├── viewer-ui.js             ← toolbar / statistics panel / interaction
│   ├── viewer-init.js           ← initialization entry point
│   ├── agent-tools.js           ← tool registry (38 tools) + L()-based bilingual messages
│   ├── agent-executor.js        ← tool parser + executor (attaches stateDiff)
│   ├── agent-engine.js          ← Agent-loop core (plan/thinking modes, fallback retry, reasoning capture)
│   ├── ai-assistant.js          ← AI context, system prompt (verification-loop rules)
│   └── ai-workflows.js          ← preset workflows (overview / mutation / clone / publish)
├── build/
│   └── ReZoom.html   ← single-file release (≈ 823 KB / 14,753 lines)
├── rebuild.py                   ← build script (supports lib/*.js; INCLUDE_NONSENSE flag controls whether the nonsense-tag module is bundled)
├── tests/                      ← 13 jsdom regression suites (403 assertions, all green)
├── benchmark/                  ← BALiBASE benchmark scripts (our own code; data must be obtained from the official source)
├── sample_data/                ← hand-tested FASTA / feature JSON (including edge cases)
├── test_data/                  ← UniProt standard sequences (P11532, Q5VST9, etc.)
├── test_fixtures/              ← security cases such as XSS and special accessions
└── README.md
```

### Load Order (⚠️ Critical)

```
lib/biomsa.js → i18n.js → constants.js → misc.js → undo.js → features.js →
features-ui.js → clone.js → fetch.js → alignment.js → export.js →
biomsa-align.js → mafft-align.js → primer.js → biochem.js → viewer.js →
viewer-features.js → viewer-alignment.js → viewer-export.js →
viewer-ui.js → viewer-init.js →
agent-tools.js → agent-executor.js → agent-engine.js → ai-assistant.js → ai-workflows.js
```

> ⚠️ **When editing styles**: `index.html` carries its CSS in an inline `<style>` block — `css/styles.css` is only a stray copy and `rebuild.py` never inlines it. **Always edit the inline `<style>` block**, or your changes will not reach `build/ReZoom.html`.

---

## 🧪 Development & Testing

### Build the Single File

```bash
# Build the single file from modules
python3 rebuild.py
```

### Regression Tests

The project ships **19 jsdom headless regression suites** (no browser needed; they load `build/ReZoom.html` and run assertions automatically) — **484 assertions in total, all passing, 0 failures**:

| Script | Coverage |
|--------|----------|
| `regress_manual.js` | Core regression after the manual-alignment mode was removed: dual-sequence auto-align, undo/redo/reset/export |
| `regress_securityfix.js` | Security-fix regression: XSS entry-point block + render escaping, drag-in snapshot import, alignmentState whitelist, snapshot `_mods` serialization validation |
| `regress_modal_container.js` | Modal-container residue regression: the API-Key dialog closes cleanly and resets its containers |
| `regress_agent_query.js` | Parameters / return values / boundaries of the read-only Query tools |
| `regress_tool_transparency.js` | Tool-call blocks must carry arguments, return values and `stateDiff`, and stay inside the chat bubble |
| `regress_render_order.js` | Tool blocks interleave at their call positions; long signatures must not blow out the bubble |
| `regress_context_slim.js` | Context slimming actually happens and is lossless (exact PLOD conclusions remain retrievable via tools) |
| `regress_phase3.js` | Undo entry and round limit are configurable; `undo` is deliberately absent from the tool registry |
| `regress_plod_golden.js` | Exact conclusions on real PLOD1/2/3 sequences (H666 → column 686, per-column 100% conservation) |
| `regress_grounding.js` | Citation anchors / self-check gates (range-claim verification, reference sequence returned verbatim) |
| `regress_plan_confirm.js` | Two plan-mode levels + thinking-mode fallback + language follows the original question |
| `regress_tool_i18n.js` | Tool messages are fully bilingual; switching language mid-execution is blocked |
| `regress_export_closure.js` | "Apply deletion/truncation" in export truly closes positions; whole-sequence vs viewport range are decoupled |
| `regress_ws_export.js` | Working-sequence JSON exports in UniProt feature format; custom color / replacement annotations round-trip; malicious color values rejected; **snapshot import** must work for both pretty-printed and compact JSON |
| `regress_toggle_set.js` | Idempotent set semantics for toggle tools (`enable:true` always on, `enable:false` always off, no argument still toggles) |
| `regress_primer.js` | Primer-design unit tests: nearest-neighbour Tm, GC%, length–Tm monotonicity |
| `regress_async_toggle.js` | Toggle tools return Promises (P3), carry prerequisite annotations, and share one schema shape |
| `regress_agent_error_path.js` | Agent error paths: 401 auth and 429 rate-limit surface clear messages with no internal leakage such as `getReader` |
| `regress_agent_two_round.js` | Multi-round requests: `thinking` echo rejected (400) vs. a normal second round (200), with the correct request count |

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
