// ====== ProteinViewer Kernklasse ======
// Extracted from monolithic build

// 快速位计数（替换 toString(2).split('1') 的性能优化）
function popcount(n) {
    n = n - ((n >> 1) & 0x55555555);
    n = (n & 0x33333333) + ((n >> 2) & 0x33333333);
    return (((n + (n >> 4)) & 0x0F0F0F0F) * 0x01010101) >> 24;
}

class ProteinViewer {
    constructor(canvas) {
        this.canvas = canvas;
        this.ctx = canvas.getContext('2d');
        this.dpr = window.devicePixelRatio || 1;
        this.W = 0; this.H = 0;
        this.ppr = 2;
        this.panX = 0;
        this.scrollY = 0;
        this.minPPR = 0.3;
        this.maxPPR = 28;
        this.dragging = false;
        this.dragStartX = 0; this.dragStartY = 0;
        this.dragPanXStart = 0; this.dragScrollYStart = 0;
        this.hoveredHit = null;
        this.selectedHit = null;
        this._selectedFeatHit = null; // 独立特征高亮，不参与点击流程
        this._pendingClick = null; // mousedown 暂存的点击，mouseup 消费
        this.hitItems = [];
        this.dirty = true;
        this.animId = null;
        this.featureFlash = null;
        // BUG-C6/C7：贴边自动滚动状态
        this._edgeScrollRAF = null;
        this._edgeScrollDir = 0; // -1 左滚, +1 右滚, 0 停止
        this._setupEvents();
        this._resize();
        this._refreshTheme();
        window.addEventListener('resize', () => this._resize());
    }

    /* 读取当前主题的 CSS 变量，供 Canvas 渲染使用 */
    _refreshTheme() {
        const s = getComputedStyle(document.documentElement);
        this._t = {
            fg: s.getPropertyValue('--fg').trim(),
            fg2: s.getPropertyValue('--fg2').trim(),
            muted: s.getPropertyValue('--muted').trim(),
            bg: s.getPropertyValue('--bg').trim(),
            glass85: s.getPropertyValue('--glass-card-85').trim(),
            glass60: s.getPropertyValue('--card-bg-60').trim(),
            glass50: s.getPropertyValue('--card-bg-50').trim(),
            noRef: s.getPropertyValue('--no-ref-bg').trim(),
            accent: s.getPropertyValue('--accent').trim(),
            accentGlow: s.getPropertyValue('--glow-accent').trim(),
            accent10: s.getPropertyValue('--accent-bg-light').trim(),
            accent30: s.getPropertyValue('--accent-border-light').trim(),
            accent70: null,  // 动态计算
            accent80: null,
            accent55: null,
            accent06: null,
            accentShade: null,
            exportBg: s.getPropertyValue('--bg2').trim(),
        };
        const accent = this._t.accent;
        function hexToRgba(hex, a) {
            const r = parseInt(hex.slice(1,3), 16);
            const g = parseInt(hex.slice(3,5), 16);
            const b = parseInt(hex.slice(5,7), 16);
            return `rgba(${r},${g},${b},${a})`;
        }
        // 存储 RGB 分量供动态 alpha 使用
        this._t.accentR = parseInt(accent.slice(1,3), 16);
        this._t.accentG = parseInt(accent.slice(3,5), 16);
        this._t.accentB = parseInt(accent.slice(5,7), 16);
        this._t.accent70 = hexToRgba(accent, 0.7);
        this._t.accent80 = hexToRgba(accent, 0.8);
        this._t.accent55 = hexToRgba(accent, 0.55);
        this._t.accent06 = hexToRgba(accent, 0.06);
        this._t.accent10 = hexToRgba(accent, 0.1);
        this._t.accent50 = hexToRgba(accent, 0.5);
        this._t.accent03 = hexToRgba(accent, 0.3);
        this._t.accentShade = hexToRgba(accent, 0.15);
    }

    _resize() {
        const container = this.canvas.parentElement;
        const rect = container.getBoundingClientRect();
        this.W = rect.width;
        this.H = rect.height;
        this.canvas.width = this.W * this.dpr;
        this.canvas.height = this.H * this.dpr;
        this.canvas.style.width = this.W + 'px';
        this.canvas.style.height = this.H + 'px';
        this.ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
        this.dirty = true;
    }

    _setupEvents() {
        const c = this.canvas;
        c.addEventListener('mousedown', e => this._onMouseDown(e));
        c.addEventListener('mousemove', e => this._onMouseMove(e));
        c.addEventListener('mouseup', e => this._onMouseUp(e));
        c.addEventListener('mouseleave', () => this._onMouseLeave());
        // BUG-C7 修复：监听 window mouseup，避免鼠标在画布外松开导致框选卡死
        window.addEventListener('mouseup', e => {
            if (seqSelection.active) this._onMouseUp(e);
        });
        // BUG-C7 v2 修复：监听 window mousemove，让框选在画布外也能继续更新 end
        // （这样鼠标移到侧边栏/工具栏也能继续拖动选择）
        window.addEventListener('mousemove', e => {
            if (seqSelection.active) this._onMouseMove(e);
        });
        c.addEventListener('wheel', e => this._onWheel(e), { passive: false });
        c.addEventListener('touchstart', e => { e.preventDefault(); this._onTouchStart(e); }, { passive: false });
        c.addEventListener('touchmove', e => { e.preventDefault(); this._onTouchMove(e); }, { passive: false });
        c.addEventListener('touchend', () => this._onTouchEnd());
    }

    _getMousePos(e) {
        const rect = this.canvas.getBoundingClientRect();
        return { x: e.clientX - rect.left, y: e.clientY - rect.top };
    }

    _onMouseDown(e) {
        e.preventDefault();  // 阻止浏览器默认行为干扰
        const pos = this._getMousePos(e);
        const now = Date.now();
        let shouldDrag = true;
        // 清除上一次的选中状态
        this.selectedHit = null;
        this._selectedFeatHit = null;

        // 如果已有框选选中状态，或刚刚完成框选（复制栏存在），单击清除它并阻止拖拽
        if ((seqSelection.active || document.getElementById('sel-copy-bar')) && !e.shiftKey) {
            clearSelection();
            shouldDrag = false;
            // 仍然检查点击命中
        }

        // 手动添加特征面板打开时：先存位置，等鼠标移动超过阈值再激活拖拽
        const fp = document.getElementById('feature-panel');
        const panelAddOpen = fp && fp.classList.contains('active') && (fp.innerHTML.includes('手动添加特征') || fp.innerHTML.includes('Add Manual Feature'));

        // 优先检测点击命中（任何模式、任何状态都先开详情）
        const hitAny = this._hitTest(pos.x, pos.y);
        if (hitAny) {
            if (hitAny.type === 'residue' && proteins[hitAny.pIdx]) {
                showResidueInfo(proteins[hitAny.pIdx], hitAny.pos);
            } else if (hitAny.type === 'region' || hitAny.type === 'point') {
                showDetailPanel(hitAny.feature, hitAny.pIdx);
                this._selectedFeatHit = hitAny;
            } else if (hitAny.type === 'hidden-marker') {
                // 点击 ⋯ → 显示底部工具栏，让用户确认展开
                showHiddenBar(hitAny.acc);
                return;
            }
            this.selectedHit = hitAny;
            this.dirty = true;
            this._pendingClick = hitAny;
            shouldDrag = false;
            // 下一帧强制重绘，确保 mouseup 干扰后选中高亮仍正确
            requestAnimationFrame(() => { this.dirty = true; });
        }


        // Shift + 鼠标在序列区域 → 开启框选模式
        if (e.shiftKey) {
            const seqHit = this._hitTestSeqArea(pos.x, pos.y);
            if (seqHit) {
                seqSelection.active = true;
                seqSelection.pIdx = seqHit.pIdx;
                seqSelection.start = seqHit.pos;
                seqSelection.end = seqHit.pos;
                const p = proteins[seqHit.pIdx];
                if (p) {
                    showResidueInfo(p, seqHit.pos);
                }
                this.dirty = true;
                return;
            }
        }

        if (shouldDrag) {
            this.dragStartX = pos.x;
            this.dragStartY = pos.y;
            this.dragPanXStart = this.panX;
            this.dragScrollYStart = this.scrollY;
            if (panelAddOpen) {
                this._dragCandidate = true;  // 延迟激活，等待鼠标移动
            } else {
                this.dragging = true;
                this.canvas.parentElement.classList.add('grabbing');
            }
        }
    }

    _onMouseMove(e) {
        const pos = this._getMousePos(e);

        if (seqSelection.active) {
            // BUG-C6 v2 修复：允许鼠标不在序列上时仍能扩展框选范围
            // 思路：直接根据鼠标 X 坐标计算对应残基位置（绕过 _hitTestSeqArea 的命中限制）
            // 1) 如果鼠标在序列行内，用正常命中
            // 2) 如果鼠标偏离序列行（空白或上方下方），用 X 坐标算出该序列应有的残基位置
            // BUG-D11 修复：坐标需要考虑 _clampScroll 后的 panX 范围，并修正 +1 偏差
            const pIdx = seqSelection.pIdx;
            const p = proteins[pIdx];
            if (p) {
                let newEnd = seqSelection.end;
                const seqHit = this._hitTestSeqArea(pos.x, pos.y);
                if (seqHit && seqHit.pIdx === pIdx) {
                    newEnd = seqHit.pos;
                } else {
                    // 鼠标不在序列轨道内：从 hitItems 找 X 最近的残基
                    let closest = null, minDist = Infinity;
                    for (const hit of this.hitItems) {
                        if (hit.type === 'residue' && hit.pIdx === pIdx) {
                            const dist = Math.abs(pos.x - (hit.x + hit.w / 2));
                            if (dist < minDist) { minDist = dist; closest = hit; }
                        }
                    }
                    if (closest) {
                        newEnd = closest.pos;
                    }
                }
                if (newEnd !== seqSelection.end) {
                    seqSelection.end = newEnd;
                    this.dirty = true;
                }
            }
            // BUG-C6 修复：贴边自动滚动 — 鼠标在画布边缘 24px 内时持续滚动
            this._maybeEdgeScroll(e.clientX, e.clientY);
            return;
        }

        // 延迟激活拖拽：面板打开时，鼠标移动超过阈值才正式启动
        if (this._dragCandidate) {
            const dx = pos.x - this.dragStartX;
            const dy = pos.y - this.dragStartY;
            if (Math.abs(dx) >= 3 || Math.abs(dy) >= 3) {
                this.dragging = true;
                this._dragCandidate = false;
                this.canvas.parentElement.classList.add('grabbing');
            } else {
                return;  // 未超阈值，不处理
            }
        }

        if (this.dragging) {
            const dx = pos.x - this.dragStartX;
            const dy = pos.y - this.dragStartY;
            this.panX = this.dragPanXStart - dx;
            this.scrollY = this.dragScrollYStart - dy;
            this._clampScroll();
            this.dirty = true;
        }
        const hit = this._hitTest(pos.x, pos.y);
        if (hit !== this.hoveredHit) {
            this.hoveredHit = hit;
            this.dirty = true;
            if (hit) this._showTooltip(hit, e.clientX, e.clientY);
            else this._hideTooltip();
        } else if (hit) {
            this._moveTooltip(e.clientX, e.clientY);
        }
        this._updatePosIndicator(pos.x, pos.y);
    }

    _onMouseUp(e) {

        if (seqSelection.active) {
            // BUG-C7 修复：mouseup 才真正结束框选（之前是任何离开都结束）
            // mouseup 总是正常结束并显示工具栏
            seqSelection.active = false;
            // BUG-C6 修复：mouseup 时停止贴边滚动
            this._stopEdgeScroll();
            const start = Math.min(seqSelection.start, seqSelection.end);
            const end = Math.max(seqSelection.start, seqSelection.end);
            seqSelection.start = start;
            seqSelection.end = end;
            this._showCopyBar(); // 单个残基也显示
            this.dirty = true;
            return;
        }
        // 延迟候选拖拽结束：未激活则视为单击
        if (this._dragCandidate) {
            this._dragCandidate = false;
            const pos = this._getMousePos(e);
            this._selectHit(this._hitTest(pos.x, pos.y));
            this.dragging = false;
            this.canvas.parentElement.classList.remove('grabbing');
            return;
        }
        // 如果 mousedown 已处理点击，不再重复
        if (this._pendingClick) { this._pendingClick = null; return; }
        // 拖拽结束检测点击
        if (this.dragging) {
            const pos = this._getMousePos(e);
            const dx = Math.abs(pos.x - this.dragStartX);
            const dy = Math.abs(pos.y - this.dragStartY);
            if (dx < 5 && dy < 5) {
                this._selectHit(this._hitTest(pos.x, pos.y));
            }
        } else {
            // 非拖拽模式：检测点击
            const pos = this._getMousePos(e);
            const hit = this._hitTest(pos.x, pos.y);
            if (hit) this._selectHit(hit);
        }
        this.dragging = false;
        this.canvas.parentElement.classList.remove('grabbing');
    }

    _onMouseLeave() {
        this.dragging = false;
        // BUG-C7 修复：鼠标离开画布不应结束框选 — 只有 mouseup 才结束
        // 保留 seqSelection.active 状态；只清理 tooltip 和悬停效果
        // （移除了原代码中的 `if (seqSelection.active) { seqSelection.active = false; ... }`）
        // BUG-C6 修复：离开画布也停止贴边滚动
        this._stopEdgeScroll();
        this.hoveredHit = null;
        this._hideTooltip();
        this.canvas.parentElement.classList.remove('grabbing');
        this.dirty = true;
    }

    // BUG-C6 修复：贴边自动滚动
    // panX 语义：screenX = LEFT_MARGIN + col*ppr - panX
    //   panX 增 → 序列向左移 → 看到的内容向右走
    //   panX 减 → 序列向右移 → 看到的内容向左走
    // 鼠标在右边缘 → 想看右侧更多 → 内容需向右走 → panX 增 → dir = +1
    _maybeEdgeScroll(clientX, clientY) {
        const wrap = this.canvas.parentElement;
        const rect = wrap.getBoundingClientRect();
        const margin = 24; // 边缘触发距离
        let dir = 0;
        if (clientX - rect.left < margin) dir = -1;   // 鼠标在左边缘 → 想看左侧 → panX 减 → 内容向左走
        else if (rect.right - clientX < margin) dir = 1; // 鼠标在右边缘 → 想看右侧 → panX 增 → 内容向右走
        this._edgeScrollDir = dir;
        if (dir === 0) {
            this._stopEdgeScroll();
            return;
        }
        if (this._edgeScrollRAF) return; // 已在滚动
        const step = () => {
            if (this._edgeScrollDir === 0) { this._edgeScrollRAF = null; return; }
            this.panX += this._edgeScrollDir * 8;
            this._clampScroll();
            this.dirty = true;
            this._edgeScrollRAF = requestAnimationFrame(step);
        };
        this._edgeScrollRAF = requestAnimationFrame(step);
    }

    _stopEdgeScroll() {
        this._edgeScrollDir = 0;
        if (this._edgeScrollRAF) {
            cancelAnimationFrame(this._edgeScrollRAF);
            this._edgeScrollRAF = null;
        }
    }

    _onWheel(e) {
        e.preventDefault();
        if (e.ctrlKey) {
            // Ctrl+滚轮：缩放（以鼠标指针为中心）
            const pos = this._getMousePos(e);
            const oldPPR = this.ppr;
            const factor = e.deltaY < 0 ? 1.15 : 1 / 1.15;
            this.ppr = Math.max(this.minPPR, Math.min(this.maxPPR, this.ppr * factor));
            const residueAtPointer = (pos.x - TL.LEFT_MARGIN + this.panX) / oldPPR;
            this.panX = residueAtPointer * this.ppr - (pos.x - TL.LEFT_MARGIN);
            this._clampScroll();
            this._updateZoomUI();
        } else {
            // 普通滚轮：水平左右平移
            this.panX -= e.deltaY * 1.5;
            this._clampScroll();
        }
        // 仅标记脏：由既有 requestAnimationFrame 渲染循环在下一帧统一重绘，
        // 避免快速滚动时每次事件都同步全量 render() 并强制重分配 canvas backing store（M-14）。
        this.dirty = true;
    }

    _onTouchStart(e) {
        if (e.touches.length === 1) {
            const t = e.touches[0];
            this.dragging = true;
            this.dragStartX = t.clientX;
            this.dragStartY = t.clientY;
            this.dragPanXStart = this.panX;
            this.dragScrollYStart = this.scrollY;
        }
    }
    _onTouchMove(e) {
        if (e.touches.length === 1 && this.dragging) {
            const t = e.touches[0];
            this.panX = this.dragPanXStart - (t.clientX - this.dragStartX);
            this.scrollY = this.dragScrollYStart - (t.clientY - this.dragStartY);
            this._clampScroll();
            this.dirty = true;
        }
    }
    _onTouchEnd() { this.dragging = false; }

    // ========== 核心修复：水平边界 ==========
    _clampScroll() {
        const totalH = this._getTotalHeight();
        const maxScrollY = Math.max(0, totalH - this.H + 60);
        this.scrollY = Math.max(0, Math.min(maxScrollY, this.scrollY));

        if (proteins.length === 0) return;

        let minContentX = Infinity;
        let maxContentX = -Infinity;
        for (const p of proteins) {
            const align = alignmentData[p.accession];
            const len = p.sequence.length;
            if (len === 0) continue; // 跳过空序列，避免 NaN
            let startX, endX;
            if (align && align.displayPos) {
                startX = align.displayPos[0] * this.ppr;
                endX   = (align.displayPos[len - 1] + 1) * this.ppr;
            } else {
                const off = sequenceAlignment[p.accession] || 0;
                startX = off * this.ppr;
                endX   = (len + off) * this.ppr;
            }
            if (startX < minContentX) minContentX = startX;
            if (endX   > maxContentX) maxContentX = endX;
        }

        const viewWidth = this.W - TL.LEFT_MARGIN;
        const slack = Math.max(viewWidth * 0.6, 60);
        this.panX = Math.max(minContentX - slack, Math.min(maxContentX - viewWidth + slack, this.panX));
    }

    _getTotalHeight() {
        let h = TL.MINIMAP_H + 10;
        for (const p of proteins) h += this._getTrackHeight(p);
        return h;
    }

    _getTrackHeight(protein) {
        const lanes = this._getRegionLanes(protein);
        const lanesH = lanes.length * (TL.REGION_H + 4);
        const heatH = (proteins.length >= 2 && protein === proteins[0] && conservationColoring) ? 12 : 0;
        const plddtH = (plddtEnabled && protein.pLDDT) ? TL.PLDDT_H + 2 : 0;
        const pdbH = (pdbEnabled && protein.pdbData) ? TL.PDB_H + 2 : 0;
        return TL.HEADER_H + lanesH + TL.MARKER_H + plddtH + TL.SEQ_H + TL.POS_H + pdbH + heatH + TL.GAP + TL.PAD * 2;
    }

    _getRegionLanes(protein) {
        const regions = protein.features.filter(f => (f.category || categorizeFeature(f)) === 'region' && !isFeatureTypeHidden(f.type));
        if (regions.length === 0) return [];
        // "Region" 类型的特征集中到第一行，其他类型（Chain/Domain/Signal等）按位置分行
        const rawRegions = regions.filter(f => f.type === 'Region');
        const otherRegions = regions.filter(f => f.type !== 'Region');
        const lanes = [];
        if (rawRegions.length > 0) {
            rawRegions.sort((a, b) => a.start - b.start || a.end - b.end);
            lanes.push(rawRegions);
        }
        otherRegions.sort((a, b) => a.start - b.start || a.end - b.end);
        for (const f of otherRegions) {
            let placed = false;
            for (const lane of lanes) {
                const last = lane[lane.length - 1];
                if (!last || f.start > last.end) { lane.push(f); placed = true; break; }
            }
            if (!placed) lanes.push([f]);
        }
        return lanes;
    }

    _residueToX(protein, index) {
        const align = alignmentData[protein.accession];
        if (align && align.displayPos) {
            const last = align.displayPos.length - 1;
            const posIdx = index >= 0 ? Math.min(Math.floor(index), last) : 0;
            const frac = index - posIdx;
            const col = align.displayPos[posIdx];
            // 减去全局空白列（所有蛋白同时隐藏的列不占空间）
            const globalOff = countGlobalEmptyBefore(col) * this.ppr;
            return TL.LEFT_MARGIN + (col + frac) * this.ppr - this.panX - globalOff;
        }
        const offset = sequenceAlignment[protein.accession] || 0;
        return TL.LEFT_MARGIN + (index + offset) * this.ppr - this.panX;
    }

    render() {
        this._refreshTheme();
        // 全局空白列缓存：仅当失效（被置 null）时才重算，避免每次 render O(N) 重算（M-3）
        if (_globalEmptyCache === null) computeGlobalEmptyRanges();
        const ctx = this.ctx;
        ctx.clearRect(0, 0, this.W, this.H);
        this.hitItems = [];
        if (proteins.length === 0) return;

        this._renderMinimap(ctx);

        let y = TL.MINIMAP_H + 10 - this.scrollY;
        for (let pi = 0; pi < proteins.length; pi++) {
            const p = proteins[pi];
            const th = this._getTrackHeight(p);
            if (y + th > TL.MINIMAP_H - 10 && y < this.H) {
                this._renderTrack(ctx, p, pi, y);
            }
            y += th;
        }

        // 特征跳转闪烁高亮
        if (this.featureFlash) {
            const ft = this.featureFlash;
            const p = proteins[ft.pIdx];
            if (p) {
                const y0 = this._getTrackY(ft.pIdx);
                const th = this._getTrackHeight(p);
                const seqY = y0 + TL.PAD + TL.HEADER_H;
                const regionLanes = this._getRegionLanes(p);
                const lanesH = regionLanes.length * (TL.REGION_H + 4);
                const markerY = seqY + lanesH;

                let fx1, fx2, fy;
                const cat = ft.feature.category || categorizeFeature(ft.feature);
                if (cat === 'region') {
                    fx1 = this._residueToX(p, ft.feature.start - 1);
                    fx2 = this._residueToX(p, ft.feature.end);
                    // 找到该特征所在的行
                    for (let li = 0; li < regionLanes.length; li++) {
                        if (regionLanes[li].includes(ft.feature)) {
                            fy = seqY + li * (TL.REGION_H + 4);
                            break;
                        }
                    }
                } else if (cat === 'point') {
                    fx1 = this._residueToX(p, ft.feature.start - 0.5) - 14;
                    fx2 = fx1 + 28;
                    fy = markerY;
                } else {
                    fx1 = this._residueToX(p, ft.feature.start - 0.5) - 8;
                    fx2 = this._residueToX(p, ft.feature.end - 0.5) + 8;
                    fy = seqY;
                }

                if (fy !== undefined) {
                    const alpha = 0.5 + 0.5 * Math.sin(ft.timer * 0.15);
                    ctx.save();
                    ctx.strokeStyle = `rgba(${this._t.accentR},${this._t.accentG},${this._t.accentB},${alpha})`;
                    ctx.lineWidth = 3;
                    ctx.shadowColor = `rgba(${this._t.accentR},${this._t.accentG},${this._t.accentB},0.6)`;
                    ctx.shadowBlur = 12;
                    ctx.strokeRect(fx1 - 2, fy - 2, fx2 - fx1 + 4, TL.REGION_H + 4);
                    ctx.restore();
                }

                ft.timer++;
                if (ft.timer > 40) this.featureFlash = null;
            }
        }
    }

    _renderMinimap(ctx) {
        if (TL.MINIMAP_H <= 0) return;
        const my = 4, mh = TL.MINIMAP_H - 8;
        const mx = TL.LEFT_MARGIN, mw = this.W - TL.LEFT_MARGIN - 24;
        ctx.fillStyle = this._t.glass85;
        this._roundRect(ctx, mx - 6, my - 3, mw + 12, mh + 6, 8);
        ctx.fill();

        // 窄滚动条：只显示总长度和可视区域，不渲染每条蛋白的轨道
        if (proteins.length === 0) return;
        const maxLen = proteins.reduce((m, p) => p.sequence.length > m ? p.sequence.length : m, 0);
        if (maxLen === 0) return;

        const barY = my + 1;
        const barH = mh - 2;
        ctx.fillStyle = this._t.fg2 + '30';
        ctx.fillRect(mx, barY, mw, barH);

        // 可视区域指示器
        const viewStart = Math.max(0, this.panX / (maxLen * this.ppr)) * mw;
        const viewEnd = Math.min(mw, (this.panX + this.W - TL.LEFT_MARGIN) / (maxLen * this.ppr) * mw);
        ctx.fillStyle = this._t.accent;
        this._roundRect(ctx, mx + viewStart, barY - 1, Math.max(8, viewEnd - viewStart), barH + 2, 3);
        ctx.fill();
    }

