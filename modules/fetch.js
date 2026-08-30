// ====== 数据加载、UniProt API、文件处理 ======
// 从 viewer.js 提取

function setupFileUpload() {
    const fileInput = document.getElementById('file-input');
    const canvasWrap = document.getElementById('canvas-wrap');
    const dropOverlay = document.getElementById('drop-overlay');

    // 回形针点击触发文件选择
    document.getElementById('file-attach-btn').addEventListener('click', () => fileInput.click());

    // 整个 canvas-wrap 接受拖入
    canvasWrap.addEventListener('dragover', e => {
        e.preventDefault();
        e.stopPropagation();
        dropOverlay.classList.add('show');
        canvasWrap.classList.add('canvas-drag-over');
    });
    canvasWrap.addEventListener('dragleave', e => {
        e.preventDefault();
        e.stopPropagation();
        // 只在真正离开 canvasWrap 时隐藏（避免子元素冒泡干扰）
        const rect = canvasWrap.getBoundingClientRect();
        const x = e.clientX, y = e.clientY;
        if (x <= rect.left || x >= rect.right || y <= rect.top || y >= rect.bottom) {
            dropOverlay.classList.remove('show');
            canvasWrap.classList.remove('canvas-drag-over');
        }
    });
    canvasWrap.addEventListener('drop', e => {
        e.preventDefault();
        e.stopPropagation();
        dropOverlay.classList.remove('show');
        canvasWrap.classList.remove('canvas-drag-over');
        handleFiles(e.dataTransfer.files);
    });

    fileInput.addEventListener('change', e => {
        handleFiles(e.target.files);
        fileInput.value = '';
    });
}

/* 拖拽序列重排 */


function setupDragReorder() {
    const list = document.getElementById('file-list');
    let dragAcc = null;

    list.addEventListener('dragstart', e => {
        const item = e.target.closest('.drag-protein');
        if (!item || !item.draggable) { e.preventDefault(); return; }
        dragAcc = item.dataset.accession;
        e.dataTransfer.effectAllowed = 'move';
        item.classList.add('dragging');
    });

    list.addEventListener('dragover', e => {
        e.preventDefault();
        const item = e.target.closest('.drag-protein');
        if (!item || item.dataset.accession === dragAcc) return;
        // 移除所有高亮
        list.querySelectorAll('.drag-over').forEach(el => el.classList.remove('drag-over'));
        item.classList.add('drag-over');
    });

    list.addEventListener('dragleave', e => {
        const item = e.target.closest('.drag-protein');
        if (item) item.classList.remove('drag-over');
    });

    list.addEventListener('drop', e => {
        e.preventDefault();
        // 移除所有高亮
        list.querySelectorAll('.drag-over, .dragging').forEach(el => el.classList.remove('drag-over', 'dragging'));
        const target = e.target.closest('.drag-protein');
        if (!target || !dragAcc || target.dataset.accession === dragAcc) { dragAcc = null; return; }

        // 找到两个 protein 在 proteins 数组中的索引
        const srcIdx = proteins.findIndex(p => p.accession === dragAcc);
        const tgtIdx = proteins.findIndex(p => p.accession === target.dataset.accession);
        if (srcIdx < 0 || tgtIdx < 0) { dragAcc = null; return; }

        // 不能在工作序列上/下拖动
        if (proteins[srcIdx].isWorkingSeq || proteins[tgtIdx].isWorkingSeq) { dragAcc = null; return; }

        // 移动
        const [moved] = proteins.splice(srcIdx, 1);
        // 注意：splice 后索引可能变化
        const newTgtIdx = proteins.findIndex(p => p.accession === target.dataset.accession);
        const insertAt = srcIdx < newTgtIdx ? newTgtIdx + 1 : newTgtIdx;
        proteins.splice(insertAt, 0, moved);

        dragAcc = null;
        if (viewer) { viewer._heatCache = null; viewer.markDirty(); viewer.render(); }
        updateProteinList();
        showToast(t('toast.seqReorder'), 'success');
    });

    list.addEventListener('dragend', () => {
        list.querySelectorAll('.drag-over, .dragging').forEach(el => el.classList.remove('drag-over', 'dragging'));
        dragAcc = null;
    });
}



