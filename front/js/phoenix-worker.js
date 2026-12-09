/* Web Worker：在背景執行 phoenixmap；曲線與圖例密度分兩次回傳 */
importScripts('https://cdn.jsdelivr.net/npm/@turf/turf@7/turf.min.js', 'phoenixmap.js?v=20261209');

const CONCAVEMAN_URL = 'https://cdn.jsdelivr.net/npm/concaveman@1.2.1/+esm';
let concavemanLoading = null;
/** 只有選用 concaveman 時才載入（動態 import ESM 版本） */
function ensureConcaveman() {
    if (typeof self.concaveman === 'function') return Promise.resolve();
    if (!concavemanLoading) {
        concavemanLoading = import(CONCAVEMAN_URL).then((m) => {
            const fn = (m && (m.default || m.concaveman)) || m;
            if (typeof fn !== 'function') throw new Error('模組格式不符');
            self.concaveman = fn;
        }).catch((e) => {
            concavemanLoading = null;
            throw new Error('concaveman 載入失敗（可在「計算設定」改用 turf）：' + (e && e.message || e));
        });
    }
    return concavemanLoading;
}

const cancelled = new Set();

self.onmessage = async (e) => {
    const m = e.data;
    if (m.type === 'cancel') { cancelled.add(m.jobId); return; }
    if (m.type !== 'run') return;
    const { jobId, lon, lat, weights, options } = m;
    try {
        if (options.hull !== 'turf') await ensureConcaveman();
        const n = lon.length;
        const pts = new Array(n);
        for (let i = 0; i < n; i++) pts[i] = [lon[i], lat[i]];
        const res = phoenixmap(pts, { ...options, isCancelled: () => cancelled.has(jobId) }, weights ? Array.from(weights) : null);

        const cn = res.curvePoints.length;
        const curve = new Float64Array(cn * 2);
        for (let i = 0; i < cn; i++) { curve[2 * i] = res.curvePoints[i][0]; curve[2 * i + 1] = res.curvePoints[i][1]; }
        const dens = Float64Array.from(res.densities);
        postMessage({ type: 'curve', jobId, curve, dens }, [curve.buffer, dens.buffer]);

        const legend = await res.legendDensities;
        if (legend && !cancelled.has(jobId)) {
            const arr = Float64Array.from(legend);
            postMessage({ type: 'legend', jobId, legend: arr }, [arr.buffer]);
        }
    } catch (err) {
        postMessage({ type: 'error', jobId, message: String(err && err.message || err) });
    } finally {
        cancelled.delete(jobId);
    }
};
postMessage({ type: 'ready' });