    _renderTrack(ctx, protein, pIndex, baseY) {
        const seq = protein.sequence;
        const seqLen = seq.length;
        const offset = sequenceAlignment[protein.accession] || 0;

        // ====== 关键修复：可见残基范围（基于全局像素坐标） ======
        const align = alignmentData[protein.accession];
        let visStart, visEnd;
        if (align && align.displayPos) {
            const firstCol = (this.panX) / this.ppr;
            const lastCol = (this.W - TL.LEFT_MARGIN + this.panX) / this.ppr;
            visStart = 0; visEnd = seqLen;
            for (let i = 0; i < seqLen; i++) {
                if (align.displayPos[i] >= firstCol - 1) { visStart = Math.max(0, i - 1); break; }
            }
            // 有全局空白列时：按压缩后的列号计算 visEnd
            if (_globalEmptyCache?.empty?.size > 0) {
                for (let i = seqLen - 1; i >= 0; i--) {
                    const c = align.displayPos[i];
                    const compacted = c - countGlobalEmptyBefore(c);
                    if (compacted <= lastCol + 1) { visEnd = Math.min(seqLen, i + 2); break; }
                }
            } else {
                for (let i = seqLen - 1; i >= 0; i--) {
                    if (align.displayPos[i] <= lastCol + 1) { visEnd = Math.min(seqLen, i + 2); break; }
                }
            }
        } else {
            const visStartRes = (this.panX) / this.ppr - offset;
            const visEndRes   = (this.W - TL.LEFT_MARGIN + this.panX) / this.ppr - offset;
            visStart = Math.max(0, Math.floor(visStartRes) - 1);
            visEnd   = Math.min(seqLen, Math.ceil(visEndRes) + 1);
        }
        const marginPx = Math.max(20, Math.min(80, this.ppr * 6));   // 动态可见区域余量

        const regionLanes = this._getRegionLanes(protein);
        const lanesH = regionLanes.length * (TL.REGION_H + 4);
        let y = baseY + TL.PAD;

        // 名称（标题宽度独立于序列起始位置，避免文字被压缩）
        ctx.font = '700 15px Outfit';
        ctx.fillStyle = this._t.fg;
        ctx.textAlign = 'left';
        ctx.textBaseline = 'middle';
        ctx.fillText(protein.accession + '  ' + protein.name, 10, y + TL.HEADER_H / 2, 160);
        y += TL.HEADER_H;

        // 区域特征
        for (let li = 0; li < regionLanes.length; li++) {
            const lane = regionLanes[li];
            const ly = y + li * (TL.REGION_H + 4);
            // 裁剪到可见区域，避免绘制溢出
            ctx.save();
            ctx.beginPath();
            ctx.rect(TL.LEFT_MARGIN, ly, this.W - TL.LEFT_MARGIN, TL.REGION_H);
            ctx.clip();
            for (const f of lane) {
                // 几何裁剪：把特征区间与可见区域求交，逐段绘制（M-13）
                const segs = getVisibleSegments(protein.accession, f.start, f.end);
                for (const [segS, segE] of segs) {
                const x1 = this._residueToX(protein, segS - 1);
                const x2 = this._residueToX(protein, segE);
                const fw = Math.max(Math.min(this.ppr, 4), x2 - x1);
                if (x2 < TL.LEFT_MARGIN - marginPx || x1 > this.W + marginPx) continue;
                const color = getFeatureColor(f);
                const isHov = this.hoveredHit?.pIdx === pIndex && this.hoveredHit?.feature === f;
                const isSel = this._selectedFeatHit?.pIdx === pIndex && this._selectedFeatHit?.feature === f;
                const isFiltered = featureFilter.length > 0 && !featureMatchesFilter(f);
                const fillColor = isFiltered ? color + '22' : (isHov || isSel ? color : color + 'cc');
                ctx.fillStyle = fillColor;
                this._roundRect(ctx, x1, ly, fw, TL.REGION_H, 5);
                ctx.fill();
                if (isSel) {
                    ctx.strokeStyle = '#fff'; ctx.lineWidth = 2;
                    this._roundRect(ctx, x1, ly, fw, TL.REGION_H, 5); ctx.stroke();
                }
                if (fw > 40) {
                    ctx.font = '600 12px Outfit';
                    ctx.fillStyle = '#fff';
                    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
                    const typeDisplay = typeof tFeatType === 'function' ? tFeatType(f.type) : f.type;
                    // 标签类特征（手动添加）: 只显示描述，省略冗余的 "标签-xxx: " 前缀
                    // 描述可能回退为规范化中文名（如“琥珀”），需用 tTagDesc 跟随语言翻译
                    const descTxt = f.description ? (typeof tTagDesc === 'function' ? tTagDesc(f.description) : f.description) : '';
                    let label;
                    if (f.manual && (f.type?.startsWith('标签-') || f.type?.startsWith('Tag-'))) {
                        label = descTxt ? descTxt.substring(0, 30) : typeDisplay;
                    } else {
                        label = typeDisplay + (descTxt ? ': ' + descTxt.substring(0, 24) : '');
                    }
                    ctx.fillText(label, x1 + fw / 2, ly + TL.REGION_H / 2, fw - 10);
                }
                this.hitItems.push({ type: 'region', pIdx: pIndex, feature: f, x: x1, y: ly, w: fw, h: TL.REGION_H });
                }
            }
            ctx.restore();
        }
        y += lanesH;

        // 点特征
        const pointFeatures = protein.features.filter(f => (f.category || categorizeFeature(f)) === 'point' && !isFeatureTypeHidden(f.type));
        pointFeatures.sort((a, b) => a.start - b.start);
        const markerY = y;
        for (const f of pointFeatures) {
            if (f.start < visStart || f.start > visEnd) continue;
            if (isHidden(protein.accession, f.start - 1)) continue;
            const fx = this._residueToX(protein, f.start - 0.5);
            if (fx < TL.LEFT_MARGIN - marginPx || fx > this.W + marginPx) continue;
                const color = getFeatureColor(f);
                const isHov = this.hoveredHit?.pIdx === pIndex && this.hoveredHit?.feature === f;
                const isSel = this._selectedFeatHit?.pIdx === pIndex && this._selectedFeatHit?.feature === f;
                const isFiltered = featureFilter.length > 0 && !featureMatchesFilter(f);
                const fillColor = isFiltered ? color + '33' : (isHov || isSel ? color : color + 'dd');
                const cat = f.category || categorizeFeature(f);
                const isOther = (cat === 'point' && !KNOWN_POINT_TYPES.has(f.type));
                if (isOther) {
                    const dSize = isHov ? 7 : 5;
                ctx.save();
                ctx.translate(fx, markerY + TL.MARKER_H / 2);
                ctx.rotate(Math.PI / 4);
                ctx.fillStyle = fillColor;
                ctx.fillRect(-dSize, -dSize, dSize * 2, dSize * 2);
                if (isSel) {
                    ctx.strokeStyle = '#fff'; ctx.lineWidth = 1.5;
                    ctx.strokeRect(-dSize, -dSize, dSize * 2, dSize * 2);
                }
                ctx.restore();
            } else {
                const triH = isHov ? 18 : 13;
                const triW = isHov ? 13 : 9;
                ctx.fillStyle = fillColor;
                ctx.beginPath();
                ctx.moveTo(fx, markerY + triH);
                ctx.lineTo(fx - triW / 2, markerY);
                ctx.lineTo(fx + triW / 2, markerY);
                ctx.closePath();
                ctx.fill();
                if (isSel) { ctx.strokeStyle = '#fff'; ctx.lineWidth = 1.5; ctx.stroke(); }
            }
            ctx.strokeStyle = color + '55'; ctx.lineWidth = 1;
            ctx.beginPath();
            ctx.moveTo(fx, markerY + (isOther ? TL.MARKER_H / 2 + 6 : 18));
            ctx.lineTo(fx, markerY + TL.MARKER_H);
            ctx.stroke();
            this.hitItems.push({ type: 'point', pIdx: pIndex, feature: f, x: fx - 10, y: markerY - 3, w: 20, h: TL.MARKER_H + 6, cx: fx, cy: markerY + 10 });
        }
        y += TL.MARKER_H;

        // ====== pLDDT 置信度曲线 ======
        let plddtY = y;
        if (plddtEnabled && protein.pLDDT) {
            const scores = protein.pLDDT;
            const barH = TL.PLDDT_H;
            // 背景
            ctx.fillStyle = this._t.glass60;
            this._roundRect(ctx, TL.LEFT_MARGIN, plddtY, this.W - TL.LEFT_MARGIN, barH, 4);
            ctx.fill();
            // 标签
            ctx.font = '600 10px Outfit';
            ctx.textAlign = 'right'; ctx.textBaseline = 'middle';
            ctx.fillStyle = this._t.muted;
            ctx.fillText('pLDDT', TL.LEFT_MARGIN - 6, plddtY + barH / 2);
            // 置信度色标
            const gradW = 80;
            const gradX = this.W - gradW - 12;
            const gradLabels = ['≤50', '70', '90', '100'];
            const gradColors = ['#ef4444', '#f97316', '#eab308', '#22c55e'];
            for (let gi = 0; gi < gradColors.length - 1; gi++) {
                const gx = gradX + gi * (gradW / 3);
                const gw = gradW / 3;
                const gGrad = ctx.createLinearGradient(gx, 0, gx + gw, 0);
                gGrad.addColorStop(0, gradColors[gi]);
                gGrad.addColorStop(1, gradColors[gi + 1]);
                ctx.fillStyle = gGrad;
                ctx.fillRect(gx, plddtY + 2, gw, 6);
            }
            ctx.font = '9px JetBrains Mono';
            ctx.textAlign = 'center'; ctx.textBaseline = 'top';
            ctx.fillStyle = this._t.muted;
            for (let gi = 0; gi < gradLabels.length; gi++) {
                const gx = gradX + gi * (gradW / 3);
                ctx.fillText(gradLabels[gi], gx, plddtY + 10);
            }
            // 曲线（按 pLDDT 值着色，红≤50→橙→黄→绿≥90）
            const seqLen = protein.sequence.length;
            const curveY0 = plddtY + barH - 6;
            const curveH = barH - 14;
            const alignDP = alignmentData[protein.accession]?.displayPos;
            const pOffset = sequenceAlignment[protein.accession] || 0;
            // 收集可见点坐标
            const pts = [];
            for (let i = 0; i < seqLen; i++) {
                const sc = scores[i];
                if (sc === null || sc === undefined) continue;
                // 对齐 gap 处理：displayPos 存在时需有效映射
                if (alignDP && (alignDP[i] === undefined || alignDP[i] === null)) continue;
                const cx = this._residueToX(protein, i + 0.5);
                if (cx < TL.LEFT_MARGIN || cx > this.W) continue;
                pts.push({ x: cx, y: curveY0 - (sc / 100) * curveH, sc });
            }
            if (pts.length > 1) {
                // 逐段着色曲线（gap 处断开）
                const gapThreshold = this.ppr * 1.5;
                let segStart = 0;
                for (let pi = 1; pi < pts.length; pi++) {
                    const p0 = pts[pi - 1], p1 = pts[pi];
                    const gap = (p1.x - p0.x) > gapThreshold;
                    if (gap || pi === pts.length - 1) {
                        const segEnd = gap ? pi : pi + 1;
                        // 绘制当前线段组
                        for (let si = segStart + 1; si < segEnd; si++) {
                            const sp0 = pts[si - 1], sp1 = pts[si];
                            const avgSc = (sp0.sc + sp1.sc) / 2;
                            let color;
                            if (avgSc > 90) color = '#22c55e';
                            else if (avgSc > 70) color = '#eab308';
                            else if (avgSc > 50) color = '#f97316';
                            else color = '#ef4444';
                            ctx.beginPath();
                            ctx.moveTo(sp0.x, sp0.y);
                            ctx.lineTo(sp1.x, sp1.y);
                            ctx.strokeStyle = color;
                            ctx.lineWidth = 1.5;
                            ctx.stroke();
                        }
                        // 填充当前段
                        if (segEnd - segStart > 1) {
                            const segPts = pts.slice(segStart, segEnd);
                            const avgSeg = segPts.reduce((s, p) => s + p.sc, 0) / segPts.length;
                            let fillColor;
                            if (avgSeg > 90) fillColor = 'rgba(34,197,94,0.08)';
                            else if (avgSeg > 70) fillColor = 'rgba(234,179,8,0.08)';
                            else if (avgSeg > 50) fillColor = 'rgba(249,115,22,0.08)';
                            else fillColor = 'rgba(239,68,68,0.08)';
                            ctx.beginPath();
                            ctx.moveTo(segPts[0].x, curveY0);
                            for (const p of segPts) ctx.lineTo(p.x, p.y);
                            ctx.lineTo(segPts[segPts.length - 1].x, curveY0);
                            ctx.closePath();
                            ctx.fillStyle = fillColor;
                            ctx.fill();
                        }
                        segStart = pi;
                    }
                }
            }

            y += TL.PLDDT_H + 2;
        }

        // 序列
        const seqY = y;
        // 保守性着色用的参考序列
        const refSeq = conservationColoring && proteins.length > 0 ? proteins[0].sequence : null;
        const pOffset = sequenceAlignment[protein.accession] || 0;
        const alignDP = alignmentData[protein.accession]?.displayPos;
        const alignRef = alignmentData[protein.accession]?.refPos;

        if (this.ppr >= 5) {
            const fontSize = Math.min(18, Math.max(10, this.ppr * 0.65));
            ctx.font = `500 ${fontSize}px 'JetBrains Mono'`;
            ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
            for (let i = visStart; i < visEnd; i++) {
                // 跳过全局空白列（所有蛋白同时隐藏 → 不占空间）
                if (alignDP && isGloballyEmpty(alignDP[i])) continue;
                // 跳过隐藏区域：不画字，保留原位置
                if (isHidden(protein.accession, i)) {
                    // 检测 N 端隐藏段起始（i === 0 且被隐藏）
                    if (i === 0 && isHidden(protein.accession, 0)) {
                        let hEnd = 0;
                        while (hEnd < seq.length && isHidden(protein.accession, hEnd)) hEnd++;
                        const hl = this._residueToX(protein, 0);
                        const hr = this._residueToX(protein, hEnd);
                        ctx.fillStyle = 'rgba(200,205,216,0.08)';
                        ctx.fillRect(hl, seqY, hr - hl, TL.SEQ_H);
                        ctx.fillStyle = this._t.muted;
                        ctx.font = `600 ${fontSize}px Outfit`;
                        ctx.fillText('⋯', (hl + hr) / 2, seqY + TL.SEQ_H / 2 + 1);
                    }
                    continue;
                }
                // 检测隐藏段结束（上一个被隐藏，这个可见）→ 在隐藏区域画灰色底块
                if (i > 0 && isHidden(protein.accession, i - 1)) {
                    // 找到这个隐藏段的起始
                    let hStart = i - 1;
                    while (hStart >= 0 && isHidden(protein.accession, hStart)) hStart--;
                    hStart++;
                    const hl = this._residueToX(protein, hStart);
                    const hr = this._residueToX(protein, i);
                    const hw = hr - hl;
                    ctx.fillStyle = 'rgba(200,205,216,0.08)';
                    ctx.fillRect(hl, seqY, hw, TL.SEQ_H);
                    ctx.fillStyle = this._t.muted;
                    ctx.font = `600 ${fontSize}px Outfit`;
                    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
                    ctx.fillText('⋯', hl + hw / 2, seqY + TL.SEQ_H / 2);
                    // 恢复主字体（防止后续残基字体错乱）
                    ctx.font = `500 ${fontSize}px 'JetBrains Mono'`;
                    // 添加隐藏标记点击区域
                    this.hitItems.push({ type: 'hidden-marker', pIdx: pIndex, acc: protein.accession,
                        x: hl, y: seqY, w: hw, h: TL.SEQ_H });
                }
                const cx = this._residueToX(protein, i + 0.5);
                if (cx < TL.LEFT_MARGIN - marginPx * 0.6 || cx > this.W + marginPx * 0.6) continue;
                const aa = seq[i] || '-';

                // 在对齐模式下绘制间插 gap 指示线
                if (alignDP && i > 0 && alignDP[i] - alignDP[i-1] > 1) {
                    const gapX = this._residueToX(protein, i - 0.5);
                    ctx.strokeStyle = 'rgba(200,205,216,0.08)';
                    ctx.lineWidth = 1;
                    ctx.setLineDash([2, 3]);
                    ctx.beginPath(); ctx.moveTo(gapX, seqY); ctx.lineTo(gapX, seqY + TL.SEQ_H); ctx.stroke();
                    ctx.setLineDash([]);
                }

                // 保守性着色 — 作为主要背景色
                let consColor = null;
                if (conservationColoring && refSeq && pIndex > 0) {
                    // ncAA 替换残基 → 灰色（不参与保守性比较）
                    const ncAAMatch = protein.features.find(f => f.manual && f.replacedWith && (f.type?.startsWith('ncAA') || f.type === 'ncAA-其他') && i + 1 >= f.start && i + 1 <= f.end);
                    if (ncAAMatch) {
                        consColor = 'rgba(160,174,192,0.45)';
                    } else {
                        let refIdx;
                        if (alignRef) refIdx = alignRef[i];
                        else if (alignDP) refIdx = alignDP[i];
                        else refIdx = i + pOffset;
                        if (refIdx >= 0 && refIdx < refSeq.length) {
                            if (conservationMode === 'AMAS') {
                                const refAA = refSeq[refIdx], queryAA = seq[i];
                                if (queryAA === refAA) {
                                    consColor = 'rgba(34,197,94,0.55)';
                                } else {
                                    const refB = AMAS_PROP_BITS[refAA], qB = AMAS_PROP_BITS[queryAA];
                                    if (refB && qB) {
                                        const refN = popcount(refB & 0xFFFF);
                                        const qN = popcount(qB & 0xFFFF);
                                        const shared = refB & qB;
                                        const sN = popcount(shared & 0xFFFF);
                                        const maxN = Math.max(refN, qN);
                                        if (maxN > 0 && sN === maxN && refN === qN && sN === refN) consColor = 'rgba(234,179,8,0.6)';
                                        else if (maxN > 0 && sN > 0) consColor = 'rgba(251,146,60,0.6)';
                                        else consColor = 'rgba(200,50,50,0.55)';
                                    } else consColor = 'rgba(200,50,50,0.55)';
                                }
                            } else {
                                consColor = seq[i] === refSeq[refIdx] ? 'rgba(34,197,94,0.5)' : 'rgba(200,50,50,0.5)';
                            }
                        } else consColor = this._t.noRef;
                    }
                    ctx.fillStyle = consColor;
                    ctx.fillRect(this._residueToX(protein, i), seqY, this.ppr, TL.SEQ_H);
                }

                // 单独 AA 着色（无保守性时用背景）
                if (aaColoringEnabled && !conservationColoring && AA_COLOR_MAP[aa]) {
                    ctx.fillStyle = AA_COLOR_MAP[aa] + 'a0';
                    ctx.fillRect(this._residueToX(protein, i), seqY, this.ppr, TL.SEQ_H);
                }

                // 同时开启时：AA 着色改为上方 4px 粗条（替换特征跳过，避免叠加发黄）
                const hasReplacement = protein.features.some(f => f.manual && f.replacedWith && i + 1 >= f.start && i + 1 <= f.end);
                if (aaColoringEnabled && conservationColoring && AA_COLOR_MAP[aa] && !hasReplacement) {
                    ctx.fillStyle = AA_COLOR_MAP[aa];
                    ctx.fillRect(this._residueToX(protein, i), seqY, this.ppr, 4);
                }

                ctx.fillStyle = this._t.fg;
                // 检查手动特征：替换/ncAA → 显示中括号
                const manualFeat = protein.features.find(f => f.manual && i + 1 >= f.start && i + 1 <= f.end);
                // 独立检查截断（不与替换冲突）
                const isTruncation = protein.features.some(f => f.manual && f.type === '截断' && i + 1 >= f.start && i + 1 <= f.end);
                const isDeletion = protein.features.some(f => f.manual && f.type === '缺失' && i + 1 >= f.start && i + 1 <= f.end);
                // 导出模式下：应用缺失/截断 → 直接跳过不渲染
                // 导出缺失/截断应用 — 暂注释，待完善压缩逻辑
                // if (this._exportApplyDel && (isTruncation || isDeletion)) continue;
                if (manualFeat && manualFeat.replacedWith) {
                    const label = '[' + manualFeat.replacedWith + ']';
                    // 缩小字号以适应括号
                    const origFont = ctx.font;
                    ctx.font = `500 ${Math.min(fontSize * 0.65, Math.max(8, fontSize * 13 / label.length))}px 'JetBrains Mono'`;
                    ctx.fillStyle = aaColoringEnabled && AA_COLOR_MAP[manualFeat.replacedWith] ? AA_COLOR_MAP[manualFeat.replacedWith] : '#eab308';
                    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
                    ctx.fillText(label, cx, seqY + TL.SEQ_H / 2);
                    ctx.font = origFont;
                    // 截断/缺失时在括号上也加删除线
                    if (isTruncation || isDeletion) {
                        ctx.strokeStyle = 'rgba(239,68,68,0.6)';
                        ctx.lineWidth = 2;
                        const sx = this._residueToX(protein, i) + 2;
                        const sy = seqY + TL.SEQ_H / 2;
                        ctx.beginPath(); ctx.moveTo(sx, sy); ctx.lineTo(sx + this.ppr - 4, sy); ctx.stroke();
                    }
                } else {
                    // 无义标签小写显示（检查 isNonsense 特征标记）
                    const isNonsense = protein.features.some(f => f.manual && f.isNonsense && i + 1 >= f.start && i + 1 <= f.end);
                    const displayAA = isNonsense ? aa.toLowerCase() : aa;
                    ctx.fillText(displayAA, cx, seqY + TL.SEQ_H / 2);
                    // 缺失/截断：删除线（独立检查，优先于任何替换特征）
                    if (isTruncation || isDeletion) {
                        ctx.strokeStyle = 'rgba(239,68,68,0.6)';
                        ctx.lineWidth = 2;
                        const sx = this._residueToX(protein, i) + 2;
                        const sy = seqY + TL.SEQ_H / 2;
                        ctx.beginPath(); ctx.moveTo(sx, sy); ctx.lineTo(sx + this.ppr - 4, sy); ctx.stroke();
                    }
                }
                // 位置编号：大图缩放到最大（ppr≥14）时原为每个残基都标，长序列会挤压在一起
                const seqLen = protein.sequence.length;
                const posBase = seqLen > 800 ? 5 : 1;
                const posInterval = this.ppr >= 14 ? posBase : this.ppr >= 7 ? 5 : 10;
                if ((i + 1) % posInterval === 0) {
                    ctx.font = `400 ${Math.min(12, fontSize * 0.72)}px 'JetBrains Mono'`;
                    ctx.fillStyle = this._t.muted;
                    ctx.fillText(String(i + 1), cx, seqY + TL.SEQ_H + TL.POS_H / 2);
                    ctx.font = `500 ${fontSize}px 'JetBrains Mono'`;
                }
                this.hitItems.push({ type: 'residue', pIdx: pIndex, pos: i, aa, x: this._residueToX(protein, i), y: seqY, w: this.ppr, h: TL.SEQ_H });
            }
            // C 端隐藏段标记：循环结束后检查最后一个残基是否被隐藏
            if (visEnd > 0 && isHidden(protein.accession, visEnd - 1)) {
                let hEnd = visEnd - 1;
                while (hEnd >= 0 && isHidden(protein.accession, hEnd)) hEnd--;
                hEnd++;
                const hl = this._residueToX(protein, hEnd);
                const hr = this._residueToX(protein, visEnd);
                const hw = hr - hl;
                ctx.fillStyle = 'rgba(200,205,216,0.08)';
                ctx.fillRect(hl, seqY, hw, TL.SEQ_H);
                ctx.fillStyle = this._t.muted;
                ctx.font = `600 ${fontSize}px Outfit`;
                ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
                ctx.fillText('⋯', hl + hw / 2, seqY + TL.SEQ_H / 2);
                ctx.font = `500 ${fontSize}px 'JetBrains Mono'`;
                this.hitItems.push({ type: 'hidden-marker', pIdx: pIndex, acc: protein.accession,
                    x: hl, y: seqY, w: hw, h: TL.SEQ_H });
            }
        } else {
            const fontSize = Math.max(8, Math.min(14, this.ppr * 0.8));
            ctx.font = `500 ${fontSize}px 'JetBrains Mono'`;
            ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
            for (let i = visStart; i < visEnd; i++) {
                if (alignDP && isGloballyEmpty(alignDP[i])) continue;
                if (isHidden(protein.accession, i)) {
                    // N 端隐藏段起始 → 灰色底块
                    if (i === 0 && isHidden(protein.accession, 0)) {
                        let hEnd = 0;
                        while (hEnd < seq.length && isHidden(protein.accession, hEnd)) hEnd++;
                        const hl = this._residueToX(protein, 0);
                        const hr = this._residueToX(protein, hEnd);
                        ctx.save();
                        ctx.fillStyle = 'rgba(200,205,216,0.08)';
                        ctx.fillRect(hl, seqY, hr - hl, TL.SEQ_H);
                        ctx.fillStyle = this._t.muted;
                        ctx.font = `600 ${fontSize}px Outfit`;
                        ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
                        ctx.fillText('⋯', (hl + hr) / 2, seqY + TL.SEQ_H / 2 + 1);
                        ctx.restore();
                    }
                    continue;
                }
                // 检测隐藏段结束 → 画灰色底块
                if (i > 0 && isHidden(protein.accession, i - 1)) {
                    let hStart = i - 1;
                    while (hStart >= 0 && isHidden(protein.accession, hStart)) hStart--;
                    hStart++;
                    const hl = this._residueToX(protein, hStart);
                    const hr = this._residueToX(protein, i);
                    ctx.save();
                    ctx.fillStyle = 'rgba(200,205,216,0.08)';
                    ctx.fillRect(hl, seqY, hr - hl, TL.SEQ_H);
                    ctx.fillStyle = this._t.muted;
                    ctx.font = `600 ${fontSize}px Outfit`;
                    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
                    ctx.fillText('⋯', hl + (hr - hl) / 2, seqY + TL.SEQ_H / 2);
                    ctx.restore();
                    this.hitItems.push({ type: 'hidden-marker', pIdx: pIndex, acc: protein.accession,
                        x: hl, y: seqY, w: hr - hl, h: TL.SEQ_H });
                }
                const rx = this._residueToX(protein, i);
                if (rx < TL.LEFT_MARGIN - marginPx * 0.4 || rx > this.W + marginPx * 0.4) continue;
                const aa = seq[i] || '-';
                // 保守性着色底部条（ppr<5 时更细）
                // ppr < 5 的着色模式
                if (conservationColoring && refSeq && pIndex > 0 && conservationMode === 'AMAS') {
                    // AMAS 理化性质着色的序列背景
                    let refIdx;
                    if (alignRef) refIdx = alignRef[i];
                    else refIdx = i + pOffset;
                    if (refIdx >= 0 && refIdx < refSeq.length) {
                        const refAA = refSeq[refIdx], queryAA = seq[i];
                        if (queryAA === refAA) {
                            ctx.fillStyle = 'rgba(34,197,94,0.65)';  // 完全相同 → 绿
                        } else {
                            const refB = AMAS_PROP_BITS[refAA], qB = AMAS_PROP_BITS[queryAA];
                            if (refB && qB) {
                                const refN = popcount(refB & 0xFFFF);
                                const qN = popcount(qB & 0xFFFF);
                                const shared = refB & qB;
                                const sN = popcount(shared & 0xFFFF);
                                const maxN = Math.max(refN, qN);
                                if (maxN > 0 && sN === maxN && refN === qN && sN === refN) {
                                    // 性质完全相同但 AA 不同 → 亮黄
                                    ctx.fillStyle = 'rgba(234,179,8,0.65)';
                                } else if (maxN > 0 && sN > 0) {
                                    // 部分共有 → 橙
                                    ctx.fillStyle = 'rgba(251,146,60,0.65)';
                                } else {
                                    ctx.fillStyle = 'rgba(200,50,50,0.55)';  // 无共有 → 红
                                }
                            } else {
                                ctx.fillStyle = 'rgba(200,50,50,0.55)';
                            }
                        }
                    } else {
                        ctx.fillStyle = this._t.noRef;
                    }
                    ctx.fillRect(rx, seqY, Math.max(1, this.ppr), TL.SEQ_H);
                } else if (conservationColoring && refSeq && pIndex > 0) {
                    // 原始二值保守性着色
                    let refIdx;
                    if (alignRef) refIdx = alignRef[i];
                    else refIdx = i + pOffset;
                    const consColor = refIdx >= 0 && refIdx < refSeq.length
                        ? (seq[i] === refSeq[refIdx] ? 'rgba(34,197,94,0.5)' : 'rgba(200,50,50,0.5)')
                        : this._t.noRef;
                    ctx.fillStyle = consColor;
                    ctx.fillRect(rx, seqY, Math.max(1, this.ppr), TL.SEQ_H);
                } else if (aaColoringEnabled && AA_COLOR_MAP[aa]) {
                    ctx.fillStyle = AA_COLOR_MAP[aa] + 'cc';
                    ctx.fillRect(rx, seqY, Math.max(1, this.ppr), TL.SEQ_H);
                } else {
                    ctx.fillStyle = 'rgba(200,205,216,0.2)';
                    ctx.fillRect(rx, seqY, Math.max(1, this.ppr), TL.SEQ_H);
                }
            }
            // C 端隐藏段标记（ppr < 5 分支）
            if (visEnd > 0 && isHidden(protein.accession, visEnd - 1)) {
                let hEnd = visEnd - 1;
                while (hEnd >= 0 && isHidden(protein.accession, hEnd)) hEnd--;
                hEnd++;
                const hl = this._residueToX(protein, hEnd);
                const hr = this._residueToX(protein, visEnd);
                ctx.save();
                ctx.fillStyle = 'rgba(200,205,216,0.08)';
                ctx.fillRect(hl, seqY, hr - hl, TL.SEQ_H);
                ctx.fillStyle = this._t.muted;
                ctx.font = `600 ${fontSize}px Outfit`;
                ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
                ctx.fillText('⋯', hl + (hr - hl) / 2, seqY + TL.SEQ_H / 2);
                ctx.restore();
                this.hitItems.push({ type: 'hidden-marker', pIdx: pIndex, acc: protein.accession,
                    x: hl, y: seqY, w: hr - hl, h: TL.SEQ_H });
            }
            const posInterval = this.ppr >= 2 ? 50 : 100;
            ctx.font = '400 11px JetBrains Mono';
            ctx.fillStyle = this._t.muted; ctx.textAlign = 'center';
            for (let i = 0; i < seqLen; i += posInterval) {
                const cx = this._residueToX(protein, i + 0.5);
                if (cx < TL.LEFT_MARGIN || cx > this.W) continue;
                ctx.fillText(String(i + 1), cx, seqY + TL.SEQ_H + TL.POS_H / 2);
            }
        }
        y += TL.SEQ_H + TL.POS_H;

        // ====== PDB 结构覆盖轨道 ======
        if (pdbEnabled && protein.pdbData && protein.pdbData.regions.length > 0) {
            const pdbY = y;
            const seqLen = protein.sequence.length;
            const pd = protein.pdbData;
            const ssColors = { helix: '#a78bfa', strand: '#fbbf24', coil: '#64748b55' };
            // 标签
            ctx.font = '600 10px Outfit';
            ctx.textAlign = 'right'; ctx.textBaseline = 'middle';
            ctx.fillStyle = this._t.muted;
            const label = pd.pdbId + ':' + pd.chainId + ' ' + pd.resolution + 'Å';
            ctx.fillText(label, TL.LEFT_MARGIN - 6, pdbY + TL.PDB_H / 2);
            // 背景
            ctx.fillStyle = this._t.glass50;
            this._roundRect(ctx, TL.LEFT_MARGIN, pdbY, this.W - TL.LEFT_MARGIN, TL.PDB_H, 4);
            ctx.fill();
            // 行 1：二级结构（上半）
            const ssY = pdbY, ssH = TL.PDB_H / 2;
            const alignDP = alignmentData[protein.accession]?.displayPos;
            ctx.font = '9px Outfit'; ctx.textAlign = 'left'; ctx.textBaseline = 'top';
            ctx.fillStyle = this._t.muted;
            ctx.fillText('SS', TL.LEFT_MARGIN + 4, ssY + 1);
            for (let i = 0; i < seqLen; i++) {
                if (!pd.regions.some(r => i + 1 >= r.unpStart && i + 1 <= r.unpEnd)) continue;
                // 对齐 gap 处断开：displayPos 不连续或缺失时不画
                if (alignDP && (alignDP[i] === undefined || alignDP[i] === null)) continue;
                const cx = this._residueToX(protein, i + 0.5);
                if (cx < TL.LEFT_MARGIN || cx > this.W) continue;
                const x1 = cx - this.ppr / 2;
                ctx.fillStyle = ssColors[pd.ss?.[i] || 'coil'] || ssColors.coil;
                ctx.fillRect(Math.max(x1, TL.LEFT_MARGIN), ssY + 9, this.ppr, ssH - 10);
            }
            // 行 2：B-factor（下半）
            const bfY = pdbY + ssH, bfH = TL.PDB_H / 2;
            ctx.fillStyle = this._t.muted;
            ctx.font = '9px Outfit'; ctx.textAlign = 'left'; ctx.textBaseline = 'top';
            ctx.fillText('B', TL.LEFT_MARGIN + 4, bfY + 1);
            let bfMin = Infinity, bfMax = -Infinity;
            const validBF = pd.bfactor?.filter(b => b !== null) || [];
            if (validBF.length > 0) { bfMin = validBF.reduce((m, v) => v < m ? v : m, validBF[0]); bfMax = validBF.reduce((m, v) => v > m ? v : m, validBF[0]); }
            const bfRange = bfMax - bfMin || 1;
            for (let i = 0; i < seqLen; i++) {
                if (!pd.regions.some(r => i + 1 >= r.unpStart && i + 1 <= r.unpEnd)) continue;
                if (alignDP && (alignDP[i] === undefined || alignDP[i] === null)) continue;
                const cx = this._residueToX(protein, i + 0.5);
                if (cx < TL.LEFT_MARGIN || cx > this.W) continue;
                const x1 = cx - this.ppr / 2;
                const bf = pd.bfactor?.[i];
                if (bf !== null && bf !== undefined) {
                    const ratio = (bf - bfMin) / bfRange;
                    const r = Math.round(59 + ratio * 196);
                    const g = Math.round(130 - ratio * 130);
                    const b = Math.round(246 - ratio * 246);
                    ctx.fillStyle = `rgb(${r},${g},${b})`;
                } else {
                    ctx.fillStyle = '#64748b55';
                }
                ctx.fillRect(Math.max(x1, TL.LEFT_MARGIN), bfY + 9, this.ppr, bfH - 10);
            }
            // B-factor 色标
            const bfGradW = 60, bfGradX = this.W - bfGradW - 12;
            const bfGrad = ctx.createLinearGradient(bfGradX, 0, bfGradX + bfGradW, 0);
            bfGrad.addColorStop(0, '#3b82f6');
            bfGrad.addColorStop(1, '#ff0000');
            ctx.fillStyle = bfGrad;
            ctx.fillRect(bfGradX, bfY + 9, bfGradW, 6);
            ctx.font = '8px JetBrains Mono';
            ctx.textAlign = 'left'; ctx.textBaseline = 'top';
            ctx.fillStyle = this._t.muted;
            ctx.fillText('低', bfGradX, bfY + 17);
            ctx.textAlign = 'right';
            ctx.fillText('高', bfGradX + bfGradW, bfY + 17);
            y += TL.PDB_H + 2;
        }



        // ====== 活性位点比对结果可视化 ======
        if (showActiveRegion && activeSiteAlignResults) {
            const actReg = activeSiteAlignResults.region;
            // 选中的序列：绘制区域背景标记
            const isSelProtein = protein.accession === actReg.protein;
            if (isSelProtein) {
                const ax1 = this._residueToX(protein, actReg.refStart - 1);
                const ax2 = this._residueToX(protein, actReg.refEnd);
                if (ax2 > TL.LEFT_MARGIN && ax1 < this.W) {
                    const aY = baseY + TL.PAD;
                    ctx.save();
                    ctx.fillStyle = this._t.accent06;
                    ctx.fillRect(Math.max(0, ax1), aY, Math.min(this.W, ax2) - Math.max(0, ax1), TL.HEADER_H);
                    ctx.strokeStyle = this._t.accent03;
                    ctx.lineWidth = 1.5;
                    ctx.setLineDash([4, 3]);
                    ctx.strokeRect(Math.max(0, ax1), aY, Math.min(this.W, ax2) - Math.max(0, ax1), TL.HEADER_H);
                    ctx.setLineDash([]);
                    ctx.restore();
                    ctx.save();
                    ctx.font = '400 11px Outfit';
                    ctx.fillStyle = this._t.accent70;
                    ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
                    ctx.fillText(`🔍 ${t('canvas.selectedRegion')} ${actReg.refStart}–${actReg.refEnd}`, Math.max(TL.LEFT_MARGIN + 4, ax1 + 4), aY + TL.HEADER_H / 2);
                    ctx.restore();
                }
            } else {
                // 其他序列：绘制匹配区域条
                const qr = activeSiteAlignResults.queries.find(q => q.accession === protein.accession);
                if (qr) {
                    const ax1 = this._residueToX(protein, qr.start - 1);
                    const ax2 = this._residueToX(protein, qr.end);
                    if (ax2 > TL.LEFT_MARGIN && ax1 < this.W) {
                        const aY = baseY + TL.PAD;
                        const matchColor = qr.matchPct > 80 ? 'rgba(34,197,94,0.15)' : qr.matchPct > 50 ? 'rgba(245,158,11,0.15)' : 'rgba(239,68,68,0.15)';
                        const borderColor = qr.matchPct > 80 ? 'rgba(34,197,94,0.4)' : qr.matchPct > 50 ? 'rgba(245,158,11,0.4)' : 'rgba(239,68,68,0.4)';
                        ctx.save();
                        ctx.fillStyle = matchColor;
                        ctx.fillRect(Math.max(0, ax1), aY, Math.min(this.W, ax2) - Math.max(0, ax1), TL.HEADER_H);
                        ctx.strokeStyle = borderColor;
                        ctx.lineWidth = 1.5;
                        ctx.setLineDash([4, 3]);
                        ctx.strokeRect(Math.max(0, ax1), aY, Math.min(this.W, ax2) - Math.max(0, ax1), TL.HEADER_H);
                        ctx.setLineDash([]);
                        ctx.restore();
                        ctx.save();
                        ctx.font = '400 11px Outfit';
                        ctx.fillStyle = qr.matchPct > 80 ? 'rgba(34,197,94,0.8)' : qr.matchPct > 50 ? 'rgba(245,158,11,0.8)' : 'rgba(239,68,68,0.8)';
                        ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
                        ctx.fillText(`🎯 ${qr.matchPct}% (${qr.start}–${qr.end})`, Math.max(TL.LEFT_MARGIN + 4, ax1 + 4), aY + TL.HEADER_H / 2);
                        ctx.restore();
                    }
                }
            }
        }

        // ====== 比对质量热力图 (Feature C) — 仅参考序列，且至少有一条非参考序列有对齐数据 ======
        const hasAnyAlign = proteins.slice(1).some(q => {
            const off = sequenceAlignment[q.accession] || 0;
            return off !== 0 || (alignmentData[q.accession] && alignmentData[q.accession].refPos);
        });
        if (proteins.length >= 2 && pIndex === 0 && hasAnyAlign && conservationColoring) {
            const heatY = seqY + TL.SEQ_H + TL.POS_H + 2;
            const heatH = 6;
            const winSize = 5;

            // 预计算每个位置的值
            // L-C 修复：原缓存键只用 sequenceAlignment 偏移（BioMSA 后恒为 0），不同 refPos 对齐会命中同一键。
            // 改为纳入每条序列 refPos 的指纹（长度+首尾），使缓存在对齐变化时正确失效。
            const alignSig = proteins.map(q => {
                const d = alignmentData[q.accession];
                return d && d.refPos ? 'r' + d.refPos.length + ':' + d.refPos[0] + ':' + d.refPos[d.refPos.length - 1] : 'raw';
            }).join(',');
            const cacheKey = alignSig + '|' + seqLen + '|' + conservationMode + '|hr:' + (JSON.stringify(hiddenRanges) || '');
            if (!this._heatCache || this._heatCacheFor !== cacheKey) {
                this._heatCacheFor = cacheKey;
                this._heatCache = new Float64Array(seqLen);
                for (let ri = 0; ri < seqLen; ri++) {
                    if (conservationMode === 'AMAS') {
                        // AMAS 理化性质保守性（归一化到该位置最大可能性质数）
                        let allBits = 0xFFFF;
                        let maxBits = 0;
                        // 包含 ref 自身
                        const selfBits = AMAS_PROP_BITS[seq[ri]];
                        if (selfBits) {
                            allBits &= selfBits;
                            const n = popcount(selfBits & 0xFFFF);
                            if (n > maxBits) maxBits = n;
                        }
                        for (let pi = 1; pi < proteins.length; pi++) {
                            const q = proteins[pi];
                            const qAlign = alignmentData[q.accession];
                            let qIdx = -1;
                            if (qAlign && qAlign.refPos) {
                                for (let qi = 0; qi < qAlign.refPos.length; qi++) {
                                    if (qAlign.refPos[qi] === ri) { qIdx = qi; break; }
                                }
                            } else {
                                const off = sequenceAlignment[q.accession] || 0;
                                qIdx = ri - off;
                            }
                            if (qIdx >= 0 && qIdx < q.sequence.length) {
                                const bits = AMAS_PROP_BITS[q.sequence[qIdx]];
                                if (bits !== undefined) {
                                    allBits &= bits;
                                    const n = popcount(bits & 0xFFFF);
                                    if (n > maxBits) maxBits = n;
                                }
                            }
                        }
                        const nBits = allBits & 0xFFFF ? popcount(allBits & 0xFFFF) : 0;
                        this._heatCache[ri] = maxBits > 0 ? nBits / maxBits : 0;
                    } else {
                        // 原始匹配率
                        let matches = 0, total = 0;
                        for (let pi = 1; pi < proteins.length; pi++) {
                            const q = proteins[pi];
                            const qAlign = alignmentData[q.accession];
                            let qIdx = -1;
                            if (qAlign && qAlign.refPos) {
                                for (let qi = 0; qi < qAlign.refPos.length; qi++) {
                                    if (qAlign.refPos[qi] === ri) { qIdx = qi; break; }
                                }
                            } else {
                                const off = sequenceAlignment[q.accession] || 0;
                                qIdx = ri - off;
                            }
                            if (qIdx >= 0 && qIdx < q.sequence.length) {
                                total++;
                                if (q.sequence[qIdx] === seq[ri]) matches++;
                            } else {
                                total++;
                            }
                        }
                        this._heatCache[ri] = total > 0 ? matches / total : 0;
                    }
                }
            }
            const cache = this._heatCache;

            // 滑动窗口平滑
            for (let i = visStart; i < visEnd; i++) {
                if (isHidden(protein.accession, i)) continue;
                const rx = this._residueToX(protein, i);
                if (rx < TL.LEFT_MARGIN - 10 || rx > this.W + 10) continue;
                let sum = 0, count = 0;
                const iStart = Math.max(0, i - winSize);
                const iEnd = Math.min(seqLen - 1, i + winSize);
                for (let wi = iStart; wi <= iEnd; wi++) {
                    sum += cache[wi]; count++;
                }
                const pct = count > 0 ? sum / count : 0;
                const r = Math.round(255 * (1 - pct));
                const g = Math.round(255 * pct);
                ctx.fillStyle = `rgb(${r},${g},60)`;
                ctx.fillRect(rx, heatY, Math.max(1, this.ppr), heatH);
            }
            // 标签
            ctx.font = '400 9px Outfit';
            ctx.fillStyle = 'rgba(255,255,255,0.25)';
            ctx.textAlign = 'right'; ctx.textBaseline = 'top';
            ctx.fillText(conservationMode === 'AMAS' ? 'AMAS' : '一致度', TL.LEFT_MARGIN - 4, heatY);
        }

        // 桥接弧线
        const bridges = protein.features.filter(f => (f.category || categorizeFeature(f)) === 'bridge' && !isFeatureTypeHidden(f.type));
        for (const f of bridges) {
            // 几何裁剪：把桥接弧线区间与可见区域求交，逐段绘制（M-13）
            const segs = getVisibleSegments(protein.accession, f.start, f.end);
            for (const [segS, segE] of segs) {
            const x1 = this._residueToX(protein, segS - 1);
            const x2 = this._residueToX(protein, segE);
            if (x2 < TL.LEFT_MARGIN - marginPx * 0.5 || x1 > this.W + marginPx * 0.5) continue;
            const bridgeFiltered = featureFilter.length > 0 && !featureMatchesFilter(f);
            const arcY = seqY - 6;
            const arcH = Math.min(40, Math.abs(x2 - x1) * 0.15 + 14);
            ctx.strokeStyle = bridgeFiltered ? getFeatureColor(f) + '33' : getFeatureColor(f) + 'bb';
            ctx.lineWidth = 2.5;
            ctx.beginPath();
            ctx.moveTo(x1, arcY);
            ctx.quadraticCurveTo((x1 + x2) / 2, arcY - arcH, x2, arcY);
            ctx.stroke();
            }
        }

        ctx.strokeStyle = 'rgba(255,255,255,0.04)'; ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(TL.LEFT_MARGIN, baseY + TL.PAD - 2);
        ctx.lineTo(this.W, baseY + TL.PAD - 2);
        ctx.stroke();

        // 框选高亮（始终按 start ≤ end 渲染，避免从右往左拖时选框不可见）
        if (seqSelection.pIdx === pIndex && seqSelection.start >= 0 && seqSelection.end >= 0) {
            const ds = Math.min(seqSelection.start, seqSelection.end);
            const de = Math.max(seqSelection.start, seqSelection.end);
            const sX = this._residueToX(protein, ds);
            const eX = this._residueToX(protein, de + 1);
            ctx.fillStyle = this._t.accent10;
            ctx.fillRect(sX, seqY, eX - sX, TL.SEQ_H);
            ctx.strokeStyle = this._t.accent50;
            ctx.lineWidth = 1.5;
            ctx.strokeRect(sX, seqY, eX - sX, TL.SEQ_H);
        }
    }