function handleFiles(fileList) {
    let totalLoaded = 0;
    let filesToRead = fileList.length;
    for (const file of fileList) {
        const reader = new FileReader();
        reader.onload = (e) => {
            try {
                const content = e.target.result;
                const ext = file.name.split('.').pop().toLowerCase();
                if (ext === 'fasta' || ext === 'fa' || ext === 'txt' || content.trim().startsWith('>')) {
                    const entries = parseFASTA(content);
                    if (entries.length === 0) {
                        showToast(t('toast.fastaParseFail') + ' ' + file.name + '：' + t('toast.fastaInvalid'), 'error');
                        return;
                    }
                    const accs = [];
                    for (const entry of entries) {
                        const p = addProtein(entry);
                        if (p) accs.push(p.accession);
                    }
                    loadedFiles.push({ name: file.name, type: 'fasta', accessions: accs });
                    totalLoaded += accs.length;
                } else if (ext === 'json' && content.trim().startsWith('{"version":')) {
                    // 尝试加载为快照（M-8：'ext' 为 'json' 无前导点；此分支须优先于 manual/UniProt 判断）
                    try {
                        const state = JSON.parse(content);
                        if (state.proteins && Array.isArray(state.proteins)) {
                            // H-B：改用真实函数 applySnapshotState（原 importSnapshotData 不存在）；
                            // 接入号/名称清洗与 XSS 拦截已在函数内部完成
                            if (applySnapshotState(state)) {
                                loadedFiles.push({ name: file.name, type: 'snapshot', accessions: state.proteins.map(p => p.accession) });
                                showToast('✅ ' + t('toast.snapshotLoaded') + ' (' + state.proteins.length + L(' 条)', ' proteins)'), 'success');
                            }
                        } else {
                            showToast(t('toast.jsonParseFail') + ' ' + file.name, 'error');
                        }
                    } catch (e) {
                        showToast(t('toast.snapshotInvalid') + ' ' + e.message, 'error');
                    }
                } else if (ext === 'json') {
                    // JSON 统一解析后按结构判定类型（2026-08-30 修复快照无法导入）：
                    // 原快照判定 content.startsWith('{"version":') 只匹配压缩 JSON，而 exportSnapshot
                    // 保存的是 pretty-printed（null,2 缩进，`{` 后是换行）→ 完整快照永远掉进普通 JSON
                    // 分支，被 parseUniProtJSON 解析出空 accession 触发「跳过无 accession 的条目」。
                    // 改为结构判定：manual_features（带 format 标记）→ 快照（proteins 数组且无 format
                    // 标记）→ 其余按 UniProt JSON 处理；压缩与缩进格式均兼容。
                    let parsed = null;
                    try { parsed = JSON.parse(content); } catch (e) {}
                    const isManual = parsed && parsed.format === 'ProteinViz_manual_features';
                    const isSnapshot = parsed && !parsed.format && Array.isArray(parsed.proteins);
                    if (isSnapshot) {
                        try {
                            // H-B：接入号/名称清洗与 XSS 拦截已在 applySnapshotState 内部完成
                            if (applySnapshotState(parsed)) {
                                loadedFiles.push({ name: file.name, type: 'snapshot', accessions: parsed.proteins.map(p => p.accession) });
                                showToast('✅ ' + t('toast.snapshotLoaded') + ' (' + parsed.proteins.length + L(' 条)', ' proteins)'), 'success');
                            }
                        } catch (e) {
                            showToast(t('toast.snapshotInvalid') + ' ' + e.message, 'error');
                        }
                    } else if (isManual && loadManualFeatures(content)) {
                        loadedFiles.push({ name: file.name, type: 'manual-features', accessions: [] });
                        showToast(t('toast.manualFeatLoaded'), 'success');
                    } else {
                        const result = parseUniProtJSON(content);
                        if (result) {
                            const p = addProtein({ accession: result.accession, features: result.features });
                            loadedFiles.push({ name: file.name, type: 'json', accessions: [p ? p.accession : result.accession] });
                        } else {
                            showToast(t('toast.jsonParseFail') + ' ' + file.name + ' ' + t('toast.jsonInvalid'), 'error');
                        }
                    }
                } else {
                    console.warn('不支持的文件类型:', file.name);
                    showToast(t('toast.unsupportedFileType'), 'warn');
                }
                updateProteinList();
                if (proteins.length > 0) viewer.fitToView();
            } catch (error) {
                console.error('文件处理失败:', file.name, error);
            } finally {
                filesToRead--;
                if (filesToRead === 0 && totalLoaded > 0) {
                    showToast('✅ ' + totalLoaded + ' ' + t('toast.seqLoaded'), 'success');
                }
            }
        };
        reader.readAsText(file);
    }
}



function removeProtein(accession) {
    // 删除蛋白：从 loadedFiles 中移除该蛋白关联的所有文件（FASTA + JSONs）
    const pIdx = proteins.findIndex(p => p.accession === accession);
    if (pIdx >= 0) {
        // 移除关联的所有文件
        for (let i = loadedFiles.length - 1; i >= 0; i--) {
            const lf = loadedFiles[i];
            if (lf.accessions && lf.accessions.includes(accession)) {
                loadedFiles.splice(i, 1);
            }
        }
        // 移除蛋白
        proteins.splice(pIdx, 1);
        // 清理对齐数据
        delete sequenceAlignment[accession];
        delete alignmentData[accession];
        // 清理隐藏区域
        delete hiddenRanges[accession];
    }
    // 清理热力图缓存并重绘
    if (viewer) { viewer._heatCache = null; viewer.markDirty(); }
    updateProteinList();
    showToast(t('toast.seqDeleted') + ' ' + accession, 'success');
}


