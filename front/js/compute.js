/* Worker 池：把 phoenixmap 計算丟到背景，主執行緒保持流暢 */
(function (BA) {
    'use strict';
    class ComputePool {
        constructor(url, size) {
            this.jobs = new Map();
            this.seq = 0;
            this.workers = [];
            for (let i = 0; i < size; i++) {
                const w = new Worker(url);
                const slot = { w, busy: 0 };
                w.onmessage = (e) => this._onMessage(slot, e.data);
                w.onerror = (e) => this._fail(slot, e.message || 'Worker 載入失敗（請確認以 http(s) 伺服器開啟，且可連線 CDN）');
                this.workers.push(slot);
            }
        }
        run(payload, h) {
            const slot = this.workers.reduce((a, b) => (b.busy < a.busy ? b : a));
            const jobId = ++this.seq;
            this.jobs.set(jobId, { slot, h });
            slot.busy++;
            slot.w.postMessage({ type: 'run', jobId, ...payload });
            return jobId;
        }
        cancel(jobId) {
            const j = this.jobs.get(jobId);
            if (!j) return;
            j.slot.w.postMessage({ type: 'cancel', jobId });
            this.jobs.delete(jobId);
            j.slot.busy = Math.max(0, j.slot.busy - 1);
        }
        _onMessage(slot, m) {
            if (m.type === 'ready') return;
            const j = this.jobs.get(m.jobId);
            if (!j) return;
            if (m.type === 'curve') j.h.onCurve(m);
            else if (m.type === 'legend') { this._done(m.jobId, slot); j.h.onLegend(m); }
            else if (m.type === 'error') { this._done(m.jobId, slot); j.h.onError(m.message); }
        }
        _done(jobId, slot) { if (this.jobs.delete(jobId)) slot.busy = Math.max(0, slot.busy - 1); }
        _fail(slot, msg) {
            for (const [id, j] of [...this.jobs]) if (j.slot === slot) { this.jobs.delete(id); slot.busy = 0; j.h.onError(msg); }
        }
    }
    BA.ComputePool = ComputePool;
})(window.BA = window.BA || {});