    _hitTest(mx, my) {
        // 先检测点特征（菱形/三角，最小目标优先）
        for (let i = this.hitItems.length - 1; i >= 0; i--) {
            const h = this.hitItems[i];
            if (h.type === 'point' && ((Math.abs(mx - h.cx) < 24 && Math.abs(my - h.cy) < 24) ||
                (mx >= h.x && mx <= h.x + h.w && my >= h.y && my <= h.y + h.h))) return h;
        }
        // 再检测序列残基和区域特征（反向遍历保证 z-order）
        for (let i = this.hitItems.length - 1; i >= 0; i--) {
            const h = this.hitItems[i];
            if (h.type !== 'point' && mx >= h.x && mx <= h.x + h.w && my >= h.y && my <= h.y + h.h) return h;
        }
        return null;
    }

    _selectHit(hit) {
        this.selectedHit = hit;
        this.dirty = true;
        if (hit && (hit.type === 'region' || hit.type === 'point')) {
            showDetailPanel(hit.feature, hit.pIdx);
            this._selectedFeatHit = hit;
        } else if (hit && (hit.type === 'residue' || (hit.pos !== undefined))) {
            const p = proteins[hit.pIdx];
            if (p) showResidueInfo(p, hit.pos);
        } else {
            closeDetailPanel();
        }
    }

    _showTooltip(hit, cx, cy) {
        const tt = document.getElementById('tooltip');
        if (hit.type === 'residue') {
            const p = proteins[hit.pIdx];
            const feat = p?.features.find(f => f.manual && hit.pos + 1 >= f.start && hit.pos + 1 <= f.end && (f.replacedWith || f.type === '缺失' || f.type === '截断'));
            if (feat) {
                const color = getFeatureColor(feat);
                let html = `<div class="tt-type" style="color:${color}">${escapeHtml(typeof tFeatType === 'function' ? tFeatType(feat.type) : feat.type)}</div>`;
                if (feat.replacedWith) html += `<div class="tt-pos">${escapeHtml(feat.replacedFrom || hit.aa)} → ${escapeHtml(feat.replacedWith)}</div>`;
                html += `<div class="tt-pos">${t('detail.positionPrefix')}${hit.pos + 1}</div>`;
                if (feat.description) html += `<div class="tt-desc">${escapeHtml(typeof tTagDesc === 'function' ? tTagDesc(feat.description) : feat.description)}</div>`;
                tt.innerHTML = html;
            } else {
                tt.innerHTML = `<div class="tt-pos">${escapeHtml(p.accession)}  ${t('detail.positionPrefix')}${hit.pos + 1}</div><div class="tt-desc">${escapeHtml(hit.aa)} — ${escapeHtml(getAAGroupDisplay(hit.aa))}</div>`;
            }
        } else if (hit.feature) {
            const f = hit.feature;
            const color = getFeatureColor(f);
            let html = `<div class="tt-type" style="color:${color}">${escapeHtml(typeof tFeatType === 'function' ? tFeatType(f.type) : f.type)}</div>`;
            html += `<div class="tt-pos">${t('detail.positionPrefix')}${f.start === f.end ? f.start : f.start + '–' + f.end}</div>`;
            if (f.description) html += `<div class="tt-desc">${escapeHtml(typeof tTagDesc === 'function' ? tTagDesc(f.description) : f.description)}</div>`;
            if (f.ligand) html += `<div class="tt-desc">${t('detail.ligandPrefix')}${escapeHtml(f.ligand.name)}</div>`;
            tt.innerHTML = html;
        }
        tt.classList.add('visible');
        this._moveTooltip(cx, cy);
    }
    _moveTooltip(cx, cy) {
        const tt = document.getElementById('tooltip');
        let tx = cx + 16, ty = cy - tt.offsetHeight - 10;
        if (tx + tt.offsetWidth > window.innerWidth - 12) tx = cx - tt.offsetWidth - 16;
        if (ty < 10) ty = cy + 20;
        tt.style.left = tx + 'px'; tt.style.top = ty + 'px';
    }
    _hideTooltip() { document.getElementById('tooltip').classList.remove('visible'); }

    _hitTestSeqArea(mx, my) {
        let trackY = TL.MINIMAP_H + 10 - this.scrollY;
        for (let pi = 0; pi < proteins.length; pi++) {
            const p = proteins[pi];
            const th = this._getTrackHeight(p);
            if (my >= trackY && my <= trackY + th) {
                // 找 X 坐标最近的残基（不要求严格命中矩形框，鼠标在行内即可）
                let closest = null;
                let minDist = Infinity;
                for (const hit of this.hitItems) {
                    if (hit.type === 'residue' && hit.pIdx === pi) {
                        const centerX = hit.x + hit.w / 2;
                        const dist = Math.abs(mx - centerX);
                        if (dist < minDist) {
                            minDist = dist;
                            closest = hit;
                        }
                    }
                }
                if (closest) return { pIdx: pi, pos: closest.pos };
                return null;
            }
            trackY += th;
        }
        return null;
    }

    _getTrackY(pIdx) {
        let y = TL.MINIMAP_H + 10 - this.scrollY;
        for (let i = 0; i < pIdx && i < proteins.length; i++) {
            y += this._getTrackHeight(proteins[i]);
        }
        return y;
    }

    _showCopyBar() {
        const existing = document.getElementById('sel-copy-bar');
        if (existing) existing.remove();

        const p = proteins[seqSelection.pIdx];
        const start = seqSelection.start + 1;
        const end = seqSelection.end + 1;
        const selected = p.sequence.substring(seqSelection.start, seqSelection.end + 1);
        const len = end - start + 1;

        const bar = document.createElement('div');
        bar.id = 'sel-copy-bar';
        bar.innerHTML = `
            <div style="display:flex;align-items:center;gap:12px;flex-wrap:wrap;">
                <span style="color:var(--accent);font-weight:600;font-size:13px;">
                    <i class="fas fa-scissors"></i> ${t('copybar.selected')} ${len} ${t('copybar.residues')}
                </span>
                <span style="color:var(--fg2);font-size:12px;font-family:'JetBrains Mono',monospace;">
                    ${p.accession}  ${start}–${end}
                </span>
                <button class="tb-btn" onclick="copySelectionToClipboard()" style="padding:5px 12px;font-size:13px;">
                    <i class="fas fa-copy"></i> ${t('copybar.copySeq')}
                </button>
                <button class="tb-btn" onclick="clearSelection()" style="padding:5px 12px;font-size:13px;border-color:rgba(239,68,68,0.3);color:var(--danger);">
                    <i class="fas fa-xmark"></i> ${t('copybar.cancel')}
                </button>
                ${`<button class="tb-btn" onclick="alignSelectedRegion()" style="padding:5px 12px;font-size:13px;border-color:var(--accent-border-light);color:var(--accent);">
                    <i class="fas fa-search"></i> ${t('copybar.localSimilarity')}
                </button>`}
                <button class="tb-btn" onclick="addFeatureFromSelection()" style="padding:5px 12px;font-size:13px;border-color:rgba(234,179,8,0.3);color:var(--accent);">
                    <i class="fas fa-tag"></i> ${t('copybar.addFeature')}
                </button>
                <button class="tb-btn" onclick="hideSelectedRegion()" style="padding:5px 12px;font-size:13px;border-color:rgba(148,163,184,0.35);">
                    <i class="fas fa-eye-slash"></i> ${t('copybar.hideRegion')}
                </button>
            </div>
        `;
        Object.assign(bar.style, {            position: 'fixed', bottom: '24px', left: '50%', transform: 'translateX(-50%)',
            padding: '10px 20px', borderRadius: '10px', background: 'var(--glass-card-96)',
            border: '1px solid var(--border2)', backdropFilter: 'blur(12px)',
            zIndex: '9999', boxShadow: '0 4px 24px rgba(0,0,0,0.5)',
            animation: 'fadeIn 0.2s ease',
        });
        document.body.appendChild(bar);
    }

    _updatePosIndicator(mx, my) {
        const ind = document.getElementById('pos-indicator');
        if (proteins.length === 0) { ind.style.display = 'none'; return; }
        ind.style.display = '';
        const resIdx = Math.round((mx - TL.LEFT_MARGIN + this.panX) / this.ppr);
        // 根据 Y 坐标找到鼠标所在的蛋白质轨道
        let p = proteins[0];
        let trackY = TL.MINIMAP_H + 10 - this.scrollY;
        for (let pi = 0; pi < proteins.length; pi++) {
            const pp = proteins[pi];
            const th = this._getTrackHeight(pp);
            if (my >= trackY && my <= trackY + th) { p = pp; break; }
            trackY += th;
        }
        document.getElementById('pos-res').textContent = Math.max(1, Math.min(p.sequence.length, resIdx + 1));
        document.getElementById('pos-total').textContent = p.sequence.length;
    }

    zoomIn() { this.ppr = Math.min(this.maxPPR, this.ppr * 1.3); this._clampScroll(); this._updateZoomUI(); this.dirty = true; }
    zoomOut() { this.ppr = Math.max(this.minPPR, this.ppr / 1.3); this._clampScroll(); this._updateZoomUI(); this.dirty = true; }
    fitToView() {
        if (proteins.length === 0) return;
        let minX = Infinity, maxX = -Infinity;
        for (const p of proteins) {
            const align = alignmentData[p.accession];
            const len = p.sequence.length;
            if (len === 0) continue; // 跳过空序列，避免 NaN
            let start, end;
            if (align && align.displayPos) {
                start = align.displayPos[0] * this.ppr;
                end   = (align.displayPos[len - 1] + 1) * this.ppr;
            } else {
                const off = sequenceAlignment[p.accession] || 0;
                start = off * this.ppr;
                end   = (len + off) * this.ppr;
            }
            if (start < minX) minX = start;
            if (end > maxX) maxX = end;
        }
        const viewW = this.W - TL.LEFT_MARGIN;
        this.ppr = Math.max(this.minPPR, (viewW - 24) / (maxX - minX));
        this.panX = (minX + maxX - viewW) / 2;
        this.scrollY = 0;
        this._clampScroll();
        this._updateZoomUI();
        this.dirty = true;
    }
    setZoomFromSlider(val) {
        const t = val / 100;
        this.ppr = this.minPPR * Math.pow(this.maxPPR / this.minPPR, t);
        this._clampScroll(); this._updateZoomUI(); this.dirty = true;
    }
    _updateZoomUI() {
        const el = document.getElementById('zoom-label');
        if (el) el.textContent = this.ppr.toFixed(1) + 'x';
    }

    _roundRect(ctx, x, y, w, h, r) {
        w = Math.max(0.1, w); h = Math.max(0.1, h);
        r = Math.min(r, w / 2, h / 2);
        ctx.beginPath();
        ctx.moveTo(x + r, y);
        ctx.lineTo(x + w - r, y);
        ctx.arcTo(x + w, y, x + w, y + r, r);
        ctx.lineTo(x + w, y + h - r);
        ctx.arcTo(x + w, y + h, x + w - r, y + h, r);
        ctx.lineTo(x + r, y + h);
        ctx.arcTo(x, y + h, x, y + h - r, r);
        ctx.lineTo(x, y + r);
        ctx.arcTo(x, y, x + r, y, r);
        ctx.closePath();
    }

    start() {
        const loop = () => {
            try {
                if (this.dirty) { this.render(); this.dirty = false; }
            } catch (e) {
                console.warn('render error:', e);
                // 不中断 RAF 循环
                this.dirty = false;
            }
            this.animId = requestAnimationFrame(loop);
        };
        loop();
    }
    markDirty() { this.dirty = true; }
}

// ============================================
// 4. UI 管理
// ============================================
let viewer;



function onFeatureFilter(value) {
    featureFilter = value.trim().toLowerCase();
    const stats = document.getElementById('filter-stats');
    featureMatchList = [];

    if (featureFilter.length === 0) {
        stats.style.display = 'none';
        viewer.markDirty();
        return;
    }

    const filterProtein = document.getElementById('feature-filter-protein').value;

    // 构建匹配列表（按目标蛋白质筛选）
    for (let pi = 0; pi < proteins.length; pi++) {
        const p = proteins[pi];
        if (filterProtein && p.accession !== filterProtein) continue;
        for (let fi = 0; fi < p.features.length; fi++) {
            const f = p.features[fi];
            if (featureMatchesFilter(f)) {
                featureMatchList.push({ pIdx: pi, fIdx: fi, feature: f });
            }
        }
    }

    featureMatchIndex = featureMatchList.length > 0 ? 0 : -1;

    stats.style.display = '';
    if (featureMatchList.length > 0) {
        const currentType = featureMatchList[0].feature.type;
        const sameTypeCount = featureMatchList.filter(m => m.feature.type === currentType).length;
        stats.textContent = `已匹配 ${featureMatchList.length} 个 · 按 ↵ 跳转`;
        stats.style.color = 'var(--accent)';
    } else {
        stats.textContent = `无匹配`;
        stats.style.color = 'var(--danger)';
    }
    viewer.markDirty();
}

function clearFeatureFilter() {
    document.getElementById('feature-filter-input').value = '';
    featureFilter = '';
    featureMatchList = [];
    featureMatchIndex = -1;
    document.getElementById('filter-stats').style.display = 'none';
    viewer.markDirty();
}

