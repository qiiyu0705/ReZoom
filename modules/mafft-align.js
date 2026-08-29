/**
 * MAFFT 外部对齐集成模块
 *
 * 用 EBI Job Dispatcher 的 MAFFT 在线服务（世界级多序列比对，BAliBASE SP ~0.85）
 * 替代内置 BioMSA（SP ~0.72），尤其适合大蛋白/远缘序列的高质量比对需求。
 *
 * API: https://www.ebi.ac.uk/Tools/services/rest/mafft
 * 流程: POST /run → 轮询 /status → GET /result/{jobId}/fa
 * 需联网；失败时返回 null，调用方可回退内置比对。
 */

(function () {
    'use strict';

    var MAFFT_BASE = 'https://www.ebi.ac.uk/Tools/services/rest/mafft';
    // EBI 公共服务要求 email 字段（仅用于任务关联，不发送邮件）
    var MAFFT_EMAIL = 'rezoom.browser.tool@example.com';
    var POLL_INTERVAL = 2000;
    var POLL_MAX_MS = 90000;

    /**
     * 提交序列到 EBI MAFFT
     * @returns {Promise<string>} jobId
     */
    async function submit(seqs, names) {
        var fasta = [];
        for (var i = 0; i < seqs.length; i++) {
            fasta.push('>' + names[i] + '\n' + seqs[i]);
        }
        var fd = new URLSearchParams();
        fd.set('sequence', fasta.join('\n'));
        fd.set('email', MAFFT_EMAIL);
        var r = await fetch(MAFFT_BASE + '/run', { method: 'POST', body: fd });
        if (!r.ok) throw new Error('MAFFT 提交失败 HTTP ' + r.status);
        var jobId = (await r.text()).trim();
        if (!jobId || jobId.indexOf('<') >= 0) throw new Error('MAFFT 提交失败: ' + jobId.slice(0, 120));
        return jobId;
    }

    /**
     * 轮询任务状态直到 FINISHED
     */
    async function waitJob(jobId) {
        var t0 = Date.now();
        while (Date.now() - t0 < POLL_MAX_MS) {
            var r = await fetch(MAFFT_BASE + '/status/' + jobId);
            if (!r.ok) throw new Error('MAFFT 状态查询失败 HTTP ' + r.status);
            var st = (await r.text()).trim();
            if (st === 'FINISHED') return;
            if (st === 'FAILED' || st === 'ERROR') throw new Error('MAFFT 任务失败: ' + st);
            await new Promise(function (res) { setTimeout(res, POLL_INTERVAL); });
        }
        throw new Error('MAFFT 任务超时（' + POLL_MAX_MS / 1000 + 's）');
    }

    /**
     * 获取 FASTA 格式的对齐结果
     */
    async function getResult(jobId) {
        var r = await fetch(MAFFT_BASE + '/result/' + jobId + '/fa');
        if (!r.ok) throw new Error('MAFFT 取结果失败 HTTP ' + r.status);
        return await r.text();
    }

    /**
     * 解析 FASTA（保留顺序）
     */
    function parseFasta(text) {
        var names = [], seqs = [], cur = null;
        var lines = text.split(/\r?\n/);
        for (var i = 0; i < lines.length; i++) {
            var line = lines[i].trim();
            if (!line) continue;
            if (line[0] === '>') {
                cur = { name: line.slice(1).trim().split(/\s+/)[0], seq: '' };
                names.push(cur.name);
                seqs.push('');
            } else if (cur) {
                seqs[seqs.length - 1] += line;
            }
        }
        return { names: names, seqs: seqs };
    }

    /**
     * 把带 gap 的对齐序列数组转成 alignmentData 格式
     * （与 modules/biomsa-align.js 的转换逻辑一致，保证下游渲染/查询兼容）
     */
    function toAlignmentData(alignedSeqs, proteins) {
        var ref = proteins[0];
        var result = {};
        var alnLen = alignedSeqs[0].length;

        // ref 的 displayPos（恒等映射）
        var refDP = [], refCount = 0;
        for (var col = 0; col < alnLen; col++) {
            if (alignedSeqs[0][col] !== '-') refDP.push(refCount++);
        }
        result[ref.accession] = { displayPos: refDP, cols: alnLen, matchPct: 100, offset: 0 };

        // 每条 query 的 refPos / displayPos / matchPct
        for (var qi = 1; qi < proteins.length; qi++) {
            var q = proteins[qi];
            var refPos = [], refIdx = 0, qCount = 0;
            for (var col = 0; col < alnLen; col++) {
                var refChar = alignedSeqs[0][col], qChar = alignedSeqs[qi][col];
                if (qChar !== '-') {
                    if (refChar !== '-') { refPos[qCount] = refIdx; refIdx++; }
                    else { refPos[qCount] = -1; }
                    qCount++;
                } else if (refChar !== '-') {
                    refIdx++;
                }
            }
            var matches = 0, total = 0;
            for (var col = 0; col < alnLen; col++) {
                if (alignedSeqs[qi][col] !== '-') {
                    if (alignedSeqs[0][col] !== '-' && alignedSeqs[qi][col] === alignedSeqs[0][col]) matches++;
                    total++;
                }
            }
            var matchPct = total > 0 ? (matches / total) * 100 : 0;
            var displayPos = [];
            for (var i = 0; i < refPos.length; i++) {
                displayPos[i] = refPos[i] >= 0 ? refPos[i] : (i > 0 ? displayPos[i - 1] + 1 : 0);
            }
            result[q.accession] = { displayPos: displayPos, refPos: refPos, cols: alnLen, matchPct: matchPct, offset: 0 };
        }
        return result;
    }

    /**
     * 调用 EBI MAFFT 对 proteins 进行多序列比对
     * @param {Array} proteins - ReZoom 的 proteins 数组
     * @returns {Promise<Object|null>} alignmentData 格式结果，失败返回 null
     */
    window.mafftAlign = async function (proteins) {
        if (!proteins || proteins.length < 2) {
            console.warn('[MAFFT] 序列数不足');
            return null;
        }
        try {
            var seqs = proteins.map(function (p) { return p.sequence; });
            var names = proteins.map(function (p) { return p.accession; });
            var jobId = await submit(seqs, names);
            await waitJob(jobId);
            var fa = await getResult(jobId);
            var parsed = parseFasta(fa);
            // 按提交顺序重排（EBI 一般保持顺序，这里防御性匹配）
            var aligned = [];
            for (var i = 0; i < names.length; i++) {
                var idx = parsed.names.indexOf(names[i]);
                if (idx < 0) throw new Error('结果缺少序列 ' + names[i]);
                aligned[i] = parsed.seqs[idx];
            }
            return toAlignmentData(aligned, proteins);
        } catch (e) {
            console.warn('[MAFFT] 对齐失败:', e.message || e);
            return null;
        }
    };

})();
