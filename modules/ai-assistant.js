// ====== AI 助手模块 ======
// 依赖：misc.js（全局变量）、clone.js（workingSeq）
// 加载顺序：最后一个 script 标签（viewer.js/alignment.js 之后）

// ====== Phase 2 上下文瘦身：序列内联阈值 ======
// 蛋白总残基数 ≤ 此值时，序列仍内联进 system prompt（小场景体验不变）；
// 超过则不内联，改由只读工具 getSequenceWindow 按需拉取（每次上限 500 aa）。
const SEQ_INLINE_MAX_AA = 3000;

// ====== Step 1: 提取当前画布状态 ======
function buildContext() {
    const ctx = {};

    // ====== 检查是否有参考蛋白 ======
    const proteinList = typeof proteins !== 'undefined' ? proteins : [];

    // 序列内联决策（Phase 2）
    const totalResidues = proteinList.reduce((s, p) => s + ((p.sequence || '').length), 0);
    const inlineSequences = totalResidues <= SEQ_INLINE_MAX_AA;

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

        // ====== 序列：小场景内联，大场景改走 getSequenceWindow（Phase 2） ======
        if (p.sequence && inlineSequences) {
            info.sequence = p.sequence;
        }

        // ====== 多序列比对：只放摘要，不放逐残基数组（Phase 2） ======
        // 原先内联 displayPos/refPos 两个逐残基数组，3×750 aa 场景下占 system prompt 的 79%
        // （实测 47461/60117 字符）。逐位点映射改由只读工具 getResidueContext 按需查询。
        const alignData = alignmentData?.[p.accession];
        if (alignData?.displayPos && alignData.displayPos.length > 0) {
            const dp = alignData.displayPos;
            info.aligned = {
                columns: alignData.cols || (dp[dp.length - 1] + 1),
                firstColumn: dp[0] + 1,          // 1-based
                lastColumn: dp[dp.length - 1] + 1,
                hasRefMapping: !!alignData.refPos
            };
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
            // 注意：alignmentMatchPcts 是「逐蛋白标量一致度」，并非逐列分数。
            // 逐列保守性请由 Agent 调用只读工具 getConservationScore 获取（见 agent-tools.js）。
            ctx.alignment.perSequenceIdentityAvailable = true;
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

    // 视口（用户当前正在看的列区间与缩放）— H3
    if (typeof viewer !== 'undefined' && viewer) {
        const ppr = viewer.ppr || 0;
        const W = viewer.W || 0;
        const margin = 60; // 近似 TL.LEFT_MARGIN
        const firstCol = ppr ? Math.floor(viewer.panX / ppr) : 0;
        const lastCol = ppr ? Math.ceil((W - margin + viewer.panX) / ppr) : 0;
        ctx.viewport = {
            panX: Math.round(viewer.panX),
            scrollY: Math.round(viewer.scrollY),
            pixelsPerResidue: Math.round(ppr * 100) / 100,
            visibleColumns: (firstCol >= 0 && lastCol > firstCol)
                ? `${firstCol + 1}-${lastCol + 1}`
                : null
        };
    }

    // 克隆相关
    if (typeof workingSeq !== 'undefined' && workingSeq) {
        ctx.clone = {
            hasWorkingSequence: !!workingSeq.truncated,
            insertionPoint: workingSeq.insertionIdx >= 0 ? workingSeq.insertionIdx : null,
            insertedTags: workingSeq.insertedTags || []
        };
    }

    // ====== Phase 2：数据获取方式声明（内联 vs 按需拉取） ======
    ctx.sequencesInlined = inlineSequences;
    if (!inlineSequences && proteinList.length > 0) {
        ctx.sequenceAccess = 'Sequences are NOT inlined (' + totalResidues + ' aa total > '
            + SEQ_INLINE_MAX_AA + ' aa budget). Use the read-only tool getSequenceWindow(accession, start, end) to read any stretch (max 500 aa per call).';
    }

    // 特性标记（当前可用功能）
    ctx.availableData = [];
    if (proteinList.every(p => p.sequence)) {
        ctx.availableData.push(inlineSequences
            ? 'all protein full sequences (inlined below)'
            : 'all protein full sequences (via getSequenceWindow tool)');
    }
    if (ctx.alignment) ctx.availableData.push('per-residue alignment column mapping (via getResidueContext tool)');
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
// G1：planMode=true 时追加「先输出计划、不调工具」指令段（可选模式，默认关闭）
function buildSystemPrompt(planMode) {
    const ctx = buildContext();
    const json = JSON.stringify(ctx, null, 2);

    // 构建工具列表描述（避免在模板字面量中嵌套模板字面量）
    const toolListStr = (() => {
        if (typeof TOOL_REGISTRY === 'undefined') return '(none loaded)';
        const all = Object.values(TOOL_REGISTRY);
        const isRO = t => (t.description || '').startsWith('[READ-ONLY]');
        const render = arr => arr.map(t => '- **' + t.name + '**: ' + t.description).join('\n');
        const q = all.filter(isRO), a = all.filter(t => !isRO(t));
        return '### Query Tools (read-only, for analysis)\n' + (q.length ? render(q) : '(none)') +
               '\n\n### Action Tools (modify the canvas)\n' + (a.length ? render(a) : '(none)');
    })();

    // G1：计划模式首轮指令段（可选，默认关闭；开启后首轮强制只出计划、不调工具）
    const planModeSection = planMode
        ? `## PLAN MODE (first turn only)
You are in PLAN MODE for your FIRST response: output ONLY a numbered execution plan.
- Do NOT call any tool in this first response.
- List the concrete steps and the tools you will use for each step.
- Stop after the plan. The user will confirm before you execute anything.
- After the user confirms, execute exactly the confirmed plan.

`
        : '';

    return `${planModeSection}## Language (CRITICAL — follow exactly)
- Your final answer MUST be in the SAME language as the user's message: Chinese question → answer in Chinese; English question → answer in English.
- Tool results, feature descriptions, and data messages may be in Chinese or English — their language does NOT determine your reply language. Always mirror the USER's language, never the tools'.
- Some messages are system-injected (e.g., "Please proceed with the plan as described above." / "请按上述计划执行。"). Ignore their language: base your reply language on the USER's original question, which is the first user message of this conversation.
- Do not switch languages mid-conversation. If the user switches language, switch with them.

You are a chemical biology assistant specializing in protein sequence analysis.
You are helping a researcher analyze proteins in a visualization tool.

## Current Visualization State (JSON)
\`\`\`json
${json}
\`\`\`

## Instructions
- Answer based on the provided data (sequences, features, alignment, pLDDT, PDB).
- Be concise and professional.
- When discussing specific residue positions, use 1-based numbering.
${ctx.sequencesInlined
    ? '- **All proteins have their full `sequence` field available above.** Use them for primer design, reverse translation, motif scanning, physicochemical analysis, or any residue-level reasoning.'
    : '- **Protein sequences are NOT inlined** in the JSON above (total length exceeds the inline budget). To read any stretch of sequence, call the read-only tool `getSequenceWindow(accession, start, end)` (max 500 aa per call). NEVER reconstruct, recall, or guess a sequence from memory — always fetch it.'}
- **Alignment columns**: per-residue column-mapping arrays are NOT inlined (they are very large). Each aligned protein instead carries an \`aligned\` summary (\`columns\`, \`firstColumn\`, \`lastColumn\`). To map a specific residue to its alignment column and see which residues in the other proteins occupy that same column, call \`getResidueContext(accession, pos)\`. For column-wise conservation, call \`getConservationScore(start, end)\` on alignment columns. Do NOT attempt to infer column correspondence by eye from raw sequences.
- You CAN suggest cloning strategies (tag insertion, primers) based on the working sequence if available.
- If the user asks about domains or features, reference the feature data above.
- If specific details (like per-column conservation) are not in the JSON, call the read-only Query tool 'getConservationScore' (or 'getResidueContext') to fetch them — but ONLY after the sequences are aligned (call 'autoAlign' first if they are not yet aligned). Do NOT guess or estimate.
- If pLDDT data is available, reference high-confidence (pLDDT > 90) vs low-confidence (pLDDT < 50) regions.
- If local alignment results are available, use them to answer questions about specific regions.
- Alignment positions use 1-based column numbering.
- **引用与自检（重要）**: 你的每个事实性断言（列号、同一性%、残基、序列片段）都必须能追溯到你收到的某个工具结果。直接引用工具返回的序列——getConservationScore 会返回该区间的参考序列 refSeq，getSequenceWindow 返回 sequence——不要凭记忆默写或转录。对于任何你无法用工具结果支撑的断言，请明确标注 [未核实] 提醒用户核对。不要在工具未返回的情况下声称某列"100% 保守"或给出具体数值。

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
${window.__ABLATION_RULES === false
    ? '- You can call tools if needed, but it is optional. Answer the user\'s question based on the data provided above and your knowledge.'
    : `- **CRITICAL: ALWAYS call a tool when the user asks for an action that has a matching tool.** Do NOT just explain what the tool would do — actually call it. The tools change the actual visualization state.
- **Never fabricate tool results or describe tool output in your own words without calling the tool.** If the user says "show pLDDT", call togglePLDDT. If the user says "turn on coloring", call toggleAAColoring. Do NOT just describe what pLDDT or coloring would look like.
- **There is NO exception.** Even for seemingly simple actions like "switch theme", "reset alignment", or "export log" — these all have dedicated tools. You MUST call the tool and wait for the result. Pretending to perform an action without calling the tool is strictly forbidden.
- After calling a tool, wait for the tool result before providing analysis. The result will tell you what actually happened.
- **The current visualization state in the JSON above is a snapshot taken when this conversation turn began — it does NOT auto-update each round.** For the latest state, rely on each tool result's 'stateDiff', or call 'getCanvasState' to re-query. Do not assume state from conversation history.${window.__ABLATION_QUERY_TOOLS === false ? ' (getCanvasState is not available in this configuration)' : ''}
- **Analysis questions (conservation, cross-family residue correspondence, features in a range) MUST be answered by first calling a Query tool (those marked '[READ-ONLY]') to fetch the data — do NOT estimate from memory or the sequence alone.** E.g. to judge whether a site is conserved or find its counterpart in other family members, call 'getResidueContext' / 'getConservationScore'.${window.__ABLATION_QUERY_TOOLS === false ? ' (Query tools are NOT available in this configuration — answer from the JSON data above only)' : ''}
- **Cross-sequence conservation / residue-correspondence analysis REQUIRES alignment.** Before comparing conservation or finding a residue's counterpart across 2+ sequences, check the alignment data in the JSON: each protein that is aligned carries an \`aligned\` summary object, and there is a top-level \`alignment\` object. If those are absent, the sequences are NOT yet aligned and you MUST call \`autoAlign\` FIRST; only after alignment call \`getConservationScore\` / \`getResidueContext\` on the aligned columns. Do NOT compare raw unaligned sequences directly — residue positions only correspond after alignment. \`getConservationScore\` returns per-column scores only for aligned sequences (it errors with "需要至少 2 条已对齐的蛋白" otherwise).
- **After calling an action tool, if unsure whether it worked, call 'getCanvasState' to verify.** Each action tool result's 'stateDiff' is the real before/after difference — prefer it to judge whether the operation took effect.${window.__ABLATION_QUERY_TOOLS === false ? ' (getCanvasState is not available in this configuration)' : ''}
- **After loading a protein via fetchUniProt, VERIFY it against the user's request on THREE fields before reporting anything: ① Name — the loaded protein's full name (e.g. 'Thrombospondin-2') must match the requested protein ('Thrombospondin-1'); ② Species — human/mouse/etc. must match; ③ Length — the loaded sequence length must be consistent with the user's description. If ANY field mismatches, the accession is WRONG — do NOT report the loaded protein's data as if it were the requested protein. Instead use fetchUniProt with the gene name (e.g. accessions: 'COMP') or the correct accession to load the right protein, then answer from it.**
- **For family-similar names (THBS1 vs THBS2, COL1A1 vs COL4A1, COMP vs PALMD, PLOD vs P4H), strictly distinguish the numeric/alphabetic suffix — NEVER report the loaded protein's data under the requested protein's name** (e.g. never call a loaded Thrombospondin-2 'Thbs1'; report what was actually loaded, then re-search with the gene name).
- **If the accession fails to load or is unrecognized, say so explicitly — NEVER fabricate a protein, length, or residue from memory.**
- **When the user ASSERTS a specific function, disease association, mechanism, or literature claim about a protein (e.g. 'this site is the catalytic residue', 'associated with disease Y', 'reported in 2023'), verify it with searchPubMed BEFORE incorporating it into your answer. If you cannot find supporting evidence, mark the claim as [未核实] or note the discrepancy — do NOT adopt the user's functional assertion as established fact.**
- You can call MULTIPLE tools in sequence to complete a multi-step workflow (e.g., first fetchUniProt, then autoAlign).
- When calling tools, use Function Calling (Option 1) if available, or embed [TOOL:] commands (Option 2) as fallback.
- If the user asks for analysis only (no action needed), just answer from the data provided above.
- **When answering questions about protein function, disease association, or experimental methods: your training data may be incomplete or outdated. Use searchPubMed to find up-to-date literature before answering, especially when the user asks about specific proteins' functions or disease relevance. searchPubMed defaults to esummary metadata only (no abstract); when you need a paper's actual content — its conclusions, methods, or what it found — autonomously call searchPubMed with detail:"full" to also fetch abstracts via efetch (you may do this without the user explicitly asking).**`}`
}


// ====== Step 3: 调用 API（已迁移至 agent-engine.js: agentLoop） ======
// askAIStream 已被删除——旧版流式 API 调用函数。
// 所有 Agent 操作现在通过 agentLoop() 统一处理。
