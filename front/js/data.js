/* 分類清單與觀測資料載入／篩選 */
(function (BA) {
    'use strict';
    const csv = BA.csv || require('./csv.js');
    const cache = new Map(); // id -> {refs, promise}

    const TAICOL = 'https://taicol.tw/zh-hant/taxon/';
    // 統一管理資料來源路徑：本地測試用 ''；繳交／部署時改成 GitHub Raw 網址（結尾保留斜線 /）
    // 例如：'https://raw.githubusercontent.com/<帳號>/<專案名稱>/main/front/'
    const DATA_BASE_URL = '';

    async function loadTaxa(url = DATA_BASE_URL + 'category_list.csv') {
        const res = await fetch(url);
        if (!res.ok) throw new Error('無法載入 ' + url + '（' + res.status + '）');
        const rows = csv.parseRows(await res.text());
        const head = rows.shift().map((h) => h.trim());
        const iName = head.indexOf('category_name'), iId = head.indexOf('taiCOLTaxonID');
        const taxa = [];
        rows.forEach((r, k) => {
            const names = [...new Set((r[iName] || '').split(';').map((s) => s.trim()).filter(Boolean))];
            const ids = [...new Set((r[iId] || '').split(';').map((s) => s.trim()).filter(Boolean))];
            if (!names.length || !ids.length) return;
            taxa.push({ key: k, name: names.join('、'), ids, links: ids.map((id) => ({ id, url: TAICOL + id })) });
        });
        return taxa;
    }

    /** 取得資料集（引用計數；沒有圖層使用時會釋放記憶體） */
    async function acquire(id) {
        let e = cache.get(id);
        if (!e) {
            e = { refs: 0, promise: null };
            e.promise = (async () => {
                const res = await fetch(DATA_BASE_URL + 'category_data/' + encodeURIComponent(id) + '.csv');
                if (!res.ok) throw new Error(id + '.csv 載入失敗（' + res.status + '）');
                const ds = csv.parseObservations(await res.arrayBuffer());
                ds.id = id;
                return ds;
            })();
            cache.set(id, e);
        }
        e.refs++;
        try {
            return await e.promise;
        } catch (err) {
            release(id);
            throw err;
        }
    }
    function release(id) {
        const e = cache.get(id);
        if (e && --e.refs <= 0) cache.delete(id);
    }

    /**
     * 篩選列：f = {startKey,endKey (YYYYMMDD), mFrom,mTo (1-12，可跨年), errMax, eleMin, eleMax}
     * 回傳符合的列索引 Int32Array
     */
    function selectRows(ds, f) {
        const out = new Int32Array(ds.n);
        let c = 0;
        const wrap = f.mFrom > f.mTo;
        const allMonths = f.mFrom === 1 && f.mTo === 12;
        const hasErr = f.errMax != null, hasMin = f.eleMin != null, hasMax = f.eleMax != null;
        const laMin = f.latMin != null ? f.latMin : -Infinity, laMax = f.latMax != null ? f.latMax : Infinity;
        const loMin = f.lonMin != null ? f.lonMin : -Infinity, loMax = f.lonMax != null ? f.lonMax : Infinity;
        for (let i = 0; i < ds.n; i++) {
            const y = ds.year[i], m = ds.month[i];
            if (y === 0) continue;
            const key = y * 10000 + m * 100 + (ds.day[i] || 15);
            if (key < f.startKey || key > f.endKey) continue;
            if (!allMonths) {
                if (m === 0) continue;
                if (wrap ? !(m >= f.mFrom || m <= f.mTo) : !(m >= f.mFrom && m <= f.mTo)) continue;
            }
            if (ds.lat[i] < laMin || ds.lat[i] > laMax || ds.lon[i] < loMin || ds.lon[i] > loMax) continue;
            if (hasErr && ds.err[i] > f.errMax) continue;
            if (hasMin && !(ds.ele[i] >= f.eleMin)) continue;
            if (hasMax && !(ds.ele[i] <= f.eleMax)) continue;
            out[c++] = i;
        }
        return out.slice(0, c);
    }

    BA.data = { loadTaxa, acquire, release, selectRows, TAICOL };
    if (typeof module !== 'undefined' && module.exports) module.exports = BA.data;
})(typeof window !== 'undefined' ? (window.BA = window.BA || {}) : {});
