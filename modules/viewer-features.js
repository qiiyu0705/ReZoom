// 从 viewer.js 拆出的顶层函数（W1 拆分，2026-07-28）。全局作用域，与 viewer.js 共享 window。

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
        stats.textContent = L('已匹配 ' + featureMatchList.length + ' 个 · 按 ↵ 跳转', 'Matched ' + featureMatchList.length + ' · Enter to jump');
        stats.style.color = 'var(--accent)';
    } else {
        stats.textContent = L('无匹配', 'No matches');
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
    stats.textContent = L(
        `当前第 ${shownIdx + 1}/${featureMatchList.length} 个匹配 · ${match.feature.type}(${sameTypeIdx}/${sameType}) · 按 ↵ 继续`,
        `Match ${shownIdx + 1}/${featureMatchList.length} · ${match.feature.type}(${sameTypeIdx}/${sameType}) · Enter to continue`
    );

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


// 无义标签输入校验 validateNonsenseSeq() 已抽到 modules/nonsense-tag.js（v1.1 默认不构建）；
// 调用点（addManualFeature 校验 + 实时预览）由 window.REZOOM_HAS_NONSENSE 守卫。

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
    // 自定义颜色（可选）：仅接受严格 hex，3 位规范化 6 位，防止注入
    let featColor = '';
    const useColorEl = document.getElementById('feat-use-color');
    if (useColorEl && useColorEl.checked) {
        const cv = (document.getElementById('feat-color')?.value || '').trim();
        if (/^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/.test(cv)) {
            featColor = cv.length === 4 ? '#' + cv[1] + cv[1] + cv[2] + cv[2] + cv[3] + cv[3] : cv;
        }
    }
    const replacedWith = document.getElementById('feat-replaced-with')?.value.trim() || '';
    // ncAA 预设: 如果输入框为空则从类型名推断
    let finalReplacedWith = replacedWith;
    if (!finalReplacedWith && type.startsWith('ncAA-') && type !== 'ncAA-其他') {
        finalReplacedWith = type.replace('ncAA-', '');
    }
    // 标签处理
    let insertSeq = '';
    let customSeq = '';
    let tagPos = 'N';
    let isNonsenseTag = false;
    const isTagType = type.startsWith('tag-') || type.startsWith('标签-');
    if (isTagType) {
        const tagName = type.replace(/^(tag-|标签-)/, '');
        // 自定义标签或无义标签：从输入框读取序列
        if (tagName === '自定义' || tagName === '无义标签') {
            isNonsenseTag = tagName === '无义标签';
            const rawSeq = (document.getElementById('feat-custom-tag-seq')?.value || '').trim();
            if (!rawSeq) {
                document.getElementById('feat-msg').textContent = t('feat.enterCustomSeq');
                document.getElementById('feat-msg').style.color = '#ef4444';
                document.getElementById('feat-msg').style.display = '';
                return;
            }
            if (tagName === '无义标签') {
                // 无义标签在 v1.1 已剥离（待 v1.2 恢复），此处仅作防御性拦截
                if (!window.REZOOM_HAS_NONSENSE) {
                    const m = document.getElementById('feat-msg');
                    if (m) { m.textContent = '无义标签功能已在 v1.1 中剥离（待 v1.2 恢复）'; m.style.color = '#ef4444'; m.style.display = ''; }
                    return;
                }
                // 无义标签：非翻译 DNA 间隔区，用小写 a/t/g/c 书写（与氨基酸大写区分），
                // 且长度须为 3 的倍数（按密码子书写）；校验逻辑收敛到单一来源 validateNonsenseSeq
                const v = validateNonsenseSeq(rawSeq);
                if (!v.ok) {
                    document.getElementById('feat-msg').textContent = t(v.reason);
                    document.getElementById('feat-msg').style.color = '#ef4444';
                    document.getElementById('feat-msg').style.display = '';
                    return;
                }
                customSeq = rawSeq; // 保留小写，下游存 nonsenseDNA
            } else {
                // 自定义标签验证 20 种标准氨基酸（统一转大写）
                customSeq = rawSeq.toUpperCase();
                if (!/^[ACDEFGHIKLMNPQRSTVWY]+$/.test(customSeq)) {
                    document.getElementById('feat-msg').textContent = t('feat.invalidAADetail') + '（A/C/D/E/F/G/H/I/K/L/M/N/P/Q/R/S/T/V/W/Y）。';
                    document.getElementById('feat-msg').style.color = '#ef4444';
                    document.getElementById('feat-msg').style.display = '';
                    return;
                }
            }
            if (isNonsenseTag) {
                // 无义标签：DNA 原样存 nonsenseDNA，不进氨基酸序列（与终止密码子/标签插入正交）
                insertSeq = '';
                type = '无义标签';
            } else {
                insertSeq = customSeq;
                // 自定义标签名：如填写了名称则使用，否则用序列
                const tagNameInput = document.getElementById('feat-custom-tag-name');
                const customName = tagNameInput ? tagNameInput.value.trim() : '';
                type = '标签-' + (customName || customSeq);
            }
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
            msg.textContent = L('ℹ️ 原蛋白为只读参考序列，已为你切换到工作序列「' + exist.accession + '」，可直接添加特征。', 'Original protein is read-only. Switched to working sequence "' + exist.accession + '" — you can now add features directly.');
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
            msg.textContent = L('✅ 已创建工作序列「' + created.accession + '」，请再次点击「保存特征」。', 'Working sequence "' + created.accession + '" created — please click "Save features" again.');
            msg.style.color = 'var(--accent)';
            msg.style.display = '';
        } else {
            msg.textContent = L('🔒 原蛋白为只读参考序列。已取消创建工作序列，可在克隆面板中手动创建工作序列。', 'Original protein is read-only. Working sequence creation cancelled. You can create one manually in the Clone panel.');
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
            if (window.REZOOM_HAS_NONSENSE) migrateLegacyNonsenseMods(protein._mods);
        }
        const mods = protein._mods;
        const base = protein._baseFeatures;
        // 自定义颜色：用户勾选并填色时，统一套用到所有分支创建的特征（issue3：此前仅兜底分支套用）
        const colorField = featColor ? { color: featColor } : {};
        const parentSeqLen = (proteins.find(x => x.accession === protein.parentAccession)?.sequence.length) || protein.sequence.length;
        const fid = () => (type.startsWith('标签-') ? 'tag-' : 'manual-') + Date.now();

        if (insertSeq || isNonsenseTag) {
            // 标签插入 / 无义标签：计算父坐标插入点
            let parentPos;
            if (tagPos === 'N') parentPos = 0;
            else if (tagPos === 'C') parentPos = parentSeqLen;
            else parentPos = workingToParent(protein, start) - 1; // start 为工作坐标，转父坐标后插在其前
            if (isNonsenseTag) {
                // 与缺失/截断重叠禁止：gap 锚点（父坐标 parentPos-1）落在删除区间内部则拒绝（边界合法）
                const anchor = parentPos - 1;
                const delFeats = (protein._baseFeatures || protein.features || []).filter(f => f.type === '缺失' || f.type === '截断');
                for (const df of delFeats) {
                    const dStart = df.start - 1, dEnd = df.end - 1;
                    if (anchor > dStart && anchor < dEnd) {
                        msg.textContent = t('toast.nonsenseConflict');
                        msg.style.color = '#ef4444'; msg.style.display = '';
                        return;
                    }
                }
            }
            const tagName = type.replace('标签-', '').replace(/^tag-/, '');
            const stopCodons = { '琥珀': 'TAG', '乳白': 'TGA', '赭石': 'TAA' };
            mods.push({
                type: isNonsenseTag ? 'nonsense' : 'insert',
                pos: parentPos, val: isNonsenseTag ? '' : insertSeq, featureId: fid(),
                tagType: type, tagDesc: desc || (typeof tTagDesc === 'function' ? tTagDesc(tagName) : tagName), tagPos,
                stopCodon: stopCodons[tagName] || null, isNonsense: isNonsenseTag,
                nonsenseDNA: isNonsenseTag ? customSeq : null,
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
            base.push({ type: '替换', start: workingToParent(protein, start), end: workingToParent(protein, start), description: desc || (origAA + start + newAA), featureId: fId, category: 'point', manual: true, replacedWith: newAA, replacedFrom: origAA, ...colorField });
        } else if (type.startsWith('ncAA-')) {
            const fId = fid();
            base.push({ type, start: workingToParent(protein, start), end: workingToParent(protein, start), description: desc, featureId: fId, category: 'point', manual: true, replacedWith: finalReplacedWith || type.replace('ncAA-', ''), ...colorField });
        } else if (type === '缺失') {
            const fId = fid();
            mods.push({ type: 'delete', pos: workingToParent(protein, start) - 1, end: workingToParent(protein, end) - 1, featureId: fId });
            base.push({ type: '缺失', start: workingToParent(protein, start), end: workingToParent(protein, end), description: 'del ' + start + '-' + end, featureId: fId, category: 'region', manual: true, _deletedSeq: protein.sequence.slice(start - 1, end), ...colorField });
        } else if (type === '截断') {
            const fId = fid();
            mods.push({ type: 'truncate', pos: workingToParent(protein, start) - 1, featureId: fId });
            base.push({ type: '截断', start: workingToParent(protein, start), end: protein.sequence.length, description: desc || '截断于 ' + start, featureId: fId, category: 'region', manual: true, _deletedSeq: protein.sequence.slice(start - 1), ...colorField });
        } else if (type === '二硫键') {
            const cA = protein.sequence[start - 1];
            const cB = protein.sequence[end - 1];
            if (cA !== 'C' || cB !== 'C') {
                msg.textContent = L('❌ 二硫键两端必须是半胱氨酸 (C)，当前为 ' + (cA || '?') + ' / ' + (cB || '?') + '。', 'Disulfide bonds require Cys (C) at both ends, but found ' + (cA || '?') + ' / ' + (cB || '?') + '.');
                msg.style.color = '#ef4444'; msg.style.display = '';
                return;
            }
            const fId = fid();
            base.push({ type: 'Disulfide bond', start: workingToParent(protein, start), end: workingToParent(protein, end), description: desc || ('二硫键 ' + start + '–' + end), featureId: fId, category: 'bridge', manual: true, ...colorField });
        } else if (PTM_TYPE_MAP[type]) {
            const fId = fid();
            base.push({ type: PTM_TYPE_MAP[type], start: workingToParent(protein, start), end: workingToParent(protein, start), description: desc, featureId: fId, category: 'point', manual: true, ...colorField });
        } else {
            // 兜底：未显式处理的非标签型特征 → 按点/区域创建，避免"提示成功但画布无内容"
            const fId = fid();
            base.push({ type, start: workingToParent(protein, start), end: workingToParent(protein, (start === end ? start : end)), description: desc, featureId: fId, category: (start === end ? 'point' : 'region'), manual: true, ...(featColor ? { color: featColor } : {}) });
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
        if (window.REZOOM_HAS_NONSENSE) html += '<option value="tag-无义标签">🧬 ' + t('feat.nonsenseTag') + '</option>';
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
            + '<label for="feat-custom-tag-seq" style="display:block;margin-bottom:4px;color:var(--fg2);font-size:12px;"><span id="feat-custom-tag-label">' + t('feat.customTagSeq') + '</span>'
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
        html += '<div style="margin-bottom:10px;"><label style="display:flex;align-items:center;gap:6px;color:var(--fg2);font-size:12px;cursor:pointer;"><input type="checkbox" id="feat-use-color"> ' + t('feat.customColor') + '</label><input type="color" id="feat-color" value="#22d3ee" style="width:100%;height:34px;margin-top:6px;padding:2px;background:var(--bg2);border:1px solid var(--border2);border-radius:6px;box-sizing:border-box;"></div>';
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
                const isNonsense = typeSel && typeSel.value === 'tag-无义标签';
                if (isNonsense) {
                    // 无义标签：小写 atgc，长度须为 3 的倍数；实时预览非翻译 DNA 间隔区
                    let raw = customTagInput.value.toLowerCase();
                    const valid = raw.replace(/[^atgc]/g, '');
                    if (raw !== valid) customTagInput.value = valid;
                    const len = valid.length;
                    if (tagAACount) tagAACount.textContent = len + ' nt';
                    if (len > 0) {
                        const v = validateNonsenseSeq(valid);
                        tagPreview.innerHTML = '→ ' + t('feat.nonsenseTag') + ': <strong>' + valid + '</strong>'
                            + (v.ok ? ' (' + (len / 3) + ' codons)' : ' <span style="color:#ef4444">⚠️ ' + t('feat.nonsenseTriplet') + '</span>');
                        customTagInput.style.borderColor = v.ok ? 'var(--accent)' : '#ef4444';
                    } else {
                        tagPreview.textContent = '';
                        customTagInput.style.borderColor = '';
                    }
                } else {
                    // 自定义标签：转大写并过滤非 20AA 字符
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
                const mf = {
                    accession: p.accession,
                    type: f.type,
                    start: f.start,
                    end: f.end,
                    description: f.description || '',
                    category: f.category,
                };
                // 自定义颜色（严格 hex 才写，与 getFeatureColor 放行规则一致）
                if (f.color && /^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/.test(f.color)) mf.color = f.color;
                data.manualFeatures.push(mf);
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
            // 自定义颜色回读（严格 hex 校验，非法值忽略；与 getFeatureColor 放行规则一致）
            if (typeof mf.color === 'string' && /^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/.test(mf.color)) {
                feature.color = mf.color;
            }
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

