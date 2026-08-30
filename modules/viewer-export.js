// 从 viewer.js 拆出的顶层函数（W1 拆分，2026-07-28）。全局作用域，与 viewer.js 共享 window。

// 导出「应用缺失/截断」时整条序列应连续渲染（而非仅当前视口）。
// 计算某蛋白闭合后的列数 = 序列长 - 缺失/截断数 + 无义间隔列数（对齐时按 displayPos 闭合并减偏移）。
function exportClosedColumnExtent(p) {
    const seqLen = p.sequence ? p.sequence.length : 0;
    if (seqLen === 0) return 1;
    let delCount = 0;
    for (const f of (p.features || [])) {
        if (f.manual && (f.type === '缺失' || f.type === '截断' || f.type === 'del')) {
            for (let ai = f.start - 1; ai <= f.end - 1 && ai < seqLen; ai++) delCount++;
        }
    }
    let gapCols = 0;
    for (const g of (p._nonsenseGaps || [])) gapCols += (g.cols || 0);
    const align = (typeof alignmentData !== 'undefined') ? alignmentData[p.accession] : null;
    if (align && align.displayPos) {
        const off = buildClosureMap(p).off;
        let maxClosed = 0;
        for (let i = 0; i < seqLen; i++) {
            const c = (align.displayPos[i] || 0) - (off[i] || 0);
            if (c > maxClosed) maxClosed = c;
        }
        return maxClosed + 1 + gapCols;
    }
    return seqLen - delCount + gapCols;
}

// 当前视图（基于 viewer.panX / viewer.W）闭合后的列范围。
// 返回 { cols, leftClosed }：cols = 闭合后可见窗口的列数；leftClosed = 窗口最左原残基的闭合列号。
function exportClosedViewportExtent(p) {
    const seqLen = p.sequence ? p.sequence.length : 0;
    if (seqLen === 0) return { cols: 1, leftClosed: 0 };
    const ppr = viewer.ppr;
    const offset = (typeof sequenceAlignment !== 'undefined') ? (sequenceAlignment[p.accession] || 0) : 0;
    const visStart = Math.max(0, Math.floor(viewer.panX / ppr - offset));
    const visEnd = Math.min(seqLen - 1, Math.ceil((viewer.W - TL.LEFT_MARGIN + viewer.panX) / ppr - offset));
    if (visEnd < visStart) return { cols: 1, leftClosed: 0 };
    const { off } = buildClosureMap(p);
    const gapAt = (i) => { let s = 0; for (const g of (p._nonsenseGaps || [])) if (g.afterResidue >= 0 && g.afterResidue < i) s += (g.cols || 0); return s; };
    const leftClosed = visStart - (off[visStart] || 0) + gapAt(visStart);
    const rightClosed = visEnd - (off[visEnd] || 0) + gapAt(visEnd);
    return { cols: Math.max(1, rightClosed - leftClosed + 1), leftClosed };
}

