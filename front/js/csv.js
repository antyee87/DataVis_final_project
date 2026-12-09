/* CSV 工具：小檔用字串解析；大型觀測資料直接掃描 bytes，只取數值欄位，原始列保留在 bytes 中供點擊時解碼 */
(function (BA) {
    'use strict';

    /** 解析單筆記錄（支援引號、跳脫引號、欄內換行）。回傳 {fields, next} */
    function parseRecord(text, pos) {
        const fields = [];
        const len = text.length;
        let i = pos;
        for (;;) {
            if (i < len && text.charCodeAt(i) === 34) {
                let j = i + 1, s = '';
                for (;;) {
                    const q = text.indexOf('"', j);
                    if (q === -1) { s += text.slice(j); i = len; break; }
                    s += text.slice(j, q);
                    if (text.charCodeAt(q + 1) === 34) { s += '"'; j = q + 2; continue; }
                    i = q + 1;
                    break;
                }
                while (i < len) { const c = text.charCodeAt(i); if (c === 44 || c === 10 || c === 13) break; i++; }
                fields.push(s);
            } else {
                let j = i;
                while (j < len) { const c = text.charCodeAt(j); if (c === 44 || c === 10 || c === 13) break; j++; }
                fields.push(text.slice(i, j));
                i = j;
            }
            if (i >= len) return { fields, next: len };
            const c = text.charCodeAt(i);
            if (c === 44) { i++; continue; }
            if (c === 13 && text.charCodeAt(i + 1) === 10) i += 2; else i++;
            return { fields, next: i };
        }
    }

    function parseRows(text) {
        let pos = text.charCodeAt(0) === 0xFEFF ? 1 : 0;
        const rows = [];
        while (pos < text.length) {
            const r = parseRecord(text, pos);
            pos = r.next;
            if (r.fields.length === 1 && r.fields[0].trim() === '') continue;
            rows.push(r.fields);
        }
        return rows;
    }

    function parseNum(b, s, e) {
        while (s < e && b[s] === 32) s++;
        while (e > s && b[e - 1] === 32) e--;
        if (s >= e) return NaN;
        let neg = false, c = b[s];
        if (c === 45) { neg = true; s++; } else if (c === 43) s++;
        let v = 0, any = false;
        while (s < e && (c = b[s]) >= 48 && c <= 57) { v = v * 10 + (c - 48); s++; any = true; }
        if (s < e && b[s] === 46) {
            s++;
            let frac = 0, div = 1;
            while (s < e && (c = b[s]) >= 48 && c <= 57) { frac = frac * 10 + (c - 48); div *= 10; s++; any = true; }
            v += frac / div;
        }
        if (!any) return NaN;
        if (s < e && (b[s] === 101 || b[s] === 69)) {
            s++;
            let eneg = false;
            if (s < e && b[s] === 45) { eneg = true; s++; } else if (s < e && b[s] === 43) s++;
            let ex = 0, eany = false;
            while (s < e && (c = b[s]) >= 48 && c <= 57) { ex = ex * 10 + (c - 48); s++; eany = true; }
            if (!eany) return NaN;
            v *= Math.pow(10, eneg ? -ex : ex);
        }
        if (s < e) return NaN;
        return neg ? -v : v;
    }

    const norm = (h) => h.replace(/[\s﻿]/g, '').replace(/（/g, '(').replace(/）/g, ')').toLowerCase();
    const ALIASES = {
        lat: ['緯度(十進位)', '緯度', 'decimallatitude'],
        lon: ['經度(十進位)', '經度', 'decimallongitude'],
        year: ['觀測年', 'year'],
        month: ['觀測月', 'month'],
        day: ['觀測日', 'day'],
        ele: ['海拔', 'elevation'],
        err: ['原始座標誤差(公尺)', '座標誤差(公尺)', 'coordinateuncertaintyinmeters'],
        amount: ['個體數量', 'individualcount'],
        uuid: ['紀錄識別號', 'occurrenceid'],
    };

    /**
     * 解析 TBN 觀測紀錄 CSV（ArrayBuffer / Uint8Array）。
     * 回傳 { header, col, n, lon, lat, year, month, day, amount, err, ele, rowStart, rowEnd, bytes }
     */
    function parseObservations(input) {
        const b = input instanceof Uint8Array ? input : new Uint8Array(input);
        const L = b.length;
        let pos = (b[0] === 0xEF && b[1] === 0xBB && b[2] === 0xBF) ? 3 : 0;

        // 標頭
        const dec = new TextDecoder('utf-8');
        let hEnd = pos, inQ = false;
        for (; hEnd < L; hEnd++) {
            const c = b[hEnd];
            if (c === 34) inQ = !inQ;
            else if (!inQ && (c === 10 || c === 13)) break;
        }
        const header = parseRecord(dec.decode(b.subarray(pos, hEnd)), 0).fields.map((h) => h.replace(/^﻿/, ''));
        pos = hEnd;
        if (b[pos] === 13) pos++;
        if (b[pos] === 10) pos++;

        const nh = header.map(norm);
        const col = {};
        for (const key of Object.keys(ALIASES)) {
            col[key] = -1;
            for (const a of ALIASES[key]) {
                const k = nh.indexOf(norm(a));
                if (k !== -1) { col[key] = k; break; }
            }
        }
        if (col.lat < 0 || col.lon < 0) throw new Error('CSV 缺少緯度／經度欄位');

        const slotOf = new Int8Array(header.length + 1).fill(-1);
        const slots = ['lat', 'lon', 'year', 'month', 'day', 'ele', 'err', 'amount'];
        slots.forEach((k, s) => { if (col[k] >= 0) slotOf[col[k]] = s; });
        const fs = new Int32Array(slots.length), fe = new Int32Array(slots.length);

        let cap = 1;
        for (let p = b.indexOf(10, pos); p !== -1; p = b.indexOf(10, p + 1)) cap++;

        const lon = new Float64Array(cap), lat = new Float64Array(cap);
        const year = new Int16Array(cap), month = new Uint8Array(cap), day = new Uint8Array(cap);
        const amount = new Float32Array(cap), err = new Float32Array(cap), ele = new Float32Array(cap);
        const rowStart = new Uint32Array(cap), rowEnd = new Uint32Array(cap);
        let n = 0;

        const nCols = header.length;
        while (pos < L) {
            const start = pos;
            let i = pos, colNo = 0, fStart = i, quoted = false, inQuote = false;
            fs.fill(0); fe.fill(0);
            for (;; i++) {
                const c = i < L ? b[i] : 10;
                if (inQuote) {
                    if (c === 34) { if (b[i + 1] === 34) i++; else inQuote = false; }
                    else if (i >= L) break;
                    continue;
                }
                if (c === 34 && i === fStart) { inQuote = true; quoted = true; continue; }
                if (c === 44 || c === 10 || c === 13) {
                    const s = colNo < nCols ? slotOf[colNo] : -1;
                    if (s >= 0) {
                        fs[s] = quoted ? fStart + 1 : fStart;
                        fe[s] = quoted ? i - 1 : i;
                    }
                    if (c === 44) { colNo++; fStart = i + 1; quoted = false; continue; }
                    break;
                }
            }
            const end = Math.min(i, L);
            pos = i;
            if (b[pos] === 13) pos++;
            if (b[pos] === 10) pos++;
            if (pos === i) pos = i + 1;
            if (end === start) continue;

            const la = parseNum(b, fs[0], fe[0]), lo = parseNum(b, fs[1], fe[1]);
            if (!(la >= -90 && la <= 90 && lo >= -180 && lo <= 180)) continue;
            lat[n] = la; lon[n] = lo;
            const y = parseNum(b, fs[2], fe[2]), m = parseNum(b, fs[3], fe[3]), d = parseNum(b, fs[4], fe[4]);
            year[n] = Number.isFinite(y) ? y : 0;
            month[n] = Number.isFinite(m) ? m : 0;
            day[n] = Number.isFinite(d) ? d : 0;
            ele[n] = parseNum(b, fs[5], fe[5]);
            const er = parseNum(b, fs[6], fe[6]);
            err[n] = Number.isFinite(er) ? er : 0;
            const am = parseNum(b, fs[7], fe[7]);
            amount[n] = am > 0 ? am : 1;
            rowStart[n] = start; rowEnd[n] = end;
            n++;
        }
        return { header, col, n, lon, lat, year, month, day, amount, err, ele, rowStart, rowEnd, bytes: b };
    }

    /** 取得第 row 筆的完整欄位（陣列，與 header 對應） */
    function getRecord(ds, row) {
        const text = new TextDecoder('utf-8').decode(ds.bytes.subarray(ds.rowStart[row], ds.rowEnd[row]));
        return parseRecord(text, 0).fields;
    }

    BA.csv = { parseRecord, parseRows, parseObservations, getRecord, parseNum };
    if (typeof module !== 'undefined' && module.exports) module.exports = BA.csv;
})(typeof window !== 'undefined' ? (window.BA = window.BA || {}) : {});