function fetchUniProt() {
    const raw = document.getElementById('uniprot-input').value.trim();
    if (!raw) { showToast(t('toast.uniprotPrompt'), 'warn'); return; }
    // 支持逗号、分号、空格、换行分隔
    const accessions = raw.split(/[,; \t\n\r]+/).map(s => s.trim().toUpperCase()).filter(s => s.length > 0);
    // 格式校验
    const validPattern = /^[OPQ][0-9][A-Z0-9]{3}[0-9]$|^[A-NR-Z][0-9][A-Z][A-Z0-9]{2}[0-9]$|^[A-Z][0-9][A-Z0-9]{8}$/;
    const invalid = accessions.filter(a => !validPattern.test(a));
    if (invalid.length > 0 && accessions.length === 1) {
        showToast(t('toast.uniprotInvalid') + ' ' + invalid[0], 'warn');
        return;
    }
    if (invalid.length > 0) showToast(t('toast.uniprotSkipped') + ' ' + invalid.length + ' ' + t('toast.uniprotSkipped'), 'warn');
    const validAccs = accessions.filter(a => validPattern.test(a));
    if (validAccs.length === 0) { showToast(t('toast.uniprotNoValid'), 'warn'); return; }

    // BUG-B5 修复：检测已存在的 accession，单独提示并从请求列表中移除
    // 注意：仅按 accession 判断，不依赖 sequence（FASTA 可能比 JSON 慢，期间 sequence 还是空）
    const existingAccs = validAccs.filter(a => proteins.find(p => p.accession === a));
    const newAccs = validAccs.filter(a => !proteins.find(p => p.accession === a));
    if (existingAccs.length > 0) {
        for (const acc of existingAccs) {
            showToast(t('toast.uniprotExists') + ' ' + acc, 'warn');
        }
    }
    if (newAccs.length === 0) return;

    showToast(t('toast.uniprotFetching') + ' ' + newAccs.length + ' ' + t('toast.uniprotLoaded') + '…');

    const BASE = 'https://rest.uniprot.org/uniprotkb';
    const results = [];
    let completed = 0;

    for (const acc of newAccs) {
        const controller = new AbortController();
        const timeout = setTimeout(() => controller.abort(), 15000);
        let fastaOK = false, jsonOK = false;

        const fetchFasta = fetch(BASE + '/' + acc + '.fasta', { signal: controller.signal })
            .then(r => { if (!r.ok) throw new Error('HTTP ' + r.status); return r.text(); })
            .then(text => {
                const entries = parseFASTA(text);
                if (entries.length === 0) throw new Error('空数据');
                let hasCanonical = false;
                for (const entry of entries) {
                    // 丢弃 isoform（accession 含 -N 后缀的），只保留与输入完全匹配的 canonical
                    if (entry.accession && entry.accession !== acc) continue;
                    addProtein(entry);
                    hasCanonical = true;
                }
                if (!hasCanonical) {
                    // 如果没有 canonical，按原样全部加载
                    for (const entry of entries) addProtein(entry);
                }
                fastaOK = true;
            })
            .catch(e => {
                const isNet = e.name === 'AbortError' ? 'timeout' : (e.message?.includes('fetch') || e instanceof TypeError ? 'network' : 'HTTP');
                if (newAccs.length === 1) showToast(acc + ' FASTA download failed (' + isNet + ')', 'error');
                else console.warn(acc + ' FASTA 失败:', isNet);
            });

        const fetchJson = fetch(BASE + '/' + acc + '?format=json', { signal: controller.signal })
            .then(r => { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); })
            .then(data => {
                const result = parseUniProtJSON(data);
                if (result && result.features.length > 0) addProtein({ accession: result.accession, features: result.features });
                jsonOK = true;
            })
            .catch(e => {
                const isNet = e.name === 'AbortError' ? 'timeout' : (e.message?.includes('fetch') || e instanceof TypeError ? 'network' : 'HTTP');
                if (newAccs.length === 1 && fastaOK) showToast(acc + ' feature fetch failed (' + isNet + ')', 'warn');
                else console.warn(acc + ' JSON 失败:', isNet);
            });

        results.push(Promise.allSettled([fetchFasta, fetchJson]).then(() => {
            clearTimeout(timeout);
            completed++;
            document.getElementById('uniprot-input').value = '';
            document.getElementById('uniprot-input').placeholder = '加载中 ' + completed + '/' + newAccs.length + '…';
        }));
    }

    Promise.allSettled(results).then(() => {
        updateProteinList();
        document.getElementById('uniprot-input').placeholder = 'UniProt Accession...';
        // 检查是否真的加载了序列（网络失败时 totalLoaded 为 0）
        const actuallyLoaded = newAccs.filter(a => proteins.find(p => p.accession === a));
        if (actuallyLoaded.length > 0) {
            if (viewer) viewer.fitToView();
            if (existingAccs.length > 0) {
                showToast('✅ ' + actuallyLoaded.length + ' ' + t('toast.uniprotLoaded') + L('（', ' (') + existingAccs.length + ' ' + t('toast.uniprotExists') + L('）', ')'), 'success');
            } else {
                showToast('✅ ' + actuallyLoaded.length + ' / ' + accessions.length + ' ' + t('toast.uniprotLoaded'), 'success');
            }
        } else if (invalid.length > 0) {
            // 所有请求都失败时，toast 已经在 catch 中显示过了
        } else {
            showToast(t('toast.loadFailed'), 'error');
        }
    });
}