function exportPNGCore(opts) {
    if (proteins.length === 0) return null;
    const opt = opts || {};
    const scale = opt.scale || 3;
    // 强制白色背景（避免画布主题色被导出）
    const bgColor = '#ffffff';
    const includeLegend = opt.legend !== false;
    const includeFooter = opt.footer !== false;
    const showPLDDT = opt.showPLDDT !== false;    // 默认显示
    const showPDB = opt.showPDB !== false;
    const showFeatures = opt.showFeatures !== false;
    const showHeatmap = opt.showHeatmap !== false;
    const showMinimap = opt.showMinimap === true;   // 默认隐藏迷你地图
    const applyDel = opt.applyDel !== false;         // 默认应用缺失/截断

    // 保存渲染上下文、主题、TL 常量
    const sScroll = viewer.scrollY, sPan = viewer.panX, sCtx = viewer.ctx;
    const sW = viewer.W, sH = viewer.H, sDpr = viewer.dpr, sHit = viewer.hitItems;
    const sExportBg = viewer._t.exportBg;
    const sTheme = document.documentElement.getAttribute('data-theme');
    const sTLPad = TL.PAD, sTLGap = TL.GAP, sTLMinimap = TL.MINIMAP_H;
    const sPLDDT = plddtEnabled, sPDB = pdbEnabled;
    const sHeatCache = viewer._heatCache;
    const sConservation = conservationColoring;

    // 紧凑模式：缩小序列间距（6.2 修复：原先仅在不显示 pLDDT/PDB 时缩，且从未读取 opt.compact）
    const isCompact = opt.compact === true;
    if (isCompact || !showPLDDT || !showPDB) { TL.PAD = 2; TL.GAP = 8; }
    if (!showMinimap) TL.MINIMAP_H = 0;

    // 强制浅色主题（导出时使用白色背景配色）
    document.documentElement.setAttribute('data-theme', 'light');
    viewer._refreshTheme();

    // 临时隐藏不需要的元素
    if (!showPLDDT) plddtEnabled = false;
    if (!showPDB) pdbEnabled = false;
    if (!showHeatmap) { viewer._heatCache = null; conservationColoring = false; }
    if (!showFeatures) {
        for (const p of proteins) {
            p._savedFeatures = p.features;
            p.features = [];
        }
    }

    // 计算总高度
    const legendH = includeLegend && typeof buildLegend !== 'undefined' ? 180 : 0;
    const footerH = includeFooter ? 30 : 0;
    const contentH = viewer._getTotalHeight() + TL.MINIMAP_H + 10;
    const totalH = contentH + legendH + footerH;
    // 导出「应用缺失/截断」时整条序列连续渲染：panX=0 且画布宽度按闭合后列数铺满，
    // 否则仅渲染当前视口，闭合后末端会留白、视口外的残基（如示例的 31-36）不渲染。
    let exportPanX = viewer.panX;
    let totalW = Math.max(viewer.W, 800);
    const exportScope = opt.exportScope === 'viewport' ? 'viewport' : 'full';
    if (applyDel) {
        if (exportScope === 'viewport') {
            // 当前视图：保持用户滚动位置（exportPanX 保持 98 行的 viewer.panX，不再覆盖）。
            // 修复（2026-08-30）：原先 maxLeft 取自"可见列数最大的蛋白"，多蛋白比对中带 offset 的
            // 蛋白 visStart 会被截成 0 → leftClosed=0 → exportPanX=0，导出跑回序列最左端；
            // 且宽度下限 800 会把视图截成窄竖条。现改为：宽度 = 各蛋白闭合后可见窗口列数的最大，
            // 下限取画布宽度（与屏幕一致）。
            let maxCols = 1;
            for (const p of proteins) {
                const ev = exportClosedViewportExtent(p);
                if (ev.cols > maxCols) maxCols = ev.cols;
            }
            const vW = TL.LEFT_MARGIN + maxCols * viewer.ppr + 20;
            totalW = Math.max(vW, viewer.W);
        } else {
            exportPanX = 0;
            let maxCols = 1;
            for (const p of proteins) {
                const ext = exportClosedColumnExtent(p);
                if (ext > maxCols) maxCols = ext;
            }
            const fullW = TL.LEFT_MARGIN + maxCols * viewer.ppr + 20;
            totalW = Math.max(fullW, 800);
        }
    }

    // 离屏画布
    const offCanvas = document.createElement('canvas');
    offCanvas.width = totalW * scale;
    offCanvas.height = totalH * scale;
    const offCtx = offCanvas.getContext('2d');
    offCtx.scale(scale, scale);

    // 背景：强制刷白
    offCtx.fillStyle = bgColor;
    offCtx.fillRect(0, 0, totalW, totalH);

    // 渲染正文（保留滚动位置），try-finally 确保异常时恢复上下文
    try {
        const sExportApplyDel = viewer._exportApplyDel;
        viewer._exportApplyDel = applyDel;
        viewer._t.exportBg = bgColor;
        viewer.ctx = offCtx; viewer.W = totalW; viewer.H = contentH; viewer.dpr = 1;
        viewer.panX = exportPanX;
        viewer.hitItems = [];
        viewer.render();
        viewer._exportApplyDel = sExportApplyDel;
    } finally {
        // 无论是否报错，必须恢复 viewer 状态
        viewer.ctx = sCtx; viewer.W = sW; viewer.H = sH; viewer.dpr = sDpr;
        viewer.scrollY = sScroll; viewer.panX = sPan; viewer.hitItems = sHit; viewer.dirty = true;

        // 恢复主题、TL、显示状态
        viewer._refreshTheme();
        viewer._t.exportBg = sExportBg;
        if (sTheme === null) document.documentElement.removeAttribute('data-theme');
        else document.documentElement.setAttribute('data-theme', sTheme);
        TL.PAD = sTLPad; TL.GAP = sTLGap; TL.MINIMAP_H = sTLMinimap;
        plddtEnabled = sPLDDT; pdbEnabled = sPDB;
        conservationColoring = sConservation;
        if (!showFeatures) {
            for (const p of proteins) {
                if (p._savedFeatures) { p.features = p._savedFeatures; delete p._savedFeatures; }
            }
        }
        viewer._heatCache = sHeatCache;
    }

    // 导出白底：render() 内部 clearRect 会把离屏画布清为透明，
    // 导致顶部/间隙透出深色预览背景。用 destination-over 在已有像素之下补白整幅。
    offCtx.globalCompositeOperation = 'destination-over';
    offCtx.fillStyle = bgColor;
    offCtx.fillRect(0, 0, totalW, totalH);
    offCtx.globalCompositeOperation = 'source-over';

    // 图例 + footer
    let y = contentH;
    if (includeLegend && typeof buildLegend !== 'undefined') {
        const legendItems = [
            { label: t('legend.chain'), color: '#60a5fa' },
            { label: t('legend.domain'), color: '#a78bfa' },
            { label: t('legend.disulfide'), color: '#34d399' },
            { label: t('legend.glycosylation'), color: '#eab308' },
            { label: t('legend.activeSite'), color: '#f472b6' },
            { label: t('legend.bindingSite'), color: '#fb923c' },
            { label: t('legend.replacement'), swatch: '[E]', color: '#eab308' },
            { label: t('legend.deletion'), color: '#ef4444' },
            { label: t('legend.truncation'), color: '#ef4444' },
            { label: t('legend.tag'), color: '#22d3ee' },
        ];
        const colW = totalW / 4;
        offCtx.font = '500 12px Outfit, sans-serif';
        offCtx.fillStyle = '#333';
        offCtx.textAlign = 'left'; offCtx.textBaseline = 'middle';
        offCtx.fillText(t('modal.legend'), 16, y + 14);

        offCtx.font = '400 11px Outfit, sans-serif';
        for (let li = 0; li < legendItems.length; li++) {
            const item = legendItems[li];
            const col = li % 4;
            const row = Math.floor(li / 4);
            const lx = 16 + col * colW;
            const ly = y + 32 + row * 24;
            if (item.swatch) {
                offCtx.font = `600 12px 'JetBrains Mono', monospace`;
                offCtx.fillStyle = item.color;
                offCtx.fillText(item.swatch, lx, ly);
                offCtx.font = `400 11px Outfit, sans-serif`;
                offCtx.fillStyle = '#555';
                offCtx.fillText(item.label, lx + 24, ly);
            } else {
                offCtx.fillStyle = item.color + 'cc';
                offCtx.fillRect(lx, ly - 5, 14, 10);
                offCtx.fillStyle = '#555';
                offCtx.fillText(item.label, lx + 20, ly);
            }
        }
        y += legendH;
    }
    if (includeFooter) {
        const footerText = new Date().toISOString().slice(0, 10);
        if (footerText) {
            offCtx.font = '400 10px Outfit, sans-serif';
            offCtx.fillStyle = '#999';
            offCtx.textAlign = 'left'; offCtx.textBaseline = 'middle';
            offCtx.fillText(footerText, 16, y + 14);
        }
    }
    return offCanvas;
}

