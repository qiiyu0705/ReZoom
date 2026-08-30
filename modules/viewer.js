// ====== ProteinViewer Kernklasse ======
// Extracted from monolithic build

// 快速位计数（替换 toString(2).split('1') 的性能优化）
function popcount(n) {
    n = n - ((n >> 1) & 0x55555555);
    n = (n & 0x33333333) + ((n >> 2) & 0x33333333);
    return (((n + (n >> 4)) & 0x0F0F0F0F) * 0x01010101) >> 24;
}

// 按底色亮度自动选取前景色（#ffffff 或 #0b0d13），取对比度更高的一侧。
// 背景：特征条含黄 #fbbf24、绿 #84cc16、橙 #fb923c 等亮色，原先条内文字与选中描边硬编码
// '#fff'，压在这些亮色底上对比度仅约 1.6–2.2:1，实际读不出。改用 WCAG 相对亮度判断：
// 亮底取深色、暗底取白色——只取决于底色本身，与界面处于深色还是浅色主题无关。
function pickOn(bgColor) {
    const m = /^#?([0-9a-f]{6})/i.exec(String(bgColor || '').trim());
    if (!m) return '#0b0d13';
    const n = parseInt(m[1], 16);
    const ch = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map(function (v) {
        const s = v / 255;
        return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
    });
    const L = 0.2126 * ch[0] + 0.7152 * ch[1] + 0.0722 * ch[2];
    const L_DARK = 0.00403;              // #0b0d13 的相对亮度
    const cWhite = 1.05 / (L + 0.05);    // 白 (L=1) 对底色的对比度
    const cDark = (L + 0.05) / (L_DARK + 0.05);
    return cWhite >= cDark ? '#ffffff' : '#0b0d13';
}

// 导出模式「应用缺失/截断」：预计算位置闭合映射
// 返回 { delSet, off }：delSet 为需要移除的残基索引集合；off[i] 为索引 i 之前（含）被移除的残基数，
// 渲染时所有位置向左压缩 off[i] 个残基宽度，使导出序列连续（真正的闭合压缩）。
function buildClosureMap(protein) {
    const delSet = new Set();
    for (const f of protein.features) {
        if (f.manual && (f.type === '缺失' || f.type === '截断' || f.type === 'del')) {
            for (let ai = f.start - 1; ai <= f.end - 1 && ai < protein.sequence.length; ai++) delSet.add(ai);
        }
    }
    const n = protein.sequence.length;
    const off = new Array(n).fill(0);
    let cum = 0;
    for (let i = 0; i < n; i++) {
        off[i] = cum;
        if (delSet.has(i)) cum++;
    }
    return { delSet, off };
}

// 闭合特征判定：与 buildClosureMap 同源——应用缺失/截断（导出闭合压缩）时这些特征会被移除，
// 故其区域条与标签槽药丸在闭合模式下不应再绘制（否则塌缩成错位小黑框）。
function isClosureFeature(f) {
    return !!(f && f.manual && (f.type === '缺失' || f.type === '截断' || f.type === 'del'));
}