function updateFeatureFilterTargets() {
    const select = document.getElementById('feature-filter-protein');
    if (!select) return;
    const currentVal = select.value;
    select.innerHTML = '<option value="">' + t('sidebar.allProteins') + '</option>';
    for (const p of proteins) {
        select.innerHTML += `<option value="${escapeHtml(p.accession)}">${escapeHtml(p.accession)}</option>`;
    }
    select.value = currentVal;
}

function onFeatureFilterKeydown(e) {
    if (e.key === 'Enter' && featureMatchList.length > 0) {
        e.preventDefault();
        // 如果当前索引非法（搜索后应为 0），重置
        if (featureMatchIndex < 0 || featureMatchIndex >= featureMatchList.length) {
            featureMatchIndex = 0;
        }
        jumpToNextMatch();
    }
}

function jumpToNextMatch() {
    if (featureMatchList.length === 0) return;
    // 先获取当前要展示的匹配
    const shownIdx = featureJumpCursor;
    const match = featureMatchList[shownIdx];
    // 前进到下一个（下次按 Enter 时显示）
    featureJumpCursor = (featureJumpCursor + 1) % featureMatchList.length;

    // 更新统计信息显示当前跳转位置
    const stats = document.getElementById('filter-stats');
    const sameType = featureMatchList.filter(m => m.feature.type === match.feature.type).length;
    const sameTypeIdx = featureMatchList.filter(m => m.feature.type === match.feature.type).findIndex(m => m === match) + 1;
    stats.textContent = `当前第 ${shownIdx + 1}/${featureMatchList.length} 个匹配 · ${match.feature.type}(${sameTypeIdx}/${sameType}) · 按 ↵ 继续`;

    // 平移到匹配特征所在位置
    const p = proteins[match.pIdx];
    const f = match.feature;
    const centerX = (f.start + f.end) / 2;
    const targetPanX = (centerX + (sequenceAlignment[p.accession] || 0)) * viewer.ppr - (viewer.W - TL.LEFT_MARGIN) / 2;
    viewer.panX = Math.max(0, targetPanX);
    viewer._clampScroll();

    // 如果特征不在可视区域内，垂直滚动到该蛋白质
    const trackTop = viewer._getTrackY(match.pIdx);
    if (trackTop !== null) {
        const visTop = TL.MINIMAP_H + 10;
        const visBottom = viewer.canvas.height - 40;
        if (trackTop < visTop || trackTop > visBottom) {
            viewer.scrollY = viewer._getTrackY(0) || 0;
        }
    }

    // 设置闪烁高亮
    viewer.featureFlash = { pIdx: match.pIdx, feature: f, timer: 0 };
    viewer.markDirty();
}

function featureMatchesFilter(f) {
    if (!featureFilter) return true;
    const searchTarget = (f.type + ' ' + (f.description || '') + ' ' + (f.ligand?.name || '')).toLowerCase();
    return searchTarget.includes(featureFilter);
}

function updateAddFeatureTargets() {
    const select = document.getElementById('feat-target-protein');
    if (!select) return;
    select.innerHTML = '';
    if (proteins.length === 0) {
        select.innerHTML = '<option>' + t('sidebar.loadFirst') + '</option>';
        return;
    }
    for (const p of proteins) {
        const opt = document.createElement('option');
        opt.value = p.accession;
        opt.textContent = p.accession + (p.isWorkingSeq ? ' (工作)' : '') + ' — ' + (p.name || '');
        select.appendChild(opt);
    }
}

// 特征面板：原蛋白只读提示
function updateFeatWSMsg() {
    const sel = document.getElementById('feat-target-protein');
    const msg = document.getElementById('feat-ws-msg');
    const form = document.getElementById('feat-form-wrap');
    if (!sel || !msg) return;
    const acc = sel.value;
    if (!acc) { msg.style.display = 'none'; if (form) form.style.display = ''; return; }
    const p = proteins.find(x => x.accession === acc);
    if (!p || p.isWorkingSeq) { msg.style.display = 'none'; if (form) form.style.display = ''; return; }
    if (form) form.style.display = 'none';
    msg.style.display = '';
    const ws = proteins.find(x => x.isWorkingSeq && x.parentAccession === acc);
    msg.innerHTML = ws
        ? '🔒 原蛋白只读，请切换到 ' + ws.accession + ' 进行操作。'
        : '🔒 原蛋白只读，请先在克隆面板中创建其工作序列。';
    msg.style.background = 'rgba(234,179,8,0.1)'; msg.style.color = '#eab308';
}


function toggleAddFeatureForm() {
    const form = document.getElementById('add-feature-form');
    form.classList.toggle('show');
    updateAddFeatureTargets();
    document.getElementById('feat-msg').style.display = 'none';
}

// 将工作序列坐标（1-based）转换为父序列坐标，用于把用户选的位置存入父坐标模型
function workingToParent(p, wPos) {
    const ins = (p._mods || []).filter(m => m.type === 'insert').sort((a, b) => a.pos - b.pos);
    let parentPos = wPos;
    let cum = 0;
    for (const m of ins) {
        const wIns = m.pos + cum; // 该标签在工作序列中的插入索引
        if (wIns < wPos) parentPos -= m.val.length;
        cum += m.val.length;
    }
    return Math.max(1, parentPos);
}

function addManualFeature() {
    // 仅标注型 PTM：中文选项 → 英文标准类型（用于着色与分类）
    const PTM_TYPE_MAP = {
        '磷酸化': 'Phosphorylation',
        '乙酰化': 'Acetylation',
        '甲基化': 'Methylation',
        '泛素化': 'Ubiquitination',
        '棕榈酰化': 'Palmitoylation',
        'SUMO化': 'Sumoylation',
    };
    const accession = document.getElementById('feat-target-protein').value;
    const sel = document.getElementById('feat-type');
    let type = sel.value;
    if (type === '自定义') type = document.getElementById('feat-custom-type')?.value.trim() || '';
    if (type === 'ncAA-其他') type = 'ncAA-' + (document.getElementById('feat-custom-type')?.value.trim() || 'Unnamed');
    let start = parseInt(document.getElementById('feat-start').value);
    let end = parseInt(document.getElementById('feat-end').value);
    const desc = document.getElementById('feat-desc').value.trim();
    const replacedWith = document.getElementById('feat-replaced-with')?.value.trim() || '';
    // ncAA 预设: 如果输入框为空则从类型名推断
    let finalReplacedWith = replacedWith;
    if (!finalReplacedWith && type.startsWith('ncAA-') && type !== 'ncAA-其他') {
        finalReplacedWith = type.replace('ncAA-', '');
    }
    // 标签处理
    let insertSeq = '';
    let tagPos = 'N';
    let isNonsenseTag = false;
    const isTagType = type.startsWith('tag-') || type.startsWith('标签-');
    if (isTagType) {
        const tagName = type.replace(/^(tag-|标签-)/, '');
        // 自定义标签或无义标签：从输入框读取序列
        if (tagName === '自定义' || tagName === '无义标签') {
            isNonsenseTag = tagName === '无义标签';
            const customSeq = (document.getElementById('feat-custom-tag-seq')?.value || '').trim().toUpperCase();
            if (!customSeq) {
                document.getElementById('feat-msg').textContent = t('feat.enterCustomSeq');
                document.getElementById('feat-msg').style.color = '#ef4444';
                document.getElementById('feat-msg').style.display = '';
                return;
            }
            if (tagName === '无义标签') {
                // 无义标签：只能包含 ATGC，长度必须为 3 的倍数
                if (!/^[ATGC]+$/i.test(customSeq)) {
                    document.getElementById('feat-msg').textContent = t('feat.nonsenseOnlyATGC');
                    document.getElementById('feat-msg').style.color = '#ef4444';
                    document.getElementById('feat-msg').style.display = '';
                    return;
                }
                if (customSeq.length % 3 !== 0) {
                    document.getElementById('feat-msg').textContent = '无义标签序列长度必须为 3 的倍数（当前 ' + customSeq.length + ' bp）';
                    document.getElementById('feat-msg').style.color = '#ef4444';
                    document.getElementById('feat-msg').style.display = '';
                    return;
                }
            } else {
                // 自定义标签验证 20 种标准氨基酸
                if (!/^[ACDEFGHIKLMNPQRSTVWY]+$/.test(customSeq)) {
                    document.getElementById('feat-msg').textContent = t('feat.invalidAADetail') + '（A/C/D/E/F/G/H/I/K/L/M/N/P/Q/R/S/T/V/W/Y）。';
                    document.getElementById('feat-msg').style.color = '#ef4444';
                    document.getElementById('feat-msg').style.display = '';
                    return;
                }
            }
            insertSeq = customSeq;
            // 自定义标签名：如填写了名称则使用，否则用序列
            const tagNameInput = document.getElementById('feat-custom-tag-name');
            const customName = tagNameInput ? tagNameInput.value.trim() : '';
            type = '标签-' + (customName || customSeq);
        } else {
            const tagData = TAG_LIBRARY[tagName];
            if (tagData) {
                insertSeq = tagData.seq;
                type = '标签-' + tagName;
            } else if (tagName === '琥珀' || tagName === '乳白' || tagName === '赭石') {
                // 终止密码子：序列显示 *，stopCodon 存具体密码子供反向翻译
                const stopCodons = { '琥珀': 'TAG', '乳白': 'TGA', '赭石': 'TAA' };
                insertSeq = '*';
                type = '标签-' + tagName;
            }
        }
        const posSel = document.getElementById('feat-tag-pos');
        if (posSel) tagPos = posSel.value;
        // 指定位置时从新增的输入框读取
        if (tagPos === 'pos') {
            const posInput = document.getElementById('feat-tag-pos-input');
            if (posInput && posInput.value) {
                start = parseInt(posInput.value);
                end = start;
            }
        }
    }
    const msg = document.getElementById('feat-msg');

    // H-A 入口拦：拒绝含脚本/事件处理器等 XSS 载荷的特征文本（用户输入路径）
    if (looksLikeXss(type) || looksLikeXss(desc) || looksLikeXss(replacedWith) || looksLikeXss(insertSeq)) {
        msg.textContent = t('feat.xssRejected');
        msg.style.color = '#ef4444';
        msg.style.display = '';
        return;
    }

    if (!type || isNaN(start) || isNaN(end)) {
        msg.textContent = t('feat.fillAllFields');
        msg.style.color = '#ef4444';
        msg.style.display = '';
        return;
    }
    if (start < 1 || end < 1) {
        msg.textContent = t('toast.featOutOfBounds');
        msg.style.color = '#ef4444';
        msg.style.display = '';
        return;
    }

    const protein = proteins.find(p => p.accession === accession);
    if (!protein) {
        msg.textContent = t('feat.proteinNotFound');
        msg.style.color = '#ef4444';
        msg.style.display = '';
        return;
    }

    // 验证特征坐标在序列范围内
    const seqLen = protein.sequence.length;
    if (start > seqLen || end > seqLen) {
        msg.textContent = t('toast.featOutOfBounds') + '（序列长度: ' + seqLen + '）';
        msg.style.color = '#ef4444';
        msg.style.display = '';
        return;
    }

    // ===== 原蛋白只读 =====
    if (!protein.isWorkingSeq && !protein._pendingTags) {
        const exist = proteins.find(p => p.isWorkingSeq && p.parentAccession === protein.accession);
        if (exist) {
            // 已存在工作序列：直接把目标切过去，不阻断用户
            const sel = document.getElementById('feat-target-protein');
            if (sel) sel.value = exist.accession;
            msg.textContent = 'ℹ️ 原蛋白为只读参考序列，已为你切换到工作序列「' + exist.accession + '」，可直接添加特征。';
            msg.style.color = '#eab308';
            msg.style.display = '';
            return;
        }
        // 不存在工作序列：触发创建工作序列对话框
        promptCreateWorkingSequence(protein);
        const created = proteins.find(p => p.isWorkingSeq && p.parentAccession === protein.accession);
        if (created) {
            const sel = document.getElementById('feat-target-protein');
            if (sel) {
                const opt = document.createElement('option');
                opt.value = created.accession;
                opt.textContent = created.accession + ' (' + (created.name || '') + ')';
                sel.appendChild(opt);
                sel.value = created.accession;
            }
            msg.textContent = '✅ 已创建工作序列「' + created.accession + '」，请再次点击「保存特征」。';
            msg.style.color = 'var(--accent)';
            msg.style.display = '';
        } else {
            msg.textContent = '🔒 原蛋白为只读参考序列。已取消创建工作序列，可在克隆面板中手动创建工作序列。';
            msg.style.color = '#eab308';
            msg.style.display = '';
        }
        return;
    }

    // ===== 在工作序列上修改（统一走「父序列 + 修改列表」重算模型，标签偏移独立计算） =====
    if (protein.isWorkingSeq) {
        // 先保存撤销状态（修改序列前）
        pushUndoState();
        // 兼容旧工作序列：若尚无模型字段则初始化
        if (!protein._mods) {
            const parentSeqLen = (proteins.find(x => x.accession === protein.parentAccession)?.sequence.length) || protein.sequence.length;
            protein._mods = (protein.features || []).filter(f => f.insertSeq).map(f => ({
                type: 'insert',
                pos: f.tagPos === 'N' ? 0 : f.tagPos === 'C' ? parentSeqLen : (f.start - 1),
                val: f.insertSeq, featureId: f.featureId, tagType: f.type, tagDesc: f.description,
                tagPos: f.tagPos, stopCodon: f.stopCodon, isNonsense: f.isNonsense,
            }));
            protein._baseFeatures = (protein.features || []).filter(f => !f.insertSeq).map(f => ({ ...f }));
        }
        const mods = protein._mods;
        const base = protein._baseFeatures;
        const parentSeqLen = (proteins.find(x => x.accession === protein.parentAccession)?.sequence.length) || protein.sequence.length;
        const fid = () => (type.startsWith('标签-') ? 'tag-' : 'manual-') + Date.now();

        if (insertSeq) {
            // 标签插入：计算父坐标插入点
            let parentPos;
            if (tagPos === 'N') parentPos = 0;
            else if (tagPos === 'C') parentPos = parentSeqLen;
            else parentPos = workingToParent(protein, start) - 1; // start 为工作坐标，转父坐标后插在其前
            const tagName = type.replace('标签-', '').replace(/^tag-/, '');
            const stopCodons = { '琥珀': 'TAG', '乳白': 'TGA', '赭石': 'TAA' };
            mods.push({
                type: 'insert', pos: parentPos, val: insertSeq, featureId: fid(),
                tagType: type, tagDesc: desc || (typeof tTagDesc === 'function' ? tTagDesc(tagName) : tagName), tagPos,
                stopCodon: stopCodons[tagName] || null, isNonsense: isNonsenseTag,
            });
        } else if (type === '替换') {
            const pPos = workingToParent(protein, start) - 1;
            const origAA = protein.sequence[start - 1];
            const newAA = finalReplacedWith.charAt(0);
            if (origAA === newAA) {
                msg.textContent = t('feat.sameAsOriginal').replace('{from}', origAA).replace('{to}', newAA);
                msg.style.color = '#eab308'; msg.style.display = '';
                return;
            }
            if (pPos < 0 || pPos >= parentSeqLen) {
                msg.textContent = t('toast.featOutOfBounds');
                msg.style.color = '#ef4444'; msg.style.display = '';
                return;
            }
            const fId = fid();
            mods.push({ type: 'replace', pos: pPos, val: newAA, featureId: fId });
            base.push({ type: '替换', start: workingToParent(protein, start), end: workingToParent(protein, start), description: desc || (origAA + start + newAA), featureId: fId, category: 'point', manual: true, replacedWith: newAA, replacedFrom: origAA });
        } else if (type.startsWith('ncAA-')) {
            const fId = fid();
            base.push({ type, start: workingToParent(protein, start), end: workingToParent(protein, start), description: desc, featureId: fId, category: 'point', manual: true, replacedWith: finalReplacedWith || type.replace('ncAA-', '') });
        } else if (type === '缺失') {
            const fId = fid();
            mods.push({ type: 'delete', pos: workingToParent(protein, start) - 1, end: workingToParent(protein, end) - 1, featureId: fId });
            base.push({ type: '缺失', start: workingToParent(protein, start), end: workingToParent(protein, end), description: 'del ' + start + '-' + end, featureId: fId, category: 'region', manual: true, _deletedSeq: protein.sequence.slice(start - 1, end) });
        } else if (type === '截断') {
            const fId = fid();
            mods.push({ type: 'truncate', pos: workingToParent(protein, start) - 1, featureId: fId });
            base.push({ type: '截断', start: workingToParent(protein, start), end: protein.sequence.length, description: desc || '截断于 ' + start, featureId: fId, category: 'region', manual: true, _deletedSeq: protein.sequence.slice(start - 1) });
        } else if (type === '二硫键') {
            const cA = protein.sequence[start - 1];
            const cB = protein.sequence[end - 1];
            if (cA !== 'C' || cB !== 'C') {
                msg.textContent = '❌ 二硫键两端必须是半胱氨酸 (C)，当前为 ' + (cA || '?') + ' / ' + (cB || '?') + '。';
                msg.style.color = '#ef4444'; msg.style.display = '';
                return;
            }
            const fId = fid();
            base.push({ type: 'Disulfide bond', start: workingToParent(protein, start), end: workingToParent(protein, end), description: desc || ('二硫键 ' + start + '–' + end), featureId: fId, category: 'bridge', manual: true });
        } else if (PTM_TYPE_MAP[type]) {
            const fId = fid();
            base.push({ type: PTM_TYPE_MAP[type], start: workingToParent(protein, start), end: workingToParent(protein, start), description: desc, featureId: fId, category: 'point', manual: true });
        } else {
            // 兜底：未显式处理的非标签型特征 → 按点/区域创建，避免"提示成功但画布无内容"
            const fId = fid();
            base.push({ type, start: workingToParent(protein, start), end: workingToParent(protein, (start === end ? start : end)), description: desc, featureId: fId, category: (start === end ? 'point' : 'region'), manual: true });
        }

        // 整体重算序列与特征（标签偏移由重算统一处理，删除即自动回退）
        recomputeWorkingFeatures(protein);

        msg.textContent = t('feat.addedToWS') + ' "' + tFeatType(type) + '" → ' + protein.accession + ' (' + protein.sequence.length + 'aa)';
        msg.style.color = 'var(--accent)'; msg.style.display = '';
        document.getElementById('btn-save-features').style.display = '';
        if (viewer) { viewer._heatCache = null; viewer.dirty = true; requestAnimationFrame(() => { if (!viewer) return; viewer._dragCandidate = false; viewer.dragging = false; viewer._pendingClick = null; viewer.canvas.parentElement.classList.remove('grabbing'); viewer.render(); }); }
        document.getElementById('feat-type').value = '';
        document.getElementById('feat-start').value = '';
        document.getElementById('feat-end').value = '';
        document.getElementById('feat-desc').value = '';
        return;
    }

    // 原蛋白只读 -> 不应该到达这里
}

// ====== 框选后快速添加特征 ======