function fetchBestPDB(protein) {
    const acc = protein.accession;
    return fetch(`https://www.ebi.ac.uk/pdbe/api/v2/uniprot/best_structures/${acc}`, { signal: AbortSignal.timeout(10000) })
        .then(r => { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); })
        .then(data => {
            const entries = data?.[acc];
            if (!entries || entries.length === 0) throw new Error('无可用结构');
            // L-3：缺 resolution 字段时按 Infinity 处理，避免 NaN 导致排序错乱选错结构
            const xray = entries.filter(e => e.experimental_method?.includes('X-ray')).sort((a, b) => (a.resolution ?? Infinity) - (b.resolution ?? Infinity));
            const em = entries.filter(e => e.experimental_method?.includes('Microscopy')).sort((a, b) => (a.resolution ?? Infinity) - (b.resolution ?? Infinity));
            const best = xray[0] || em[0] || entries[0];
            const pdbId = best.pdb_id;
            const seqLen = protein.sequence.length;
            // 获取二级结构（PDB 中的 HELIX/SHEET）
            return fetch(`https://www.ebi.ac.uk/pdbe/api/pdb/entry/secondary_structure/${pdbId}`, { signal: AbortSignal.timeout(10000) })
                .then(r2 => r2.ok ? r2.json() : Promise.resolve({}))
                .then(ssData => {
                    // 获取 SIFTS 映射：PDB 残基编号 → UniProt 序号
                    return fetch(`https://www.ebi.ac.uk/pdbe/api/mappings/uniprot/${pdbId}`, { signal: AbortSignal.timeout(10000) })
                        .then(r3 => r3.ok ? r3.json() : Promise.resolve({}))
                        .then(siftsData => {
                            // 构建 PDB→UniProt 映射表
                            const pdbToUni = {};
                            const sifts = siftsData?.[pdbId]?.UniProt?.[acc];
                            if (sifts?.mappings) {
                                for (const m of sifts.mappings) {
                                    if (m.chain_id !== best.chain_id) continue;
                                    // SIFTS 返回的是连续映射段，每段有 start/end（PDB 坐标）和 unp_start/unp_end（UniProt 坐标）
                                    // 同一段内 PDB 残基与 UniProt 残基连续对应，用线性插值填充映射表
                                    const pdbStart = parseInt(m.start?.author_residue_number ?? m.start?.residue_number);
                                    const pdbEnd = parseInt(m.end?.author_residue_number ?? m.end?.residue_number);
                                    const unpStart = m.unp_start;
                                    if (!isNaN(pdbStart) && !isNaN(pdbEnd) && unpStart != null) {
                                        for (let p = pdbStart; p <= pdbEnd; p++) {
                                            pdbToUni[p] = unpStart + (p - pdbStart) - 1; // 转 0-based
                                        }
                                    }
                                }
                            }
                            // 如果 SIFTS 无数据，fallback：直接用 author_residue_number 作为索引
                            const hasMapping = Object.keys(pdbToUni).length > 0;

                            const ssMap = new Array(seqLen).fill('coil');
                            const chains = ssData?.[pdbId]?.molecules?.[0]?.chains || [];
                            for (const chain of chains) {
                                if (chain.chain_id !== best.chain_id) continue;
                                for (const h of chain.secondary_structure?.helices || []) {
                                    const rawS = h.start.author_residue_number || h.start.residue_number;
                                    const rawE = h.end.author_residue_number || h.end.residue_number;
                                    const s = hasMapping ? (pdbToUni[rawS] != null ? pdbToUni[rawS] : -1) : Math.max(0, rawS - 1);
                                    const e = hasMapping ? (pdbToUni[rawE] != null ? pdbToUni[rawE] + 1 : -1) : Math.min(seqLen, rawE);
                                    if (s >= 0 && e > s) for (let i = s; i < e && i < seqLen; i++) ssMap[i] = 'helix';
                                }
                                for (const st of chain.secondary_structure?.strands || []) {
                                    const rawS = st.start.author_residue_number || st.start.residue_number;
                                    const rawE = st.end.author_residue_number || st.end.residue_number;
                                    const s = hasMapping ? (pdbToUni[rawS] != null ? pdbToUni[rawS] : -1) : Math.max(0, rawS - 1);
                                    const e = hasMapping ? (pdbToUni[rawE] != null ? pdbToUni[rawE] + 1 : -1) : Math.min(seqLen, rawE);
                                    if (s >= 0 && e > s) for (let i = s; i < e && i < seqLen; i++) if (ssMap[i] === 'coil') ssMap[i] = 'strand';
                                }
                            }
                            // 下载 PDB 文件获取 B-factor（同样通过 SIFTS 映射）
                            return fetch(`https://files.rcsb.org/download/${pdbId}.pdb`, { signal: AbortSignal.timeout(15000) })
                                .then(r4 => r4.ok ? r4.text() : '')
                                .then(pdbText => {
                                    const bfactors = new Array(seqLen).fill(null);
                                    const resBF = {};
                                    if (pdbText) {
                                        for (const line of pdbText.split('\n')) {
                                            if (line.startsWith('ATOM') || line.startsWith('HETATM')) {
                                                const resSeq = parseInt(line.substring(22, 26).trim());
                                                const iCode = line[26] || ' '; // M-12：保留插入码，避免 11 与 11A 碰撞混叠
                                                const bf = parseFloat(line.substring(60, 66).trim());
                                                if (!isNaN(resSeq) && !isNaN(bf)) {
                                                    // 以 (resSeq, iCode) 元组为键收集，插入码残基不再被平均到同一 UniProt 位
                                                    const key = resSeq + '|' + iCode;
                                                    if (!resBF[key]) resBF[key] = { bfs: [], uniIdx: null };
                                                    resBF[key].bfs.push(bf);
                                                    // 仅对无插入码残基按 author 编号查 SIFTS 表；插入码残基（非 canon UniProt 坐标）留 null 避免错位
                                                    if (iCode === ' ' || iCode === '') {
                                                        const uniIdx = hasMapping ? pdbToUni[resSeq] : resSeq - 1;
                                                        if (uniIdx != null && uniIdx >= 0 && uniIdx < seqLen) {
                                                            resBF[key].uniIdx = uniIdx;
                                                        }
                                                    }
                                                }
                                            }
                                        }
                                        for (const k in resBF) {
                                            const entry = resBF[k];
                                            if (entry.uniIdx != null && entry.uniIdx >= 0 && entry.uniIdx < seqLen && entry.bfs.length > 0) {
                                                bfactors[entry.uniIdx] = entry.bfs.reduce((a, b) => a + b, 0) / entry.bfs.length;
                                            }
                                        }
                                    }
                                    protein.pdbData = {
                                        pdbId, chainId: best.chain_id, resolution: best.resolution,
                                        method: best.experimental_method, coverage: best.coverage,
                                        regions: best.observed_regions?.map(r => ({ unpStart: r.unp_start, unpEnd: r.unp_end })) || [],
                                        ss: ssMap,
                                        bfactor: bfactors,
                            };
                            return true;
                        });
                });
        })          // closes ssData => { ... })
        })          // closes data => { ... })
        .catch(e => {
            console.warn('PDB 获取失败:', acc, e.message);
            protein.pdbData = null;
            return false;
        });
}