// ============================================
// 6.6. PNG 导出窗口（带实时预览）
// ============================================

let _pngDialogLastOpts = null;


function exportPNGDialog(preserveOpts) {
    if (proteins.length === 0) {
        showToast(t('sidebar.loadFirst'), 'warn');
        return;
    }
    const scaleInput = document.getElementById('export-scale');
    const defaultScale = scaleInput ? parseFloat(scaleInput.value) || 3 : 3;

    // 选项状态（语言刷新时通过 preserveOpts 保留勾选）
    let pngScale = defaultScale, pngLegend = true, pngFooter = true, pngCompact = false,
        pngMinimap = false, pngPLDDT = true, pngPDB = true, pngFeatures = true, pngHeatmap = true, pngApplyDel = true, pngScope = 'full';
    if (preserveOpts) {
        if (typeof preserveOpts.scale === 'number') pngScale = preserveOpts.scale;
        pngLegend = !!preserveOpts.legend;
        pngFooter = !!preserveOpts.footer;
        pngCompact = !!preserveOpts.compact;
        pngMinimap = !!preserveOpts.showMinimap;
        pngPLDDT = !!preserveOpts.showPLDDT;
        pngPDB = !!preserveOpts.showPDB;
        pngFeatures = !!preserveOpts.showFeatures;
        pngHeatmap = !!preserveOpts.showHeatmap;
        pngApplyDel = !!preserveOpts.applyDel;
        if (preserveOpts.exportScope === 'viewport' || preserveOpts.exportScope === 'full') pngScope = preserveOpts.exportScope;
    }

    // 复用一个模态框
    let overlay = document.getElementById('png-dialog-overlay');
    if (!overlay) {
        overlay = document.createElement('div');
        overlay.id = 'png-dialog-overlay';
        overlay.style.cssText = 'position:fixed;inset:0;z-index:1500;background:var(--overlay-bg);backdrop-filter:blur(6px);display:none;align-items:center;justify-content:center;';
        document.body.appendChild(overlay);
    }
    overlay.innerHTML = `
        <div style="background:var(--card);border:1px solid var(--border2);border-radius:16px;padding:28px;max-width:880px;width:94%;max-height:90vh;overflow:hidden;display:flex;flex-direction:column;box-shadow:0 20px 60px var(--shadow-xl);">
            <div style="display:flex;align-items:center;gap:10px;margin-bottom:18px;">
                <i class="fas fa-camera" style="font-size:20px;color:var(--accent);"></i>
                <h2 style="font-size:19px;font-weight:700;color:var(--fg);margin:0;">${t('png.exportTitle')}</h2>
                <button onclick="closePNGDialog()" style="margin-left:auto;background:none;border:none;color:var(--muted);cursor:pointer;font-size:20px;"><i class="fas fa-xmark"></i></button>
            </div>
            <div style="display:flex;gap:18px;flex:1;min-height:0;">
                <div style="flex:1;display:flex;flex-direction:column;min-width:0;">
                    <div id="png-preview-wrap" style="flex:1;background:var(--bg2);border:1px solid var(--border);border-radius:10px;display:flex;align-items:center;justify-content:center;overflow:hidden;min-height:380px;">
                        <div style="color:var(--muted);font-size:13px;">${t('png.generatingPreview')}</div>
                    </div>
                    <div id="png-preview-info" style="text-align:center;margin-top:8px;font-size:12px;color:var(--muted);"></div>
                </div>
                <div style="width:240px;flex-shrink:0;display:flex;flex-direction:column;gap:14px;overflow-y:auto;">
                    <div>
                        <label style="display:block;font-size:13px;font-weight:600;color:var(--fg);margin-bottom:8px;">${t('png.exportScale')}</label>
                        <div style="display:flex;gap:4px;">
                            <button class="png-scale-btn" data-scale="1" style="flex:1;padding:6px;background:var(--card2);color:var(--fg);border:1px solid var(--border);border-radius:6px;cursor:pointer;font-size:12px;">1×</button>
                            <button class="png-scale-btn" data-scale="2" style="flex:1;padding:6px;background:var(--card2);color:var(--fg);border:1px solid var(--border);border-radius:6px;cursor:pointer;font-size:12px;">2×</button>
                            <button class="png-scale-btn" data-scale="3" style="flex:1;padding:6px;background:var(--card2);color:var(--fg);border:1px solid var(--border);border-radius:6px;cursor:pointer;font-size:12px;">3×</button>
                            <button class="png-scale-btn" data-scale="4" style="flex:1;padding:6px;background:var(--card2);color:var(--fg);border:1px solid var(--border);border-radius:6px;cursor:pointer;font-size:12px;">4×</button>
                            <button class="png-scale-btn" data-scale="6" style="flex:1;padding:6px;background:var(--card2);color:var(--fg);border:1px solid var(--border);border-radius:6px;cursor:pointer;font-size:12px;">6×</button>
                        </div>
                    </div>
                    <div>
                        <label style="display:flex;align-items:center;gap:8px;font-size:13px;color:var(--fg);cursor:pointer;user-select:none;">
                            <input type="checkbox" id="png-legend-chk" ${pngLegend ? 'checked' : ''} style="width:16px;height:16px;cursor:pointer;">
                            ${t('png.includeLegend')}
                        </label>
                    </div>
                    <div>
                        <label style="display:flex;align-items:center;gap:8px;font-size:13px;color:var(--fg);cursor:pointer;user-select:none;">
                            <input type="checkbox" id="png-footer-chk" ${pngFooter ? 'checked' : ''} style="width:16px;height:16px;cursor:pointer;">
                            ${t('png.includeDate')}
                        </label>
                    </div>
                    <div>
                        <label style="display:flex;align-items:center;gap:8px;font-size:13px;color:var(--fg);cursor:pointer;user-select:none;">
                            <input type="checkbox" id="png-minimap-chk" ${pngMinimap ? 'checked' : ''} style="width:16px;height:16px;cursor:pointer;">
                            ${t('png.showMinimap')}
                        </label>
                    </div>
                    <div>
                        <label style="display:flex;align-items:center;gap:8px;font-size:13px;color:var(--fg);cursor:pointer;user-select:none;">
                            <input type="checkbox" id="png-compact-chk" ${pngCompact ? 'checked' : ''} style="width:16px;height:16px;cursor:pointer;">
                            ${t('png.compactMode')}
                        </label>
                    </div>
                    <div style="border-top:1px solid var(--border);padding-top:8px;margin-top:4px;">
                        <label style="display:flex;align-items:center;gap:8px;font-size:12px;color:var(--fg);cursor:pointer;user-select:none;">
                            <input type="checkbox" id="png-apply-del-chk" ${pngApplyDel ? 'checked' : ''} style="width:14px;height:14px;cursor:pointer;">
                            ${t('feat.exportApplyDel')}
                        </label>
                    </div>
                    <div id="png-scope-wrap" style="border-top:1px solid var(--border);padding-top:8px;margin-top:4px;${pngApplyDel ? '' : 'opacity:0.45;pointer-events:none;'}">
                        <label style="display:block;font-size:12px;color:var(--fg);margin-bottom:6px;cursor:pointer;">${t('png.scope')}</label>
                        <select id="png-scope-sel" style="width:100%;padding:6px 8px;background:var(--bg2);border:1px solid var(--border);border-radius:6px;color:var(--fg);font-size:12px;">
                            <option value="full" ${pngScope === 'full' ? 'selected' : ''}>${t('png.scopeFull')}</option>
                            <option value="viewport" ${pngScope === 'viewport' ? 'selected' : ''}>${t('png.scopeViewport')}</option>
                        </select>
                    </div>
                    <div style="border-top:1px solid var(--border);padding-top:8px;margin-top:4px;">
                        <div style="font-size:12px;color:var(--muted);margin-bottom:6px;">${t('png.displayElements')}</div>
                        <label style="display:flex;align-items:center;gap:8px;font-size:12px;color:var(--fg);cursor:pointer;user-select:none;margin-bottom:4px;">
                            <input type="checkbox" id="png-plddt-chk" ${pngPLDDT ? 'checked' : ''} style="width:14px;height:14px;cursor:pointer;"> ${t('png.plddt')}
                        </label>
                        <label style="display:flex;align-items:center;gap:8px;font-size:12px;color:var(--fg);cursor:pointer;user-select:none;margin-bottom:4px;">
                            <input type="checkbox" id="png-pdb-chk" ${pngPDB ? 'checked' : ''} style="width:14px;height:14px;cursor:pointer;"> ${t('png.pdb')}
                        </label>
                        <label style="display:flex;align-items:center;gap:8px;font-size:12px;color:var(--fg);cursor:pointer;user-select:none;margin-bottom:4px;">
                            <input type="checkbox" id="png-features-chk" ${pngFeatures ? 'checked' : ''} style="width:14px;height:14px;cursor:pointer;"> ${t('png.featureMarks')}
                        </label>
                        <label style="display:flex;align-items:center;gap:8px;font-size:12px;color:var(--fg);cursor:pointer;user-select:none;">
                            <input type="checkbox" id="png-heatmap-chk" ${pngHeatmap ? 'checked' : ''} style="width:14px;height:14px;cursor:pointer;"> ${t('png.heatmap')}
                        </label>
                    </div>
                    <div style="margin-top:auto;display:flex;flex-direction:column;gap:8px;">
                        <button onclick="downloadPNGFromDialog()" style="padding:12px;background:var(--accent);color:#fff;border:none;border-radius:8px;font-weight:600;cursor:pointer;font-size:15px;">
                            <i class="fas fa-download"></i> ${t('png.download')}
                        </button>
                        <button onclick="closePNGDialog()" style="padding:10px;background:var(--card2);color:var(--fg);border:1px solid var(--border);border-radius:8px;font-weight:600;cursor:pointer;font-size:13px;">${t('png.cancel')}</button>
                    </div>
                </div>
            </div>
        </div>
    `;
    overlay.style.display = 'flex';

    // 初始选项
    _pngDialogLastOpts = { scale: pngScale, legend: pngLegend, footer: pngFooter, compact: pngCompact, showMinimap: pngMinimap,
        showPLDDT: pngPLDDT, showPDB: pngPDB, showFeatures: pngFeatures, showHeatmap: pngHeatmap, applyDel: pngApplyDel, exportScope: pngScope };

    // 绑定按钮
    overlay.querySelectorAll('.png-scale-btn').forEach(btn => {
        btn.addEventListener('click', () => {
            _pngDialogLastOpts.scale = parseFloat(btn.dataset.scale);
            overlay.querySelectorAll('.png-scale-btn').forEach(b => {
                b.style.background = b === btn ? 'var(--accent)' : 'var(--card2)';
                b.style.color = b === btn ? '#fff' : 'var(--fg)';
                b.style.borderColor = b === btn ? 'var(--accent)' : 'var(--border)';
            });
            pngDialogPreview();
        });
    });
    // 初始高亮当前生效的 scale 按钮（语言刷新时用 pngScale 而非工具栏默认值）
    overlay.querySelectorAll('.png-scale-btn').forEach(b => {
        if (parseFloat(b.dataset.scale) === pngScale) {
            b.style.background = 'var(--accent)';
            b.style.color = '#fff';
            b.style.borderColor = 'var(--accent)';
        }
    });
    document.getElementById('png-legend-chk').addEventListener('change', e => {
        _pngDialogLastOpts.legend = e.target.checked;
        pngDialogPreview();
    });
    document.getElementById('png-footer-chk').addEventListener('change', e => {
        _pngDialogLastOpts.footer = e.target.checked;
        pngDialogPreview();
    });
    document.getElementById('png-compact-chk').addEventListener('change', e => {
        _pngDialogLastOpts.compact = e.target.checked;
        pngDialogPreview();
    });
    document.getElementById('png-minimap-chk').addEventListener('change', e => {
        _pngDialogLastOpts.showMinimap = e.target.checked;
        pngDialogPreview();
    });
    document.getElementById('png-apply-del-chk').addEventListener('change', e => {
        _pngDialogLastOpts.applyDel = e.target.checked;
        const sw = document.getElementById('png-scope-wrap');
        if (sw) { sw.style.opacity = e.target.checked ? '1' : '0.45'; sw.style.pointerEvents = e.target.checked ? 'auto' : 'none'; }
        pngDialogPreview();
    });
    const scopeSel = document.getElementById('png-scope-sel');
    if (scopeSel) scopeSel.addEventListener('change', e => {
        _pngDialogLastOpts.exportScope = e.target.value;
        pngDialogPreview();
    });
    document.getElementById('png-plddt-chk').addEventListener('change', e => {
        _pngDialogLastOpts.showPLDDT = e.target.checked;
        pngDialogPreview();
    });
    document.getElementById('png-pdb-chk').addEventListener('change', e => {
        _pngDialogLastOpts.showPDB = e.target.checked;
        pngDialogPreview();
    });
    document.getElementById('png-features-chk').addEventListener('change', e => {
        _pngDialogLastOpts.showFeatures = e.target.checked;
        pngDialogPreview();
    });
    document.getElementById('png-heatmap-chk').addEventListener('change', e => {
        _pngDialogLastOpts.showHeatmap = e.target.checked;
        pngDialogPreview();
    });

    pngDialogPreview();
}