function openFeaturePanel(type) {
    const body = document.getElementById('feature-panel');
    // 切换到特征 tab
    switchSidebarTab('features');
    body.innerHTML = '';

    if (type === 'filter') {
        let html = '<div style="padding:4px 0;font-size:13px;">';
        html += '<div style="margin-bottom:10px;"><input type="text" id="feature-filter-input" placeholder="' + t('feat.filterPlaceholder') + '" style="width:100%;padding:8px 10px;background:var(--bg2);border:1px solid var(--border2);border-radius:6px;color:var(--fg);font-size:13px;box-sizing:border-box;"></div>';
        html += '<div style="margin-bottom:10px;"><select id="feature-filter-protein" style="width:100%;padding:6px 8px;background:var(--bg2);border:1px solid var(--border2);border-radius:6px;color:var(--fg);font-size:12px;">';
        html += '<option value="">' + t('feat.allProteins') + '</option>';
        for (const p of proteins) {
            html += `<option value="${escapeHtml(p.accession)}">${escapeHtml(p.accession)}</option>`;
        }
        html += '</select></div>';
        html += '<div id="filter-stats" style="font-size:12px;color:var(--muted);display:none"></div>';
        html += '<div style="margin-top:8px;"><button onclick="clearFeatureFilter()" style="width:100%;padding:8px;background:rgba(239,68,68,0.1);border:1px solid rgba(239,68,68,0.2);border-radius:6px;color:var(--danger);font-size:12px;cursor:pointer;"><i class="fas fa-xmark"></i> ' + t('feat.clearFilter') + '</button></div>';
        html += '<div style="margin-top:6px;"><button onclick="onFeatureFilter(document.getElementById(\'feature-filter-input\').value);jumpToNextMatch()" style="width:100%;padding:8px;background:var(--accent-bg-light);border:1px solid var(--accent-border-light);border-radius:6px;color:var(--accent);font-size:12px;cursor:pointer;"><i class="fas fa-check"></i> ' + t('feat.confirm') + '</button></div>';
        html += '</div>';
        body.innerHTML = html;
        // 绑定事件
        const inp = body.querySelector('#feature-filter-input');
        const sel = body.querySelector('#feature-filter-protein');
        if (inp) { inp.oninput = () => onFeatureFilter(inp.value); inp.onkeydown = (e) => onFeatureFilterKeydown(e); }
        if (sel) { sel.onchange = () => onFeatureFilter(inp ? inp.value : ''); }
    } else if (type === 'stats') {
        let html = '<div style="padding:4px 0;font-size:13px;">';
        html += '<select id="feature-stats-protein" onchange="refreshFeatureStats()" style="width:100%;padding:6px 8px;margin-bottom:10px;background:var(--bg2);border:1px solid var(--border2);border-radius:6px;color:var(--fg);font-size:12px;">';
        html += '<option value="">' + t('feat.selectProtein') + '</option>';
        for (const p of proteins) {
            html += `<option value="${escapeHtml(p.accession)}">${escapeHtml(p.accession)}</option>`;
        }
        html += '</select>';
        html += '<button onclick="toggleFeatureStats()" style="width:100%;padding:8px;margin-bottom:10px;background:var(--bg2);border:1px solid var(--border2);border-radius:6px;color:var(--fg2);font-size:12px;cursor:pointer;"><i class="fas fa-calculator"></i> ' + t('feat.viewStats') + '</button>';
        html += '<div id="feature-stats-body" style="max-height:400px;overflow-y:auto;font-size:12px;color:var(--fg2);line-height:1.8;"></div>';
        html += '</div>';
        body.innerHTML = html;
    } else if (type === 'add') {
        let html = '<div style="padding:4px 0;font-size:13px;">';
        html += '<div style="font-weight:700;color:var(--fg);margin-bottom:10px;font-size:14px;">' + t('feat.addManualTitle') + '</div>';
        html += '<label for="feat-target-protein" style="display:block;margin-bottom:4px;color:var(--fg2);font-size:12px;">' + t('feat.targetProtein') + '</label>';
        html += '<select id="feat-target-protein" style="width:100%;padding:6px 8px;margin-bottom:10px;background:var(--bg2);border:1px solid var(--border2);border-radius:6px;color:var(--fg);font-size:12px;"></select>';
        html += '<label for="feat-type" style="display:block;margin-bottom:4px;color:var(--fg2);font-size:12px;">' + t('feat.featType') + '</label>';
        html += '<select id="feat-type" style="width:100%;padding:6px 8px;margin-bottom:10px;background:var(--bg2);border:1px solid var(--border2);border-radius:6px;color:var(--fg);font-size:12px;">';
        html += '<option value="">' + t('feat.selectType') + '</option>';
        html += '<optgroup label="🧬 ' + t('feat.replaceNatural') + '" data-range="single">';
        html += '<option value="替换">' + t('featType.replacement') + '</option>';
        html += '</optgroup><optgroup label="🧬 ' + t('feat.replaceUnnatural') + '" data-range="single">';
        html += '<option value="ncAA-Bpa">Bpa (' + t('feat.ncAA_photoXL') + ')</option>';
        html += '<option value="ncAA-AzF">AzF (' + t('feat.ncAA_click') + ')</option>';
        html += '<option value="ncAA-AHA">AHA (' + t('feat.ncAA_metAnalog') + ')</option>';
        html += '<option value="ncAA-pAF">pAF (' + t('feat.ncAA_ketone') + ')</option>';
        html += '<option value="ncAA-oNB">oNB (' + t('feat.ncAA_photoCage') + ')</option>';
        html += '<option value="ncAA-other">' + t('feat.ncAA_other') + '</option>';
        html += '</optgroup><optgroup label="🔬 ' + t('feat.ptm') + '" data-range="single">';
        html += '<option value="磷酸化">' + t('feat.phospho') + ' (Phosphorylation)</option>';
        html += '<option value="乙酰化">' + t('feat.acetyl') + ' (Acetylation)</option>';
        html += '<option value="甲基化">' + t('feat.methyl') + ' (Methylation)</option>';
        html += '<option value="泛素化">Ubiquitination</option>';
        html += '<option value="棕榈酰化">Palmitoylation</option>';
        html += '<option value="SUMO化">SUMOylation</option>';
        html += '</optgroup><optgroup label="🔗 ' + t('feat.disulfide') + '" data-range="cys2">';
        html += '<option value="二硫键">' + t('feat.disulfide') + ' (Disulfide)</option>';
        html += '</optgroup><optgroup label="✂️ ' + t('feat.delTrunc') + '" data-range="any">';
        html += '<option value="缺失">' + t('feat.deletion') + ' (Deletion)</option>';
        html += '<option value="截断" data-range="single">' + t('feat.truncation') + ' (Truncation)</option>';
        html += '</optgroup><optgroup label="🏷️ ' + t('feat.insertTag') + '" data-range="single">';
        for (const [tagName, tagData] of Object.entries(TAG_LIBRARY)) {
            const label = tagName + ' (' + tagData.seq.length + 'aa) — ' + tTagDesc(tagName);
            html += '<option value="tag-' + tagName + '">' + label + '</option>';
        }
        html += '<option value="tag-自定义">✏️ ' + t('feat.customTag') + '</option>';
        // 无义标签暂注释，待完善（涉及反向翻译、位置编号等）
        // html += '<option value="tag-无义标签">🧬 ' + t('feat.nonsenseTag') + '</option>';
        html += '</optgroup><optgroup label="⏹️ ' + t('feat.stopCodon') + '" data-range="single">';
        html += '<option value="tag-琥珀">🔴 ' + t('tag.琥珀') + '</option><option value="tag-乳白">🔵 ' + t('tag.乳白') + '</option><option value="tag-赭石">🟢 ' + t('tag.赭石') + '</option>';
        html += '</optgroup><optgroup label="🎯 ' + t('feat.other') + '" data-range="any">';
        html += '<option value="交联位点">' + t('feat.crosslink') + ' (Crosslink)</option>';
        html += '<option value="报告基团">' + t('feat.reporter') + ' (Reporter)</option>';
        html += '<option value="自定义">✏️ ' + t('feat.custom') + '</option>';
        html += '</optgroup></select>';
        html += '<div id="feat-custom-type-wrap" style="display:none;margin-bottom:8px;"><input type="text" id="feat-custom-type" placeholder="' + t('feat.customPlaceholder') + '" style="width:100%;padding:8px;background:var(--bg2);border:1px solid var(--accent);border-radius:6px;color:var(--fg);font-size:13px;box-sizing:border-box;"></div>';
        html += '<div id="feat-replace-wrap" style="display:none;margin-bottom:8px;"><label for="feat-replaced-with" style="display:block;margin-bottom:4px;color:var(--fg2);font-size:12px;">' + t('feat.replaceWith') + '</label><input type="text" id="feat-replaced-with" placeholder="' + t('feat.replacePlaceholder') + '" style="width:100%;padding:8px;background:var(--bg2);border:1px solid var(--accent);border-radius:6px;color:var(--fg);font-size:13px;box-sizing:border-box;"></div>';
        html += '<div id="feat-tag-pos-wrap" style="display:none;margin-bottom:8px;"><label for="feat-tag-pos" style="display:block;margin-bottom:4px;color:var(--fg2);font-size:12px;">' + t('feat.insertPos') + '</label><select id="feat-tag-pos" style="width:100%;padding:6px 8px;background:var(--bg2);border:1px solid var(--accent);border-radius:6px;color:var(--fg);font-size:12px;"><option value="N">' + t('feat.nTerm') + '</option><option value="C">' + t('feat.cTerm') + '</option><option value="pos">' + t('feat.specifiedPos') + '</option></select><input type="number" id="feat-tag-pos-input" min="1" style="display:none;margin-top:6px;width:100%;padding:6px 8px;background:var(--bg2);border:1px solid var(--border2);border-radius:6px;color:var(--fg);font-size:12px;box-sizing:border-box;" placeholder="' + t('feat.numStart') + '"></div>';
        html += '<div id="feat-custom-tag-wrap" style="display:none;margin-bottom:8px;">'
            + '<label for="feat-custom-tag-seq" style="display:block;margin-bottom:4px;color:var(--fg2);font-size:12px;">' + t('feat.customTagSeq')
            + ' <span id="feat-tag-aa-count" style="font-size:11px;color:var(--muted);">0 aa</span></label>'
            + '<input type="text" id="feat-custom-tag-seq" placeholder="' + t('feat.customTagPlaceholder')
            + '" maxlength="200" style="width:100%;padding:8px;background:var(--bg2);border:1px solid var(--accent);border-radius:6px;color:var(--fg);font-size:13px;box-sizing:border-box;font-family:monospace;">'
            + '<div style="margin-top:4px;"><label for="feat-custom-tag-name" style="display:block;margin-bottom:2px;color:var(--fg2);font-size:11px;">' + t('feat.customTagName')
            + '</label><input type="text" id="feat-custom-tag-name" placeholder="' + t('feat.customTagNamePlaceholder')
            + '" style="width:100%;padding:6px 8px;background:var(--bg2);border:1px solid var(--border2);border-radius:4px;color:var(--fg);font-size:12px;box-sizing:border-box;"></div>'
            + '<div id="feat-tag-preview" style="margin-top:4px;font-size:11px;color:var(--muted);min-height:16px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;"></div>'
            + '</div>';
        html += '<div id="feat-range-wrap">';
        html += '<div style="display:flex;gap:8px;margin-bottom:10px;">';
        html += '<div style="flex:1;"><label for="feat-start" style="display:block;margin-bottom:4px;color:var(--fg2);font-size:12px;">' + t('feat.start') + '</label><input type="number" id="feat-start" min="1" placeholder="' + t('feat.numStart') + '" style="width:100%;padding:8px;background:var(--bg2);border:1px solid var(--border2);border-radius:6px;color:var(--fg);font-size:13px;box-sizing:border-box;"></div>';
        html += '<div style="flex:1;"><label for="feat-end" style="display:block;margin-bottom:4px;color:var(--fg2);font-size:12px;">' + t('feat.end') + '</label><input type="number" id="feat-end" min="1" placeholder="' + t('feat.numEnd') + '" style="width:100%;padding:8px;background:var(--bg2);border:1px solid var(--border2);border-radius:6px;color:var(--fg);font-size:13px;box-sizing:border-box;"></div>';
        html += '</div>';
        html += '</div>';
        html += '<label for="feat-desc" style="display:block;margin-bottom:4px;color:var(--fg2);font-size:12px;">' + t('feat.description') + '</label>';
        html += '<textarea id="feat-desc" placeholder="' + t('feat.descPlaceholder') + '" style="width:100%;padding:8px;margin-bottom:10px;background:var(--bg2);border:1px solid var(--border2);border-radius:6px;color:var(--fg);font-size:13px;min-height:50px;resize:vertical;box-sizing:border-box;font-family:inherit;"></textarea>';
        html += '<button onclick="addManualFeature()" style="width:100%;padding:10px;background:var(--accent-bg-light);border:1px solid var(--accent-border-light);border-radius:6px;color:var(--accent);font-size:13px;font-weight:600;cursor:pointer;"><i class="fas fa-check"></i> ' + t('feat.confirmAdd') + '</button>';
        html += '<p id="feat-msg" style="font-size:12px;color:var(--accent);margin-top:8px;display:none"></p>';
        html += '<button id="btn-save-features" onclick="saveManualFeatures()" style="width:100%;margin-top:8px;padding:8px;background:var(--bg2);border:1px solid var(--border2);border-radius:6px;color:var(--fg2);font-size:12px;cursor:pointer;display:none;"><i class="fas fa-floppy-disk"></i> ' + t('feat.saveFeat') + '</button>';
        html += '</div>';
        body.innerHTML = html;
        // 类型选择切换自定义输入
        const typeSel = body.querySelector('#feat-type');
        const customWrap = body.querySelector('#feat-custom-type-wrap');
        const customInput = body.querySelector('#feat-custom-type');
        if (typeSel && customWrap) {
            typeSel.addEventListener('change', () => {
                const needsInput = typeSel.value === '自定义' || typeSel.value === 'ncAA-其他';
                customWrap.style.display = needsInput ? '' : 'none';
                if (customInput) customInput.placeholder = typeSel.value === 'ncAA-其他' ? t('feat.ncAAPlaceholder') : t('feat.customPlaceholder');
                // 替换为输入框：替换时手动输入；ncAA预设不显示（已自动填好）
                const repWrap = body.querySelector('#feat-replace-wrap');
                const repInput = body.querySelector('#feat-replaced-with');
                const isReplace = typeSel.value === '替换' || typeSel.value.startsWith('ncAA-');
                // ncAA预设：自动填缩写，不显示输入框
                if (typeSel.value.startsWith('ncAA-') && typeSel.value !== 'ncAA-其他') {
                    if (repInput) repInput.value = typeSel.value.replace('ncAA-', '');
                    repWrap.style.display = 'none';
                } else if (typeSel.value === '替换') {
                    if (repInput) { repInput.value = ''; repInput.placeholder = t('feat.replaceSimple'); }
                    repWrap.style.display = '';
                } else {
                    repWrap.style.display = 'none';
                }
                // 标签位置选择器
                const tagPosWrap = body.querySelector('#feat-tag-pos-wrap');
                if (tagPosWrap) tagPosWrap.style.display = (typeSel.value.startsWith('tag-') || typeSel.value.startsWith('标签-')) ? '' : 'none';
                // 自定义标签序列输入
                const customTagWrap = body.querySelector('#feat-custom-tag-wrap');
                if (customTagWrap) {
                    // 无义标签也显示自定义输入框（支持 ATGC 输入）
                    customTagWrap.style.display = (typeSel.value === 'tag-自定义' || typeSel.value === 'tag-无义标签') ? '' : 'none';
                    if (typeSel.value === 'tag-无义标签') {
                        const seqInput = body.querySelector('#feat-custom-tag-seq');
                        if (seqInput) { seqInput.placeholder = '输入 ATGC 序列...'; seqInput.maxLength = 200; }
                        const countEl = body.querySelector('#feat-tag-aa-count');
                        if (countEl) countEl.textContent = '0 bp';
                    }
                }
                // 标签类型隐藏起始/结束输入框（由 N/C/pos 决定位置）
                const rangeWrap = body.querySelector('#feat-range-wrap');
                if (rangeWrap) rangeWrap.style.display = (typeSel.value.startsWith('tag-') || typeSel.value.startsWith('标签-')) ? 'none' : '';
            });
            // 标签位置选择 → 显示/隐藏指定位置输入
            const tagPosSel = body.querySelector('#feat-tag-pos');
            const tagPosInput = body.querySelector('#feat-tag-pos-input');
            if (tagPosSel && tagPosInput) {
                tagPosSel.addEventListener('change', () => {
                    tagPosInput.style.display = tagPosSel.value === 'pos' ? '' : 'none';
                    // 选中"指定位置"时，如果有框选区域，自动填入
                    if (tagPosSel.value === 'pos' && seqSelection.pIdx >= 0 && seqSelection.start >= 0) {
                        const selStart = Math.min(seqSelection.start, seqSelection.end) + 1;
                        tagPosInput.value = selStart;
                    }
                });
            }
            // 根据起始/结束位置过滤类型
            const startInput = body.querySelector('#feat-start');
            const endInput = body.querySelector('#feat-end');
            function filterTypes() {
                const start = parseInt(startInput?.value), end = parseInt(endInput?.value);
                const isSingle = !isNaN(start) && !isNaN(end) && start === end;
                const isMulti = !isNaN(start) && !isNaN(end) && end > start;
                const protAcc = document.getElementById('feat-target-protein')?.value || '';
                const prot = proteins.find(p => p.accession === protAcc);
                const bothCys = isMulti && prot ? prot.sequence[start-1] === 'C' && prot.sequence[end-1] === 'C' : false;
                const opts = typeSel.querySelectorAll('option');
                for (const opt of opts) {
                    if (!opt.value) continue;
                    // option 自身 data-range 优先于 optgroup
                    const optRange = opt.getAttribute('data-range');
                    const grp = opt.closest('optgroup');
                    const range = optRange || grp?.getAttribute('data-range') || 'any';
                    if (range === 'single') opt.style.display = isSingle ? '' : 'none';
                    else if (range === 'multi') opt.style.display = isMulti ? '' : 'none';
                    else if (range === 'cys2') opt.style.display = bothCys ? '' : 'none';
                    else opt.style.display = '';
                }
                // 自动清空已隐藏的选中值
                if (typeSel.value && typeSel.selectedOptions.length > 0 && typeSel.selectedOptions[0].style.display === 'none') {
                    typeSel.value = '';
                    if (customWrap) customWrap.style.display = 'none';
                }
            }
            if (startInput && endInput) {
                startInput.addEventListener('input', filterTypes);
                endInput.addEventListener('input', filterTypes);
                // 蛋白切换也要重新过滤（二硫键依赖序列）
                const protSel = body.querySelector('#feat-target-protein');
                if (protSel) protSel.addEventListener('change', filterTypes);
            }
        }
        // 自定义标签实时预览
        const customTagInput = body.querySelector('#feat-custom-tag-seq');
        const tagPreview = body.querySelector('#feat-tag-preview');
        const tagAACount = body.querySelector('#feat-tag-aa-count');
        if (customTagInput && tagPreview) {
            customTagInput.addEventListener('input', () => {
                // 自动转大写并过滤非 20AA 字符
                let raw = customTagInput.value.toUpperCase();
                const valid = raw.replace(/[^ACDEFGHIKLMNPQRSTVWY]/g, '');
                if (raw !== valid) {
                    customTagInput.value = valid;
                    customTagInput.style.borderColor = '#ef4444';
                    setTimeout(() => customTagInput.style.borderColor = '', 1000);
                } else {
                    customTagInput.value = valid;
                    customTagInput.style.borderColor = '';
                }
                const len = valid.length;
                if (tagAACount) tagAACount.textContent = len + ' aa';
                if (len > 0) {
                    const validAA = /^[ACDEFGHIKLMNPQRSTVWY]+$/.test(valid);
                    tagPreview.innerHTML = '→ ' + t('feat.insertTag') + ': <strong>标签-' + valid
                        + '</strong> (' + len + 'aa)' + (validAA ? '' : ' <span style="color:#ef4444">⚠️ ' + t('feat.invalidAA') + '</span>');
                    customTagInput.style.borderColor = validAA ? 'var(--accent)' : '#ef4444';
                } else {
                    tagPreview.textContent = '';
                    customTagInput.style.borderColor = '';
                }
            });
        }
        // 填充蛋白选择
        const sel = body.querySelector('#feat-target-protein');
        if (sel) {
            for (const p of proteins) {
                const opt = document.createElement('option');
                opt.value = p.accession; opt.textContent = `${p.accession} (${p.name || ''})`;
                sel.appendChild(opt);
            }
        }
    }
}

function toggleDD(event, btn) {
    event.stopPropagation();
    // 关闭其他所有下拉菜单
    document.querySelectorAll('.tb-dropdown-content.open').forEach(el => {
        if (el !== btn.nextElementSibling) el.classList.remove('open');
    });
    const content = btn.nextElementSibling;
    if (!content) return;
    // 用固定定位避免被菜单栏 overflow 裁剪
    const rect = btn.getBoundingClientRect();
    content.style.position = 'fixed';
    content.style.top = (rect.bottom + 4) + 'px';
    content.style.left = rect.left + 'px';
    content.style.width = '';
    content.classList.toggle('open');
}
// 点击页面其他地方关闭所有下拉
document.addEventListener('click', () => {
    document.querySelectorAll('.tb-dropdown-content.open').forEach(el => el.classList.remove('open'));
});

// ====== 删除手动特征 ======
function deleteManualFeature(accession, featureId) {
    const p = proteins.find(p => p.accession === accession);
    if (!p) return;
    pushUndoState();
    if (p.isWorkingSeq && p._mods) {
        // 工作序列：从修改列表移除（标签偏移由重算自动回退 / 跨标签特征自动合并）
        const mi = p._mods.findIndex(m => m.featureId === featureId);
        if (mi >= 0) p._mods.splice(mi, 1);
        if (p._baseFeatures) {
            const bi = p._baseFeatures.findIndex(f => f.featureId === featureId);
            if (bi >= 0) p._baseFeatures.splice(bi, 1);
        }
        recomputeWorkingFeatures(p);
    } else {
        // 父蛋白或旧模型：按原逻辑移除
        const idx = p.features.findIndex(f => f.featureId === featureId && f.manual);
        if (idx >= 0) {
            const feat = p.features[idx];
            if (p.isWorkingSeq) {
                if (feat.replacedFrom && feat.replacedWith) {
                    const pos = feat.start - 1;
                    if (pos >= 0 && pos < p.sequence.length) {
                        p.sequence = p.sequence.slice(0, pos) + feat.replacedFrom + p.sequence.slice(pos + 1);
                    }
                } else if (feat._deletedSeq) {
                    const pos = feat.start - 1;
                    if (pos >= 0 && pos <= p.sequence.length) {
                        p.sequence = p.sequence.slice(0, pos) + feat._deletedSeq + p.sequence.slice(pos);
                    }
                } else if (feat.insertSeq) {
                    const s = feat.start - 1, e = feat.end;
                    if (s >= 0 && e <= p.sequence.length) {
                        p.sequence = p.sequence.slice(0, s) + p.sequence.slice(e);
                    }
                }
            }
            p.features.splice(idx, 1);
        }
    }
    closeDetailPanel();
    if (viewer) { viewer._heatCache = null; viewer.markDirty(); }
    showToast(t('toast.featDeleted'), 'success');
}

function saveManualFeatures() {
    // 收集所有手动添加的特征，按蛋白质分组
    const data = { manualFeatures: [] };
    for (const p of proteins) {
        for (const f of p.features) {
            if (f.manual) {
                data.manualFeatures.push({
                    accession: p.accession,
                    type: f.type,
                    start: f.start,
                    end: f.end,
                    description: f.description || '',
                    category: f.category,
                });
            }
        }
    }
    if (data.manualFeatures.length === 0) {
        showToast(t('toast.featNoSave'), 'warn');
        return;
    }

    // 转为 JSON 并下载
    data.format = 'ProteinViz_manual_features';
    data.version = 1;

    // 生成文件名：取第一个有手动特征的蛋白的 accession_name
    let prefix = 'protein';
    for (const p of proteins) {
        if (p.features.some(f => f.manual)) {
            prefix = p.accession + '_' + (p.name || p.accession).replace(/[^a-zA-Z0-9_]/g, '_');
            break;
        }
    }
    const json = JSON.stringify(data, null, 2);
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = prefix + '_manual_features.json';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    showToast(data.manualFeatures.length + ' ' + t('toast.featSaved') + ' ' + prefix + '_manual_features.json', 'success');
}

// ============================================
// 4b. 重新加载手动特征
// ============================================
function loadManualFeatures(content) {
    try {
        const data = JSON.parse(content);
        if (!data.manualFeatures || !Array.isArray(data.manualFeatures)) return false;
        let skipped = 0;
        for (const mf of data.manualFeatures) {
            if (featureHasXss(mf)) { skipped++; continue; }   // H-A 入口拦：手动特征文件也过滤可疑载荷
            const p = proteins.find(p => p.accession === mf.accession);
            if (!p) continue;
            // 验证特征坐标在序列范围内，超出则跳过
            if (mf.start < 1 || mf.end < 1 || mf.start > p.sequence.length || mf.end > p.sequence.length) {
                skipped++;
                continue;
            }
            const feature = {
                type: mf.type,
                start: mf.start,
                end: mf.end,
                description: mf.description || '',
                featureId: 'manual-' + Date.now() + '-' + Math.random().toString(36).slice(2, 5),
                evidences: [], ligand: null, featureCrossReferences: [],
                category: mf.category || categorizeFeature(mf),
                manual: true,
            };
            const dup = p.features.find(ef => ef.manual &&
                ef.type === feature.type && ef.start === feature.start && ef.end === feature.end);
            if (!dup) p.features.push(feature);
        }
        if (skipped > 0) showToast(t('toast.featOutOfBounds') + ' (' + skipped + ')', 'warn');
        return true;
    } catch (e) {
        console.warn('手动特征文件解析失败:', e);
        return false;
    }
}

function showDetailPanel(feature, pIdx) {
    const panel = document.getElementById('feature-panel');
    const body = panel;
    // 切换到特征 tab
    switchSidebarTab('features');
    const color = getFeatureColor(feature);
    const p = proteins[pIdx];

    let html = '';
    html += `<div class="detail-row"><div class="detail-label">${t('detail.type')}</div><div class="detail-value"><span class="detail-badge" style="background:${color}22;color:${color};border:1px solid ${color}44">${escapeHtml(typeof tFeatType === 'function' ? tFeatType(feature.type) : feature.type)}</span></div></div>`;
    html += `<div class="detail-row"><div class="detail-label">${t('detail.position')}</div><div class="detail-value mono">${feature.start === feature.end ? feature.start : feature.start + ' – ' + feature.end}</div></div>`;
    if (feature.start === feature.end && p.sequence[feature.start - 1]) {
        html += `<div class="detail-row"><div class="detail-label">${t('detail.residue')}</div><div class="detail-value mono">${p.sequence[feature.start - 1]} (${getAAGroupDisplay(p.sequence[feature.start - 1])})</div></div>`;
    }
    if (feature.replacedWith) {
        const from = feature.replacedFrom || p.originalSequence?.[feature.start - 1] || '';
        const to = feature.replacedWith;
        html += `<div class="detail-row"><div class="detail-label">${t('detail.replacement')}</div><div class="detail-value mono" style="color:#eab308">${escapeHtml(from || '?')} → ${escapeHtml(feature.type.startsWith('ncAA-') ? to + t('detail.ncAA') : to)}</div></div>`;
    }
    if (feature.type === '截断') {
        html += `<div class="detail-row"><div class="detail-label">${t('detail.range')}</div><div class="detail-value" style="color:var(--danger)">${t('detail.fromPos')} ${feature.start} ${t('detail.truncToEnd')}</div></div>`;
    }
    if (feature.description) {
        html += `<div class="detail-row"><div class="detail-label">${t('detail.description')}</div><div class="detail-value">${escapeHtml(typeof tTagDesc === 'function' ? tTagDesc(feature.description) : feature.description)}</div></div>`;
    }
    if (feature.ligand) {
        html += `<div class="detail-row"><div class="detail-label">${t('detail.ligand')}</div><div class="detail-value">${escapeHtml(feature.ligand.name)} (${escapeHtml(feature.ligand.id)})</div></div>`;
    }
    if (feature.featureId) {
        html += `<div class="detail-row"><div class="detail-label">Feature ID</div><div class="detail-value mono">${escapeHtml(feature.featureId)}</div></div>`;
    }
    if (feature.evidences && feature.evidences.length > 0) {
        html += `<div class="detail-row"><div class="detail-label">${t('detail.evidence')}</div><div class="detail-value">`;
        for (const ev of feature.evidences) {
            html += `<span class="detail-badge" style="background:rgba(100,116,139,0.12);color:#8890a6;border:1px solid rgba(100,116,139,0.25);margin:2px 4px 2px 0">${escapeHtml(ev.evidenceCode)}`;
            if (ev.source && ev.id) html += ` <a href="https://pubmed.ncbi.nlm.nih.gov/${escapeHtml(ev.id)}/" target="_blank" style="color:var(--accent);text-decoration:none">${escapeHtml(ev.source)}:${escapeHtml(ev.id)}</a>`;
            html += `</span> `;
        }
        html += `</div></div>`;
    }
    if (feature.featureCrossReferences && feature.featureCrossReferences.length > 0) {
        html += `<div class="detail-row"><div class="detail-label">${t('detail.crossRef')}</div><div class="detail-value mono">`;
        for (const ref of feature.featureCrossReferences) html += `${escapeHtml(ref.database)}:${escapeHtml(ref.id)} `;
        html += `</div></div>`;
    }

    // 手动特征可删除
    if (feature.manual) {
        html += `<button onclick="deleteManualFeature(${escapeHtml(JSON.stringify(p.accession))}, ${escapeHtml(JSON.stringify(feature.featureId))})" style="width:100%;margin-top:10px;padding:8px;background:rgba(239,68,68,0.1);border:1px solid rgba(239,68,68,0.2);border-radius:6px;color:var(--danger);font-size:12px;cursor:pointer;"><i class="fas fa-trash-can"></i> ${t('detail.deleteFeat')}</button>`;
    }

    body.innerHTML = html;
    // 缓存当前详情目标供语言切换时刷新
    window._lastDetailTarget = { res: feature, idx: pIdx };
}

// ====== 残基基本信息（侧边栏常开） ======
function showResidueInfo(protein, pos) {
    const body = document.getElementById('feature-panel');
    // 切换到特征 tab
    switchSidebarTab('features');
    const aa = protein.sequence[pos];
    const feat = protein.features.filter(f => pos + 1 >= f.start && pos + 1 <= f.end);
    let html = '';
    html += `<div class="detail-row"><div class="detail-label">${t('detail.protein')}</div><div class="detail-value mono">${protein.accession}</div></div>`;
    html += `<div class="detail-row"><div class="detail-label">${t('detail.position')}</div><div class="detail-value mono">${pos + 1}</div></div>`;
    html += `<div class="detail-row"><div class="detail-label">${t('detail.residue')}</div><div class="detail-value mono">${aa} (${getAAGroupDisplay(aa)})</div></div>`;
    html += `<div class="detail-row"><div class="detail-label">${t('detail.features')}</div><div class="detail-value">${feat.length} ${t('detail.features')}</div></div>`;
    if (feat.length > 0) {
        html += '<div style="margin-top:8px;">';
        for (const f of feat) {
            const color = getFeatureColor(f);
            html += `<div style="padding:4px 8px;margin:2px 0;background:${color}22;border:1px solid ${color}44;border-radius:4px;font-size:12px;color:${color};cursor:pointer" onclick="showDetailPanel(proteins[${proteins.indexOf(protein)}].features.find(f2=>f2.type===${escapeHtml(JSON.stringify(f.type))} && f2.start===${f.start} && f2.end===${f.end}), ${proteins.indexOf(protein)})">${escapeHtml(typeof tFeatType === 'function' ? tFeatType(f.type) : f.type)} ${f.start}–${f.end}</div>`;
        }
        html += '</div>';
    }
    body.innerHTML = html;
    // 缓存当前残基信息目标供语言切换时刷新（修复：切换中英文时特征面板未能立即刷新）
    window._lastResidueTarget = { protein, pos };
}

// ====== 克隆面板 ======

function needlemanWunsch(seq1, seq2) {
    // 用和主对齐完全相同的算法，确保一致性
    const result = computeAlignmentNW(seq1, seq2);
    return result.matchPct;
}

function quickIdentity(seq1, seq2) {
    const shorter = seq1.length <= seq2.length ? seq1 : seq2;
    const longer = seq1.length <= seq2.length ? seq2 : seq1;
    if (shorter.length === 0) return 0;
    let bestMatch = 0;
    const step = Math.max(1, Math.floor(longer.length / 30));
    for (let offset = 0; offset <= longer.length - shorter.length; offset += step) {
        let matches = 0;
        for (let i = 0; i < shorter.length; i++) { if (shorter[i] === longer[offset + i]) matches++; }
        bestMatch = Math.max(bestMatch, matches);
    }
    return (bestMatch / shorter.length * 100);
}

function showSimilarityModal() {
    if (proteins.length < 2) return;
    const container = document.getElementById('sim-matrix-container');
    const n = proteins.length;
    let html = '<table id="sim-matrix"><thead><tr><th class="corner"></th>';
    for (const p of proteins) html += `<th title="${escapeHtml(p.name)}">${escapeHtml(p.accession)}</th>`;
    html += '</tr></thead><tbody>';
    for (let i = 0; i < n; i++) {
        html += `<tr><th title="${escapeHtml(proteins[i].name)}">${escapeHtml(proteins[i].accession)}</th>`;
        for (let j = 0; j < n; j++) {
            if (i === j) { html += `<td style="color:var(--muted)">—</td>`; }
            else if (j < i) { html += `<td></td>`; }
            else {
                const pct = needlemanWunsch(proteins[i].sequence, proteins[j].sequence);
                const bg = pct > 80 ? 'var(--accent-bg-light)' : pct > 50 ? 'rgba(245,158,11,0.15)' : 'rgba(239,68,68,0.1)';
                const fg = pct > 80 ? 'var(--accent)' : pct > 50 ? '#f59e0b' : '#ef4444';
                html += `<td style="background:${bg};color:${fg};font-weight:600">${pct.toFixed(1)}%</td>`;
            }
        }
        html += '</tr>';
    }
    html += '</tbody></table>';
    container.innerHTML = html;
    container.style.display = 'block';
    document.getElementById('apikey-container').style.display = 'none';
    document.getElementById('modal-title').textContent = t('modal.simMatrix');
    document.getElementById('modal-overlay').classList.add('open');
    window._activeModalType = 'simMatrix';
    window._activeModalTitleKey = 'modal.simMatrix';
}

// ============================================
// 6.5. AlphaFold pLDDT 获取
// ============================================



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
    const totalW = Math.max(viewer.W, 800);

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
        pngMinimap = false, pngPLDDT = true, pngPDB = true, pngFeatures = true, pngHeatmap = true, pngApplyDel = true;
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
                        <label style="display:block;font-size:13px;font-weight:600;color:var(--fg);margin-bottom:8px;">${t('png.dpiScale')}</label>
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
        showPLDDT: pngPLDDT, showPDB: pngPDB, showFeatures: pngFeatures, showHeatmap: pngHeatmap, applyDel: pngApplyDel };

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




function toggleAAColoring() {
    aaColoringEnabled = !aaColoringEnabled;
    const btn = document.getElementById('btn-aa-color');
    if (btn) btn.classList.toggle('active', aaColoringEnabled);
    viewer.markDirty();
}

// ============================================
// 8a. 保守性着色切换
// ============================================
function toggleConservationColoring() {
    if (proteins.length < 2) { showToast(t('toast.need2seqs'), 'warn'); return; }
    conservationColoring = !conservationColoring;
    const btn = document.getElementById('btn-conservation');
    if (btn) btn.classList.toggle('active', conservationColoring);
    const dd = document.getElementById('btn-conservation-dd');
    if (dd) {
        if (conservationColoring) dd.style.background = (viewer && viewer._t ? viewer._t.accent10 : 'rgba(0,212,170,0.1)');
        else dd.style.background = '';
    }
    viewer.markDirty();
}

// ====== 热力图模式切换（一致度 ↔ AMAS 理化性质） ======
function toggleConservationMode() {
    conservationMode = conservationMode === 'match' ? 'AMAS' : 'match';
    const btn = document.getElementById('btn-conservation-mode');
    if (conservationMode === 'AMAS') {
        // 切换为 AMAS 时自动开启保守性着色
        if (!conservationColoring) toggleConservationColoring();
        if (btn) btn.innerHTML = '<i class="fas fa-flask"></i> ' + t('color.modeAMAS');
        showToast(t('color.amas'), 'success');
    } else {
        if (btn) btn.innerHTML = '<i class="fas fa-chart-simple"></i> ' + t('color.modeIdentity');
        showToast(t('color.identity'), 'success');
    }
    if (viewer) { viewer._heatCache = null; viewer.markDirty(); }
}

