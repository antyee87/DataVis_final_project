/* 應用程式：狀態、地圖、計算排程、互動 */
(function (BA) {
    'use strict';
    const $ = (id) => document.getElementById(id);
    const { el } = BA.ui;
    const pad2 = (n) => String(n).padStart(2, '0');
    const keyOf = (iso) => +iso.replace(/-/g, '');
    const DEFAULT_BOUNDS = [[21.5, 117.8], [26.6, 122.6]];

    const app = {
        layers: [], groups: new Map(), taxa: [],
        c: 10, d: 1, hoverId: null, selected: new Set(),
        settings: { samples: 3000, windowSize: 300, widthCap: 160, legendRho: 0.02, viewInsetRatio: 0.08, hull: 'concaveman', concavity: 10 },
        _ls: {}, _seq: 0, _groupSeq: 0,
        on(evt, fn) { (this._ls[evt] = this._ls[evt] || []).push(fn); },
        emit(evt, arg) { (this._ls[evt] || []).forEach((fn) => fn(arg)); },
        /** 權重為個體數量 → 隻；每筆權重為 1 → 筆 */
        unit(ly) { return ly.spec.countMode === 'individuals' ? '隻/km²' : '筆/km²'; },
        getLayer(id) { return this.layers.find((l) => l.id === id) || null; },
        /** 被凸顯的圖層：已選取者 + 目前懸停者 */
        activeSet() { const s = new Set(this.selected); if (this.hoverId) s.add(this.hoverId); return s; },
        fmtDensity(x) {
            if (!Number.isFinite(x)) return '—';
            if (x >= 1000) return Math.round(x).toLocaleString();
            if (x >= 100) return x.toFixed(0);
            if (x >= 10) return x.toFixed(1);
            if (x >= 1) return x.toFixed(2);
            return x.toPrecision(2);
        },
    };

    /* ---------- 地圖 ---------- */
    let map, phoenix, pool, redrawBtn, grat;
    function initMap() {
        map = L.map('map', { zoomSnap: 0.25, zoomDelta: 0.5, wheelPxPerZoomLevel: 100, maxBoundsViscosity: 1.0, minZoom: 5, maxZoom: 18, attributionControl: false });
        map.fitBounds(DEFAULT_BOUNDS);
        const ph = map.createPane('phoenix'); ph.style.zIndex = 450; ph.style.pointerEvents = 'none';
        grat = BA.createGraticuleLayer(); grat.addTo(map);
        phoenix = BA.createPhoenixLayer(app); phoenix.addTo(map);
        app.map = map; app.phoenix = phoenix;

        const Ctl = L.Control.extend({
            options: { position: 'topleft' },
            onAdd() {
                const box = L.DomUtil.create('div', 'leaflet-bar map-ctl');
                const mk = (txt, title, fn) => { const a = L.DomUtil.create('a', '', box); a.href = '#'; a.role = 'button'; a.title = title; a.setAttribute('aria-label', title); a.textContent = txt; L.DomEvent.on(a, 'click', (e) => { L.DomEvent.preventDefault(e); fn(); }); L.DomEvent.disableClickPropagation(a); return a; };
                mk('⤢', '顯示全部資料範圍', () => app.resetView());
                const g = mk('#', '顯示／隱藏經緯度線', () => { grat.setEnabled(!grat.enabled); g.classList.toggle('is-off', !grat.enabled); g.setAttribute('aria-pressed', String(grat.enabled)); });
                g.setAttribute('aria-pressed', 'true');
                mk('⛶', '全螢幕（僅顯示圖表與圖例）', toggleFullscreen);
                return box;
            },
        });
        new Ctl().addTo(map);
        const ScaleCtl = L.Control.extend({
            options: { position: 'topright' },
            onAdd() {
                const box = L.DomUtil.create('div', 'scale-ctl');
                box.innerHTML = '<div class="sc-row"><span class="sc-line" aria-hidden="true"></span><span class="sc-label"></span><button type="button" class="sc-help" aria-expanded="false" aria-label="說明：標準線段" title="這條線代表什麼？">?</button></div>'
                    + '<div class="sc-pop" hidden><p><b>標準線段</b>：寬度為線寬基準 c，對應<b>全部圖層（含隱藏）曲線取樣點的平均密度 d</b>。</p><p>地圖上任何 phoenixmap 的線帶若與這條線一樣寬，該處密度約等於 d；兩倍寬約為 2d。所有圖例共用同一標準，這<b>不是</b>某個圖例自己的平均密度。</p><p>單位：個體數量加權為「隻/km²」，每筆權重為 1 時為「筆/km²」。</p></div>';
                const line = box.querySelector('.sc-line'), label = box.querySelector('.sc-label'), btn = box.querySelector('.sc-help'), pop = box.querySelector('.sc-pop');
                btn.addEventListener('click', () => { pop.hidden = !pop.hidden; btn.setAttribute('aria-expanded', String(!pop.hidden)); });
                const upd = () => {
                    line.style.height = Math.max(2, app.c) + 'px';
                    const units = [...new Set(app.layers.map((l) => app.unit(l)))];
                    const u = units.length === 1 ? units[0] : units.length ? units.join(' 或 ') : '';
                    label.textContent = app.layers.length ? '= ' + app.fmtDensity(app.d) + ' ' + u : '尚無圖層';
                };
                app.on('scale', upd); app.on('layers', upd); upd();
                L.DomEvent.disableClickPropagation(box); L.DomEvent.disableScrollPropagation(box);
                return box;
            },
        });
        new ScaleCtl().addTo(map);
        const RedrawCtl = L.Control.extend({
            options: { position: 'topleft' },
            onAdd() {
                const box = L.DomUtil.create('div', 'redraw-ctl');
                redrawBtn = L.DomUtil.create('button', 'redraw-btn', box);
                redrawBtn.type = 'button'; redrawBtn.title = '以目前視野（四周內縮）重新計算全部 phoenixmap';
                L.DomEvent.on(redrawBtn, 'click', () => app.recomputeAll());
                L.DomEvent.disableClickPropagation(box);
                return box;
            },
        });
        new RedrawCtl().addTo(map);

        new ResizeObserver(() => { map.invalidateSize({ pan: false }); app.updateBounds(); }).observe($('map'));
        map.on('moveend zoomend', updateRedrawState);
        initMouse();
    }

    async function loadBase() {
        try {
            const res = await fetch('twCounty2010.topo.json');
            if (!res.ok) throw new Error(res.status);
            const topo = await res.json();
            const fc = topojson.feature(topo, topo.objects.layer1);
            fc.features = fc.features.filter((f) => f.geometry);
            L.geoJSON(fc, { interactive: false, style: { color: '#64748b', weight: 1, fillColor: '#fbfcfd', fillOpacity: 1 } }).addTo(map);
        } catch (err) { BA.ui.toast('縣市底圖載入失敗：' + err.message, 'error'); }
    }

    app.updateBounds = function (fit) {
        let b = null;
        for (const ly of app.layers) {
            const x = ly.bbox;
            b = b ? [[Math.min(b[0][0], x[0][0]), Math.min(b[0][1], x[0][1])], [Math.max(b[1][0], x[1][0]), Math.max(b[1][1], x[1][1])]] : x;
        }
        if (!b) b = DEFAULT_BOUNDS;
        const dLat = Math.max(0.02, b[1][0] - b[0][0]), dLon = Math.max(0.02, b[1][1] - b[0][1]);
        const padLat = dLat * 0.12, padLon = dLon * 0.12;
        const lb = L.latLngBounds([[b[0][0] - padLat, b[0][1] - padLon], [b[1][0] + padLat, b[1][1] + padLon]]);
        const size = map.getSize();
        if (size.x < 10 || size.y < 10) return lb;
        
        map.setMaxBounds(null); 
        map.setMinZoom(1);      
        if (fit) map.fitBounds(lb, { animate: false });
        map.setMaxBounds(lb);
        map.setMinZoom(Math.max(1, map.getBoundsZoom(lb, false)));
        return lb;
    };
    app.resetView = function () { const lb = app.updateBounds(); map.fitBounds(lb, { animate: true }); };

    /* ---------- 全螢幕 ---------- */
    function toggleFullscreen() {
        const stage = $('stage');
        if (document.fullscreenElement || stage.classList.contains('pseudo-fs')) {
            if (document.fullscreenElement) document.exitFullscreen();
            stage.classList.remove('pseudo-fs'); document.body.classList.remove('has-pseudo-fs');
            afterFsChange();
        } else if (stage.requestFullscreen) {
            stage.requestFullscreen().catch(() => { stage.classList.add('pseudo-fs'); document.body.classList.add('has-pseudo-fs'); afterFsChange(); });
        } else { stage.classList.add('pseudo-fs'); document.body.classList.add('has-pseudo-fs'); afterFsChange(); }
    }
    function afterFsChange() { setTimeout(() => { map.invalidateSize({ pan: false }); app.updateBounds(); }, 60); }
    document.addEventListener('fullscreenchange', afterFsChange);
    document.addEventListener('keydown', (e) => {
        if (e.key === 'Escape' && $('stage').classList.contains('pseudo-fs')) toggleFullscreen();
    });

    /* ---------- 計算排程 ---------- */
    /** 計算用的視野：四周向內縮，避免曲線（含寬度）貼近視窗邊緣被切掉 */
    function currentView() {
        const sz = map.getSize(), r = app.settings.viewInsetRatio;
        const nw = map.containerPointToLatLng([sz.x * r, sz.y * r]), se = map.containerPointToLatLng([sz.x * (1 - r), sz.y * (1 - r)]);
        const full = map.getBounds();
        return { inset: { west: nw.lng, east: se.lng, north: nw.lat, south: se.lat }, full: { west: full.getWest(), east: full.getEast(), north: full.getNorth(), south: full.getSouth() } };
    }
    const viewKey = (v) => [v.inset.west, v.inset.south, v.inset.east, v.inset.north].map((x) => x.toFixed(5)).join(',') + '|' + app.settings.hull + '|' + app.settings.concavity + '|' + app.settings.samples + '|' + app.settings.windowSize;

    /** 顯示用資料點＝整個視窗內；送進 phoenixmap 計算的＝內縮範圍內 */
    function collectView(ly, vr) {
        const F = vr.full, I = vr.inset;
        let nF = 0, nI = 0;
        for (const s of ly.sources) {
            const { lon, lat } = s.ds, idx = s.idx;
            for (let k = 0; k < idx.length; k++) {
                const r = idx[k], x = lon[r], y = lat[r];
                if (x >= F.west && x <= F.east && y >= F.south && y <= F.north) {
                    nF++;
                    if (x >= I.west && x <= I.east && y >= I.south && y <= I.north) nI++;
                }
            }
        }
        const srcA = new Uint8Array(nF), rowA = new Int32Array(nF);
        const lonA = new Float64Array(nI), latA = new Float64Array(nI);
        const weighted = ly.spec.countMode === 'individuals';
        const wA = weighted ? new Float64Array(nI) : null;
        let j = 0, m = 0;
        ly.sources.forEach((s, si) => {
            const { lon, lat, amount } = s.ds, idx = s.idx;
            for (let k = 0; k < idx.length; k++) {
                const r = idx[k], x = lon[r], y = lat[r];
                if (x >= F.west && x <= F.east && y >= F.south && y <= F.north) {
                    srcA[j] = si; rowA[j] = r; j++;
                    if (x >= I.west && x <= I.east && y >= I.south && y <= I.north) {
                        lonA[m] = x; latA[m] = y;
                        if (weighted) wA[m] = amount[r];
                        m++;
                    }
                }
            }
        });
        return { n: nF, nCompute: nI, lon: lonA, lat: latA, w: wA, src: srcA, row: rowA, u: null, v: null };
    }

    app.requestCompute = function (ly, force) {
        const vr = currentView(), key = viewKey(vr);
        if (!force && ly.computedKey === key && ly.status !== 'error') return;
        if (ly.jobId) pool.cancel(ly.jobId);
        ly.computedKey = key;
        const view = collectView(ly, vr);
        if (view.nCompute < 3) { ly.jobId = 0; ly.curve = null; ly.view = null; ly.render = null; ly.status = 'empty'; finishUpdate(ly); return; }
        ly.status = 'computing';
        app.emit('layer', ly);
        let myId = 0;
        myId = pool.run({ lon: view.lon, lat: view.lat, weights: view.w, options: { numberOfSamples: app.settings.samples, windowSize: app.settings.windowSize, legendSlices: 100, hull: app.settings.hull, concavity: app.settings.concavity } }, {
            onCurve(m) {
                if (ly.jobId !== myId) return;
                const n = m.dens.length, cn = n + 1, u = new Float64Array(cn), v = new Float64Array(cn);
                for (let i = 0; i < cn; i++) { u[i] = BA.mercU(m.curve[2 * i]); v[i] = BA.mercV(m.curve[2 * i + 1]); }
                ly.curve = { n, u, v, dens: m.dens, legend: ly.curve ? ly.curve.legend : null }; // 新圖例到達前沿用舊的，避免閃爍
                ly.view = view; ly.render = null; ly.status = 'ready';
                if (phoenix.hoverPoint && phoenix.hoverPoint.layer === ly) phoenix.hoverPoint = null;
                if (phoenix.focusPoint && phoenix.focusPoint.layer === ly) { phoenix.focusPoint = null; closeRecord(); }
                finishUpdate(ly);
            },
            onLegend(m) { if (ly.jobId !== myId || !ly.curve) return; ly.curve.legend = m.legend; app.emit('layer', ly); },
            onError(msg) {
                if (ly.jobId !== myId) return;
                ly.curve = null; ly.view = null; ly.render = null;
                ly.status = /Invalid input/.test(msg) ? 'empty' : 'error';
                if (ly.status === 'error') BA.ui.toast('計算失敗：' + msg, 'error');
                finishUpdate(ly);
            },
        });
        ly.jobId = myId;
        view.lon = view.lat = view.w = null; // 已複製給 worker
    };
    function finishUpdate(ly) { app.refreshScale(); app.emit('layer', ly); phoenix.redraw(); }

    /** 手動重繪：全部圖層（含隱藏者，才能讓平均密度 d 與隱藏狀態無關）都以目前視野重算 */
    app.recomputeAll = function () { app.layers.forEach((ly) => app.requestCompute(ly, true)); };

    function updateRedrawState() {
        if (!redrawBtn) return;
        const busy = app.layers.some((l) => l.status === 'computing');
        const key = viewKey(currentView());
        const stale = app.layers.some((l) => l.computedKey !== key);
        redrawBtn.disabled = busy || !app.layers.length;
        redrawBtn.classList.toggle('needs', stale && !busy);
        redrawBtn.textContent = busy ? '計算中…' : stale ? '⟳ 視野已改變，點此重繪' : '⟳ 重繪 phoenixmap';
    }
    app.on('layer', updateRedrawState);
    app.on('layers', updateRedrawState);
    app.on('settings', updateRedrawState);

    /** d = 目前所有已完成的 phoenixmap（含隱藏）曲線取樣點密度的平均 */
    app.refreshScale = function () {
        let sum = 0, cnt = 0;
        for (const ly of app.layers) {
            if (!ly.curve) continue; // 隱藏的圖層也計入，數值不受顯示狀態影響
            const d = ly.curve.dens;
            for (let i = 0; i < d.length; i++) sum += d[i];
            cnt += d.length;
        }
        const d = cnt ? sum / cnt : 1;
        app.d = d > 0 ? d : 1;
        app.emit('scale');
        phoenix && phoenix.redraw();
    };
    app.setC = function (v) { app.c = v; app.emit('scale'); phoenix.redraw(); };

    /* ---------- 圖層與配色 ---------- */
    function recolorGroup(g) {
        const members = app.layers.filter((l) => l.groupId === g.id && !l.customColor).sort((a, b) => a.seq - b.seq);
        const colors = BA.colors.ramp(g.hue, members.length);
        members.forEach((l, i) => { l.color = colors[i]; l.rgb = BA.colors.hexToRgb(colors[i]); });
    }
    function newGroup(label) {
        const g = { id: 'G' + (++app._groupSeq), hue: BA.colors.autoHue(app._groupSeq - 1), label: label + ' 色系' };
        app.groups.set(g.id, g); return g;
    }
    function pruneGroups() {
        for (const [id] of app.groups) if (!app.layers.some((l) => l.groupId === id)) app.groups.delete(id);
    }
    app.rampGroups = () => [...app.groups.values()];

    function assignColors(news, plan) {
        const setFixed = (ly, hex, custom) => { ly.color = hex; ly.rgb = BA.colors.hexToRgb(hex); ly.customColor = custom; ly.groupId = null; };
        if (plan.mode === 'custom') news.forEach((ly) => setFixed(ly, plan.hex, true));
        else if (plan.mode === 'fixed') news.forEach((ly) => setFixed(ly, plan.colors[ly.specIndex] || '#2563eb', false));
        else {
            let g = plan.mode === 'reuse' ? app.groups.get(plan.groupId) : null;
            if (plan.mode === 'ramp') g = newGroup(news[0].title);
            if (plan.mode === 'auto' || !g) {
                news.forEach((ly) => { const gg = newGroup(ly.title); ly.groupId = gg.id; app.layers.push(ly); recolorGroup(gg); app.layers.pop(); });
                return;
            }
            news.forEach((ly) => { ly.groupId = g.id; });
            app.layers.push(...news); recolorGroup(g); app.layers.length -= news.length;
        }
    }

    async function buildLayer(spec, specIndex) {
        const f = spec.filters;
        const sel = {
            startKey: keyOf(f.startISO), endKey: keyOf(f.endISO),
            mFrom: f.mFrom, mTo: f.mTo,
            errMax: f.errMax, eleMin: f.eleMin, eleMax: f.eleMax,
            latMin: f.latMin, latMax: f.latMax, lonMin: f.lonMin, lonMax: f.lonMax,
        };
        const jobs = [];
        spec.taxa.forEach((t) => t.ids.forEach((id) => jobs.push({ t, id })));
        const res = await Promise.allSettled(jobs.map((j) => BA.data.acquire(j.id)));
        const sources = []; let count = 0, bb = null; const failed = [];
        res.forEach((r, k) => {
            if (r.status !== 'fulfilled') { failed.push(jobs[k].id); return; }
            const ds = r.value, idx = BA.data.selectRows(ds, sel);
            if (!idx.length) { BA.data.release(ds.id); return; }
            sources.push({ ds, idx, taxonName: jobs[k].t.name }); count += idx.length;
            let a = 90, b = 180, c = -90, d = -180;
            for (let i = 0; i < idx.length; i++) { const la = ds.lat[idx[i]], lo = ds.lon[idx[i]]; if (la < a) a = la; if (la > c) c = la; if (lo < b) b = lo; if (lo > d) d = lo; }
            bb = bb ? [[Math.min(bb[0][0], a), Math.min(bb[0][1], b)], [Math.max(bb[1][0], c), Math.max(bb[1][1], d)]] : [[a, b], [c, d]];
        });
        if (failed.length) BA.ui.toast('部分資料載入失敗：' + failed.join('、'), 'error');
        if (!count) return null;
        return {
            id: 'L' + (++app._seq), seq: app._seq, specIndex, title: spec.title,
            spec: { taxa: spec.taxa, filters: f, countMode: spec.countMode },
            sources, count, bbox: bb, visible: true, status: 'pending', curve: null, view: null, render: null,
            color: '#2563eb', rgb: [37, 99, 235], groupId: null, customColor: false, jobId: 0, computedKey: null,
        };
    }

    app.addLayers = async function (specs, plan, onStatus) {
        const built = [], skipped = [];
        for (let i = 0; i < specs.length; i++) {
            onStatus && onStatus(`載入與篩選資料中…（${i + 1}/${specs.length}）`);
            const ly = await buildLayer(specs[i], i);
            if (ly) built.push(ly); else skipped.push(specs[i].title);
        }
        if (skipped.length) BA.ui.toast('沒有資料而略過：' + skipped.join('、'));
        if (!built.length) return 0;
        const hadLayers = app.layers.length > 0;
        assignColors(built, plan);
        app.layers.push(...built);
        const lb = app.updateBounds();
        const nb = built.reduce((a, l) => a ? [[Math.min(a[0][0], l.bbox[0][0]), Math.min(a[0][1], l.bbox[0][1])], [Math.max(a[1][0], l.bbox[1][0]), Math.max(a[1][1], l.bbox[1][1])]] : l.bbox, null);
        if (!hadLayers || !map.getBounds().contains(L.latLngBounds(nb))) map.fitBounds(lb, { animate: false });
        app.emit('layers');
        built.forEach((ly) => app.requestCompute(ly, true));
        return built.length;
    };

    app.removeLayer = function (id) {
        const ly = app.getLayer(id); if (!ly) return;
        if (ly.jobId) pool.cancel(ly.jobId);
        ly.sources.forEach((s) => BA.data.release(s.ds.id));
        app.layers.splice(app.layers.indexOf(ly), 1);
        app.selected.delete(id);
        if (app.hoverId === id) app.hoverId = null;
        if (phoenix.hoverPoint && phoenix.hoverPoint.layer === ly) phoenix.hoverPoint = null;
        if (phoenix.focusPoint && phoenix.focusPoint.layer === ly) { phoenix.focusPoint = null; closeRecord(); }
        const g = app.groups.get(ly.groupId); if (g) recolorGroup(g);
        pruneGroups();
        app.updateBounds(app.layers.length === 0);
        app.refreshScale();
        app.emit('layers'); app.emit('active'); phoenix.redraw();
    };
    app.clearLayers = function () {
    [...app.layers].forEach((l) => app.removeLayer(l.id));
    app.updateBounds(true);
    };

    app.setVisible = function (id, v) {
        const ly = app.getLayer(id); if (!ly) return;
        ly.visible = v;
        if (!v && app.hoverId === id && phoenix) app.hoverId = null;
        app.refreshScale(); app.emit('layer', ly); app.emit('active'); phoenix.redraw();
    };
    /** 批次顯示／隱藏（選取狀態保留，隱藏的圖例仍可被選取） */
    app.setVisibleMany = function (ids, v) {
        ids.forEach((id) => { const ly = app.getLayer(id); if (ly) ly.visible = v; });
        app.refreshScale(); app.layers.forEach((ly) => app.emit('layer', ly)); app.emit('active'); phoenix.redraw();
    };
    app.reorder = function (ids) {
        const m = new Map(app.layers.map((l) => [l.id, l]));
        app.layers = ids.map((id) => m.get(id)).filter(Boolean);
        app.emit('layers'); phoenix.redraw();
    };
    app.setColor = function (id, hex) {
        const ly = app.getLayer(id); if (!ly) return;
        const old = app.groups.get(ly.groupId);
        ly.color = hex; ly.rgb = BA.colors.hexToRgb(hex); ly.customColor = true; ly.groupId = null;
        if (old) recolorGroup(old);
        pruneGroups();
        app.emit('layers'); phoenix.redraw();
    };
    app.setTitle = function (id, t) { const ly = app.getLayer(id); if (ly) { ly.title = t; app.emit('layer', ly); } };

    /* ---------- 凸顯 / 選取 ---------- */
    function activeChanged() { app.emit('active'); phoenix.redraw(); }
    app.setHover = function (id) {
        if (id && !app.getLayer(id)) id = null;
        if (app.hoverId === id) return;
        app.hoverId = id; activeChanged();
    };
    /** additive（按住 Ctrl／⌘）：切換該圖層的選取狀態；否則只選它。id 為 null 且非 additive 時清除選取 */
    app.select = function (id, additive) {
        app.hoverId = null;
        if (id == null) { if (!additive) app.selected.clear(); }
        else if (additive) { if (app.selected.has(id)) app.selected.delete(id); else app.selected.add(id); }
        else app.selected = new Set([id]);
        activeChanged();
    };
    /** 圖例卡片點擊：一般點擊時，若已是唯一選取則取消 */
    app.toggleSelect = function (id, additive) {
        if (additive) return app.select(id, true);
        if (app.selected.size === 1 && app.selected.has(id)) app.select(null); else app.select(id);
    };
    app.deleteSelected = async function () {
        const ids = [...app.selected].filter((id) => app.getLayer(id));
        if (!ids.length) return;
        const names = ids.map((id) => '「' + app.getLayer(id).title + '」');
        const list = names.length <= 3 ? names.join('、') : names.slice(0, 3).join('、') + ` 等 ${names.length} 個`;
        if (await BA.ui.confirm(`確定刪除所選的 ${ids.length} 個圖例與 phoenixmap？\n${list}\n此操作無法復原。`, '刪除所選', true)) ids.forEach((id) => app.removeLayer(id));
    };
    document.addEventListener('keydown', (e) => {
        if ((e.key === 'Delete' || e.key === 'Backspace') && app.selected.size && !/^(INPUT|SELECT|TEXTAREA)$/.test((e.target.tagName || '')) && !document.querySelector('.dlg')) { e.preventDefault(); app.deleteSelected(); }
    });

    /* ---------- 滑鼠互動 ---------- */
    function pointText(pt) {
        const ly = pt.layer, v = ly.view, s = ly.sources[v.src[pt.i]], r = v.row[pt.i], ds = s.ds;
        let date = String(ds.year[r]); if (ds.month[r]) date += '-' + pad2(ds.month[r]); if (ds.day[r]) date += '-' + pad2(ds.day[r]);
        return `${s.taxonName} · ${date} · 個體數 ${ds.amount[r]}（點擊看詳情）`;
    }
    function initMouse() {
        let dragging = false, last = null, raf = 0;
        map.on('dragstart zoomstart', () => { dragging = true; BA.ui.tooltip.hide(); });
        map.on('dragend zoomend', () => { dragging = false; });
        map.on('mouseout', () => { BA.ui.tooltip.hide(); if (phoenix.hoverPoint) { phoenix.hoverPoint = null; phoenix.redraw(); } app.setHover(null, 'map'); });
        map.on('mousemove', (e) => {
            last = e;
            if (!raf) raf = requestAnimationFrame(() => { raf = 0; if (!dragging && last) process(last); });
        });
        function process(e) {
            const p = e.containerPoint, ox = e.originalEvent.clientX, oy = e.originalEvent.clientY;
            const pt = phoenix.hitPoint(p.x, p.y);
            const cont = map.getContainer();
            if (pt) {
                if (!phoenix.hoverPoint || phoenix.hoverPoint.i !== pt.i || phoenix.hoverPoint.layer !== pt.layer) { phoenix.hoverPoint = pt; phoenix.redraw(); }
                app.setHover(pt.layer.id, 'map');
                BA.ui.tooltip.show(pointText(pt), ox, oy); cont.style.cursor = 'pointer';
                return;
            }
            if (phoenix.hoverPoint) { phoenix.hoverPoint = null; phoenix.redraw(); }
            const c = phoenix.hitCurve(p.x, p.y);
            if (c) {
                app.setHover(c.layer.id, 'map');
                BA.ui.tooltip.show(`${c.layer.title} · 此處密度約 ${app.fmtDensity(c.layer.curve.dens[c.i])} ${app.unit(c.layer)}`, ox, oy);
                cont.style.cursor = 'pointer';
            } else { app.setHover(null, 'map'); BA.ui.tooltip.hide(); cont.style.cursor = ''; }
        }
        map.on('click', (e) => {
            const p = e.containerPoint;
            const pt = phoenix.hitPoint(p.x, p.y);
            if (pt) { openRecord(pt); return; }
            const c = phoenix.hitCurve(p.x, p.y);
            const additive = e.originalEvent.ctrlKey || e.originalEvent.metaKey;
            if (c) app.select(c.layer.id, additive); else app.select(null, additive);
        });
    }

    /* ---------- 觀測紀錄詳細視窗 ---------- */
    function closeRecord() { const d = $('record-dlg'); d.hidden = true; if (phoenix.focusPoint) { phoenix.focusPoint = null; phoenix.redraw(); } }
    function openRecord(pt) {
        const ly = pt.layer, v = ly.view, s = ly.sources[v.src[pt.i]], ds = s.ds, r = v.row[pt.i];
        const fields = BA.csv.getRecord(ds, r);
        const uuid = ds.col.uuid >= 0 ? (fields[ds.col.uuid] || '').trim() : '';
        const dlg = $('record-dlg'), body = $('record-body');
        $('record-title').textContent = s.taxonName + ' 的觀測紀錄';
        body.textContent = '';
        if (uuid) {
            const a = el('a', 'btn btn-primary record-link', '在 TBN 開啟此觀測紀錄 ↗');
            a.href = 'https://www.tbn.org.tw/occurrence/' + encodeURIComponent(uuid); a.target = '_blank'; a.rel = 'noopener';
            body.appendChild(a);
        } else body.appendChild(el('p', 'hint', '此筆資料沒有紀錄識別號，無法產生 TBN 連結。'));
        const dl = el('dl', 'rec-dl');
        ds.header.forEach((h, i) => { const val = (fields[i] || '').trim(); if (val) { dl.append(el('dt', '', h), el('dd', '', val)); } });
        body.appendChild(dl);
        dlg.hidden = false;
        phoenix.focusPoint = pt; phoenix.redraw();
        $('record-close').focus();
    }
    $('record-close').addEventListener('click', closeRecord);
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !$('record-dlg').hidden) closeRecord(); });

    /* ---------- 版面 ---------- */
    function syncTopHeight() { const r = document.documentElement.style; r.setProperty('--top-h', $('top').offsetHeight + 'px'); const bar = document.querySelector('.topbar'); if (bar) r.setProperty('--bar-h', bar.offsetHeight + 'px'); }
    new ResizeObserver(syncTopHeight).observe($('top'));
    document.addEventListener('layoutchange', syncTopHeight);

    /* ---------- 啟動 ---------- */
    (async function start() {
        syncTopHeight();
        try {
            pool = new BA.ComputePool('js/phoenix-worker.js?v=20261209', Math.min(4, Math.max(1, (navigator.hardwareConcurrency || 2) - 1)));
            initMap();
            loadBase();
            BA.initLegend(app);
            app.taxa = await BA.data.loadTaxa();
            BA.initFilter(app);
            $('filter-status').textContent = '請選擇物種後按「添加」。';
        } catch (err) {
            console.error(err);
            $('filter-status').textContent = '初始化失敗：' + err.message;
            $('filter-status').classList.add('error');
        }
    })();
    window.app = app;
})(window.BA = window.BA || {});
