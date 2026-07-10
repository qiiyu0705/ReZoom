# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [1.0.0] - 2026-07-09

### Added
- Initial public release of **璃朱 ReZoom**.
- Multi-sequence alignment viewer with per-residue conservation coloring and a conservation heatmap.
- Feature annotation tracks (disulfide bonds, active sites, PTMs, etc.) with an add / edit panel.
- Minimap overview and export to PNG image, text report, and FASTA.
- Automatic alignment via the embedded BioMSA library (Paul Pillot, MIT).
- Working sequences (mutants) with feature recomputation and reverse translation (protein ↔ DNA).
- Fetch sequences and features from UniProt; BLAST integration for homologous hit retrieval.
- Built-in AI assistant exposing 29 canvas tools (clone, export, BLAST, and more).
- Bilingual UI (English / 简体中文) with a language toggle.
- Self-contained single-file build (`build/ReZoom.html`) that runs by double-click, with no external dependencies.

### Fixed
- Developer-mode sidebar expand button was invisible in Chrome due to a CSS cascade conflict from the legacy `css/styles.css`; the redundant stylesheet link was removed.
- BLAST hit names were truncated to an ellipsis in the summary table; full names are now read from the detailed hit blocks.
- Some "feature added" success toasts contained untranslated Chinese strings; they now go through the i18n layer.
- i18n initialization no longer crashes under the `file://` protocol (localStorage access wrapped in `try/catch`).

### Security
- Hardened FASTA / file parsing against XSS via input sanitization (`sanitizeAccession` / `sanitizeName`) plus render-layer `escapeHtml` double protection.
- Removed an internal debug routine (`dumpAlign`) from the viewer module.
- Third-party BioMSA library licensing documented in `THIRD-PARTY-NOTICES.md` (MIT, © Paul Pillot).

### Acknowledgements
- Thanks to **He Qizhen** for extensive bug testing and validation.
