/**
 * BioMSA 多序列对齐集成模块
 *
 * 用 BioMSA（渐进式对齐）替换默认的 pairwise NW 对齐。
 * BioMSA 是纯 JS、MIT 协议、24KB 的 MSA 库。
 *
 * GitHub: https://github.com/ppillot/biomsalign
 */

(function () {
    'use strict';

    // ====== BioMSA 对齐引擎 ======

    /**
     * 调用 BioMSA 对 proteins 进行多序列对齐
     * @param {Array} proteins - 璃朱 ReZoom 的 proteins 数组
     * @returns {Object|null} alignmentData 格式的结果，或在失败时返回 null
     */
    window.biomsaAlign = async function (proteins) {
        if (typeof biomsa === 'undefined') {
            console.warn('[BioMSA] biomsa 库未加载，回退到默认 NW');
            return null;
        }
        if (!proteins || proteins.length < 2) {
            console.warn('[BioMSA] 序列数不足');
            return null;
        }

        const ref = proteins[0];
        const refSeq = ref.sequence;
        const queries = proteins.slice(1); // 工作序列也参与比对

        // 收集所有序列（ref + query）
        const seqs = [refSeq];
        const names = [ref.accession];
        for (const q of queries) {
            seqs.push(q.sequence);
            names.push(q.accession);
        }

        try {
            const aligned = await biomsa.align(seqs, { type: 'amino' });
            if (!aligned || aligned.length !== seqs.length) {
                console.warn('[BioMSA] 返回结果异常');
                return null;
            }

            const result = {};
            const alnLen = aligned[0].length;

            // 参考序列的 displayPos（恒等映射）
            const refDP = [];
            let refCount = 0;
            for (let col = 0; col < alnLen; col++) {
                if (aligned[0][col] !== '-') {
                    refDP.push(refCount++);
                }
            }
            result[ref.accession] = {
                displayPos: refDP,
                cols: alnLen, // M-9：与 query 统一口径为对齐总宽（含 gap），避免迷你地图/滚动边界低估
                matchPct: 100,
                offset: 0,
            };

            // 计算每条 query 的 refPos
            for (let qi = 0; qi < queries.length; qi++) {
                const q = queries[qi];
                const ai = qi + 1; // aligned 数组索引

                const refPos = [];
                let refIdx = 0;
                let queryResidueCount = 0;

                for (let col = 0; col < alnLen; col++) {
                    const refChar = aligned[0][col];
                    const qChar = aligned[ai][col];

                    if (qChar !== '-') {
                        // query 有残基
                        if (refChar !== '-') {
                            // 双方都有残基 → 对齐到 ref 索引
                            refPos[queryResidueCount] = refIdx;
                            refIdx++;
                        } else {
                            // ref 有 gap，query 有残基 → 插入（refPos = -1）
                            refPos[queryResidueCount] = -1;
                        }
                        queryResidueCount++;
                    } else if (refChar !== '-') {
                        // query 有 gap，ref 有残基 → ref 推进
                        refIdx++;
                    }
                    // 双方都有 gap → 无操作
                }

                // 计算 matchPct
                let matches = 0;
                let total = 0;
                let qSeqIdx = 0;
                for (let col = 0; col < alnLen; col++) {
                    if (aligned[ai][col] !== '-') {
                        if (aligned[0][col] !== '-' && aligned[ai][col] === aligned[0][col]) {
                            matches++;
                        }
                        total++;
                    }
                }
                const matchPct = total > 0 ? (matches / total) * 100 : 0;

                // 构建 displayPos（列同步前为 refPos 的线性映射）
                const displayPos = [];
                for (let i = 0; i < refPos.length; i++) {
                    displayPos[i] = refPos[i] >= 0 ? refPos[i] : (i > 0 ? displayPos[i - 1] + 1 : 0);
                }

                result[q.accession] = {
                    displayPos: displayPos,
                    refPos: refPos,
                    cols: alnLen,
                    matchPct: matchPct,
                    offset: 0,
                };
            }

            return result;
        } catch (e) {
            console.warn('[BioMSA] 对齐失败:', e.message || e);
            return null;
        }
    };

})();