function parsePDBpLDDT(pdbText, seqLen) {
    // 从 PDB ATOM 行提取每残基的 pLDDT（B-factor）
    // M-12：不假定 PDB 编号 1-based 连续（PDB 常不从 1 起，且带插入码），
    // 改为按「观测到的残基顺序」映射到第 i 个 UniProt 残基。
    const scores = new Array(seqLen).fill(null);
    const lines = pdbText.split('\n');
    const seen = [];        // 顺序出现的残基键（去重）
    const resMap = {};      // key → [bFactor...]
    for (const line of lines) {
        if (!line.startsWith('ATOM')) continue; // HETATM 不包含在主链 pLDDT 中
        const resSeq = parseInt(line.substring(22, 26).trim());
        const iCode = line[26] || ' ';
        const key = resSeq + '|' + iCode;
        const bFactor = parseFloat(line.substring(60, 66).trim());
        if (isNaN(resSeq) || isNaN(bFactor)) continue;
        if (!resMap[key]) { resMap[key] = []; seen.push(key); }
        resMap[key].push(bFactor);
    }
    // 第 i 个观测残基 → 第 i 个 UniProt 残基（处理非 1 起点 / 插入码 / 编号不连续）
    for (let i = 0; i < seqLen && i < seen.length; i++) {
        const arr = resMap[seen[i]];
        if (arr && arr.length > 0) {
            scores[i] = arr.reduce((a, b) => a + b, 0) / arr.length;
        }
    }
    return scores;
}



