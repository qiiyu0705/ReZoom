// ====== AI 助手模块 ======
// 依赖：misc.js（全局变量）、clone.js（workingSeq）
// 加载顺序：最后一个 script 标签（viewer.js/alignment.js 之后）

// ====== Step 1: 提取当前画布状态 ======
function buildContext() {
    const ctx = {};

    // ====== 检查是否有参考蛋白 ======
    const proteinList = typeof proteins !== 'undefined' ? proteins : [];

    // 蛋白质基本信息 + 结构数据
    ctx.proteins = proteinList.map((p, pi) => {
        const info = {
            name: p.name || '',
            accession: p.accession || '',
            length: (p.sequence || '').length,
            features: (p.features || []).map(f => ({
                type: f.type,
                start: f.start,
                end: f.end,
                description: f.description || '',
                category: f.category || 'region'
            }))
        };

        // ====== 所有蛋白提供全长序列 ======
        if (p.sequence) {
            info.sequence = p.sequence;
        }

        // ====== 多序列比对列映射 ======
        const alignData = alignmentData?.[p.accession];
        if (alignData?.displayPos) {
            // displayPos[i] = 该残基在比对中的列号（0-based）
            info.alignmentPosition = alignData.displayPos;
            // refPos[i] = 该残基映射到参考序列的哪个位置（仅查询蛋白有值）
            if (alignData.refPos) {
                info.refPos = alignData.refPos;
            }
        }

        // pLDDT 摘要（不嵌入完整数组）
        if (p.pLDDT && Array.isArray(p.pLDDT) && p.pLDDT.length > 0) {
            const vals = p.pLDDT.filter(v => v !== null && v !== undefined);
            if (vals.length > 0) {
                const sum = vals.reduce((a, b) => a + b, 0);
                info.pLDDT = {
                    coverage: Math.round(vals.length / p.sequence.length * 100) + '%',
                    avg: Math.round(sum / vals.length),
                    min: Math.round(vals.reduce((m, v) => v < m ? v : m, vals[0])),
                    max: Math.round(vals.reduce((m, v) => v > m ? v : m, vals[0])),
                    highConf: vals.filter(v => v > 90).length,  // pLDDT > 90
                    lowConf: vals.filter(v => v < 50).length     // pLDDT < 50
                };
            }
        }

        // PDB 结构数据摘要
        if (p.pdbData && p.pdbData.pdbId) {
            info.pdb = {
                pdbId: p.pdbData.pdbId,
                chain: p.pdbData.chainId,
                resolution: p.pdbData.resolution ? p.pdbData.resolution + 'Å' : 'N/A',
                method: p.pdbData.method || '',
                coverage: p.pdbData.coverage ? Math.round(p.pdbData.coverage * 100) + '%' : undefined,
                regions: (p.pdbData.regions || []).map(r => `${r.unpStart}-${r.unpEnd}`)
            };
        }

        // 特征统计
        const features = p.features || [];
        const regionTypes = [...new Set(features.filter(f => f.category === 'region').map(f => f.type))];
        const ptmTypes = [...new Set(features.filter(f => f.category === 'point').map(f => f.type))];
        if (regionTypes.length > 0 || ptmTypes.length > 0) {
            info.featureSummary = {};
            if (regionTypes.length > 0) info.featureSummary.regionTypes = regionTypes;
            if (ptmTypes.length > 0) info.featureSummary.ptmTypes = ptmTypes;
        }

        return info;
    });

    // 对齐信息
    const alignKeys = typeof alignmentData !== 'undefined' && alignmentData
        ? Object.keys(alignmentData).filter(k => k !== 'cols' && k !== 'matchPct') : [];
    if (alignKeys.length >= 2) {
        const matchPcts = alignKeys.map(k => alignmentData[k]?.matchPct).filter(v => v !== undefined);
        ctx.alignment = {
            alignedAccessions: alignKeys,
            totalColumns: alignmentData[alignKeys[0]]?.cols || 0,
            averageMatchPct: matchPcts.length > 0
                ? Math.round(matchPcts.reduce((a, b) => a + b, 0) / matchPcts.length)
                : undefined
        };
        // 如果有关联的保守性着色数据，标记
        if (typeof alignmentMatchPcts !== 'undefined' && Object.keys(alignmentMatchPcts).length > 0) {
            ctx.alignment.perColumnScoresAvailable = true;
            // 注入每条序列的匹配百分比
            ctx.alignment.matchPcts = {};
            for (const p of proteinList) {
                if (alignmentMatchPcts[p.accession] !== undefined) {
                    ctx.alignment.matchPcts[p.accession] = alignmentMatchPcts[p.accession];
                }
            }
        }
    }

    // 特征统计汇总（跨蛋白的特征类型分布）
    if (proteinList.length > 0) {
        const allFeatures = proteinList.flatMap(p => (p.features || []).map(f => ({
            ...f,
            _proteinAcc: p.accession,
            _proteinName: p.name
        })));
        if (allFeatures.length > 0) {
            // 按特征类型分组统计
            const typeStats = {};
            for (const f of allFeatures) {
                if (!typeStats[f.type]) typeStats[f.type] = { count: 0, proteins: [] };
                typeStats[f.type].count++;
                if (!typeStats[f.type].proteins.includes(f._proteinAcc)) {
                    typeStats[f.type].proteins.push(f._proteinAcc);
                }
            }
            ctx.featureStatistics = Object.entries(typeStats).map(([type, info]) => ({
                type,
                totalCount: info.count,
                proteinCount: info.proteins.length,
                proteins: info.proteins
            }));
        }
    }

    // 相似性矩阵（两两序列 NW 一致度）
    if (proteinList.length >= 2) {
        ctx.similarityMatrix = [];
        for (let i = 0; i < proteinList.length; i++) {
            for (let j = i + 1; j < proteinList.length; j++) {
                if (typeof needlemanWunsch === 'function') {
                    try {
                        const seq1 = proteinList[i].sequence;
                        const seq2 = proteinList[j].sequence;
                        if (seq1 && seq2 && seq1.length > 0 && seq2.length > 0) {
                            const pct = needlemanWunsch(seq1, seq2);
                            ctx.similarityMatrix.push({
                                seq1: proteinList[i].accession,
                                seq2: proteinList[j].accession,
                                identity: Math.round(pct * 10) / 10
                            });
                        }
                    } catch (e) {
                        console.warn('buildContext: NW 计算跳过', proteinList[i].accession, proteinList[j].accession, e.message);
                    }
                }
            }
        }
    }

    // 局部比对结果 (alignSelectedRegion)
    if (typeof activeSiteAlignResults !== 'undefined' && activeSiteAlignResults && activeSiteAlignResults.queries?.length > 0) {
        ctx.localAlignment = {
            refAccession: activeSiteAlignResults.ref,
            refRegion: `${activeSiteAlignResults.region.refStart}-${activeSiteAlignResults.region.refEnd}`,
            queries: activeSiteAlignResults.queries.map(q => ({
                accession: q.accession,
                refPos: `${q.refStart}-${q.refEnd}`,
                queryPos: `${q.qryStart}-${q.qryEnd}`,
                matchPct: q.matchPct,
                score: q.score
            }))
        };
    }

    // 当前选中区域
    if (typeof seqSelection !== 'undefined' && seqSelection && seqSelection.pIdx >= 0 && seqSelection.start >= 0) {
        const p = proteins[seqSelection.pIdx];
        const selStart = seqSelection.start;
        const selEnd = seqSelection.end;
        const selSeq = p ? p.sequence.slice(selStart, selEnd + 1) : null;
        const ctx5 = 5; // 前后各5个残基
        const flankStart = Math.max(0, selStart - ctx5);
        const flankEnd = Math.min((p ? p.sequence.length : 0) - 1, selEnd + ctx5);
        const flankSeq = p ? p.sequence.slice(flankStart, flankEnd + 1) : null;

        ctx.selection = {
            proteinIndex: seqSelection.pIdx,
            proteinName: p ? p.name : '?',
            start: selStart + 1,  // 1-based 给 AI
            end: selEnd + 1,
            length: selEnd - selStart + 1,
            selectedSequence: selSeq,
            flankingContext: flankSeq !== selSeq ? {
                start: flankStart + 1,
                end: flankEnd + 1,
                sequence: flankSeq,
                marker: ' '.repeat(selStart - flankStart) + '^'.repeat(selEnd - selStart + 1)
            } : undefined
        };

        // 如果已对齐，尝试找选中在比对中的位置
        if (p && alignmentData?.[p.accession]?.displayPos) {
            const dp = alignmentData[p.accession].displayPos;
            // 找出选中区间的第一个残基在 displayPos 中的索引
            const alignColStart = dp.indexOf(dp[selStart]);
            const alignColEnd = dp.lastIndexOf(dp[Math.min(selEnd, dp.length - 1)]);
            if (alignColStart >= 0) {
                ctx.selection.alignmentColumn = `${alignColStart + 1}-${alignColEnd + 1}`;
            }
        }
    }

    // 克隆相关
    if (typeof workingSeq !== 'undefined' && workingSeq) {
        ctx.clone = {
            hasWorkingSequence: !!workingSeq.truncated,
            insertionPoint: workingSeq.insertionIdx >= 0 ? workingSeq.insertionIdx : null,
            insertedTags: workingSeq.insertedTags || []
        };
    }

    // 特性标记（当前可用功能）
    ctx.availableData = [];
    if (proteinList.every(p => p.sequence)) ctx.availableData.push('all protein full sequences');
    if (ctx.alignment) ctx.availableData.push('column-wise alignment mapping (alignmentPosition + refPos)');
    if (plddtEnabled) ctx.availableData.push('pLDDT confidence');
    if (pdbEnabled) ctx.availableData.push('PDB structure coverage');
    if (proteinList.some(p => p.features?.length > 0)) ctx.availableData.push('UniProt features');
    if (ctx.alignment) ctx.availableData.push('sequence alignment');
    if (ctx.localAlignment) ctx.availableData.push('local Smith-Waterman alignment');

    // 统计
    ctx.totalProteins = ctx.proteins.length;
    ctx.totalFeatures = ctx.proteins.reduce((sum, p) => sum + p.features.length, 0);

    return ctx;
}