// 画布泳道：点状特征参与渲染。无义标签间隔区的标记点 category='nonsense' 也在此渲染，
// 否则会被 region/point/bridge 三态过滤漏掉，导致「无义标签有斜纹块却无特征标记」。
// v1.1：无义标签默认剥离，仅当 rebuild INCLUDE_NONSENSE=True 时计入 nonsense。
function isLanePointFeature(f) {
    const c = f.category || (typeof categorizeFeature === 'function' ? categorizeFeature(f) : null);
    return (c === 'point' || (window.REZOOM_HAS_NONSENSE && c === 'nonsense')) && !isFeatureTypeHidden(f.type);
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
            pillBg: s.getPropertyValue('--pill-bg').trim(),
            pillFg: s.getPropertyValue('--pill-fg').trim(),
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
        const pIdx = proteins.indexOf(protein);
        const gh = (pIdx >= 0 && this._labelLayout && this._labelLayout[pIdx]) ? this._labelLayout[pIdx].gutterH : 0;
        return TL.HEADER_H + lanesH + TL.MARKER_H + plddtH + TL.SEQ_H + TL.POS_H + pdbH + heatH + TL.GAP + TL.PAD * 2 + gh;
    }

    // 计算每条轨道的「溢出特征名」布局（标签槽 gutter）。供 _getTrackHeight（决定轨道高度）与
    // _renderTrack（绘制药丸+引线）共享，确保两者高度一致、名字互不重叠、不压蛋白名、不越画布。
    _computeLabelLayouts() {
        this._labelLayout = [];
        const ctx = this.ctx;
        const VL = TL.LEFT_MARGIN, VR = this.W;
        const availW = VR - VL - 4;
        for (let pi = 0; pi < proteins.length; pi++) {
            const p = proteins[pi];
            const lanes = this._getRegionLanes(p);
            const items = [];
            for (let li = 0; li < lanes.length; li++) {
                const lane = lanes[li];
                for (const f of lane) {
                    // 闭合模式：删除/截断特征已移除，其溢出名药丸+引线也不应出现在标签槽
                    if (this._exportApplyDel && isClosureFeature(f)) continue;
                    const label = _featureNameText(f);
                    if (!label) continue;
                    const segs = getVisibleSegments(p.accession, f.start, f.end);
                    let vx0 = Infinity, vx1 = -Infinity, any = false;
                    for (const [s, e] of segs) {
                        const x1 = this._residueToX(p, s - 1);
                        const x2 = this._residueToX(p, e);
                        if (x2 < VL - 80 || x1 > VR + 80) continue;
                        any = true;
                        if (x1 < vx0) vx0 = x1;
                        if (x2 > vx1) vx1 = x2;
                    }
                    if (!any) continue;
                    const ax0 = Math.max(vx0, VL), ax1 = Math.min(vx1, VR);
                    const avail = ax1 - ax0;
                    ctx.font = '600 12px Outfit, sans-serif';
                    const tw = ctx.measureText(label).width;
                    if (tw + LABEL_PAD_X * 2 <= avail) continue; // 条内放得下，无需 gutter
                    items.push({ f, label, tw, ax0, ax1, laneIndex: li, fontSize: 12, pillW: 0, cx: 0, row: 0 });
                }
            }
            // 行分配 + 水平去重（贪心）：按 x 排序，尽量放同一行，重叠则换行。
            items.sort((a, b) => a.ax0 - b.ax0);
            const rowRight = [];
            for (const it of items) {
                let pillW = it.tw + LABEL_PAD_X * 2;
                let fontSize = 12;
                if (pillW > availW) { // 极端长名：缩字到 gutter 宽度，保证完整可见、不裁切
                    fontSize = Math.max(8, Math.floor(12 * availW / pillW));
                    ctx.font = `600 ${fontSize}px Outfit, sans-serif`;
                    pillW = ctx.measureText(it.label).width + LABEL_PAD_X * 2;
                    ctx.font = '600 12px Outfit, sans-serif';
                }
                it.fontSize = fontSize;
                it.pillW = pillW;
                let cx = (it.ax0 + it.ax1) / 2;
                cx = Math.max(VL + pillW / 2, Math.min(VR - pillW / 2, cx)); // 夹在画布内，右缘不溢出
                it.cx = cx;
                let row = 0;
                while (true) {
                    const rEdge = rowRight[row];
                    if (rEdge === undefined || cx - pillW / 2 >= rEdge - 3) { rowRight[row] = cx + pillW / 2; it.row = row; break; }
                    row++;
                    if (row > 14) { rowRight[row] = cx + pillW / 2; it.row = row; break; }
                }
            }
            let maxRow = -1;
            for (const it of items) if (it.row > maxRow) maxRow = it.row;
            const gutterH = maxRow >= 0 ? (maxRow + 1) * LABEL_ROW_H + 2 : 0;
            this._labelLayout[pi] = { gutterH, items };
        }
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
        // 导出模式「应用缺失/截断」：位置闭合压缩（向左移位被移除的残基宽度）
        let closure = 0;
        if (this._exportApplyDel && this._closureOff) {
            const off = this._closureOff[protein.accession];
            if (off && off.length > 0) {
                let idx = Math.floor(index);
                if (idx < 0) idx = 0; else if (idx >= off.length) idx = off.length - 1;
                closure = off[idx];
            }
        }
        // 无义标签间隔区：本行私有列，向右撑开（0-AA DNA 间隔）；必须最后加，不参与全局空白列压缩
        let gapCols = 0;
        if (this._gapBefore) {
            const g = this._gapBefore[protein.accession];
            if (g && g.length > 0) {
                let idx = Math.floor(index);
                if (idx < 0) idx = 0; else if (idx >= g.length) idx = g.length - 1;
                gapCols = g[idx];
            }
        }
        if (align && align.displayPos) {
            const last = align.displayPos.length - 1;
            const posIdx = index >= 0 ? Math.min(Math.floor(index), last) : 0;
            const frac = index - posIdx;
            const col = align.displayPos[posIdx] - closure;
            // 减去全局空白列（所有蛋白同时隐藏的列不占空间）——基于原始 col 计算，gap 不参与
            const globalOff = countGlobalEmptyBefore(col) * this.ppr;
            return TL.LEFT_MARGIN + (col + frac) * this.ppr - this.panX - globalOff + gapCols * this.ppr;
        }
        const offset = sequenceAlignment[protein.accession] || 0;
        return TL.LEFT_MARGIN + (index + offset - closure + gapCols) * this.ppr - this.panX;
    }

    // 无义标签间隔区斜纹块（_drawNonsenseGaps）已抽到 modules/nonsense-tag.js；
    // v1.1 默认不构建该模块，render 中的调用点由 window.REZOOM_HAS_NONSENSE 守卫。

    render() {
        this._refreshTheme();
        // 全局空白列缓存：仅当失效（被置 null）时才重算，避免每次 render O(N) 重算（M-3）
        if (_globalEmptyCache === null) computeGlobalEmptyRanges();
        this._computeLabelLayouts();
        // 导出模式「应用缺失/截断」：预计算位置闭合映射（残基移除后位置压缩，使导出序列连续）
        this._closureDelSet = null;
        this._closureOff = null;
        this._gapBefore = null;
        {
            const delSetMap = {}, offMap = {}, gapMap = {};
            for (const protein of proteins) {
                // 删除闭合：仅导出时启用
                if (this._exportApplyDel) {
                    const { delSet, off } = buildClosureMap(protein);
                    delSetMap[protein.accession] = delSet;
                    offMap[protein.accession] = off;
                }
                // 无义标签间隔区偏移：仅启用无义标签（rebuild INCLUDE_NONSENSE=True）时撑开
                if (window.REZOOM_HAS_NONSENSE) {
                    const gaps = protein._nonsenseGaps;
                    if (gaps && gaps.length) gapMap[protein.accession] = REZOOM_buildNonsenseGapBefore(protein);
                }
            }
            this._closureDelSet = delSetMap;
            this._closureOff = offMap;
            this._gapBefore = gapMap;
        }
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
                // 轨道间细分割线：仅在后面还有蛋白时画，最后一条之后留白即可
                if (pi < proteins.length - 1) {
                    this._renderTrackSeparator(ctx, y + th - TL.GAP / 2);
                }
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
                const gh = (this._labelLayout && this._labelLayout[ft.pIdx]) ? this._labelLayout[ft.pIdx].gutterH : 0;
                const seqY = y0 + TL.PAD + TL.HEADER_H + gh;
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

    // 相邻蛋白轨道之间的细分割线。
    // 位置取「本轨道内容底」与「下一条轨道内容顶」的正中 —— 恰好等于 baseY + th - GAP/2
    // （因为 th = 内容高 + PAD*2 + GAP，而下一轨内容从 baseY + th + PAD 起）。
    // 两端用渐变淡出，避免在画布边缘出现生硬的断头；线本身刻意压得很淡，只做分组提示、不抢内容。
    _renderTrackSeparator(ctx, y) {
        // 导出 PNG 的 compact 模式会把 TL.GAP 临时压到 8，此时留白太窄，画分割线反而显脏
        if (TL.GAP < 16) return;
        const x0 = 10, x1 = Math.max(x0 + 1, this.W - 10);
        const ly = Math.round(y) + 0.5;   // +0.5 让 1px 线落在像素中心，避免糊成 2px 灰带
        const grad = ctx.createLinearGradient(x0, 0, x1, 0);
        grad.addColorStop(0, 'rgba(148,163,184,0)');
        grad.addColorStop(0.06, 'rgba(148,163,184,0.26)');
        grad.addColorStop(0.94, 'rgba(148,163,184,0.26)');
        grad.addColorStop(1, 'rgba(148,163,184,0)');
        ctx.save();
        ctx.strokeStyle = grad;
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(x0, ly);
        ctx.lineTo(x1, ly);
        ctx.stroke();
        ctx.restore();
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
        // 原先固定 maxWidth=160：canvas 的 maxWidth 是「等比压缩字距」而不是省略号，
        // UniProt 全名（常带 OS= / OX= 后缀）被硬挤进 160px 后会糊成一团且无任何提示。
        // 改为按实际可用宽度二分截断加省略号，并登记命中区，hover 时用 tooltip 补齐完整名。
        const nameFull = protein.accession + '  ' + protein.name;
        const nameMaxW = Math.max(160, this.W - 24);
        const nameY = y + TL.HEADER_H / 2;
        let nameShown = nameFull;
        if (ctx.measureText(nameFull).width > nameMaxW) {
            let lo = 0, hi = nameFull.length;
            while (lo < hi) {
                const mid = (lo + hi + 1) >> 1;
                if (ctx.measureText(nameFull.slice(0, mid) + '…').width <= nameMaxW) lo = mid;
                else hi = mid - 1;
            }
            nameShown = nameFull.slice(0, lo) + '…';
        }
        ctx.fillText(nameShown, 10, nameY);
        if (nameShown !== nameFull) {
            this.hitItems.push({
                type: 'proteinName', pIdx: pIndex, accession: protein.accession, text: nameFull,
                x: 10, y: nameY - TL.HEADER_H / 2, w: ctx.measureText(nameShown).width, h: TL.HEADER_H
            });
        }
        y += TL.HEADER_H;

        // 区域特征
        const labelLayout = (this._labelLayout && this._labelLayout[pIndex]) ? this._labelLayout[pIndex] : null;
        const gutterH = labelLayout ? labelLayout.gutterH : 0;
        for (let li = 0; li < regionLanes.length; li++) {
            const lane = regionLanes[li];
            // 泳道起始下移 gutterH，使特征泳道位于标题带下方的「标签槽」之下（与 _getTrackHeight / flash 一致）
            const ly = y + gutterH + li * (TL.REGION_H + 4);
            // 裁剪到可见区域，避免绘制溢出
            ctx.save();
            ctx.beginPath();
            ctx.rect(TL.LEFT_MARGIN, ly, this.W - TL.LEFT_MARGIN, TL.REGION_H);
            ctx.clip();
            for (const f of lane) {
                // 闭合模式（应用缺失/截断）：删除/截断特征已移除，其区域条跳过绘制，避免塌缩成错位小黑框
                if (this._exportApplyDel && isClosureFeature(f)) continue;
                // 几何裁剪：把特征区间与可见区域求交，逐段绘制（M-13）
                const segs = getVisibleSegments(protein.accession, f.start, f.end);
                let visX0 = Infinity, visX1 = -Infinity, anyVisible = false;
                // 注意：isFiltered 须定义在 segs 循环【外】——条内特征名 drawFeatureNameLabel
                // 在该循环外调用（2026-08-30 修复：原先定义在 segs 循环内导致 ReferenceError）
                const isFiltered = featureFilter.length > 0 && !featureMatchesFilter(f);
                for (const [segS, segE] of segs) {
                const x1 = this._residueToX(protein, segS - 1);
                const x2 = this._residueToX(protein, segE);
                const fw = Math.max(Math.min(this.ppr, 4), x2 - x1);
                if (x2 < TL.LEFT_MARGIN - marginPx || x1 > this.W + marginPx) continue;
                anyVisible = true;
                if (x1 < visX0) visX0 = x1;
                if (x2 > visX1) visX1 = x2;
                const color = getFeatureColor(f);
                const isHov = this.hoveredHit?.pIdx === pIndex && this.hoveredHit?.feature === f;
                const isSel = this._selectedFeatHit?.pIdx === pIndex && this._selectedFeatHit?.feature === f;
                const fillColor = isFiltered ? color + '22' : (isHov || isSel ? color : color + 'cc');
                ctx.fillStyle = fillColor;
                this._roundRect(ctx, x1, ly, fw, TL.REGION_H, 5);
                ctx.fill();
                if (isSel) {
                    ctx.strokeStyle = pickOn(fillColor); ctx.lineWidth = 2;
                    this._roundRect(ctx, x1, ly, fw, TL.REGION_H, 5); ctx.stroke();
                }
                this.hitItems.push({ type: 'region', pIdx: pIndex, feature: f, x: x1, y: ly, w: fw, h: TL.REGION_H });
                }
                // 特征名：条内放得下则居中画全名；放不下交给「标签槽」(gutter) 统一绘制。
                if (anyVisible) drawFeatureNameLabel(ctx, f, visX0, visX1, ly, isFiltered);
            }
            ctx.restore();
        }
        // 标签槽(gutter)：在标题带之下、特征泳道之上绘制溢出特征名的药丸 + 引线。
        // 互不重叠(行分配+水平去重)、不压蛋白名(位于标题带之下)、不越画布(cx 已夹紧)。
        if (gutterH > 0 && labelLayout) {
            const headerBottom = baseY + TL.PAD + TL.HEADER_H;
            const laneTop = headerBottom + gutterH;
            const isSelFeat = (f) => (this._selectedFeatHit?.pIdx === pIndex && this._selectedFeatHit?.feature === f);
            const isHovFeat = (f) => (this.hoveredHit?.pIdx === pIndex && this.hoveredHit?.feature === f);
            for (const it of labelLayout.items) {
                const pillX = it.cx - it.pillW / 2;
                const pillY = headerBottom + 2 + it.row * LABEL_ROW_H;
                const pillH = LABEL_ROW_H - 2;
                const fx = Math.max(it.ax0, Math.min(it.ax1, (it.ax0 + it.ax1) / 2));
                const laneY = laneTop + it.laneIndex * (TL.REGION_H + 4) + TL.REGION_H / 2;
                // 引线（深色，与标签槽药丸同色，避免灰色在浅色主题下不够明显）
                ctx.strokeStyle = 'rgba(15,23,42,0.95)';
                ctx.lineWidth = 2;
                ctx.lineCap = 'round';
                ctx.beginPath();
                ctx.moveTo(it.cx, pillY + pillH);
                ctx.lineTo(fx, laneY);
                ctx.stroke();
                // 药丸（选中/悬停用主题强调色）
                const emph = isSelFeat(it.f) || isHovFeat(it.f);
                // 药丸底色随主题走（原先硬编码 rgba(15,23,42,.88) 深色，浅色主题下一块深色药丸很突兀）。
                // 强调态底色是主题 accent（深色主题青绿、浅色主题深蓝），两种情况下文字/描边都按
                // 实际底色亮度取对比色，避免固定白字压在青绿上（约 2.2:1）读不清。
                const pillBg = emph ? this._t.accent : this._t.pillBg;
                ctx.fillStyle = pillBg;
                this._roundRect(ctx, pillX, pillY, it.pillW, pillH, 4);
                ctx.fill();
                if (emph) { ctx.strokeStyle = pickOn(pillBg); ctx.lineWidth = 1; ctx.stroke(); }
                // 文字（完整名）
                ctx.font = `600 ${it.fontSize}px Outfit, sans-serif`;
                ctx.fillStyle = emph ? pickOn(pillBg) : this._t.pillFg;
                ctx.textAlign = 'center';
                ctx.textBaseline = 'middle';
                ctx.fillText(it.label, it.cx, pillY + pillH / 2);
            }
        }
        y += lanesH + gutterH;

        // 点特征
        const pointFeatures = protein.features.filter(isLanePointFeature);
        pointFeatures.sort((a, b) => a.start - b.start);
        const markerY = y;
        for (const f of pointFeatures) {
            if (f.start < visStart || f.start > visEnd) continue;
            if (isHidden(protein.accession, f.start - 1)) continue;
            const fx = this._residueToX(protein, f.start - 0.5);
            if (fx < TL.LEFT_MARGIN - marginPx || fx > this.W + marginPx) continue;
            const fcat = f.category || categorizeFeature(f);
            if (fcat === 'nonsense') {
                // 无义标签标记点：仅在启用无义标签时绘制（逻辑见 nonsense-tag.js _drawNonsensePoint）
                if (window.REZOOM_HAS_NONSENSE) this._drawNonsensePoint(ctx, f, fx, markerY, pIndex);
                continue;
            }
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
                    ctx.strokeStyle = pickOn(fillColor); ctx.lineWidth = 1.5;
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
                if (isSel) { ctx.strokeStyle = pickOn(fillColor); ctx.lineWidth = 1.5; ctx.stroke(); }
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
                // 导出模式「应用缺失/截断」：直接跳过不渲染（位置已闭合压缩，导出序列连续）
                if (this._exportApplyDel && this._closureDelSet && this._closureDelSet[protein.accession]?.has(i)) continue;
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
                    // 无义标签不占残基号（DNA 在序列中无对应残基），故此处直接渲染原氨基酸
                    ctx.fillText(aa, cx, seqY + TL.SEQ_H / 2);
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
                // 导出模式「应用缺失/截断」：跳过被移除的残基（位置已闭合压缩）
                if (this._exportApplyDel && this._closureDelSet && this._closureDelSet[protein.accession]?.has(i)) continue;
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
        // 无义标签间隔区斜纹块（0-AA，撑开但不占残基号）；仅启用无义标签时绘制
        if (window.REZOOM_HAS_NONSENSE) this._drawNonsenseGaps(ctx, protein, seqY, pIndex);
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
        if (hit.type === 'proteinName') {
            // 蛋白名被省略号截断时，hover 补齐完整名（accession + 全名）
            tt.innerHTML = `<div class="tt-pos">${escapeHtml(hit.accession)}</div><div class="tt-desc">${escapeHtml(hit.text)}</div>`;
        } else if (hit.type === 'residue') {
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

// W2-C 修正：特征名渲染。长特征被视口切剩一小段、名字在条内放不下时，
// 完整名改绘到轨道「标签槽」(gutter，位于标题带之下、特征泳道之上)，
// 用引线指回特征，互不重叠、不压蛋白名、不越出画布（见 _computeLabelLayouts / _renderTrack）。
// 屏幕渲染与 PNG 导出共用 viewer.render()，一处修改两端生效。

// 取特征展示名（与渲染器内联标签一致）：结构域用类型名；带描述则 "类型: 描述"；手动标签只显示描述。
// 自带语义名、即使无描述也应显示类型名的区域类型（信号肽/跨膜区/结构域等）。
// 用于解决 UniProt 信号肽等"有类型名但无描述"的特征在画布上不显示文字的问题。
const SELF_NAMED_REGION_TYPES = new Set([
    'Domain', 'Signal', 'Signal peptide', 'Transit peptide', 'Propeptide',
    'Repeat', 'Motif', 'Topological domain', 'Zinc finger', 'Coiled coil',
    'Transmembrane', 'Intramembrane'
]);

function _featureNameText(f) {
    if (f.type === 'chain') return '';
    const cat = (f.category || (typeof categorizeFeature === 'function' ? categorizeFeature(f) : 'region'));
    const hasName = SELF_NAMED_REGION_TYPES.has(f.type) || !!f.description || (f.manual === true);
    // 非手动特征：仅区域类型才显示文字；点/桥类型不显示（避免与条内标注冲突，保留原行为）
    if (!f.manual && cat !== 'region') return '';
    if (!hasName) return '';
    const typeDisplay = (typeof tFeatType === 'function') ? tFeatType(f.type) : (f.type || '');
    const descTxt = f.description ? ((typeof tTagDesc === 'function') ? tTagDesc(f.description) : f.description) : '';
    // 手动特征/标签：不显示 "类型: " 前缀（只显示描述，或退化为类型名）
    if (f.manual) {
        return descTxt ? descTxt : typeDisplay;
    }
    return typeDisplay + (descTxt ? ': ' + descTxt : '');
}

// 在特征条内居中绘制完整名（仅当名字放得下时）；放不下返回 'overflow'，交由标签槽处理。
function drawFeatureNameLabel(ctx, f, visX0, visX1, ly, isFiltered) {
    const label = _featureNameText(f);
    if (!label) return 'skip';
    const VL = TL.LEFT_MARGIN, VR = viewer.W;
    const ax0 = Math.max(visX0, VL), ax1 = Math.min(visX1, VR);
    const avail = ax1 - ax0;
    if (avail <= 4) return 'skip';
    ctx.font = '600 12px Outfit, sans-serif';
    ctx.textBaseline = 'middle';
    const tw = ctx.measureText(label).width;
    const padX = 5;
    if (tw + padX * 2 <= avail) {
        ctx.textAlign = 'center';
        // 过滤态下特征条被压到 13% 透明度，视觉上已接近画布背景——此时按满色去取深/白会踩空
        // （深色主题下取到深色字即直接隐形），故改用主题前景色；正常态才按底色亮度取对比色。
        ctx.fillStyle = isFiltered ? viewer._t.fg : pickOn(getFeatureColor(f));
        ctx.fillText(label, (ax0 + ax1) / 2, ly + TL.REGION_H / 2);
        return 'fit';
    }
    return 'overflow';
}

// 标签槽布局常量
const LABEL_ROW_H = 16;     // 每行标签药丸高度
const LABEL_PAD_X = 5;      // 药丸左右内边距


// drawFeatureNameCallout 已移除：溢出特征名改在 _renderTrack 的「标签槽」(gutter) 中绘制，
// 由 _computeLabelLayouts() 统一布局（行分配+水平去重、cx 夹在画布内），既解决暗块盖邻居，
// 也解决右缘裁切 / 左缘压蛋白名 / 多个溢出名互叠等问题。

// ============================================
// 4. UI 管理
// ============================================
let viewer;

// === 以下顶层函数已拆分至 modules/viewer-*.js（ReZoom 0728 W1）===
// 应用启动入口 init() 与 DOMContentLoaded 注册已移至 modules/viewer-init.js
// （init 定义于该文件，避免本文件先加载时 addEventListener 第二参数立即求值 init 导致 ReferenceError）