function fetchPLDDTforProtein(protein) {
    if (!protein.accession) return Promise.resolve(false);
    // 先从 API 获取模型信息（含最新版本号）
    const apiUrl = `https://alphafold.ebi.ac.uk/api/prediction/${protein.accession}`;
    return fetch(apiUrl, { signal: AbortSignal.timeout(10000) })
        .then(r => {
            if (!r.ok) throw new Error('API HTTP ' + r.status);
            return r.json();
        })
        .then(data => {
            // 找匹配完整序列的模型（isoform 可能产生多个结果）
            const seqLen = protein.sequence.length;
            const match = Array.isArray(data) ? data.find(e =>
                e.uniprotAccession === protein.accession && e.uniprotEnd - e.uniprotStart + 1 === seqLen
            ) || data[0] : data;
            if (!match || !match.pdbUrl) throw new Error('No PDB URL');
            return fetch(match.pdbUrl, { signal: AbortSignal.timeout(15000) });
        })
        .then(r => {
            if (!r.ok) throw new Error('PDB HTTP ' + r.status);
            return r.text();
        })
        .then(text => {
            const parsed = parsePDBpLDDT(text, protein.sequence.length);
            protein.pLDDT = parsed;
            const validCount = parsed.filter(s => s !== null).length;
            showToast(protein.accession + ': pLDDT ' + validCount + '/' + protein.sequence.length + ' residues', 'success', 2000);
            return true;
        })
        .catch(e => {
            console.warn('pLDDT 获取失败:', protein.accession, e.message);
            showToast(protein.accession + ': pLDDT ' + (e.name === 'TimeoutError' ? '超时' : '网络连接失败'), 'warn', 4000);
            protein.pLDDT = null;
            return false;
        });
}


function updateProteinList() {
    const list = document.getElementById('file-list');
    list.innerHTML = '';

    // 展平列表：每个蛋白只显示 "accession — name"，无文件名
    // 按 proteins[] 顺序排序，使拖拽重排后列表与画布一致
    const seenAccs = new Set();
    const fastas = loadedFiles.filter(f => f.type === 'fasta');
    const allFastaAccs = [];
    for (const f of fastas) {
        if (!f.accessions) continue;
        for (const acc of f.accessions) {
            if (seenAccs.has(acc)) continue;
            seenAccs.add(acc);
            allFastaAccs.push(acc);
        }
    }
    allFastaAccs.sort((a, b) => {
        const ia = proteins.findIndex(p => p.accession === a);
        const ib = proteins.findIndex(p => p.accession === b);
        return (ia === -1 ? 9999 : ia) - (ib === -1 ? 9999 : ib);
    });
    for (const acc of allFastaAccs) {
        const p = proteins.find(p => p.accession === acc);
        const isWorking = p && p.isWorkingSeq;
        const item = document.createElement('div');
        item.className = 'file-item drag-protein';
        item.draggable = !isWorking;
        item.style.cssText = 'padding-left:18px;font-size:12px;border-bottom:none;';
        item.dataset.accession = acc;
        item.innerHTML = `<span class="drag-handle" style="cursor:${isWorking ? 'default' : 'grab'};color:var(--muted);margin-right:6px;font-size:11px;user-select:none;">${isWorking ? '🔒' : '⋮⋮'}</span><i class="fas fa-dna" style="color:var(--accent);font-size:10px"></i><span class="fname" style="flex:1;margin-left:4px;" title="${escapeHtml(acc)}">${escapeHtml(acc)} — ${escapeHtml(p?.name || '')}</span><span class="fremove" onclick="event.stopPropagation();removeProtein(${escapeHtml(JSON.stringify(acc))})"><i class="fas fa-xmark"></i></span>`;
        list.appendChild(item);
    }

    // 工作序列（始终在最底部）
    const wsProteins = proteins.filter(p => p.isWorkingSeq);
    if (wsProteins.length > 0) {
        const sep = document.createElement('div');
        sep.style.cssText = 'padding:8px 18px 4px;font-size:11px;font-weight:600;color:var(--accent);border-bottom:1px solid var(--border);background:var(--bg2);';
        sep.textContent = '🔧 ' + t('sidebar.workingSeq');
        list.appendChild(sep);
        for (const p of wsProteins) {
            const item = document.createElement('div');
            item.className = 'file-item drag-protein';
            item.style.cssText = 'padding-left:18px;font-size:12px;border-bottom:none;';
            item.dataset.accession = p.accession;
            const parentName = proteins.find(x => x.accession === p.parentAccession)?.name || '';
            item.innerHTML = `<span class="drag-handle" style="cursor:default;color:var(--muted);margin-right:6px;font-size:11px;user-select:none;">🔒</span><i class="fas fa-flask" style="color:var(--warn);font-size:10px"></i><span class="fname" style="flex:1;margin-left:4px;" title="${escapeHtml(p.accession)}">${escapeHtml(p.accession)} — ${escapeHtml(parentName)}${t('sidebar.workingSeqSuffix')}</span><span class="fremove" onclick="event.stopPropagation();removeProtein(${escapeHtml(JSON.stringify(p.accession))})"><i class="fas fa-xmark"></i></span>`;
            list.appendChild(item);
        }
    }

    // 从网络加载的蛋白（UniProt 等，无对应 loadedFiles 条目）
    const loadedAccs = new Set();
    for (const f of loadedFiles) {
        if (f.accessions) f.accessions.forEach(a => loadedAccs.add(a));
    }
    const netProteins = proteins.filter(p => !loadedAccs.has(p.accession) && p.sequence.length > 0 && !p.isWorkingSeq);
    if (netProteins.length > 0) {
        const sep = document.createElement('div');
        sep.style.cssText = 'padding:8px 18px 4px;font-size:11px;font-weight:600;color:var(--muted);border-bottom:1px solid var(--divider-white);';
        sep.textContent = '🌐 ' + t('sidebar.loadFromWeb');
        list.appendChild(sep);
        for (const p of netProteins) {
            const item = document.createElement('div');
            item.className = 'file-item drag-protein';
            const isWorking = p.isWorkingSeq;
            item.draggable = !isWorking;
            item.style.cssText = 'padding-left:18px;font-size:12px;border-bottom:none;';
            item.dataset.accession = p.accession;
            item.innerHTML = `<span class="drag-handle" style="cursor:${isWorking ? 'default' : 'grab'};color:var(--muted);margin-right:6px;font-size:11px;">${isWorking ? '🔒' : '⋮⋮'}</span><i class="fas fa-cloud-arrow-down" style="color:var(--accent)"></i><span class="fname" style="flex:1;margin-left:4px;" title="${escapeHtml(p.accession)} — ${escapeHtml(p.name || '')}">${escapeHtml(p.accession)} — ${escapeHtml(p.name || '')}</span><span class="fremove" onclick="event.stopPropagation();removeProtein(${escapeHtml(JSON.stringify(p.accession))})"><i class="fas fa-xmark"></i></span>`;
            list.appendChild(item);
        }
    }
    document.getElementById('empty-state').classList.toggle('hidden', proteins.length > 0);
    const simBtn = document.getElementById('btn-similarity');
    if (simBtn) simBtn.style.display = proteins.length >= 2 ? '' : 'none';
    const conBtn = document.getElementById('btn-conservation');
    if (conBtn) conBtn.style.display = proteins.length >= 2 ? '' : 'none';
    const simDD = document.getElementById('btn-similarity-dd');
    const conDD = document.getElementById('btn-conservation-dd');
    if (simDD) simDD.style.display = proteins.length >= 2 ? '' : 'none';
    if (conDD) conDD.style.display = proteins.length >= 2 ? '' : 'none';
    updateAddFeatureTargets();
    updateFeatureFilterTargets();
    // 更新文件计数
    const fc = document.getElementById('file-count');
    if (fc) fc.textContent = proteins.length;
    // 刷新克隆面板（如果当前在克隆 tab）
    const cloneTab = document.querySelector('.sbtab[data-tab="clone"]');
    if (cloneTab && cloneTab.classList.contains('active')) {
        openClonePanel();
    }
    // 防御性：i18n 初始化时 viewer 可能尚未构造完（如 jsdom 桩环境），避免整段 UI 初始化崩溃
    if (typeof viewer !== 'undefined' && viewer && typeof viewer.markDirty === 'function') viewer.markDirty();
}