function computeConservationMatchPct() {
    // 计算每条序列 vs 参考序列的匹配百分比
    if (proteins.length < 2) return;
    const ref = proteins[0];
    const refSeq = ref.sequence;
    alignmentMatchPcts = {};
    for (let pi = 1; pi < proteins.length; pi++) {
        const p = proteins[pi];
        // 工作序列直接从父序列继承 matchPct
        if (p.isWorkingSeq && p.parentAccession) {
            alignmentMatchPcts[p.accession] = alignmentMatchPcts[p.parentAccession]
                || (alignmentData[p.parentAccession]?.matchPct ?? 0);
            continue;
        }
        const offset = sequenceAlignment[p.accession] || 0;
        let matches = 0, total = 0;
        for (let ri = 0; ri < p.sequence.length && ri + offset < refSeq.length; ri++) {
            if (ri + offset < 0) continue;
            total++;
            if (p.sequence[ri] === refSeq[ri + offset]) matches++;
        }
        alignmentMatchPcts[p.accession] = total > 0 ? Math.round(matches / total * 100) : 0;
    }
}

// ============================================
// 8b. 序列框选复制
// ============================================
function copySelectionToClipboard() {
    if (seqSelection.pIdx < 0 || seqSelection.start < 0 || seqSelection.end < 0) return;
    const p = proteins[seqSelection.pIdx];
    const selected = p.sequence.substring(seqSelection.start, seqSelection.end + 1);
    navigator.clipboard.writeText(selected).then(() => {
        showToast(selected.length + ' ' + t('toast.copied'), 'success');
    }).catch(() => {
        // 后备方案
        const ta = document.createElement('textarea');
        ta.value = selected;
        ta.style.position = 'fixed'; ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.select(); document.execCommand('copy');
        document.body.removeChild(ta);
        showToast(selected.length + ' ' + t('toast.copied'), 'success');
    });
}

function clearSelection() {
    const bar = document.getElementById('sel-copy-bar');
    if (bar) bar.remove();
    seqSelection.active = false;
    seqSelection.pIdx = -1;
    seqSelection.start = -1;
    seqSelection.end = -1;
    if (viewer) viewer.markDirty();
}

// ====== 隐藏/显示区域 ======
function hideSelectedRegion() {
    if (seqSelection.pIdx < 0 || seqSelection.start < 0 || seqSelection.end < 0) return;
    const p = proteins[seqSelection.pIdx];
    if (!p) return;
    const acc = p.accession;
    const start = Math.min(seqSelection.start, seqSelection.end);
    const end = Math.max(seqSelection.start, seqSelection.end);
    if (!hiddenRanges[acc]) hiddenRanges[acc] = [];
    const totalHidden = [...hiddenRanges[acc], [start, end]].reduce((n, [s, e]) => n + (e - s + 1), 0);
    if (totalHidden >= p.sequence.length) { showToast(t('toast.cannotHideAll'), 'warn'); return; }
    if (typeof pushUndoState === 'function') pushUndoState();
    _globalEmptyCache = null;
    hiddenRanges[acc].push([start, end]);
    hiddenRanges[acc].sort((a, b) => a[0] - b[0]);
    const merged = [];
    for (const r of hiddenRanges[acc]) {
        const last = merged[merged.length - 1];
        if (last && r[0] <= last[1] + 1) last[1] = Math.max(last[1], r[1]);
        else merged.push([...r]);
    }
    hiddenRanges[acc] = merged;
    clearSelection();
    if (viewer) { viewer._heatCache = null; viewer.markDirty(); viewer.render(); }
    showToast(t('toast.regionHidden') + ' ' + (end - start + 1) + ' ' + t('toast.residues'), 'success');
}
// 判断某位置是否在隐藏区域内（给点击检测用）
function isInHiddenRegion(e) {
    const pIdx = seqSelection.pIdx;
    if (pIdx < 0) return false;
    const p = proteins[pIdx];
    if (!p) return false;
    const rect = viewer.canvas.getBoundingClientRect();
    const mx = e.clientX - rect.left;
    const my = e.clientY - rect.top;
    const hit = viewer.hitItems?.find(h => h.type === 'residue' && h.pIdx === pIdx && mx >= h.x && mx <= h.x + h.w && my >= h.y && my <= h.y + h.h);
    if (!hit) return false;
    return isHidden(p.accession, hit.pos);
}

// ====== 隐藏区域底部工具栏 ======
function showHiddenBar(acc) {
    // 移除已存在的 bar
    const oldBar = document.getElementById('sel-copy-bar');
    if (oldBar) oldBar.remove();
    const bar = document.createElement('div');
    bar.id = 'sel-copy-bar';
    bar.innerHTML = `
        <div style="display:flex;align-items:center;gap:10px;">
            <span style="color:var(--muted);font-size:12px;">
                <i class="fas fa-ellipsis"></i> ${t('copybar.hiddenRegion')}
            </span>
            <button class="tb-btn" onclick="showHiddenRegion(${escapeHtml(JSON.stringify(acc))})" style="padding:5px 14px;font-size:13px;border-color:var(--accent-border-light);color:var(--accent);">
                <i class="fas fa-eye"></i> ${t('copybar.showHidden')}
            </button>
            <button class="tb-btn" onclick="dismissHiddenBar()" style="padding:5px 12px;font-size:13px;border-color:rgba(239,68,68,0.3);color:var(--danger);">
                <i class="fas fa-xmark"></i> ${t('copybar.cancel')}
            </button>
        </div>
    `;
    Object.assign(bar.style, {
        position: 'fixed', bottom: '24px', left: '50%', transform: 'translateX(-50%)',
        padding: '10px 20px', background: 'var(--bg2)', border: '1px solid var(--border)',
        borderRadius: '10px', boxShadow: '0 4px 20px rgba(0,0,0,0.3)',
        zIndex: '9999', display: 'flex', alignItems: 'center',
    });
    document.body.appendChild(bar);
}

function dismissHiddenBar() {
    const bar = document.getElementById('sel-copy-bar');
    if (bar) bar.remove();
}

function showHiddenRegion(acc) {
    dismissHiddenBar();
    if (!hiddenRanges[acc] || hiddenRanges[acc].length === 0) return;
    if (typeof pushUndoState === 'function') pushUndoState();
    _globalEmptyCache = null;
    hiddenRanges[acc].shift();
    if (hiddenRanges[acc].length === 0) delete hiddenRanges[acc];
    if (viewer) { viewer._heatCache = null; viewer.markDirty(); viewer.render(); }
    showToast(t('toast.regionShown'), 'success');
}

function showAllRegions(acc) {
    if (acc) {
        // 展开单个蛋白的所有隐藏区域
        delete hiddenRanges[acc];
    } else {
        // 展开所有蛋白的所有隐藏区域
        hiddenRanges = {};
    }
    _globalEmptyCache = null;
    if (viewer) { viewer._heatCache = null; viewer.markDirty(); viewer.render(); }
    showToast(t('toast.allShown'), 'success');
}
// 8c. 特征统计面板
// ============================================
function toggleFeatureStats() {
    const body = document.getElementById('feature-stats-body');
    const select = document.getElementById('feature-stats-protein');
    if (body.style.display === 'block') {
        body.style.display = 'none';
        select.style.display = 'none';
        return;
    }
    body.style.display = 'block';
    select.style.display = proteins.length > 0 ? '' : 'none';
    renderFeatureStats();
}

function renderFeatureStats() {
    const body = document.getElementById('feature-stats-body');
    const select = document.getElementById('feature-stats-protein');
    if (proteins.length === 0) {
        body.innerHTML = '<span style="color:var(--muted)">' + t('sidebar.loadDataFirst') + '</span>';
        return;
    }

    // 更新下拉选项
    const currentVal = select.value;
    select.innerHTML = '<option value="">-- ' + t('sidebar.selectProtein') + ' --</option>';
    for (const p of proteins) {
        const sel = p.accession === currentVal ? ' selected' : '';
        select.innerHTML += `<option value="${escapeHtml(p.accession)}"${sel}>${escapeHtml(p.accession)}</option>`;
    }

    const selectedProtein = select.value;
    let html = '';
    const targetProteins = selectedProtein ? proteins.filter(p => p.accession === selectedProtein) : proteins;
    for (const p of targetProteins) {
        const seqLen = p.sequence.length || 1;
        const typeCounts = {};
        let total = 0;
        for (const f of p.features) {
            if (!typeCounts[f.type]) typeCounts[f.type] = { count: 0, coverage: 0 };
            typeCounts[f.type].count++;
            total++;
            const cat = f.category || categorizeFeature(f);
            if (cat === 'region' && f.start && f.end) {
                typeCounts[f.type].coverage += (f.end - f.start + 1);
            } else if (cat === 'bridge' && f.start && f.end) {
                typeCounts[f.type].coverage += 2;
            } else {
                typeCounts[f.type].coverage += 1;
            }
        }

        html += `<div style="margin-bottom:10px;padding:8px;background:var(--bg2);border-radius:6px;border:1px solid var(--border);">`;
        html += `<div style="font-weight:600;color:var(--fg);font-size:13px;margin-bottom:4px;">${p.accession}</div>`;
        html += `<div style="color:var(--muted);font-size:11px;margin-bottom:6px;">序列: ${seqLen} aa · 特征: ${total} 个</div>`;

        const sorted = Object.entries(typeCounts).sort((a, b) => b[1].count - a[1].count);
        for (const [type, info] of sorted) {
            const color = FEATURE_COLORS[type] || '#64748b';
            const covPct = (info.coverage / seqLen * 100).toFixed(1);
            html += `<div style="display:flex;align-items:center;gap:6px;padding:2px 0;">`;
            html += `<span style="width:8px;height:8px;border-radius:2px;background:${color};flex-shrink:0;"></span>`;
            html += `<span style="flex:1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${escapeHtml(typeof tFeatType === 'function' ? tFeatType(type) : type)}</span>`;
            html += `<span style="color:var(--muted);font-family:'JetBrains Mono',monospace;font-size:11px;">${info.count}×</span>`;
            html += `<span style="color:var(--accent);font-family:'JetBrains Mono',monospace;font-size:11px;">${covPct}%</span>`;
            html += `</div>`;
        }
        html += `</div>`;
    }
    body.innerHTML = html;
}

function refreshFeatureStats() {
    const body = document.getElementById('feature-stats-body');
    if (body.style.display !== 'block') return;
    renderFeatureStats();
}

// ============================================
// 9. 序列对齐功能
// ============================================
function showAlignmentControls() {
    // 将对齐摘要渲染到特征面板
    let html = '<div style="padding:4px 0;font-size:13px;"><div style="font-weight:600;margin-bottom:10px;color:var(--fg);">' + t('align.info') + '</div>';
    for (const p of proteins) {
        const d = alignmentData[p.accession];
        const alignPct = d ? d.matchPct : 0;
        const cols = d ? d.cols : p.sequence.length;
        const isAligned = alignmentState === 'auto' && d;
        html += '<div style="margin-bottom:8px;padding:8px 10px;background:var(--bg2);border-radius:6px;border:1px solid var(--border);' + (isAligned ? '' : 'opacity:0.6') + '">';
        if (isAligned) {
            html += `<div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:4px;">
                <span style="font-size:13px;font-weight:500;color:var(--fg);">${p.accession}</span>
                <span style="font-size:11px;color:var(--muted);">${alignPct}% · ${cols}${t('align.columns')}</span></div>
                <div style="font-size:11px;color:var(--muted);"><i class="fas fa-lock"></i> ${t('align.autoAligned')}</div>`;
        } else {
            html += `<div style="font-size:13px;color:var(--fg2);">${p.accession}</div>
                <div style="font-size:11px;color:var(--muted);margin-top:4px;">${p.sequence.length} aa · ${t('align.defaultPos')}</div>`;
        }
        html += '</div>';
    }
    html += '</div>';
    switchSidebarTab('features');
    document.getElementById('feature-panel').innerHTML = html;
    if (viewer) viewer.markDirty();
}

function closeAlignmentControls() {
    // 对齐控制已整合到特征面板，关闭无操作
}




function resetAlignment() {
    pushUndoState();
    alignmentState = 'none';
    for (const p of proteins) {
        sequenceAlignment[p.accession] = 0;
        if (alignmentData[p.accession]) delete alignmentData[p.accession];
    }
    sequenceAlignment = {};
    alignmentData = {};
    activeSiteAlignResults = null;
    showActiveRegion = false;
    if (viewer) { viewer._heatCache = null; viewer.markDirty(); }
    viewer.fitToView();
    showToast(t('toast.alignReset'), 'success');
    showAlignmentControls();
}


// ====== 自适应优化已移除：BioMSA 默认参数无需优化 ======

// ============================================
// 9b. 自动序列对齐（完整 NW 全局比对 + BLOSUM62 + 仿射gap + 迭代精炼）
// ============================================

// BLOSUM62 替换矩阵（定义在 constants.js）
function blosumScore(a, b) {
    // 终止密码子/无义标签（*）不参与比对对齐
    if (a === '*' || b === '*') return a === b ? 0 : -100;
    const ai = aaIdx[a], bi = aaIdx[b];
    if (ai !== undefined && bi !== undefined) return BLOSUM62[ai][bi];
    return a === b ? 4 : -4;
}

function computeAlignmentNW(refSeq, querySeq, refAnchors, refWeights, gapOpen, gapExtend) {
    // 返回 { refDisplayPos, queryDisplayPos, refPos, matchPct, cols, offset }
    // refAnchors: { [0-based refPos]: weightMultiplier } 特征位点加权
    // refWeights: Float64Array(len) 迭代精炼的位置权重
    const n = refSeq.length, m = querySeq.length;
    if (n === 0 || m === 0) return { refDisplayPos: [], queryDisplayPos: [], refPos: [], matchPct: 0, cols: 0, offset: 0 };

    // gapOpen/gapExtend: 从参数或全局自定义参数获取
    const go = gapOpen || window._customGapOpen || -8;
    const ge = gapExtend || window._customGapExtend || -2;
    const GAP_OPEN = go, GAP_EXTEND = ge;

    function score(a, b) {
        const s = blosumScore(a, b);
        // 负分放大：不太差的替换(-1,-2)×2，很差的替换(≤-3)×3
        // 让算法更愿意开 gap 而不是强行匹配不相似的残基
        if (s < 0) return s <= -3 ? s * 3 : s * 2;
        return s;
    }
    // 三矩阵仿射gap Needleman-Wunsch
    const M = Array(n + 1).fill(null).map(() => new Float64Array(m + 1));
    const I = Array(n + 1).fill(null).map(() => new Float64Array(m + 1));  // gap in query
    const D = Array(n + 1).fill(null).map(() => new Float64Array(m + 1));  // gap in ref
    const tbM = Array(n + 1).fill(null).map(() => new Uint8Array(m + 1));
    const tbI = Array(n + 1).fill(null).map(() => new Uint8Array(m + 1));
    const tbD = Array(n + 1).fill(null).map(() => new Uint8Array(m + 1));

    // 初始化：空序列对齐
    for (let j = 1; j <= m; j++) { I[0][j] = GAP_OPEN + (j - 1) * GAP_EXTEND; D[0][j] = -1e9; M[0][j] = I[0][j]; tbI[0][j] = 2; }
    for (let i = 1; i <= n; i++) { D[i][0] = GAP_OPEN + (i - 1) * GAP_EXTEND; I[i][0] = -1e9; M[i][0] = D[i][0]; tbD[i][0] = 1; }
    M[0][0] = 0; I[0][0] = -1e9; D[0][0] = -1e9;

    // 填充 DP
    for (let i = 1; i <= n; i++) {
        for (let j = 1; j <= m; j++) {
            let s = score(refSeq[i - 1], querySeq[j - 1]);
            // 特征锚点加权：匹配时翻倍
            if (refAnchors && refAnchors[i - 1] && s > 0) s *= refAnchors[i - 1];
            // 迭代精炼权重：位置特异性
            if (refWeights) s *= refWeights[i - 1];

            // M: 从 M/I/D 对齐过来 + match/mismatch
            const mDiag = M[i - 1][j - 1] + s;
            const iDiag = I[i - 1][j - 1] + s;
            const dDiag = D[i - 1][j - 1] + s;
            const mBest = Math.max(mDiag, iDiag, dDiag);
            M[i][j] = mBest;
            tbM[i][j] = mBest === mDiag ? 0 : (mBest === iDiag ? 1 : 2);

            // I: gap in query (ref advancement, no query)
            const iOpen = M[i - 1][j] + GAP_OPEN;
            const iExt = I[i - 1][j] + GAP_EXTEND;
            if (iOpen >= iExt) { I[i][j] = iOpen; tbI[i][j] = 0; }
            else { I[i][j] = iExt; tbI[i][j] = 1; }

            // D: gap in ref (insertion in query)
            const dOpen = M[i][j - 1] + GAP_OPEN;
            const dExt = D[i][j - 1] + GAP_EXTEND;
            if (dOpen >= dExt) { D[i][j] = dOpen; tbD[i][j] = 0; }
            else { D[i][j] = dExt; tbD[i][j] = 1; }
        }
    }

    // 重建路径：从 M[n][m] 回溯
    const steps = [];
    let i = n, j = m, state = 0;  // 0=M, 1=I, 2=D
    const finalScore = Math.max(M[n][m], I[n][m], D[n][m]);
    if (finalScore === I[n][m]) state = 1;
    else if (finalScore === D[n][m]) state = 2;

    while (i > 0 || j > 0) {
        // 边界安全：当 i==0 时填充 query 插入 gap（step 2），j==0 时填充 ref gap（step 1）
        if (i === 0) { steps.push(2); j--; continue; }
        if (j === 0) { steps.push(1); i--; continue; }
        if (state === 0) {
            if (!tbM[i] || tbM[i][j] === undefined) break;
            const prev = tbM[i][j];
            steps.push(0); i--; j--;
            state = prev;
        } else if (state === 1) {
            const prev = tbI[i][j];
            steps.push(1); i--;  // gap in query
            state = prev === 0 ? 0 : 1;
        } else {
            const prev = tbD[i][j];
            steps.push(2); j--;  // gap in ref
            state = prev === 0 ? 0 : 2;
        }
    }
    steps.reverse();

    // 计算 refDisplayPos（ref 残基 → 比对列）和 queryDisplayPos（query 残基 → 比对列）和 refPos
    const refDisplayPos = [];
    const queryDisplayPos = [];
    const refPos = [];
    let col = 0, ri = 0, qi = 0;
    let matchCount = 0, pairedCount = 0;
    for (const step of steps) {
        if (step === 0) {  // match/mismatch
            refDisplayPos.push(col);
            queryDisplayPos.push(col);
            refPos.push(ri);
            if (refSeq[ri] === querySeq[qi]) matchCount++;
            pairedCount++;
            ri++; qi++; col++;
        } else if (step === 1) {  // gap in query (ref residue only)
            refDisplayPos.push(col);
            ri++; col++;
        } else {  // gap in ref (insertion in query)
            queryDisplayPos.push(col);
            refPos.push(-1);
            qi++; col++;
        }
    }

    const matchPct = pairedCount > 0 ? Math.round(matchCount / pairedCount * 100) : 0;

    // 计算初始偏移（第一个对齐的残基的 ref_pos vs query_pos）
    let offset = 0;
    let ri2 = 0, qi2 = 0;
    for (const step of steps) {
        if (step === 0) {  // first match found
            offset = qi2 - ri2;
            break;
        } else if (step === 1) { ri2++; }
        else { qi2++; }
    }

    return { refDisplayPos, queryDisplayPos, refPos, matchPct, cols: col, offset };
}

function autoAlignSequences() {
    // 工作序列（克隆/mutation）也参与比对，便于直接对照野生型
    if (proteins.length < 2) {
        showToast(t('toast.alignRunFirst'), 'warn');
        return;
    }

    // 检查序列长度：即使使用 BioMSA，超长序列（>5000aa）的计算量也可能导致卡顿
    const TOO_LONG = 5000;
    const longSeqs = proteins.filter(p => p.sequence && p.sequence.length > TOO_LONG);
    if (longSeqs.length > 0) {
        const names = longSeqs.map(p => p.accession + ' (' + p.sequence.length + 'aa)').join(', ');
        const ok = confirm('⚠️ ' + longSeqs.length + ' 条序列超过 ' + TOO_LONG + 'aa（' + names + '）。\n\n使用 BioMSA 对齐超长序列可能导致浏览器卡顿或崩溃。\n\n是否仍要继续？');
        if (!ok) return;
    }

    // 加载状态
    const btn = document.querySelector('.tb-dropbtn.tb-primary');
    if (btn) { btn.disabled = true; btn.style.opacity = '0.5'; btn.innerHTML = '<span style="pointer-events:none">⏳ ' + t('toolbar.aligning') + '</span>'; }

    setTimeout(() => {
        try {
            _runAlign();
        } catch(e) {
            console.error('自动对齐失败:', e);
            showToast(t('toast.alignFailed') + ' ' + (e.message || e), 'error');
        }
        if (btn) { btn.disabled = false; btn.style.opacity = ''; btn.innerHTML = '<i class="fas fa-play"></i> ' + t('toolbar.autoAlign'); }
    }, 10);
}

function _runAlign() {
    const ref = proteins[0];
    alignmentData = {};
    sequenceAlignment = {};
    activeSiteAlignResults = null;
    showActiveRegion = false;
    alignmentState = 'auto';
    delete window._customGapOpen; delete window._customGapExtend;
    if (viewer) viewer._heatCache = null;

    // 生成特征锚点权重：活性位点/结合位点权重 x10，确保优先对齐
    const refAnchors = {};
    for (const f of ref.features) {
        const type = f.type || '';
        if (type === 'Active site' || type === 'Binding site') {
            // 锚点区域：位点本身 ±2 aa
            const center = Math.floor((f.start + f.end) / 2) - 1;  // 0-based
            for (let d = -2; d <= 2; d++) {
                const pos = center + d;
                if (pos >= 0 && pos < ref.sequence.length) {
                    refAnchors[pos] = Math.max(refAnchors[pos] || 1, d === 0 ? 10 : 5);
                }
            }
        }
    }

    // ref 的 displayPos 恒等于恒等映射 [0,1,2,...,len-1]
    // 保证所有 query 独立地列同步到 ref 的原始索引，互不干扰
    const refDP = [];
    for (let i = 0; i < ref.sequence.length; i++) refDP.push(i);
    alignmentData[ref.accession] = { displayPos: refDP, cols: ref.sequence.length, matchPct: 100, offset: 0 };
    sequenceAlignment[ref.accession] = 0;

    // 尝试使用 BioMSA（渐进式多序列对齐）
    // BioMSA 是纯 JS、MIT 协议、24KB 的 MSA 库，精度 ~0.72 SP（BAliBASE 386 例评测）
    // 比默认的 pairwise NW 精度更高，尤其适合多条序列对比
    _tryBioMSA(ref, refAnchors).then(() => {
        // BioMSA 完成或失败后，执行后续列同步和迭代精炼
        _finishAlign(ref, refDP, refAnchors);
        // 确保画布反映最终对齐结果
        if (viewer) { viewer._heatCache = null; viewer.markDirty(); viewer.render(); }
    });
}

/**
 * 尝试使用 BioMSA 进行渐进式多序列对齐。
 * 如果 BioMSA 不可用或失败，回退到默认的 pairwise NW。
 */
async function _tryBioMSA(ref, refAnchors) {
    // 检查 BioMSA 是否可用
    if (typeof biomsa === 'undefined') {
        showToast(t('toast.biomsaNotLoaded'), 'warn');
        _fallbackAlign(ref, refAnchors);
        return;
    }

    try {
        const bioResult = await window.biomsaAlign(proteins);
        if (bioResult) {
            // 用 BioMSA 结果覆盖 alignmentData
            for (const acc in bioResult) {
                alignmentData[acc] = bioResult[acc];
                if (acc !== ref.accession) {
                    sequenceAlignment[acc] = bioResult[acc].offset || 0;
                }
            }
            return;
        }
    } catch (e) {
        console.warn('[BioMSA] 异常:', e);
    }
    // BioMSA 失败，回退 NW 并提示用户
    showToast(t('toast.biomsaAlignFailed'), 'warn');
    _fallbackAlign(ref, refAnchors);
}

/**
 * 回退到默认的 pairwise Needleman-Wunsch 对齐
 */
function _fallbackAlign(ref, refAnchors) {
    for (let i = 1; i < proteins.length; i++) {
        const query = proteins[i];
        const result = computeAlignmentNW(ref.sequence, query.sequence, refAnchors);
        alignmentData[query.accession] = {
            displayPos: result.queryDisplayPos,
            refPos: result.refPos,
            cols: result.cols,
            matchPct: result.matchPct,
            offset: result.offset,
        };
        sequenceAlignment[query.accession] = result.offset;
    }
}

/**
 * 对齐后的列同步、迭代精炼和渲染
 * 无论使用 BioMSA 还是 NW，都会执行此步骤
 */