let _pngDialogPreviewTimer = null;

function pngDialogPreview() {
    if (_pngDialogPreviewTimer) clearTimeout(_pngDialogPreviewTimer);
    _pngDialogPreviewTimer = setTimeout(() => {
        const wrap = document.getElementById('png-preview-wrap');
        const info = document.getElementById('png-preview-info');
        if (!wrap) return;
        // 预览固定 1×，不放大（避免大图渲染卡顿）
        const opts = Object.assign({}, _pngDialogLastOpts, { scale: 1 });
        const off = exportPNGCore(opts);
        if (!off) return;
        // 缩放预览到 wrap 宽度
        const maxW = wrap.clientWidth - 20;
        const maxH = wrap.clientHeight - 20;
        const ratio = Math.min(maxW / off.width, maxH / off.height, 1);
        const displayW = Math.floor(off.width * ratio);
        const displayH = Math.floor(off.height * ratio);
        wrap.innerHTML = '';
        const img = document.createElement('canvas');
        img.width = displayW;
        img.height = displayH;
        const ictx = img.getContext('2d');
        ictx.drawImage(off, 0, 0, displayW, displayH);
        img.style.maxWidth = '100%';
        img.style.maxHeight = '100%';
        img.style.objectFit = 'contain';
        wrap.appendChild(img);
        if (info) {
            const realW = Math.floor(off.width * _pngDialogLastOpts.scale);
            const realH = Math.floor(off.height * _pngDialogLastOpts.scale);
            info.textContent = t('png.preview')
                .replace('{w}', off.width).replace('{h}', off.height)
                .replace('{s}', _pngDialogLastOpts.scale)
                .replace('{rw}', realW).replace('{rh}', realH);
        }
    }, 300);
}


function downloadPNGFromDialog() {
    const off = exportPNGCore(_pngDialogLastOpts);
    if (!off) return;
    const link = document.createElement('a');
    link.download = 'rezoom_export.png';
    link.href = off.toDataURL('image/png');
    link.click();
    const realW = off.width * _pngDialogLastOpts.scale;
    const realH = off.height * _pngDialogLastOpts.scale;
    showToast(t('toast.pngExported').replace('{w}', realW).replace('{h}', realH), 'success');
    closePNGDialog();
}


function closePNGDialog() {
    const overlay = document.getElementById('png-dialog-overlay');
    if (overlay) overlay.style.display = 'none';
}

// 语言切换时刷新 PNG 对话框（保留勾选状态）

function refreshPNGDialog() {
    if (typeof _pngDialogLastOpts !== 'undefined' && _pngDialogLastOpts) {
        exportPNGDialog(_pngDialogLastOpts);
    }
}