function buildLegend() {
    const grid = document.getElementById('legend-grid');
    if (!grid) return;
    grid.innerHTML = '';
    const displayTypes = [
        // UniProt 区域特征（常用）
        'Chain', 'Domain/Region', 'Disulfide bond',
        // UniProt 点特征（常用）
        'Glycosylation', 'Active site', 'Binding site',
        // 手动特征（常用）
        '替换', '磷酸化',
        '缺失', '截断', '标签',
        // 其他
        'Other',
    ];
    for (const type of displayTypes) {
        let color;
        let swatchHtml;
        if (type === '替换') {
            color = '#eab308';
            swatchHtml = `<span style="color:${color};font-family:'JetBrains Mono',monospace;font-size:11px;font-weight:600">[E]</span>`;
        } else if (type === '磷酸化') {
            color = FEATURE_COLORS['Phosphorylation'] || '#eab308';
            swatchHtml = `<div class="legend-swatch point" style="color:${color};border-bottom-color:${color}"></div>`;
        } else if (type === '缺失') {
            color = '#ef4444';
            swatchHtml = `<span style="color:${color};font-family:'JetBrains Mono',monospace;font-size:13px;font-weight:600;text-decoration:line-through">S</span>`;
        } else if (type === '截断') {
            color = '#ef4444';
            swatchHtml = `<span style="color:${color};font-family:'JetBrains Mono',monospace;font-size:13px;font-weight:600;text-decoration:line-through">G···</span>`;
        } else if (type === '标签') {
            color = '#8b5cf6';
            swatchHtml = `<span style="background:${color}33;color:${color};border:1px solid ${color}55;border-radius:3px;padding:0 4px;font-size:10px;font-weight:600">TAG</span>`;
        } else {
            color = FEATURE_COLORS[type] || FEATURE_COLORS['Other'] || '#64748b';
        }
        if (!swatchHtml) {
            if (type === 'Glycosylation' || type === 'Active site' || type === 'Binding site') {
                swatchHtml = `<div class="legend-swatch point" style="color:${color};border-bottom-color:${color}"></div>`;
            } else if (type === 'Disulfide bond') {
                swatchHtml = `<div style="width:12px;height:6px;border:2px solid ${color};border-top:none;border-radius:0 0 6px 6px;flex-shrink:0"></div>`;
            } else if (type === 'Other') {
                swatchHtml = `<div class="legend-swatch diamond" style="color:${color};background:${color}"></div>`;
            } else {
                swatchHtml = `<div class="legend-swatch" style="background:${color}"></div>`;
            }
        }
        const item = document.createElement('div');
        item.className = 'legend-item';
        item.innerHTML = swatchHtml + `<span>${type}</span>`;
        grid.appendChild(item);
    }
}