function _finishAlign(ref, refDP, refAnchors) {
    // 扩展 ref 的 displayPos：统计每条 query 在相邻 ref 残基之间的最大插入数
    const extraCols = new Array(ref.sequence.length).fill(0);
    let maxPreShift = 0; // 所有 query 中在第一个对齐残基之前的最大插入数
    for (let pi = 1; pi < proteins.length; pi++) {
        const refPosArr = alignmentData[proteins[pi].accession]?.refPos;
        if (!refPosArr) continue;
        let prevRi = -1, insCount = 0, firstMatch = true;
        for (let qi = 0; qi < refPosArr.length; qi++) {
            const ri = refPosArr[qi];
            if (ri >= 0) {
                if (insCount > 0) {
                    if (prevRi >= 0) {
                        for (let r = prevRi; r < ri && r < extraCols.length; r++) {
                            extraCols[r] = Math.max(extraCols[r], insCount);
                        }
                    } else {
                        // 在第一个对齐残基之前的插入 → 记录 preShift
                        maxPreShift = Math.max(maxPreShift, insCount);
                    }
                }
                prevRi = ri; insCount = 0; firstMatch = false;
            } else { insCount++; }
        }
    }
    const hasExtra = extraCols.some(n => n > 0) || maxPreShift > 0;
    if (hasExtra) {
        const newRefDP = [];
        let shift = maxPreShift; // 起始偏移量
        for (let ri = 0; ri < ref.sequence.length; ri++) {
            newRefDP.push(ri + shift);
            shift += extraCols[ri];
        }
        alignmentData[ref.accession].displayPos = newRefDP;
        alignmentData[ref.accession].cols = newRefDP[newRefDP.length - 1] + 1;
    }

    // 统一列同步：每条 query 根据扩展后的 ref displayPos 重建 displayPos
    for (let pi = 1; pi < proteins.length; pi++) {
        const q = proteins[pi];
        const qAlign = alignmentData[q.accession];
        if (!qAlign || !qAlign.refPos || !qAlign.displayPos) continue;
        const refPosArr = qAlign.refPos;
        const n = refPosArr.length;
        const newDP = new Array(n);
        // 第一遍：对齐的残基固定到 ref 的原始索引列
        for (let qi = 0; qi < n; qi++) {
            const ri = refPosArr[qi];
            if (ri >= 0 && ri < refDP.length) {
                newDP[qi] = refDP[ri];  // = ri
            }
        }
        // 第二遍：插入残基在两个对齐残基之间均匀插空
        for (let qi = 0; qi < n; qi++) {
            if (refPosArr[qi] >= 0) continue;
            let leftQI = qi - 1;
            while (leftQI >= 0 && refPosArr[leftQI] < 0) leftQI--;
            let rightQI = qi + 1;
            while (rightQI < n && refPosArr[rightQI] < 0) rightQI++;
            if (leftQI >= 0 && rightQI < n) {
                const leftCol = newDP[leftQI], rightCol = newDP[rightQI];
                const insertCount = rightQI - leftQI - 1;
                if (insertCount > 0 && rightCol - leftCol > insertCount) {
                    const step = (rightCol - leftCol) / (insertCount + 1);
                    newDP[qi] = Math.round(leftCol + step * (qi - leftQI));
                } else {
                    newDP[qi] = Math.round(leftCol + (rightCol - leftCol) * (qi - leftQI) / (rightQI - leftQI + 1));
                }
            } else if (leftQI >= 0) {
                newDP[qi] = newDP[leftQI] + (qi - leftQI);
            } else if (rightQI < n) {
                newDP[qi] = Math.max(0, Math.min(newDP[rightQI] - 1, qi));
            } else {
                newDP[qi] = 0;
            }
        }
        qAlign.displayPos = newDP;
        qAlign.cols = newDP.reduce((m, v) => v > m ? v : m, 0) + 1;
    }

    // ====== 迭代精炼（第 2 轮） ======
    // 从第一轮结果计算每个位置的平均BLOSUM得分，作为第二轮权重
    const refSeq = ref.sequence;
    const iterWeights = new Float64Array(refSeq.length);
    for (let ri = 0; ri < refSeq.length; ri++) {
        let sum = 0, count = 0;
        for (let pi = 1; pi < proteins.length; pi++) {
            const q = proteins[pi];
            const qAlign = alignmentData[q.accession];
            let qi = -1;
            if (qAlign && qAlign.refPos) {
                for (let t = 0; t < qAlign.refPos.length; t++) {
                    if (qAlign.refPos[t] === ri) { qi = t; break; }
                }
            } else {
                const off = sequenceAlignment[q.accession] || 0;
                qi = ri - off;
            }
            if (qi >= 0 && qi < q.sequence.length) {
                const s = blosumScore(refSeq[ri], q.sequence[qi]);
                sum += s; count++;
            }
        }
        // 权重 = 平均得分的指数映射，保守位点权重高
        const avg = count > 0 ? sum / count : 0;
        iterWeights[ri] = Math.max(0.5, Math.min(3.0, (avg + 4) / 4));
    }

    // 使用迭代权重重新比对
    alignmentData = {};
    sequenceAlignment = {};
    // ref 恒等映射
    const refDP2 = [];
    for (let i = 0; i < refSeq.length; i++) refDP2.push(i);
    alignmentData[ref.accession] = { displayPos: refDP2, cols: refSeq.length, matchPct: 100, offset: 0 };
    sequenceAlignment[ref.accession] = 0;

    for (let i = 1; i < proteins.length; i++) {
        const query = proteins[i];
        const result = computeAlignmentNW(refSeq, query.sequence, refAnchors, iterWeights);
        alignmentData[query.accession] = {
            displayPos: result.queryDisplayPos,
            refPos: result.refPos,
            cols: result.cols,
            matchPct: result.matchPct,
            offset: result.offset,
        };
        sequenceAlignment[query.accession] = result.offset;
    }

    // 扩展 ref displayPos（第2轮）
    const extraCols2 = new Array(refSeq.length).fill(0);
    let maxPreShift2 = 0;
    for (let pi = 1; pi < proteins.length; pi++) {
        const refPosArr = alignmentData[proteins[pi].accession]?.refPos;
        if (!refPosArr) continue;
        let prevRi = -1, insCount = 0;
        for (let qi = 0; qi < refPosArr.length; qi++) {
            const ri = refPosArr[qi];
            if (ri >= 0) {
                if (insCount > 0) {
                    if (prevRi >= 0) {
                        for (let r = prevRi; r < ri && r < extraCols2.length; r++) {
                            extraCols2[r] = Math.max(extraCols2[r], insCount);
                        }
                    } else {
                        maxPreShift2 = Math.max(maxPreShift2, insCount);
                    }
                }
                prevRi = ri; insCount = 0;
            } else { insCount++; }
        }
    }
    if (extraCols2.some(n => n > 0) || maxPreShift2 > 0) {
        const newRefDP = [];
        let shift = maxPreShift2;
        for (let ri = 0; ri < refSeq.length; ri++) {
            newRefDP.push(ri + shift);
            shift += extraCols2[ri];
        }
        alignmentData[ref.accession].displayPos = newRefDP;
        alignmentData[ref.accession].cols = newRefDP[newRefDP.length - 1] + 1;
    }

    // 统一列同步（第2轮）
    for (let pi = 1; pi < proteins.length; pi++) {
        const q = proteins[pi];
        const qAlign = alignmentData[q.accession];
        if (!qAlign || !qAlign.refPos || !qAlign.displayPos) continue;
        const refPosArr = qAlign.refPos;
        const n = refPosArr.length;
        const newDP = new Array(n);
        for (let qi = 0; qi < n; qi++) {
            const ri = refPosArr[qi];
            if (ri >= 0 && ri < refDP2.length) { newDP[qi] = refDP2[ri]; }
        }
        for (let qi = 0; qi < n; qi++) {
            if (refPosArr[qi] >= 0) continue;
            let leftQI = qi - 1;
            while (leftQI >= 0 && refPosArr[leftQI] < 0) leftQI--;
            let rightQI = qi + 1;
            while (rightQI < n && refPosArr[rightQI] < 0) rightQI++;
            if (leftQI >= 0 && rightQI < n) {
                const leftCol = newDP[leftQI], rightCol = newDP[rightQI];
                const insertCount = rightQI - leftQI - 1;
                if (insertCount > 0 && rightCol - leftCol > insertCount) {
                    newDP[qi] = Math.round(leftCol + (rightCol - leftCol) / (insertCount + 1) * (qi - leftQI));
                } else {
                    newDP[qi] = Math.round(leftCol + (rightCol - leftCol) * (qi - leftQI) / (rightQI - leftQI + 1));
                }
            } else if (leftQI >= 0) {
                newDP[qi] = newDP[leftQI] + (qi - leftQI);
            } else if (rightQI < n) {
                newDP[qi] = Math.max(0, Math.min(newDP[rightQI] - 1, qi));
            } else {
                newDP[qi] = 0;
            }
        }
        qAlign.displayPos = newDP;
        qAlign.cols = newDP.reduce((m, v) => v > m ? v : m, 0) + 1;
    }
    // 第2轮结束，统一列数

    // ====== 统一列数：确保所有 displayPos 映射到同一列空间 ======
    // 不修改 refPos（NW 原始结果已经正确）
    let maxCols = 0;
    for (let pi = 0; pi < proteins.length; pi++) {
        const d = alignmentData[proteins[pi].accession];
        if (d && d.cols && d.cols > maxCols) maxCols = d.cols;
    }
    if (maxCols > 0) {
        for (let pi = 0; pi < proteins.length; pi++) {
            const d = alignmentData[proteins[pi].accession];
            if (d) d.cols = maxCols;
        }
    }

    // ====== 基于 refPos 重建 displayPos ======
    // 核心思路：refPos[qi]=ri → query[qi] 应与 ref[ri] 在同一列
    // 插入残基(refPos=-1)在相邻对齐残基之间插空放置
    const syncRefDP = alignmentData[ref.accession]?.displayPos;
    if (syncRefDP && syncRefDP.length > 0) {
        for (let pi = 1; pi < proteins.length; pi++) {
            const q = proteins[pi];
            const qAlign = alignmentData[q.accession];
            if (!qAlign || !qAlign.refPos || !qAlign.displayPos) continue;
            const refPosArr = qAlign.refPos;
            const n = refPosArr.length;
            // 跳过包含终止密码子 * 的序列（列同步会错误产生间隙）
            if (q.sequence.includes('*')) {
                continue;
            }
            const newDP = new Array(n);

            // 第一遍：对齐的残基固定到 ref 的列
            for (let qi = 0; qi < n; qi++) {
                const ri = refPosArr[qi];
                if (ri >= 0 && ri < syncRefDP.length) {
                    newDP[qi] = syncRefDP[ri];
                }
            }

            // 第二遍：插入残基在两个对齐残基之间均匀插空
            for (let qi = 0; qi < n; qi++) {
                if (refPosArr[qi] >= 0) continue; // 已设置
                // 找左侧最近对齐残基
                let leftQI = qi - 1;
                while (leftQI >= 0 && refPosArr[leftQI] < 0) leftQI--;
                // 找右侧最近对齐残基
                let rightQI = qi + 1;
                while (rightQI < n && refPosArr[rightQI] < 0) rightQI++;
                if (leftQI >= 0 && rightQI < n) {
                    // 两侧都有对齐 → 在中间均匀分布
                    const leftCol = newDP[leftQI];
                    const rightCol = newDP[rightQI];
                    const insertCount = rightQI - leftQI - 1;
                    if (insertCount > 0 && rightCol - leftCol > insertCount) {
                        const step = (rightCol - leftCol) / (insertCount + 1);
                        newDP[qi] = Math.round(leftCol + step * (qi - leftQI));
                    } else {
                        // 空间不够，紧跟在左侧之后
                        newDP[qi] = leftCol + (qi - leftQI);
                    }
                } else if (leftQI >= 0) {
                    // 只有左侧 → 跟在后面
                    newDP[qi] = newDP[leftQI] + (qi - leftQI);
                } else if (rightQI < n) {
                    // 只有右侧 → 放在前面
                    newDP[qi] = Math.max(0, Math.min(newDP[rightQI] - 1, qi));
                } else {
                    // 两边都没有 → 保持原列
                    newDP[qi] = qAlign.displayPos[qi];
                }
            }
            // 平移确保最小列为 0
            const colsMin = newDP.reduce((m, v) => v < m ? v : m, 0);
            if (colsMin < 0) {
                for (let i = 0; i < n; i++) newDP[i] -= colsMin;
            }
            // 兜底：确保无负列
            const minCol2 = newDP.reduce((m, v) => v < m ? v : m, 0);
            if (minCol2 < 0) {
                for (let i = 0; i < n; i++) newDP[i] -= minCol2;
            }
            qAlign.displayPos = newDP;
            const maxD = newDP.reduce((m, v) => v > m ? v : m, 0);
            qAlign.cols = maxD + 1;
            // 更新 matchPct
            let matches = 0, total = 0;
            for (let qi = 0; qi < refPosArr.length; qi++) {
                const ri = refPosArr[qi];
                if (ri >= 0 && ri < refSeq.length) {
                    total++;
                    if (q.sequence[qi] === refSeq[ri]) matches++;
                }
            }
            qAlign.matchPct = total > 0 ? Math.round(matches / total * 100) : 0;
        }
        // 更新 ref cols
        const maxRefD = syncRefDP.reduce((m, v) => v > m ? v : m, 0);
        alignmentData[ref.accession].cols = maxRefD + 1;
    }

    // ===== 标签内联为新列：在所有序列中插入「标签缺口列」，使工作序列的标签残基作为插入列出现，
    //       其余序列在该处为 gap，且工作序列的实序列残基仍精确对齐父序列。 =====
    // 1) 计算 N 端 gutter（最长 N 端标签）与所有内部/C 端标签的插入点（父坐标列）
    let nTermGutter = 0;
    for (const p of proteins) {
        if (!p.isWorkingSeq || !p.parentAccession) continue;
        const nTags = (p.features || []).filter(f => f.manual && f.insertSeq && f.insertSeq.length > 0 && (f.start - 1) === 0);
        for (const t of nTags) nTermGutter = Math.max(nTermGutter, t.insertSeq.length);
    }
    // 收集插入点：origCol -> 需要插入的列数（相同位置取最大值）
    const insMap = new Map();
    if (nTermGutter > 0) insMap.set(0, Math.max(insMap.get(0) || 0, nTermGutter));
    for (const p of proteins) {
        if (!p.isWorkingSeq || !p.parentAccession) continue;
        const parentDPp = alignmentData[p.parentAccession]?.displayPos;
        if (!parentDPp) continue;
        const tmods = (p.features || []).filter(f => f.manual && f.insertSeq && f.insertSeq.length > 0)
            .map(f => { const ms = f.start - 1, me = f.end - 1; return { ms, me, L: me - ms + 1 }; });
        const trb = (ws) => { let n = 0; for (const t of tmods) if (ws > t.me) n += t.L; return n; };
        for (const t of tmods) {
            if (t.ms === 0) continue; // N 端由 gutter 处理
            const prevParentPos = (t.ms - 1) - trb(t.ms - 1);
            if (prevParentPos < 0) continue;
            // 缺口插在该父残基之前（该残基随后右移）；C 端则插在末尾之后
            const origCol = (prevParentPos + 1 < parentDPp.length)
                ? parentDPp[prevParentPos + 1]
                : (parentDPp[parentDPp.length - 1] || 0) + 1;
            insMap.set(origCol, Math.max(insMap.get(origCol) || 0, t.L));
        }
    }
    // 列重映射：在插入点之前累积位移（oc == col 时该列本身也右移，给缺口让位）
    const insList = [...insMap.entries()].sort((a, b) => a[0] - b[0]);
    const beforeAdd = (col) => { let a = 0; for (const [oc, L] of insList) if (oc < col) a += L; return a; };
    const remap = (col) => col + beforeAdd(col) + (insMap.has(col) ? insMap.get(col) : 0);

    // 2) 工作序列：实序列残基走 remap(parentDP)，标签残基落在插入缺口列
    for (const p of proteins) {
        if (!p.isWorkingSeq || !p.parentAccession) continue;
        const parentAlign = alignmentData[p.parentAccession];
        if (!parentAlign) continue;
        const parentDP = parentAlign.displayPos;
        if (!parentDP) continue;

        // 复制父序列的 matchPct/cols（浅拷贝），然后替换 displayPos 和 refPos
        alignmentData[p.accession] = { ...parentAlign };
        sequenceAlignment[p.accession] = sequenceAlignment[p.parentAccession] || 0;

        // 收集所有手动标签特征（按起始位置排序）。标签由 insertSeq 标识，兼容任意 type 命名。
        const tagMods = (p.features || [])
            .filter(f => f.manual && f.insertSeq && f.insertSeq.length > 0)
            .sort((a, b) => a.start - b.start)
            .map(f => {
                const ms = f.start - 1, me = f.end - 1;
                return { ms, me, L: me - ms + 1, isNTerm: ms === 0 };
            });

        const newDP = [];   // displayPos：实序列残基对齐父序列列（经缺口重映射）；标签内联为缺口列
        const newRef = [];  // refPos：用于着色比较（标签→-1，实序列→正确参考位置）

        // 辅助：统计 wsPos 之前累计的标签残基数（用于把工作坐标还原成父坐标）
        const tagResBeforeAt = (ws) => {
            let n = 0;
            for (const t of tagMods) if (ws > t.me) n += t.L;
            return n;
        };

        for (let wsPos = 0; wsPos < p.sequence.length; wsPos++) {
            const tag = tagMods.find(t => wsPos >= t.ms && wsPos <= t.me);
            if (tag) {
                const local = wsPos - tag.ms;
                if (tag.isNTerm) {
                    newDP.push(beforeAdd(0) + local); // 左侧 gutter 缺口列 0..L-1
                } else {
                    const prevParentPos = (tag.ms - 1) - tagResBeforeAt(tag.ms - 1);
                    const k = prevParentPos + 1; // 该父残基之前插入缺口
                    const origCol = (k >= 0 && k < parentDP.length)
                        ? parentDP[k]
                        : (parentDP[parentDP.length - 1] || 0) + 1;
                    newDP.push(origCol + beforeAdd(origCol) + local);
                }
                newRef.push(-1); // 无参考映射
            } else {
                // 实序列残基：parentPos = 之前累计的真实残基数（工作坐标 − 之前标签残基数）
                const parentPos = wsPos - tagResBeforeAt(wsPos);
                if (parentPos >= 0 && parentPos < parentDP.length) {
                    // 实序列残基对齐父序列对应列（经缺口重映射），保证与其它序列正确对齐
                    newDP.push(remap(parentDP[parentPos]));
                    // refPos 必须映射到「全局参考 proteins[0]」的索引，而非父序列原始索引，
                    // 否则父序列不是第一条序列时，保守性/一致度着色会用错参考位置。
                    const pRef = parentAlign.refPos;
                    newRef.push((pRef && parentPos < pRef.length) ? pRef[parentPos] : parentPos);
                } else {
                    newDP.push(-1);
                    newRef.push(-1);
                }
            }
        }

        alignmentData[p.accession].displayPos = newDP;
        alignmentData[p.accession].refPos = newRef;
        let mc = 0; for (const c of newDP) if (c > mc) mc = c;
        alignmentData[p.accession].cols = mc + 1;
    }

    // 3) 其余（非工作）序列整体重映射，腾出标签缺口列（与缺口列一致，保证对齐）
    for (const p of proteins) {
        if (p.isWorkingSeq) continue;
        const d = alignmentData[p.accession];
        if (!d || !d.displayPos) continue;
        let mc = 0;
        d.displayPos = d.displayPos.map(c => {
            if (c < 0) return c;
            const v = remap(c);
            if (v > mc) mc = v;
            return v;
        });
        d.cols = mc + 1;
    }

    computeConservationMatchPct();

    // 显示匹配百分比摘要
    const pctParts = [];
    for (let pi = 1; pi < proteins.length; pi++) {
        const p = proteins[pi];
        const d = alignmentData[p.accession];
        const pct = d ? d.matchPct : 0;
        pctParts.push(`${p.accession}: ${pct}%`);
    }
    showToast(t('toast.alignComplete') + ' · ' + pctParts.join(' · '), 'success');

    // 显示保守性着色按钮
    const conservationBtn = document.getElementById('btn-conservation');
    if (conservationBtn) conservationBtn.style.display = '';
    const conDD = document.getElementById('btn-conservation-dd');
    if (conDD) conDD.style.display = '';
    viewer._clampScroll();
    viewer.fitToView();
    showAlignmentControls();
}

// ====== 活性位点锚定局部比对 (Smith-Waterman)
function smithWaterman(refSeq, querySeq, refRegionLen) {
    // 返回 { score, refStart, refEnd, qryStart, qryEnd, refAligned, qryAligned, matchPct }
    // 仿射gap Smith-Waterman：高 match + 低 gap 惩罚
    const n = refSeq.length, m = querySeq.length;
    if (n === 0 || m === 0) return null;

    const MATCH = 3, MISMATCH = -2, GAP_OPEN = -8, GAP_EXTEND = -2;
    const M = Array(n + 1).fill(null).map(() => new Float64Array(m + 1));
    const I = Array(n + 1).fill(null).map(() => new Float64Array(m + 1));
    const D = Array(n + 1).fill(null).map(() => new Float64Array(m + 1));
    const tbM = Array(n + 1).fill(null).map(() => new Uint8Array(m + 1));
    const tbI = Array(n + 1).fill(null).map(() => new Uint8Array(m + 1));
    const tbD = Array(n + 1).fill(null).map(() => new Uint8Array(m + 1));

    let maxScore = 0, maxI = 0, maxJ = 0, maxState = 0;
    for (let i = 1; i <= n; i++) {
        for (let j = 1; j <= m; j++) {
            const s = refSeq[i - 1] === querySeq[j - 1] ? MATCH : MISMATCH;
            // M
            const mDiag = M[i - 1][j - 1] + s;
            const iDiag = I[i - 1][j - 1] + s;
            const dDiag = D[i - 1][j - 1] + s;
            const mBest = Math.max(0, mDiag, iDiag, dDiag);
            if (mBest === 0) { M[i][j] = 0; tbM[i][j] = 3; }
            else {
                M[i][j] = mBest;
                tbM[i][j] = mBest === mDiag ? 0 : (mBest === iDiag ? 1 : 2);
                if (mBest > maxScore) { maxScore = mBest; maxI = i; maxJ = j; maxState = 0; }
            }
            // I (gap in query)
            const iOpen = M[i - 1][j] + GAP_OPEN;
            const iExt = I[i - 1][j] + GAP_EXTEND;
            const iBest = Math.max(0, iOpen, iExt);
            if (iBest === 0) { I[i][j] = 0; tbI[i][j] = 3; }
            else { I[i][j] = iBest; tbI[i][j] = iBest === iOpen ? 0 : 1; }
            // D (gap in ref)
            const dOpen = M[i][j - 1] + GAP_OPEN;
            const dExt = D[i][j - 1] + GAP_EXTEND;
            const dBest = Math.max(0, dOpen, dExt);
            if (dBest === 0) { D[i][j] = 0; tbD[i][j] = 3; }
            else { D[i][j] = dBest; tbD[i][j] = dBest === dOpen ? 0 : 1; }
        }
    }

    if (maxScore === 0) return null;

    // Traceback from best cell
    const refAligned = [], qryAligned = [];
    let i = maxI, j = maxJ, state = maxState;
    while (i > 0 && j > 0) {
        let val;
        if (state === 0) val = M[i][j]; else if (state === 1) val = I[i][j]; else val = D[i][j];
        if (val <= 0) break;

        if (state === 0) {
            const prev = tbM[i][j];
            if (prev === 3) break;
            refAligned.push(refSeq[i-1]); qryAligned.push(querySeq[j-1]);
            i--; j--; state = prev;
        } else if (state === 1) {
            const prev = tbI[i][j];
            if (prev === 3) break;
            refAligned.push(refSeq[i-1]); qryAligned.push('-');
            i--; state = prev === 0 ? 0 : 1;
        } else {
            const prev = tbD[i][j];
            if (prev === 3) break;
            refAligned.push('-'); qryAligned.push(querySeq[j-1]);
            j--; state = prev === 0 ? 0 : 2;
        }
    }
    const refStart = i, qryStart = j;
    const refEnd = maxI - 1, qryEnd = maxJ - 1;
    refAligned.reverse(); qryAligned.reverse();

    // 计算 matchPct：基于 refRegionLen（选定区域的长度）
    // 这样低相似度序列不会只取 1-2 个残基然后显示 100%
    const ra = refAligned.join(''), qa = qryAligned.join('');
    let matches = 0, total = 0;
    for (let k = 0; k < ra.length; k++) {
        if (ra[k] !== '-' && qa[k] !== '-') { total++; if (ra[k] === qa[k]) matches++; }
    }
    // 如果 total 太小（< refRegionLen 的 1/3），用区域长度做分母
    const effectiveTotal = Math.max(total, refRegionLen > 0 ? Math.round(refRegionLen * 0.4) : total);
    const matchPct = effectiveTotal > 0 ? Math.round(matches / effectiveTotal * 100) : 0;

    return { score: maxScore, refStart, refEnd, qryStart, qryEnd, refAligned: ra, qryAligned: qa, matchPct, alnLen: ra.length };
}

// ============================================
// 9d. 交互式局部比对（框选区域）
// ============================================
function alignSelectedRegion() {
    if (proteins.length < 2 || seqSelection.pIdx < 0 || seqSelection.start < 0 || seqSelection.end < 0) {
        showToast(t('toast.selectRegionFirst'), 'warn');
        return;
    }

    // 如果没有对齐过，先自动对齐
    if (!alignmentData || Object.keys(alignmentData).length < 2) {
        showToast(t('toast.aligning'), 'info');
        autoAlignSequences();
        setTimeout(() => showToast(t('toast.reselectRegion'), 'info'), 100);
        return;
    }

    const selProtein = proteins[seqSelection.pIdx];
    const start = seqSelection.start;
    const end = seqSelection.end;
    const regionLen = end - start + 1;
    if (regionLen < 5) {
        showToast(t('toast.regionTooSmall'), 'warn');
        return;
    }

    // SW 找每条序列的最佳匹配区域
    const refSubSeq = selProtein.sequence.substring(start, end + 1);
    const results = [];

    for (let pi = 0; pi < proteins.length; pi++) {
        const query = proteins[pi];
        if (pi === seqSelection.pIdx || query.isWorkingSeq) continue;

        const swResult = smithWaterman(refSubSeq, query.sequence, regionLen);
        if (swResult) {
            results.push({
                accession: query.accession,
                start: swResult.qryStart + 1,
                end: swResult.qryEnd + 1,
                matchPct: swResult.matchPct,
                score: swResult.score,
                alnLen: swResult.alnLen,
            });
        }
    }

    if (results.length === 0) {
        showToast(t('toast.localAlignNoMatch'), 'warn');
        return;
    }

    // 画布高亮
    showActiveRegion = true;
    activeSiteAlignResults = {
        region: { refStart: start + 1, refEnd: end + 1, protein: selProtein.accession },
        queries: results,
    };
    viewer.markDirty();

    // 模态框
    let html = `<div style="padding:16px;max-height:70vh;overflow-y:auto;">`;
    html += `<h3 style="color:var(--accent);margin:0 0 4px 0;" data-i18n="dialog.localAlign">${t('dialog.localAlign')}</h3>`;
    html += `<div style="font-size:13px;color:var(--fg2);margin-bottom:12px;">`;
    html += `<b>${selProtein.accession}</b> ${start}–${end} (${regionLen} aa) · Smith-Waterman</div>`;
    html += `<div style="margin-bottom:12px;padding:10px;background:var(--bg2);border-radius:6px;border:1px solid var(--border);font-family:JetBrains Mono,monospace;font-size:12px;word-break:break-all;"><span style="color:var(--accent)">${refSubSeq.substring(0, 80)}</span>${refSubSeq.length > 80 ? '<span style="color:var(--muted)">…</span>' : ''}</div>`;
    for (const r of results) {
        const color = r.matchPct > 80 ? 'var(--accent)' : r.matchPct > 50 ? '#f59e0b' : 'var(--danger)';
        html += `<div style="margin-bottom:8px;padding:10px;background:var(--bg2);border-radius:6px;border:1px solid var(--border);">
          <div style="display:flex;justify-content:space-between;"><b>${r.accession}</b><span style="color:${color};font-weight:600;">${r.matchPct}%</span></div>
          <div style="font-size:12px;color:var(--fg2);margin-top:2px;">位置 ${r.start}–${r.end} · SW 得分 ${r.score} · 对齐 ${r.alnLen} aa</div></div>`;
    }
    html += `</div>`;
    document.getElementById('modal-title').textContent = t('dialog.localAlign');
    document.getElementById('sim-matrix-container').innerHTML = html;
    document.getElementById('modal-overlay').classList.add('open');
    window._activeModalType = 'localAlign';
    window._activeModalTitleKey = 'dialog.localAlign';
    clearSelection();
}

// ============================================
// 9e. 序列差异列表 (Feature D)
// ============================================
function showDiffTable() {
    if (proteins.length < 2) {
        showToast(t('toast.need2seqs'), 'warn');
        return;
    }

    const ref = proteins[0];
    const refDP = alignmentData[ref.accession]?.displayPos;
    let html = `<div style="padding:16px;max-height:75vh;overflow-y:auto;font-size:13px;">`;
    html += `<h3 style="color:var(--fg);margin:0 0 4px 0;">${t('dialog.diffList')}</h3>`;
    html += `<p style="color:var(--fg2);margin-bottom:12px;">${t('dialog.refSeq')}: <b>${ref.accession}</b> (${ref.sequence.length} aa) · ${t('dialog.diffDesc')}</p>`;

    for (let pi = 1; pi < proteins.length; pi++) {
        const qry = proteins[pi];
        const qAlign = alignmentData[qry.accession];
        const offset = sequenceAlignment[qry.accession] || 0;
        const diffs = [];

        if (qAlign && qAlign.refPos) {
            // 使用 NW 比对数据
            for (let i = 0; i < qAlign.refPos.length; i++) {
                const refIdx = qAlign.refPos[i];
                if (refIdx < 0) {
                    // 插入：找到它前面最近一个对齐的 ref 位置
                    let prevRef = 0;
                    for (let b = i - 1; b >= 0; b--) {
                        if (qAlign.refPos[b] >= 0) { prevRef = qAlign.refPos[b] + 1; break; }
                    }
                    const insPos = prevRef === 0 ? '1' : (prevRef + '-' + (prevRef + 1));
                    diffs.push({ pos: insPos, ref: '—', qry: qry.sequence[i], type: 'insertion' });
                } else if (refIdx < ref.sequence.length) {
                    if (qry.sequence[i] !== ref.sequence[refIdx]) {
                        diffs.push({ pos: refIdx + 1, ref: ref.sequence[refIdx], qry: qry.sequence[i], type: 'substitution' });
                    }
                }
            }
            // 检查 ref 中有但 query 没有的残基（gap in query = deletion）
            const qrySet = new Set(qAlign.refPos.filter(r => r >= 0));
            for (let ri = 0; ri < ref.sequence.length; ri++) {
                if (!qrySet.has(ri)) {
                    diffs.push({ pos: ri + 1, ref: ref.sequence[ri], qry: '—', type: 'deletion' });
                }
            }
        } else {
            // 使用简单偏移
            for (let i = 0; i < qry.sequence.length && i + offset < ref.sequence.length; i++) {
                const ri = i + offset;
                if (ri < 0) continue;
                if (qry.sequence[i] !== ref.sequence[ri]) {
                    diffs.push({ pos: ri + 1, ref: ref.sequence[ri], qry: qry.sequence[i], type: 'substitution' });
                }
            }
            if (offset > 0) {
                for (let i = 0; i < offset && i < ref.sequence.length; i++) {
                    diffs.push({ pos: i + 1, ref: ref.sequence[i], qry: '—', type: 'deletion' });
                }
            }
        }

        diffs.sort((a, b) => a.pos - b.pos);

        html += `<div style="margin-bottom:14px;padding:12px;background:var(--bg2);border-radius:6px;border:1px solid var(--border);">`;
        html += `<div style="font-weight:600;color:var(--fg);font-size:14px;margin-bottom:6px;">${qry.accession}`;
        html += ` <span style="font-weight:400;color:var(--fg2);font-size:12px;">${diffs.length} ${t('dialog.diffSites')}</span></div>`;

        if (diffs.length === 0) {
            html += `<div style="color:var(--accent);font-size:13px;">✅ ${t('dialog.identical')}</div>`;
        } else if (diffs.length > 200) {
            html += `<div style="color:var(--muted);font-size:12px;">${t('dialog.tooManyDiffs')} (${diffs.length})，${t('dialog.showFirst200')}</div>`;
            html += buildDiffTable(diffs.slice(0, 200));
        } else {
            html += buildDiffTable(diffs);
        }
        html += `</div>`;
    }
    html += `</div>`;
    document.getElementById('modal-title').textContent = t('dialog.diffList');
    document.getElementById('sim-matrix-container').innerHTML = html;
    document.getElementById('modal-overlay').classList.add('open');
    window._activeModalType = 'diffList';
    window._activeModalTitleKey = 'dialog.diffList';
}

