/* 篩選面板：物種多選、時間／月份／座標誤差／海拔、單次添加與快捷添加（年／季／月） */
(function (BA) {
    'use strict';
    const { el } = BA.ui;
    const FULL_START = '2021-11-15', FULL_END = '2026-08-15';
    const SEASONS = [
        { key: 'spring', label: '春季', from: 3, to: 5 },
        { key: 'summer', label: '夏季', from: 6, to: 8 },
        { key: 'autumn', label: '秋季', from: 9, to: 11 },
        { key: 'winter', label: '冬季', from: 12, to: 2 },
    ];

    BA.initFilter = function (app) {
        const $ = (id) => document.getElementById(id);
        const taxa = app.taxa;
        const selected = new Map(); // key -> taxon
        let activeIdx = -1;

        /* ----- 收合 ----- */
        const toggle = $('filter-toggle'), body = $('filter-body');
        toggle.addEventListener('click', () => {
            const open = body.hidden;
            body.hidden = !open;
            toggle.setAttribute('aria-expanded', String(open));
            toggle.querySelector('.chev').textContent = open ? '▾' : '▸';
            document.dispatchEvent(new Event('layoutchange'));
        });

        const ctog = $('calc-toggle'), cbody = $('calc-body');
        ctog.addEventListener('click', () => {
            const open = cbody.hidden; cbody.hidden = !open;
            ctog.setAttribute('aria-expanded', String(open)); ctog.querySelector('.chev').textContent = open ? '▾' : '▸';
            document.dispatchEvent(new Event('layoutchange'));
        });
        $('adv-filter').addEventListener('toggle', () => document.dispatchEvent(new Event('layoutchange')));

        // 按下添加後，若圖表在畫面下方就捲到圖表
        const stageEl = $('stage');
        ['btn-add', 'btn-years', 'btn-seasons', 'btn-months'].forEach((id) => $(id).addEventListener('click', () => {
            setTimeout(() => { if (stageEl.getBoundingClientRect().top > 8) stageEl.scrollIntoView({ behavior: 'smooth', block: 'start' }); }, 50);
        }));

        /* ----- 物種 ----- */
        const input = $('sp-input'), list = $('sp-list'), chips = $('sp-chips');
        function visibleItems() { return Array.from(list.querySelectorAll('li:not([hidden])')); }
        function buildList() {
            list.textContent = '';
            taxa.forEach((t) => {
                const li = el('li'); li.setAttribute('role', 'option'); li.dataset.key = t.key;
                li.append(el('span', 'opt-check'), el('span', 'opt-name', t.name), el('small', 'opt-id', t.ids.join(' ; ')));
                list.appendChild(li);
            });
            refreshList();
        }
        function refreshList() {
            const q = input.value.trim().toLowerCase();
            list.querySelectorAll('li').forEach((li) => {
                const t = taxa[+li.dataset.key];
                const hit = !q || t.name.toLowerCase().includes(q) || t.ids.some((id) => id.toLowerCase().includes(q));
                li.hidden = !hit;
                const on = selected.has(t.key);
                li.setAttribute('aria-selected', String(on));
                li.classList.toggle('on', on);
            });
        }
        function openList(open) {
            list.hidden = !open; input.setAttribute('aria-expanded', String(open));
            if (!open) { activeIdx = -1; }
        }
        function toggleTaxon(key) {
            if (selected.has(key)) selected.delete(key); else selected.set(key, taxa[key]);
            refreshList(); renderChips();
        }
        function renderChips() {
            chips.textContent = '';
            if (!selected.size) { chips.appendChild(el('span', 'hint', '尚未選擇物種')); return; }
            selected.forEach((t) => {
                const c = el('span', 'chip'); c.append(el('span', 'chip-name', t.name));
                t.links.forEach((l) => { const a = el('a', 'chip-link', 'TaiCOL ' + l.id + ' ↗'); a.href = l.url; a.target = '_blank'; a.rel = 'noopener'; a.title = '在 TaiCOL 開啟 ' + t.name; c.appendChild(a); });
                const x = el('button', 'chip-x', '×'); x.type = 'button'; x.setAttribute('aria-label', '移除 ' + t.name); x.onclick = () => toggleTaxon(t.key);
                c.appendChild(x); chips.appendChild(c);
            });
        }
        list.addEventListener('mousedown', (e) => e.preventDefault());
        list.addEventListener('click', (e) => { const li = e.target.closest('li'); if (li) toggleTaxon(+li.dataset.key); });
        input.addEventListener('focus', () => openList(true));
        input.addEventListener('input', () => { openList(true); refreshList(); });
        $('sp-open').addEventListener('click', () => { const o = list.hidden; openList(o); if (o) input.focus(); });
        $('sp-clear').addEventListener('click', () => { selected.clear(); refreshList(); renderChips(); });
        input.addEventListener('keydown', (e) => {
            const items = visibleItems();
            if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
                e.preventDefault(); openList(true);
                activeIdx = (activeIdx + (e.key === 'ArrowDown' ? 1 : -1) + items.length) % Math.max(1, items.length);
                items.forEach((li, i) => li.classList.toggle('kbd', i === activeIdx));
                if (items[activeIdx]) items[activeIdx].scrollIntoView({ block: 'nearest' });
            } else if (e.key === 'Enter') {
                e.preventDefault();
                if (items[activeIdx]) toggleTaxon(+items[activeIdx].dataset.key); else if (items.length === 1) toggleTaxon(+items[0].dataset.key);
            } else if (e.key === 'Escape') openList(false);
        });
        document.addEventListener('pointerdown', (e) => { if (!$('sp-combo').contains(e.target)) openList(false); });
        document.addEventListener('focusin', (e) => {
            if (!list.hidden && !$('sp-combo').contains(e.target)) openList(false);
        });

        /* ----- 月份選單 ----- */
        for (const id of ['m-from', 'm-to']) {
            const s = $(id);
            for (let m = 1; m <= 12; m++) { const o = el('option', '', m + ' 月'); o.value = m; s.appendChild(o); }
        }
        $('m-from').value = 1; $('m-to').value = 12;

        /* ----- 顏色 ----- */
        const cMode = $('color-mode'), cGroup = $('color-group'), cCustom = $('color-custom');
        function refreshGroups() {
            cGroup.textContent = '';
            const gs = app.rampGroups();
            gs.forEach((g) => { const o = el('option', '', g.label); o.value = g.id; cGroup.appendChild(o); });
            const reuse = cMode.querySelector('option[value=reuse]'); reuse.disabled = !gs.length;
            if (!gs.length && cMode.value === 'reuse') cMode.value = 'auto';
            syncColorUi();
        }
        function syncColorUi() { cGroup.hidden = cMode.value !== 'reuse'; cCustom.hidden = cMode.value !== 'custom'; }
        cMode.addEventListener('change', syncColorUi);
        app.on('layers', refreshGroups);

        /* ----- 讀取條件 ----- */
        function setStatus(msg, err) { const s = $('filter-status'); s.textContent = msg; s.classList.toggle('error', !!err); }
        function numOrNull(id) { const v = $(id).value.trim(); if (v === '') return null; const n = Number(v); return Number.isFinite(n) ? n : null; }

        function read() {
            if (!selected.size) { setStatus('請先選擇至少一個物種。', true); input.focus(); return null; }
            const adv = $('adv-filter').open; // 進階篩選收合時不套用，一律使用預設值
            let filters = { startISO: FULL_START, endISO: FULL_END, mFrom: 1, mTo: 12, errMax: null, eleMin: null, eleMax: null, latMin: null, latMax: null, lonMin: null, lonMax: null };
            if (adv) {
                const startISO = $('d-start').value || FULL_START, endISO = $('d-end').value || FULL_END;
                if (startISO > endISO) { setStatus('起始時間不可晚於結束時間。', true); return null; }
                const latMin = numOrNull('lat-min'), latMax = numOrNull('lat-max'), lonMin = numOrNull('lon-min'), lonMax = numOrNull('lon-max');
                if (latMin != null && latMax != null && latMin > latMax) { setStatus('緯度下限不可大於上限。', true); return null; }
                if (lonMin != null && lonMax != null && lonMin > lonMax) { setStatus('經度下限不可大於上限。', true); return null; }
                const eleMin = numOrNull('ele-min'), eleMax = numOrNull('ele-max');
                if (eleMin != null && eleMax != null && eleMin > eleMax) { setStatus('海拔下限不可大於上限。', true); return null; }
                filters = { startISO, endISO, mFrom: +$('m-from').value, mTo: +$('m-to').value, errMax: $('err-max').value === '' ? null : +$('err-max').value, eleMin, eleMax, latMin, latMax, lonMin, lonMax };
            }
            return {
                taxa: [...selected.values()],
                filters,
                countMode: $('count-mode').value,
                customTitle: $('layer-title').value.trim(),
            };
        }
        const speciesLabel = (taxa) => (taxa.length <= 2 ? taxa.map((t) => t.name).join('＋') : taxa[0].name + ' 等 ' + taxa.length + ' 種');
        const monthLabel = (f) => (f.mFrom === 1 && f.mTo === 12 ? '' : f.mFrom === f.mTo ? f.mFrom + '月' : f.mFrom + '–' + f.mTo + '月');
        function timeLabel(f) {
            const parts = [];
            if (f.startISO !== FULL_START || f.endISO !== FULL_END) parts.push(f.startISO + '～' + f.endISO);
            const m = monthLabel(f); if (m) parts.push(m);
            return parts.join(' ') || '全期間';
        }
        const clone = (f, over) => ({ ...f, ...over });

        async function submit(specs, colorPlan) {
            setStatus('載入與篩選資料中…');
            setBusy(true);
            try {
                const n = await app.addLayers(specs, colorPlan, setStatus);
                setStatus(n ? `已添加 ${n} 個圖層。` : '沒有符合條件的資料，未添加。', !n);
            } catch (err) {
                setStatus('添加失敗：' + err.message, true);
            } finally { setBusy(false); }
        }
        function setBusy(b) { document.querySelectorAll('#filter-actions button').forEach((x) => { x.disabled = b; }); }

        function colorPlanSingle() {
            if (cMode.value === 'reuse' && cGroup.value) return { mode: 'reuse', groupId: cGroup.value };
            if (cMode.value === 'custom') return { mode: 'custom', hex: cCustom.value };
            return { mode: 'auto' };
        }

        $('btn-add').addEventListener('click', () => {
            const r = read(); if (!r) return;
            const title = r.customTitle || speciesLabel(r.taxa) + ' · ' + timeLabel(r.filters);
            submit([{ taxa: r.taxa, filters: r.filters, countMode: r.countMode, title }], colorPlanSingle());
        });

        $('btn-years').addEventListener('click', () => {
            const r = read(); if (!r) return;
            const f = r.filters, y0 = +f.startISO.slice(0, 4), y1 = +f.endISO.slice(0, 4);
            const specs = [];
            for (let y = y0; y <= y1; y++) {
                const s = f.startISO > `${y}-01-01` ? f.startISO : `${y}-01-01`, e = f.endISO < `${y}-12-31` ? f.endISO : `${y}-12-31`;
                const m = monthLabel(f);
                specs.push({ taxa: r.taxa, filters: clone(f, { startISO: s, endISO: e }), countMode: r.countMode, title: `${speciesLabel(r.taxa)} · ${y}年${m ? ' ' + m : ''}` });
            }
            if (specs.length > 12 && !window.confirm(`將一次添加 ${specs.length} 個圖層，確定？`)) return;
            submit(specs, { mode: 'ramp' });
        });

        $('btn-seasons').addEventListener('click', () => {
            const r = read(); if (!r) return;
            const specs = SEASONS.map((s) => ({ taxa: r.taxa, filters: clone(r.filters, { mFrom: s.from, mTo: s.to }), countMode: r.countMode, title: `${speciesLabel(r.taxa)} · ${s.label}（${s.from}–${s.to}月）` }));
            submit(specs, { mode: 'fixed', colors: SEASONS.map((s) => BA.colors.seasonColor(s.key)) });
        });

        $('btn-months').addEventListener('click', () => {
            const r = read(); if (!r) return;
            const specs = [];
            for (let m = 1; m <= 12; m++) specs.push({ taxa: r.taxa, filters: clone(r.filters, { mFrom: m, mTo: m }), countMode: r.countMode, title: `${speciesLabel(r.taxa)} · ${m}月` });
            submit(specs, { mode: 'fixed', colors: specs.map((_, i) => BA.colors.monthColor(i + 1)) });
        });

        $('btn-reset').addEventListener('click', () => {
            selected.clear(); input.value = ''; refreshList(); renderChips();
            $('d-start').value = FULL_START; $('d-end').value = FULL_END;
            $('m-from').value = 1; $('m-to').value = 12; $('err-max').value = '';
            ['ele-min', 'ele-max', 'lat-min', 'lat-max', 'lon-min', 'lon-max'].forEach((id) => { $(id).value = ''; });
            $('count-mode').value = 'individuals'; $('layer-title').value = '';
            cMode.value = 'auto'; cMode.dispatchEvent(new Event('change'));
            setStatus('已重設篩選條件。');
        });

        $('btn-clear-all').addEventListener('click', async () => {
            if (!app.layers.length) return;
            if (await BA.ui.confirm(`確定清除全部 ${app.layers.length} 個圖層？此操作無法復原。`, '全部清除', true)) app.clearLayers();
        });

        /* ----- 計算設定與說明按鈕 ----- */
        $('hull-algo').addEventListener('change', () => { app.settings.hull = $('hull-algo').value; app.emit('settings'); });
        $('concavity').addEventListener('input', () => { const v = Number($('concavity').value); if (v > 0) { app.settings.concavity = v; app.emit('settings'); } });
        $('concavity').addEventListener('blur', () => { if (!(Number($('concavity').value) > 0)) $('concavity').value = app.settings.concavity; });
        const clampInt = (v, lo, hi) => Math.min(hi, Math.max(lo, Math.round(v)));
        function applyNW(fromWin) {
            const n = clampInt(Number($('samples').value) || app.settings.samples, 100, 20000);
            const x = clampInt(Number($('win-size').value), 0, Math.floor((n - 1) / 2));
            $('samples').value = n; $('win-size').value = Number.isFinite(x) ? x : app.settings.windowSize;
            app.settings.samples = n; app.settings.windowSize = Number($('win-size').value);
            app.emit('settings');
        }
        ['samples', 'win-size'].forEach((id) => { $(id).addEventListener('change', applyNW); $(id).addEventListener('keydown', (e) => { if (e.key === 'Enter') applyNW(); }); });
        document.querySelectorAll('.help-btn').forEach((b) => b.addEventListener('click', () => {
            const box = $(b.dataset.help), open = box.hidden;
            box.hidden = !open; b.setAttribute('aria-expanded', String(open)); b.classList.toggle('on', open);
            document.dispatchEvent(new Event('layoutchange'));
        }));

        /* 初始化 */
        $('d-start').min = $('d-end').min = FULL_START; $('d-start').max = $('d-end').max = FULL_END;
        $('d-start').value = FULL_START; $('d-end').value = FULL_END;
        buildList(); renderChips(); refreshGroups();

        /* 添加範例 */
        (async function () { 
            const DEFAULT_FILTERS = { startISO: FULL_START, endISO: FULL_END, mFrom: 1, mTo: 12, errMax: null, eleMin: null, eleMax: null, latMin: null, latMax: null, lonMin: null, lonMax: null };
            let specs;

            specs = SEASONS.map((s) => ({ taxa: [taxa[19]], filters: clone(DEFAULT_FILTERS, { mFrom: s.from, mTo: s.to }), countMode: "individuals", title: `${speciesLabel([taxa[19]])} · ${s.label}（${s.from}–${s.to}月）` }));
            await submit(specs, { mode: 'fixed', colors: SEASONS.map((s) => BA.colors.seasonColor(s.key)) });

            specs = SEASONS.map((s) => ({ taxa: [taxa[42]], filters: clone(DEFAULT_FILTERS, { mFrom: s.from, mTo: s.to }), countMode: "individuals", title: `${speciesLabel([taxa[42]])} · ${s.label}（${s.from}–${s.to}月）` }));
            await submit(specs, { mode: 'fixed', colors: SEASONS.map((s) => BA.colors.seasonColor(s.key)) });
            app.setVisible("L5", false)
            app.setVisible("L6", false)
            app.setVisible("L7", false)
            app.setVisible("L8", false)
        })();
    };
})(window.BA = window.BA || {});