function togglePLDDT() {
    // P3：返回 Promise——开启时等待 pLDDT 数据加载完成才 resolve（agent 工具 await 后可立即使用数据）
    if (plddtLoading) return _plddtLoadPromise || Promise.resolve();
    plddtEnabled = !plddtEnabled;
    const btn = document.getElementById('btn-plddt-dd');
    if (!plddtEnabled) {
        btn.style.color = 'var(--muted)';
        btn.classList.remove('tb-primary');
        if (viewer) { viewer.markDirty(); viewer.render(); }
        return Promise.resolve();
    }
    btn.style.color = 'var(--accent)';
    btn.classList.add('tb-primary');
    showToast(t('toast.plddtLoading'), 'info');
    // 检查哪些蛋白没有 pLDDT 数据
    const missing = proteins.filter(p => {
        if (!p.accession || p.sequence.length === 0) return false;
        if (p.pLDDT) return false;
        // 验证 accession 格式（至少含字母数字）
        return /^[A-Za-z0-9_]+$/.test(p.accession);
    });
    showToast(t('toast.plddtPending') + ' ' + missing.length + ' proteins', 'info', 3000);
    if (missing.length === 0) {
        if (viewer) { viewer.markDirty(); viewer.render(); }
        return Promise.resolve();
    }
    plddtLoading = true;
    showToast(t('toast.plddtFetching'), 'info');
    const done = new Promise(resolve => {
        let completed = 0;
        for (const p of missing) {
            // .catch 兜底：单蛋白拉取失败（网络/超时）不阻塞整体完成，避免 plddtLoading 永久卡死
            fetchPLDDTforProtein(p).catch(() => {}).then(() => {
                completed++;
                if (completed >= missing.length) {
                    plddtLoading = false;
                    _plddtLoadPromise = null;
                    if (viewer) viewer.render();
                    resolve();
                }
            });
        }
    });
    _plddtLoadPromise = done;
    return done;
}


function togglePDB() {
    // P3：返回 Promise——开启时等待 PDB 结构数据加载完成才 resolve（agent 工具 await 后可立即使用数据）
    if (pdbLoading) return _pdbLoadPromise || Promise.resolve();
    pdbEnabled = !pdbEnabled;
    const btn = document.getElementById('btn-pdb-dd');
    if (!pdbEnabled) {
        btn.style.color = 'var(--muted)';
        btn.classList.remove('tb-primary');
        if (viewer) viewer.render();
        return Promise.resolve();
    }
    btn.style.color = 'var(--accent)';
    btn.classList.add('tb-primary');
    // 已缓存数据的蛋白直接显示
    const cached = proteins.filter(p => p.pdbData);
    const missing = proteins.filter(p => p.sequence.length > 0 && p.accession && !p.pdbData);
    if (missing.length === 0) {
        if (viewer) viewer.render();
        showToast('PDB: ' + cached.length + ' ' + t('toast.seqLoaded'), 'success', 2000);
        return Promise.resolve();
    }
    pdbLoading = true;
    showToast(t('toast.pdbLoading'), 'info');
    const done = new Promise(resolve => {
        let completed = 0;
        for (const p of missing) {
            // .catch 兜底：单蛋白拉取失败（网络/超时）不阻塞整体完成，避免 pdbLoading 永久卡死
            fetchBestPDB(p).catch(() => {}).then(() => {
                completed++;
                if (completed >= missing.length) {
                    pdbLoading = false;
                    _pdbLoadPromise = null;
                    if (viewer) viewer.render();
                    showToast(t('toast.pdbLoaded'), 'success');
                    resolve();
                }
            });
        }
    });
    _pdbLoadPromise = done;
    return done;
}



function updateWSToggleBtn() {
    const b = document.getElementById('ws-toggle-btn');
    if (!b) return;
    // 固定文字，不根据状态改变
    b.innerHTML = '<i class="fas fa-plus-circle"></i> ' + t('clone.createWS');
}