// ====== Step 2: 构建 system prompt ======
function buildSystemPrompt() {
    const ctx = buildContext();
    const json = JSON.stringify(ctx, null, 2);

    // 构建工具列表描述（避免在模板字面量中嵌套模板字面量）
    const toolListStr = typeof TOOL_REGISTRY !== 'undefined'
        ? Object.values(TOOL_REGISTRY).map(t =>
            '- **' + t.name + '**: ' + t.description
        ).join('\n')
        : '(none loaded)';

    return `You are a chemical biology assistant specializing in protein sequence analysis.
You are helping a researcher analyze proteins in a visualization tool.

## Current Visualization State (JSON)
\`\`\`json
${json}
\`\`\`

## Instructions
- Answer based on the provided data (sequences, features, alignment, pLDDT, PDB).
- Be concise and professional.
- When discussing specific residue positions, use 1-based numbering.
- **All proteins have their full \`sequence\` field available.** Use them for primer design, reverse translation, motif scanning, physicochemical analysis, or any residue-level reasoning.
- **Alignment columns**: Proteins with alignment data have \`alignmentPosition[i]\` = the alignment column (0-based) for residue \`i\`. Query proteins also have \`refPos[i]\` = which reference residue aligns to residue \`i\`. Use these for column-wise conservation analysis: residues in different proteins that share the same \`alignmentPosition\` are aligned to each other.
- You CAN suggest cloning strategies (tag insertion, primers) based on the working sequence if available.
- If the user asks about domains or features, reference the feature data above.
- If specific details (like per-column conservation) are not in the JSON, clearly state what is missing.
- If pLDDT data is available, reference high-confidence (pLDDT > 90) vs low-confidence (pLDDT < 50) regions.
- If local alignment results are available, use them to answer questions about specific regions.
- Alignment positions use 1-based column numbering.

## Tool Calling
You have access to a set of tools that can perform operations on the visualization.
You can call tools in two ways:

### Option 1 — Function Calling (Recommended)
The API supports OpenAI-compatible function calling. When you want to perform an action, respond with a function_call. The available functions are listed in the \`tools\` parameter of this request.

### Option 2 — Text-Embedded Commands (Fallback)
If function calling is not available in this session, embed tool commands in your text response using this format:
\`[TOOL: {"name": "toolName", "arguments": {...}}]\`

**Example:** To fetch a UniProt sequence:
\`[TOOL: {"name": "fetchUniProt", "arguments": {"accessions": "O00469"}}]\`

### Available Tools
${toolListStr}

### Rules (CRITICAL - Follow exactly)
- **CRITICAL: ALWAYS call a tool when the user asks for an action that has a matching tool.** Do NOT just explain what the tool would do — actually call it. The tools change the actual visualization state.
- **Never fabricate tool results or describe tool output in your own words without calling the tool.** If the user says "show pLDDT", call togglePLDDT. If the user says "turn on coloring", call toggleAAColoring. Do NOT just describe what pLDDT or coloring would look like.
- **There is NO exception.** Even for seemingly simple actions like "switch theme", "reset alignment", or "export log" — these all have dedicated tools. You MUST call the tool and wait for the result. Pretending to perform an action without calling the tool is strictly forbidden.
- After calling a tool, wait for the tool result before providing analysis. The result will tell you what actually happened.
- **The current visualization state in the JSON above is ALWAYS the truth.** Do not assume state from conversation history — the JSON updates each round.
- You can call MULTIPLE tools in sequence to complete a multi-step workflow (e.g., first fetchUniProt, then autoAlign).
- When calling tools, use Function Calling (Option 1) if available, or embed [TOOL:] commands (Option 2) as fallback.
- If the user asks for analysis only (no action needed), just answer from the data provided above.
- **When answering questions about protein function, disease association, or experimental methods: your training data may be incomplete or outdated. Use searchPubMed to find up-to-date literature before answering, especially when the user asks about specific proteins' functions or disease relevance.**

## Language
Respond in the same language as the user's question. If the user writes in Chinese, respond in Chinese. If English, respond in English. Do not switch languages mid-conversation.`;
}


// ====== Step 3: 调用 API（已迁移至 agent-engine.js: agentLoop） ======
// askAIStream 已被删除——旧版流式 API 调用函数。
// 所有 Agent 操作现在通过 agentLoop() 统一处理。