function buildDiffTable(diffs) {
    let html = `<div style="max-height:300px;overflow-y:auto;font-family:JetBrains Mono,monospace;font-size:12px;">`;
    html += `<table style="width:100%;border-collapse:collapse;">`;
    html += `<thead><tr style="position:sticky;top:0;background:var(--bg2);">
        <th style="padding:4px 8px;text-align:left;color:var(--muted);border-bottom:1px solid var(--border);">${t('dialog.colPos')}</th>
        <th style="padding:4px 8px;text-align:center;color:var(--muted);border-bottom:1px solid var(--border);">${t('dialog.colRef')}</th>
        <th style="padding:4px 8px;text-align:center;color:var(--muted);border-bottom:1px solid var(--border);">${t('dialog.colVar')}</th>
        <th style="padding:4px 8px;text-align:left;color:var(--muted);border-bottom:1px solid var(--border);">${t('dialog.colType')}</th>
    </tr></thead><tbody>`;
    for (const d of diffs) {
        const typeColor = d.type === 'substitution' ? '#f59e0b' : d.type === 'deletion' ? '#ef4444' : '#3b82f6';
        const typeLabel = d.type === 'substitution' ? t('featType.replacement') : d.type === 'deletion' ? t('featType.deletion') : t('featType.insertion');
        html += `<tr>
            <td style="padding:3px 8px;color:var(--fg2);">${d.pos}</td>
            <td style="padding:3px 8px;text-align:center;color:var(--accent);">${d.ref}</td>
            <td style="padding:3px 8px;text-align:center;color:${d.qry === '—' ? 'var(--muted)' : 'var(--danger)'};">${d.qry}</td>
            <td style="padding:3px 8px;color:${typeColor};">${typeLabel}</td>
        </tr>`;
    }
    html += `</tbody></table></div>`;
    return html;
}

// ============================================
// 9f. 比对质量报告
// ============================================
function showAlignmentReport() {
    if (proteins.length < 2) {
        showToast(t('toast.need2seqs'), 'warn');
        return;
    }

    const ref = proteins[0];
    const refSeq = ref.sequence;
    const seqLen = refSeq.length;
    let html = `<div style="padding:16px;max-height:75vh;overflow-y:auto;font-size:13px;">`;
    html += `<h3 style="color:var(--fg);margin:0 0 4px 0;">🔍 ${t('dialog.alignReport')}</h3>`;
    html += `<p style="color:var(--fg2);margin-bottom:12px;">${t('dialog.refSeq')}: <b>${ref.accession}</b> (${seqLen} aa) · ${proteins.length - 1} ${t('dialog.querySeqs')}</p>`;

    // 全局统计
    let totalIdentical = 0, totalPositions = 0;
    const conservationBuckets = { high: 0, mid: 0, low: 0 };

    // 对每个 ref 位置计算保守度
    for (let ri = 0; ri < seqLen; ri++) {
        let matches = 0, total = 0;
        for (let pi = 1; pi < proteins.length; pi++) {
            const q = proteins[pi];
            const qAlign = alignmentData[q.accession];
            let qIdx = -1;
            if (qAlign && qAlign.refPos) {
                for (let qi = 0; qi < qAlign.refPos.length; qi++) {
                    if (qAlign.refPos[qi] === ri) { qIdx = qi; break; }
                }
            } else {
                const off = sequenceAlignment[q.accession] || 0;
                qIdx = ri - off;
            }
            if (qIdx >= 0 && qIdx < q.sequence.length) {
                total++;
                if (q.sequence[qIdx] === refSeq[ri]) matches++;
            }
        }
        if (total > 0) {
            totalPositions++;
            const pct = matches / total;
            if (pct >= 0.8) { conservationBuckets.high++; totalIdentical++; }
            else if (pct >= 0.5) conservationBuckets.mid++;
            else conservationBuckets.low++;
        }
    }

    const overallPct = totalPositions > 0 ? Math.round(totalIdentical / totalPositions * 100) : 0;
    let grade, gradeColor;
    if (overallPct >= 80) { grade = t('align.grade.excellent'); gradeColor = '#22c55e'; }
    else if (overallPct >= 60) { grade = t('align.grade.good'); gradeColor = '#f59e0b'; }
    else if (overallPct >= 40) { grade = t('align.grade.fair'); gradeColor = '#f97316'; }
    else { grade = t('align.grade.poor'); gradeColor = '#ef4444'; }

    // 总结卡片
    html += `<div style="display:flex;gap:12px;margin-bottom:14px;flex-wrap:wrap;">`;
    html += `<div style="flex:1;min-width:120px;padding:12px;background:var(--bg2);border-radius:8px;border:1px solid var(--border);text-align:center;">
        <div style="font-size:28px;font-weight:700;color:${gradeColor};">${grade}</div>
        <div style="font-size:11px;color:var(--muted);margin-top:4px;">${t('align.overallScore')}</div></div>`;
    html += `<div style="flex:1;min-width:100px;padding:12px;background:var(--bg2);border-radius:8px;border:1px solid var(--border);text-align:center;">
        <div style="font-size:24px;font-weight:600;color:var(--fg);">${overallPct}%</div>
        <div style="font-size:11px;color:var(--muted);margin-top:4px;">${t('align.identity')}</div></div>`;
    html += `<div style="flex:1;min-width:100px;padding:12px;background:var(--bg2);border-radius:8px;border:1px solid var(--border);text-align:center;">
        <div style="font-size:24px;font-weight:600;color:var(--accent);">${conservationBuckets.high}</div>
        <div style="font-size:11px;color:var(--muted);margin-top:4px;">${t('align.highCons')}</div></div>`;
    html += `<div style="flex:1;min-width:100px;padding:12px;background:var(--bg2);border-radius:8px;border:1px solid var(--border);text-align:center;">
        <div style="font-size:24px;font-weight:600;color:var(--danger);">${conservationBuckets.low}</div>
        <div style="font-size:11px;color:var(--muted);margin-top:4px;">${t('align.lowCons')}</div></div>`;
    html += `</div>`;

    // 保守性分布条
    const highPct = totalPositions > 0 ? Math.round(conservationBuckets.high / totalPositions * 100) : 0;
    const midPct = totalPositions > 0 ? Math.round(conservationBuckets.mid / totalPositions * 100) : 0;
    const lowPct = totalPositions > 0 ? Math.round(conservationBuckets.low / totalPositions * 100) : 0;
    html += `<div style="margin-bottom:14px;padding:10px;background:var(--bg2);border-radius:6px;border:1px solid var(--border);">`;
    html += `<div style="font-size:12px;color:var(--fg2);margin-bottom:6px;">${t('align.consDistribution')} (${totalPositions}${t('align.alignedPositions')})</div>`;
    html += `<div style="display:flex;height:20px;border-radius:4px;overflow:hidden;">`;
    html += `<div style="flex:${highPct};background:#22c55e;display:flex;align-items:center;justify-content:center;font-size:10px;color:#fff;font-weight:600;${highPct < 10 ? 'min-width:4px' : ''}">${highPct > 8 ? highPct + '%' : ''}</div>`;
    html += `<div style="flex:${midPct};background:#f59e0b;display:flex;align-items:center;justify-content:center;font-size:10px;color:#fff;font-weight:600;${midPct < 10 ? 'min-width:4px' : ''}">${midPct > 8 ? midPct + '%' : ''}</div>`;
    html += `<div style="flex:${lowPct};background:#ef4444;display:flex;align-items:center;justify-content:center;font-size:10px;color:#fff;font-weight:600;${lowPct < 10 ? 'min-width:4px' : ''}">${lowPct > 8 ? lowPct + '%' : ''}</div>`;
    html += `</div>`;
    html += `<div style="display:flex;justify-content:space-between;font-size:10px;color:var(--muted);margin-top:3px;">
        <span>🟢 ≥80% (${conservationBuckets.high})</span>
        <span>🟡 50-80% (${conservationBuckets.mid})</span>
        <span>🔴 &lt;50% (${conservationBuckets.low})</span>
    </div></div>`;

    // 每条序列详细统计
    html += `<div style="font-size:13px;font-weight:600;color:var(--fg);margin-bottom:8px;">${t('align.perSeqStats')}</div>`;
    for (let pi = 1; pi < proteins.length; pi++) {
        const q = proteins[pi];
        const qAlign = alignmentData[q.accession];
        const off = sequenceAlignment[q.accession] || 0;
        let matchCount = 0, totalCount = 0, gapCount = 0, gapLen = 0, maxGap = 0;

        if (qAlign && qAlign.refPos) {
            const gapRuns = [];
            let curGap = 0;
            for (let qi = 0; qi < qAlign.refPos.length; qi++) {
                const r = qAlign.refPos[qi];
                if (r < 0) { curGap++; }
                else {
                    if (curGap > 0) { gapRuns.push(curGap); gapLen += curGap; maxGap = Math.max(maxGap, curGap); gapCount++; curGap = 0; }
                    if (r < refSeq.length) { totalCount++; if (q.sequence[qi] === refSeq[r]) matchCount++; }
                }
            }
            if (curGap > 0) { gapRuns.push(curGap); gapLen += curGap; maxGap = Math.max(maxGap, curGap); gapCount++; }
            // 也要统计 ref 有但 query 无的缺失
            const qrySet = new Set(qAlign.refPos.filter(r => r >= 0));
            let delRuns = [], curDel = 0;
            for (let ri = 0; ri < refSeq.length; ri++) {
                if (!qrySet.has(ri)) { curDel++; }
                else { if (curDel > 0) { delRuns.push(curDel); curDel = 0; } }
            }
            if (curDel > 0) delRuns.push(curDel);
            gapCount += delRuns.length;
            gapLen += delRuns.reduce((a, b) => a + b, 0);
            delRuns.forEach(d => maxGap = Math.max(maxGap, d));
        } else {
            // 简单偏移模式
            for (let i = 0; i < q.sequence.length && i + off < refSeq.length; i++) {
                const ri = i + off;
                if (ri >= 0) { totalCount++; if (q.sequence[i] === refSeq[ri]) matchCount++; }
            }
            if (off > 0) { gapCount = 1; gapLen = off; maxGap = off; }
        }

        const pct = totalCount > 0 ? Math.round(matchCount / totalCount * 100) : 0;
        const color = pct > 80 ? 'var(--accent)' : pct > 50 ? '#f59e0b' : 'var(--danger)';
        html += `<div style="margin-bottom:8px;padding:10px;background:var(--bg2);border-radius:6px;border:1px solid var(--border);">`;
        html += `<div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:4px;">`;
        html += `<span style="font-weight:600;color:var(--fg);font-size:13px;">${q.accession}</span>`;
        html += `<span style="color:${color};font-weight:600;">${pct}%</span></div>`;
        html += `<div style="display:flex;gap:12px;font-size:12px;color:var(--fg2);flex-wrap:wrap;">`;
        html += `<span>${t('align.alignedResidues')}: ${totalCount}</span>`;
        html += `<span>${t('align.match')}: ${matchCount}</span>`;
        html += `<span>${t('align.mismatch')}: ${totalCount - matchCount}</span>`;
        html += `<span>${t('align.gap')} ${t('align.regions')}: ${gapCount}</span>`;
        html += `<span>${t('align.maxGap')}: ${maxGap} aa</span>`;
        html += `<span>${t('align.gapTotal')}: ${gapLen} aa</span>`;
        html += `</div></div>`;
    }

    html += `<p style="color:var(--muted);font-size:11px;margin:8px 0 0;">💡 ${t('align.reportHint')}</p>`;

    // ====== 列同步冲突检测 ======
    let conflictCols = 0, totalCols = 0, maxConflict = 0;
    for (const p of proteins) {
        const d = alignmentData[p.accession];
        if (!d || !d.displayPos || d.displayPos.length === 0) continue;
        const colCount = {};
        for (let ci = 0; ci < d.displayPos.length; ci++) {
            const col = d.displayPos[ci];
            if (!colCount[col]) colCount[col] = 0;
            colCount[col]++;
        }
        totalCols = Math.max(totalCols, d.cols || 0);
        for (const col of Object.keys(colCount)) {
            const c = parseInt(col);
            if (colCount[col] > 1) {
                conflictCols++;
                maxConflict = Math.max(maxConflict, colCount[col] - 1);
            }
        }
    }
    if (totalCols > 0) {
        const conflictPct = (conflictCols / totalCols * 100).toFixed(1);
        const isClean = conflictCols === 0;
        html += `<div style="margin-top:12px;padding:10px;background:var(--bg2);border-radius:6px;border:1px solid ${isClean ? 'rgba(34,197,94,0.3)' : 'rgba(239,68,68,0.3)'};">`;
        html += `<div style="display:flex;align-items:center;gap:8px;">`;
        html += `<span style="font-size:16px;">${isClean ? '✅' : '⚠️'}</span>`;
        html += `<span style="font-size:13px;font-weight:600;color:${isClean ? '#22c55e' : '#ef4444'};">${t('align.colSyncQuality')}</span>`;
        if (isClean) {
            html += `<span style="font-size:12px;color:var(--fg2);">${totalCols} ${t('dialog.colsClean')}</span>`;
        } else {
            html += `<span style="font-size:12px;color:var(--fg2);">${totalCols} ${t('dialog.colsConflict')} ${conflictCols} ${t('dialog.conflictCols')}（${conflictPct}%），${t('dialog.mostExtra')} ${maxConflict} ${t('copybar.residues')}</span>`;
            html += `<span style="font-size:11px;color:var(--muted);margin-left:4px;">${t('dialog.suggestRealign')}</span>`;
        }
        html += `</div></div>`;
    }

    html += `</div>`;
    document.getElementById('modal-title').textContent = t('dialog.alignReport');
    document.getElementById('sim-matrix-container').innerHTML = html;
    document.getElementById('modal-overlay').classList.add('open');
    window._activeModalType = 'alignReport';
    window._activeModalTitleKey = 'dialog.alignReport';
}

// ============================================
// 9g. 导出对齐FASTA
// ============================================


function showToast(msg, type) {
    const existing = document.getElementById('toast-msg');
    if (existing) existing.remove();
    const colors = { success: 'var(--accent)', warn: '#f59e0b', error: '#ef4444' };
    const el = document.createElement('div');
    el.id = 'toast-msg';
    el.textContent = msg;
    Object.assign(el.style, {
        position: 'fixed', bottom: '24px', left: '50%', transform: 'translateX(-50%)',
        padding: '12px 28px', borderRadius: '10px', background: 'var(--glass-card-96)',
        border: `1px solid ${colors[type] || 'var(--accent)'}44`,
        backdropFilter: 'blur(12px)', color: 'var(--fg)', fontSize: '14px',
        fontWeight: '600', zIndex: '10000', boxShadow: '0 4px 24px var(--shadow-lg)',
        borderLeft: `3px solid ${colors[type] || 'var(--accent)'}`,
        animation: 'fadeIn 0.2s ease',
    });
    document.body.appendChild(el);
    setTimeout(() => { el.style.opacity = '0'; el.style.transition = 'opacity 0.3s'; setTimeout(() => el.remove(), 400); }, 2500);
}

// ============================================
// 10. 初始化
// ============================================
function init() {
    // 全局未捕获异常处理
    window.addEventListener('unhandledrejection', e => {
        if (e.reason?.message?.includes('abort') || e.reason?.name === 'AbortError') return;
        console.warn('未捕获的 Promise 错误:', e.reason);
    });

    const canvas = document.getElementById('main-canvas');
    viewer = new ProteinViewer(canvas);
    viewer.start();
    setupFileUpload();
    setupDragReorder();
    buildLegend();
    updateProteinList();

    // AI 助手面板展开/收起时自动调整画布大小
    const aiPanel = document.getElementById('ai-panel');
    if (aiPanel) {
        aiPanel.addEventListener('transitionend', () => {
            if (viewer) viewer._resize();
        });
    }

    document.addEventListener('keydown', e => {
        // 重要：如果焦点在输入框/多行输入框/密码框里，跳过画布快捷键
        const tag = document.activeElement?.tagName;
        if (tag === 'INPUT' || tag === 'TEXTAREA') return;
        if (e.key === '+' || e.key === '=') { viewer.zoomIn(); e.preventDefault(); }
        if (e.key === '-') { viewer.zoomOut(); e.preventDefault(); }
        if (e.key === 'Escape') { closeDetailPanel(); document.getElementById('modal-overlay').classList.remove('open'); closeAlignmentControls(); clearSelection(); }
        if (e.key === 'f' || e.key === 'F') { viewer.fitToView(); }
        if ((e.ctrlKey || e.metaKey) && e.key === 'z' && !e.shiftKey) { e.preventDefault(); undo(); }
        if ((e.ctrlKey || e.metaKey) && ((e.code === 'KeyZ' && e.shiftKey) || e.key === 'y' || e.key === 'Y')) { e.preventDefault(); redo(); }
    });
}

// ====== 隐藏区域对话框 ======
function showHideRegionDialog() {
    const modal = document.getElementById('modal-overlay');
    document.getElementById('modal-title').textContent = t('feat.hideRangeTitle');
    const html = `
        <div style="padding:16px;">
            <label for="hide-range-protein" style="display:block;margin-bottom:6px;font-size:13px;color:var(--fg2);" data-i18n="feat.hideRangeProtein">${t('feat.hideRangeProtein')}</label>
            <select id="hide-range-protein" style="width:100%;padding:8px;margin-bottom:12px;background:var(--bg2);border:1px solid var(--border2);border-radius:6px;color:var(--fg);font-size:13px;">
                ${proteins.map(p => `<option value="${escapeHtml(p.accession)}">${escapeHtml(p.accession)} — ${escapeHtml(p.name || '')}</option>`).join('')}
            </select>
            <div style="display:flex;gap:8px;margin-bottom:12px;">
                <div style="flex:1;">
                    <label for="hide-range-start" style="display:block;margin-bottom:4px;font-size:12px;color:var(--fg2);" data-i18n="feat.hideRangeStart">${t('feat.hideRangeStart')}</label>
                    <input type="number" id="hide-range-start" min="1" style="width:100%;padding:8px;background:var(--bg2);border:1px solid var(--border2);border-radius:6px;color:var(--fg);font-size:13px;box-sizing:border-box;">
                </div>
                <div style="flex:1;">
                    <label for="hide-range-end" style="display:block;margin-bottom:4px;font-size:12px;color:var(--fg2);" data-i18n="feat.hideRangeEnd">${t('feat.hideRangeEnd')}</label>
                    <input type="number" id="hide-range-end" min="1" style="width:100%;padding:8px;background:var(--bg2);border:1px solid var(--border2);border-radius:6px;color:var(--fg);font-size:13px;box-sizing:border-box;">
                </div>
            </div>
            <button onclick="doHideRegion()" style="width:100%;padding:10px;background:var(--accent-bg-light);border:1px solid var(--accent-border-light);border-radius:6px;color:var(--accent);font-size:13px;font-weight:600;cursor:pointer;"><i class="fas fa-eye-slash"></i> <span data-i18n="feat.hideRangeBtn">${t('feat.hideRangeBtn')}</span></button>
        </div>`;
    document.getElementById('sim-matrix-container').innerHTML = html;
    modal.classList.add('open');
    window._activeModalType = 'hideRegion';
    window._activeModalTitleKey = 'feat.hideRangeTitle';
}

function doHideRegion() {
    const acc = document.getElementById('hide-range-protein').value;
    const start = parseInt(document.getElementById('hide-range-start').value);
    const end = parseInt(document.getElementById('hide-range-end').value);
    if (!acc || isNaN(start) || isNaN(end) || start < 1 || end < 1) {
        showToast(t('toast.invalidRange'), 'warn');
        return;
    }
    const p = proteins.find(x => x.accession === acc);
    if (!p) { showToast(t('toast.proteinNotFound'), 'error'); return; }
    if (start > p.sequence.length || end > p.sequence.length) {
        showToast(t('toast.coordOutOfRange').replace('{n}', p.sequence.length), 'warn');
        return;
    }
    // 模拟框选后隐藏（转换为 0-based 内部坐标）
    const s = Math.min(start, end) - 1;
    const e = Math.max(start, end) - 1;
    closeModal();
    // 直接在 hideSelectedRegion 的代码逻辑上操作
    if (!hiddenRanges[acc]) hiddenRanges[acc] = [];
    const totalHidden = [...hiddenRanges[acc], [s, e]].reduce((n, [ss, ee]) => n + (ee - ss + 1), 0);
    if (totalHidden >= p.sequence.length) { showToast(t('toast.cannotHideAll'), 'warn'); return; }
    if (typeof pushUndoState === 'function') pushUndoState();
    _globalEmptyCache = null;
    hiddenRanges[acc].push([s, e]);
    hiddenRanges[acc].sort((a, b) => a[0] - b[0]);
    const merged = [];
    for (const r of hiddenRanges[acc]) {
        const last = merged[merged.length - 1];
        if (last && r[0] <= last[1] + 1) last[1] = Math.max(last[1], r[1]);
        else merged.push([...r]);
    }
    hiddenRanges[acc] = merged;
    if (viewer) { viewer._heatCache = null; viewer.markDirty(); viewer.render(); }
    showToast(t('toast.regionHidden') + ' ' + acc + ' ' + (s + 1) + '-' + (e + 1), 'success', 2000);
}

// ====== 特征类型展示对话框 ======
// 所有已知特征类型分类
const KNOWN_FEATURE_TYPES = {
    'region': ['Chain', 'Domain', 'Region', 'Coiled coil', 'Transmembrane', 'Topological domain',
               'Intramembrane', 'Repeat', 'Zinc finger', 'Signal peptide', 'Propeptide', 'Peptide',
               'Compositional bias', 'Motif'],
    'point': ['Active site', 'Binding site', 'Site', 'Metal binding', 'Modified residue',
              'Lipidation', 'Glycosylation', 'Disulfide bond', 'Cross-link'],
    'manual': ['标签', '替换', '缺失', '截断', 'ncAA'],
};

function showFeatureTypeDialog() {
    const hidden = window._hiddenFeatureTypes || new Set();
    // 中文翻译
    const typeNames = {
        'Chain': '多肽链', 'Domain': '结构域', 'Region': '区域', 'Coiled coil': '卷曲螺旋',
        'Transmembrane': '跨膜区', 'Topological domain': '拓扑结构域', 'Intramembrane': '膜内区',
        'Repeat': '重复', 'Zinc finger': '锌指', 'Signal peptide': '信号肽',
        'Propeptide': '前肽', 'Peptide': '肽段', 'Compositional bias': '组成偏向', 'Motif': '基序',
        'Active site': '活性位点', 'Binding site': '结合位点', 'Site': '位点',
        'Metal binding': '金属结合', 'Modified residue': '修饰残基', 'Lipidation': '脂化',
        'Glycosylation': '糖基化', 'Disulfide bond': '二硫键', 'Cross-link': '交联',
        '标签': '标签', '替换': '替换', '缺失': '缺失', '截断': '截断', 'ncAA': '非天然氨基酸',
    };
    const typeNamesEn = {
        '标签': 'Tag', '替换': 'Replacement', '缺失': 'Deletion', '截断': 'Truncation', 'ncAA': 'ncAA',
    };
    const isZh = (typeof currentLang === 'function' ? currentLang() : 'zh') === 'zh';
    const catLabels = isZh
        ? { region: '📐 区域特征', point: '📍 点位特征', manual: '✏️ 手动特征' }
        : { region: '📐 Region', point: '📍 Point', manual: '✏️ Manual' };
    let html = '<div style="padding:16px;display:flex;flex-direction:column;max-height:60vh;"><p style="font-size:13px;color:var(--fg2);margin-bottom:12px;">' + t('feat.typeVisDesc') + '</p>';
    html += '<div style="flex:1;overflow-y:auto;column-count:2;column-gap:20px;">';
    for (const [cat, types] of Object.entries(KNOWN_FEATURE_TYPES)) {
        const catLabel = catLabels[cat];
        html += '<div style="break-inside:avoid;margin-bottom:8px;"><div style="font-weight:600;font-size:12px;color:var(--fg);margin-bottom:4px;">' + catLabel + '</div>';
        for (const type of types) {
            const isHidden = hidden.has(type);
            const displayName = isZh ? (typeNames[type] || type) : (typeNamesEn[type] || type);
            html += '<label style="display:flex;align-items:center;gap:4px;margin-bottom:2px;padding:2px 4px;border-radius:3px;cursor:pointer;font-size:11px;color:var(--fg2);">'
                + '<input type="checkbox" ' + (isHidden ? '' : 'checked') + ' data-feat-type="' + type + '" style="width:12px;height:12px;cursor:pointer;">'
                + '<span>' + displayName + '</span></label>';
        }
        html += '</div>';
    }
    html += '</div>'; // end scrollable
    html += '<div style="margin-top:12px;padding-top:12px;border-top:1px solid var(--border);display:flex;gap:8px;flex-shrink:0;">'
        + '<button onclick="applyFeatureTypeVisibility()" style="flex:1;padding:10px;background:var(--accent-bg-light);border:1px solid var(--accent-border-light);border-radius:6px;color:var(--accent);font-size:13px;font-weight:600;cursor:pointer;"><i class="fas fa-check"></i> ' + t('feat.confirm') + '</button>'
        + '<button onclick="closeModal()" style="flex:1;padding:10px;background:var(--bg2);border:1px solid var(--border2);border-radius:6px;color:var(--fg2);font-size:13px;cursor:pointer;">' + t('copybar.cancel') + '</button></div>';
    html += '</div>';
    document.getElementById('modal-title').textContent = t('feat.typeVisTitle');
    document.getElementById('sim-matrix-container').innerHTML = html;
    document.getElementById('modal-overlay').classList.add('open');
    window._activeModalType = 'featureType';
    window._activeModalTitleKey = 'feat.typeVisTitle';
}

function applyFeatureTypeVisibility() {
    const hidden = new Set();
    document.querySelectorAll('[data-feat-type]').forEach(cb => {
        if (!cb.checked) hidden.add(cb.dataset.featType);
    });
    window._hiddenFeatureTypes = hidden;
    if (viewer) viewer.markDirty();
    closeModal();
    showToast(hidden.size > 0 ? '已隐藏 ' + hidden.size + ' 种特征类型' : '所有特征类型已显示', 'success');
}

// 检查某特征类型是否被用户隐藏
function isFeatureTypeHidden(type) {
    const hidden = window._hiddenFeatureTypes;
    if (!hidden || hidden.size === 0) return false;
    // 手动特征类型（标签/替换/缺失/截断/ncAA）通过关键词匹配
    if (type.startsWith('标签') || type === '替换' || type === '缺失' || type === '截断' || type.startsWith('ncAA')) {
        return hidden.has('标签') || hidden.has('替换') || hidden.has('缺失') || hidden.has('截断') || hidden.has('ncAA');
    }
    return hidden.has(type);
}

document.addEventListener('DOMContentLoaded', init);
