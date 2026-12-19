/* 圖例區：卡片、拖曳排序、調整寬度／行列、右鍵選單、詳細資料、確認刪除 */
(function (BA) {
    'use strict';
    const { el } = BA.ui;
    const SVG = {
        eye: '<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><path d="M1.5 12S5.5 4.5 12 4.5 22.5 12 22.5 12 18.5 19.5 12 19.5 1.5 12 1.5 12z" fill="none" stroke="currentColor" stroke-width="2"/><circle cx="12" cy="12" r="3.2" fill="currentColor"/></svg>',
        eyeOff: '<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><path d="M1.5 12S5.5 4.5 12 4.5c2 0 3.8.7 5.3 1.6M22.5 12S18.5 19.5 12 19.5c-2 0-3.8-.7-5.3-1.6" fill="none" stroke="currentColor" stroke-width="2"/><path d="M3 3l18 18" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"/></svg>',
        trash: '<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><path d="M4 6.5h16M9.5 6.5V4h5v2.5M6.5 6.5l1 14h9l1-14M10 10.5v6M14 10.5v6" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>',
        info: '<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><circle cx="12" cy="12" r="9.5" fill="none" stroke="currentColor" stroke-width="2"/><path d="M12 11v6" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"/><circle cx="12" cy="7.4" r="1.4" fill="currentColor"/></svg>',
    };
    const DEFAULT = { cols: 2, rows: 4 };
    const MIN_CARD_H = 100; // 卡片高度下限（px），僅避免設太多列時內容被壓扁

    function hashSeed(s) { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; }
    function rng(seed) { return function () { seed |= 0; seed = (seed + 0x6D2B79F5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

    BA.initLegend = function (app) {
        const $ = (id) => document.getElementById(id);
        const stage = $('stage'), panel = $('legend-panel'), scroller = $('legend-scroll'), grid = $('legend-grid');
        const cfg = { cols: DEFAULT.cols, rows: DEFAULT.rows };
        const cards = new Map();
        let suppressClick = false;

        /* ---------- 版面 ---------- */
        function defaultWidth() { return Math.round(Math.min(420, Math.max(300, stage.clientWidth / 6))); }
        function setWidth(w) {
            w = Math.max(200, Math.min(w, Math.max(240, stage.clientWidth * 0.6)));
            stage.style.setProperty('--legend-w', w + 'px');
        }
        function layoutGrid() {
            grid.style.gridTemplateColumns = `repeat(${cfg.cols}, minmax(0, 1fr))`;
            const gap = 10, pad = 10;
            const h = scroller.clientHeight - pad * 2 - gap * (cfg.rows - 1);
            grid.style.setProperty('--row-h', Math.max(MIN_CARD_H, Math.floor(h / cfg.rows)) + 'px');
            cards.forEach((c, id) => drawBox(app.getLayer(id)));
        }
        new ResizeObserver(layoutGrid).observe(scroller);
        setWidth(defaultWidth());

        const rz = $('legend-resizer');
        rz.addEventListener('pointerdown', (e) => {
            e.preventDefault(); rz.setPointerCapture(e.pointerId);
            const mv = (ev) => setWidth(stage.getBoundingClientRect().right - ev.clientX);
            const up = () => { rz.removeEventListener('pointermove', mv); rz.removeEventListener('pointerup', up); };
            rz.addEventListener('pointermove', mv); rz.addEventListener('pointerup', up);
        });
        rz.addEventListener('keydown', (e) => {
            const cur = panel.offsetWidth;
            if (e.key === 'ArrowLeft') { setWidth(cur + 20); e.preventDefault(); }
            if (e.key === 'ArrowRight') { setWidth(cur - 20); e.preventDefault(); }
        });

        /* ---------- 右鍵選單 ---------- */
        let menu = null;
        function closeMenu() { if (menu) { menu.remove(); menu = null; } }
        function openMenu(x, y) {
            closeMenu();
            menu = el('div', 'ctx-menu'); menu.setAttribute('role', 'menu');
            const item = (label, fn) => { const b = el('button', 'ctx-item', label); b.type = 'button'; b.setAttribute('role', 'menuitem'); b.onclick = () => { fn(); closeMenu(); }; return b; };
            const stepper = (label, get, set, min, max) => {
                const row = el('div', 'ctx-row');
                const val = el('span', 'ctx-val', String(get()));
                const mk = (t, d) => { const b = el('button', 'ctx-step', t); b.type = 'button'; b.setAttribute('aria-label', label + (d > 0 ? '增加' : '減少')); b.onclick = (e) => { e.stopPropagation(); set(Math.max(min, Math.min(max, get() + d))); val.textContent = String(get()); }; return b; };
                row.append(el('span', 'ctx-label', label), mk('−', -1), val, mk('+', 1));
                return row;
            };
            menu.append(
                item('重設圖例區大小', () => setWidth(defaultWidth())),
                stepper('欄數（每列幾個）', () => cfg.cols, (v) => { cfg.cols = v; layoutGrid(); }, 1, 4),
                stepper('同時顯示列數', () => cfg.rows, (v) => { cfg.rows = v; layoutGrid(); }, 1, 8),
                item('重設行列數', () => { cfg.cols = DEFAULT.cols; cfg.rows = DEFAULT.rows; layoutGrid(); }),
            );
            stage.appendChild(menu);
            const sr = stage.getBoundingClientRect();
            menu.style.left = Math.max(4, Math.min(x - sr.left, sr.width - menu.offsetWidth - 4)) + 'px';
            menu.style.top = Math.max(4, Math.min(y - sr.top, sr.height - menu.offsetHeight - 4)) + 'px';
            menu.querySelector('button').focus();
        }
        panel.addEventListener('contextmenu', (e) => { e.preventDefault(); openMenu(e.clientX, e.clientY); });
        document.addEventListener('pointerdown', (e) => { if (menu && !menu.contains(e.target)) closeMenu(); }, true);
        document.addEventListener('keydown', (e) => { if (e.key === 'Escape') { closeMenu(); closeInfo(); } });

        /* ---------- 說明 ---------- */
        const helpBtn = $('legend-help-btn'), help = $('legend-help');
        helpBtn.addEventListener('click', () => { const open = help.hidden; help.hidden = !open; helpBtn.setAttribute('aria-expanded', String(open)); });

        /* ---------- 線寬基準 c ---------- */
        const cRange = $('c-range'), cVal = $('c-val');
        cRange.addEventListener('input', () => { cVal.textContent = cRange.value; app.setC(+cRange.value); });

        /* ---------- 卡片 ---------- */
        function buildCard(ly) {
            const c = el('div', 'lg-card'); c.dataset.id = ly.id; c.tabIndex = 0;
            c.innerHTML = `
              <button type="button" class="lg-icon lg-eye" aria-label="隱藏／顯示此圖層"></button>
              <div class="lg-title" title="雙擊可重新命名"></div>
              <button type="button" class="lg-icon lg-trash" aria-label="刪除此圖例與圖層" title="刪除">${SVG.trash}</button>
              <div class="lg-body"><canvas class="lg-box"></canvas><div class="lg-note" aria-live="polite"></div></div>
              <div class="lg-foot">
                <label class="lg-line-wrap" title="點擊可更改顏色"><span class="lg-line"></span><input type="color" class="lg-color" aria-label="更改此圖層顏色"></label>
                <span class="lg-dlabel"></span>
              </div>
              <button type="button" class="lg-icon lg-infobtn" aria-label="查看篩選條件與詳細資料" title="詳細資料">${SVG.info}</button>
              <div class="lg-hidden-badge">已隱藏</div>`;
            const entry = { el: c, canvas: c.querySelector('canvas'), title: c.querySelector('.lg-title'), eye: c.querySelector('.lg-eye'), line: c.querySelector('.lg-line'), dlabel: c.querySelector('.lg-dlabel'), note: c.querySelector('.lg-note'), color: c.querySelector('.lg-color') };
            cards.set(ly.id, entry);
            new ResizeObserver(() => drawBox(app.getLayer(ly.id))).observe(entry.canvas);
            return entry;
        }

        function drawBox(ly) {
            const e = ly && cards.get(ly.id);
            if (!e) return;
            const cv = e.canvas, W = cv.clientWidth, H = cv.clientHeight, dpr = window.devicePixelRatio || 1;
            if (!W || !H) return;
            if (cv.width !== Math.round(W * dpr) || cv.height !== Math.round(H * dpr)) { cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr); }
            const ctx = cv.getContext('2d');
            ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.clearRect(0, 0, W, H);
            ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, W, H);
            const leg = ly.curve && ly.curve.legend;
            if (!leg || !(app.d > 0)) return;
            const S = leg.length, rho = app.settings.legendRho, rand = rng(hashSeed(ly.id));
            const rowArea = (W * H) / S;
            ctx.fillStyle = '#1e293b';
            ctx.beginPath();
            for (let k = 0; k < S; k++) {
                const lam = rho * rowArea * (leg[k] / app.d);
                let cnt = Math.floor(lam); if (rand() < lam - cnt) cnt++;
                for (let j = 0; j < cnt; j++) {
                    const x = 2 + rand() * (W - 4), y = Math.min(H - 2, Math.max(2, ((S - 1 - k + rand()) / S) * H)); // k=0 是曲線邊緣 → 畫在最下方
                    ctx.moveTo(x + 1.6, y); ctx.arc(x, y, 1.6, 0, Math.PI * 2);
                }
            }
            ctx.fill();
        }

        function updateCard(ly) {
            let e = cards.get(ly.id);
            if (!e) return;
            e.title.textContent = ly.title;
            e.title.title = ly.title + '（雙擊可重新命名）';
            e.el.classList.toggle('is-hidden', !ly.visible);
            e.el.classList.toggle('is-active', app.activeSet().has(ly.id));
            e.el.classList.toggle('is-selected', app.selected.has(ly.id));
            e.eye.innerHTML = ly.visible ? SVG.eye : SVG.eyeOff;
            e.eye.setAttribute('aria-pressed', String(!ly.visible));
            e.eye.title = ly.visible ? '隱藏此圖層' : '顯示此圖層（目前已隱藏）';
            e.line.style.height = Math.max(2, app.c) + 'px';
            e.line.style.background = ly.color;
            e.color.value = ly.color;
            if (ly.curve && ly.curve.dens && ly.curve.dens.length) {
                const m = ly.curve.dens.reduce((a, b) => a + b, 0) / ly.curve.dens.length;
                e.dlabel.textContent = '平均 ' + app.fmtDensity(m) + ' ' + app.unit(ly);
                } 
                else {
                    e.dlabel.textContent = '—';
                }
            let note = '';
            if (ly.status === 'computing' && !ly.curve) note = '計算中…';
            else if (ly.status === 'empty') note = '視野內資料點不足';
            else if (ly.status === 'error') note = '計算失敗';
            else if (ly.status === 'pending' && ly.visible === false) note = '';
            e.note.textContent = note;
            e.note.style.display = note ? 'flex' : 'none';
            e.el.classList.toggle('is-busy', ly.status === 'computing');
            drawBox(ly);
        }

        function render() {
            const ids = new Set(app.layers.map((l) => l.id));
            cards.forEach((e, id) => { if (!ids.has(id)) { e.el.remove(); cards.delete(id); } });
            app.layers.forEach((ly) => {
                const e = cards.get(ly.id) || buildCard(ly);
                grid.appendChild(e.el);
                updateCard(ly);
            });
            $('legend-empty').hidden = app.layers.length > 0;
            layoutGrid();
        }

        /* ---------- 卡片事件 ---------- */
        function layerOf(target) { const c = target.closest('.lg-card'); return c ? app.getLayer(c.dataset.id) : null; }
        grid.addEventListener('click', (ev) => {
            if (suppressClick) return;
            const ly = layerOf(ev.target); if (!ly) return;
            if (ev.target.closest('.lg-eye')) { app.setVisible(ly.id, !ly.visible); return; }
            if (ev.target.closest('.lg-trash')) {
                BA.ui.confirm(`確定刪除圖例「${ly.title}」與其 phoenixmap？此操作無法復原。`, '刪除', true).then((ok) => { if (ok) app.removeLayer(ly.id); });
                return;
            }
            if (ev.target.closest('.lg-infobtn')) { openInfo(ly, ev.target.closest('.lg-infobtn')); return; }
            if (ev.target.closest('.lg-line-wrap, .lg-title-edit')) return;
            app.toggleSelect(ly.id, ev.ctrlKey || ev.metaKey);
        });
        grid.addEventListener('input', (ev) => { if (ev.target.classList.contains('lg-color')) { const ly = layerOf(ev.target); if (ly) app.setColor(ly.id, ev.target.value); } });
        grid.addEventListener('keydown', (ev) => {
            if ((ev.key === 'Enter' || ev.key === ' ') && ev.target.classList.contains('lg-card')) { ev.preventDefault(); const ly = layerOf(ev.target); if (ly) app.toggleSelect(ly.id, ev.ctrlKey || ev.metaKey); }
        });
        grid.addEventListener('mouseover', (ev) => { const c = ev.target.closest('.lg-card'); if (c && !drag) app.setHover(c.dataset.id, 'legend'); });
        grid.addEventListener('mouseleave', () => { if (!drag) app.setHover(null, 'legend'); });
        grid.addEventListener('dblclick', (ev) => {
            const t = ev.target.closest('.lg-title'); if (!t) return;
            const ly = layerOf(t); if (!ly) return;
            const input = el('input', 'lg-title-edit'); input.value = ly.title; input.maxLength = 80;
            t.textContent = ''; t.appendChild(input); input.focus(); input.select();
            const done = (save) => { if (!input.isConnected) return; const v = input.value.trim(); if (save && v) app.setTitle(ly.id, v); else updateCard(ly); };
            input.addEventListener('keydown', (e) => { if (e.key === 'Enter') done(true); else if (e.key === 'Escape') done(false); e.stopPropagation(); });
            input.addEventListener('blur', () => done(true));
        });

        /* ---------- 拖曳排序（含到邊緣自動捲動） ---------- */
        let drag = null, press = null;
        grid.addEventListener('pointerdown', (e) => {
            if (e.button !== 0 || e.target.closest('button, input, label')) return;
            const card = e.target.closest('.lg-card'); if (!card) return;
            press = { card, x: e.clientX, y: e.clientY };
        });
        window.addEventListener('pointermove', (e) => {
            if (press && !drag && Math.hypot(e.clientX - press.x, e.clientY - press.y) > 6) startDrag(e);
            if (drag) { drag.x = e.clientX; drag.y = e.clientY; moveGhost(); }
        });
        window.addEventListener('pointerup', endDrag);
        window.addEventListener('pointercancel', endDrag);
        function startDrag() {
            const ly = app.getLayer(press.card.dataset.id);
            drag = { card: press.card, x: press.x, y: press.y, raf: 0 };
            drag.ghost = el('div', 'lg-ghost', ly ? ly.title : '');
            if (ly) drag.ghost.style.borderLeftColor = ly.color;
            document.body.appendChild(drag.ghost);
            press.card.classList.add('is-dragging'); document.body.classList.add('is-dragging-legend');
            app.setHover(null, 'legend');
            moveGhost(); tick();
        }
        function moveGhost() { drag.ghost.style.transform = `translate(${drag.x + 12}px, ${drag.y + 12}px)`; }
        function tick() {
            if (!drag) return;
            const r = scroller.getBoundingClientRect(), EDGE = 56;
            let v = 0;
            if (drag.y < r.top + EDGE) v = -Math.ceil(((r.top + EDGE - drag.y) / EDGE) * 16);
            else if (drag.y > r.bottom - EDGE) v = Math.ceil(((drag.y - (r.bottom - EDGE)) / EDGE) * 16);
            if (v) scroller.scrollTop += v;
            reorderUnderPointer();
            drag.raf = requestAnimationFrame(tick);
        }
        function reorderUnderPointer() {
            const kids = Array.from(grid.children);
            let target = kids.find((k) => { if (k === drag.card) return false; const b = k.getBoundingClientRect(); return drag.x >= b.left && drag.x <= b.right && drag.y >= b.top && drag.y <= b.bottom; });
            if (!target) {
                const last = kids[kids.length - 1].getBoundingClientRect();
                if (drag.card !== kids[kids.length - 1] && drag.y > last.bottom && drag.y < scroller.getBoundingClientRect().bottom) grid.appendChild(drag.card);
                return;
            }
            const a = kids.indexOf(drag.card), b = kids.indexOf(target);
            if (a < b) target.after(drag.card); else target.before(drag.card);
        }
        function endDrag() {
            press = null;
            if (!drag) return;
            cancelAnimationFrame(drag.raf);
            drag.ghost.remove(); drag.card.classList.remove('is-dragging'); document.body.classList.remove('is-dragging-legend');
            const order = Array.from(grid.children).map((k) => k.dataset.id);
            drag = null;
            suppressClick = true; setTimeout(() => { suppressClick = false; }, 0);
            app.reorder(order);
        }

        /* ---------- 詳細資料小視窗 ---------- */
        let info = null;
        function closeInfo() { if (info) { info.remove(); info = null; } }
        function openInfo(ly, anchor) {
            closeInfo();
            const s = ly.spec, f = s.filters;
            info = el('div', 'info-pop'); info.setAttribute('role', 'dialog'); info.setAttribute('aria-label', '圖例篩選條件');
            const head = el('div', 'info-head'); head.append(el('strong', '', ly.title));
            const x = el('button', 'icon-btn', '×'); x.type = 'button'; x.setAttribute('aria-label', '關閉'); x.onclick = closeInfo; head.appendChild(x);
            const dl = el('dl', 'info-dl');
            const row = (k, v) => { dl.append(el('dt', '', k)); const dd = el('dd'); if (v instanceof Node) dd.appendChild(v); else dd.textContent = v; dl.append(dd); };
            const sp = el('div');
            s.taxa.forEach((t) => {
                const line = el('div', 'info-taxon'); line.append(document.createTextNode(t.name + ' '));
                t.links.forEach((l) => { const a = el('a', '', 'TaiCOL ' + l.id + ' ↗'); a.href = l.url; a.target = '_blank'; a.rel = 'noopener'; line.append(a, document.createTextNode(' ')); });
                sp.appendChild(line);
            });
            row('物種', sp);
            row('日期範圍', f.startISO + ' ～ ' + f.endISO);
            row('月份範圍', f.mFrom === 1 && f.mTo === 12 ? '全年' : f.mFrom + ' 月 ～ ' + f.mTo + ' 月' + (f.mFrom > f.mTo ? '（跨年）' : ''));
            row('座標誤差', f.errMax == null ? '不限' : '≤ ' + f.errMax + ' 公尺');
            row('海拔', f.eleMin == null && f.eleMax == null ? '不限' : (f.eleMin ?? '−∞') + ' ～ ' + (f.eleMax ?? '∞') + ' 公尺');
            row('緯度範圍', f.latMin == null && f.latMax == null ? '不限' : (f.latMin ?? '−∞') + ' ～ ' + (f.latMax ?? '∞') + ' °N');
            row('經度範圍', f.lonMin == null && f.lonMax == null ? '不限' : (f.lonMin ?? '−∞') + ' ～ ' + (f.lonMax ?? '∞') + ' °E');
            row('計數方式', s.countMode === 'individuals' ? '個體數量加總（權重＝個體數，單位：隻）' : '觀測紀錄筆數（每筆權重 1，單位：筆）');
            row('符合條件紀錄', ly.count.toLocaleString() + ' 筆');
            row('目前視野內', ly.view ? ly.view.n.toLocaleString() + ' 筆（其中 ' + ly.view.nCompute.toLocaleString() + ' 筆在內縮範圍內，用於計算）' : '—');
            if (ly.curve) {
                const m = ly.curve.dens.reduce((a, b) => a + b, 0) / ly.curve.dens.length;
                row('曲線平均密度', app.fmtDensity(m) + ' ' + app.unit(ly));
            }
            info.append(head, dl); stage.appendChild(info);
            const sr = stage.getBoundingClientRect(), ar = anchor.getBoundingClientRect();
            info.style.left = Math.max(8, Math.min(ar.left - sr.left - info.offsetWidth + ar.width, sr.width - info.offsetWidth - 8)) + 'px';
            info.style.top = Math.max(8, Math.min(ar.top - sr.top - info.offsetHeight - 6, sr.height - info.offsetHeight - 8)) + 'px';
            if (parseFloat(info.style.top) < 8) info.style.top = '8px';
        }
        document.addEventListener('pointerdown', (e) => { if (info && !info.contains(e.target) && !e.target.closest('.lg-infobtn')) closeInfo(); }, true);

        app.on('layers', render);
        app.on('layer', (ly) => updateCard(ly));
        app.on('scale', () => app.layers.forEach(updateCard));
        const selBar = $('legend-sel-actions'), bHide = $('legend-hide-sel'), bShow = $('legend-show-sel'), bDel = $('legend-delete-sel');
        const selLayers = () => [...app.selected].map((id) => app.getLayer(id)).filter(Boolean);
        bHide.addEventListener('click', () => app.setVisibleMany(selLayers().filter((l) => l.visible).map((l) => l.id), false));
        bShow.addEventListener('click', () => app.setVisibleMany(selLayers().filter((l) => !l.visible).map((l) => l.id), true));
        bDel.addEventListener('click', () => app.deleteSelected());
        function syncSelection() {
            const act = app.activeSet();
            app.layers.forEach((ly) => { const e = cards.get(ly.id); if (e) { e.el.classList.toggle('is-active', act.has(ly.id)); e.el.classList.toggle('is-selected', app.selected.has(ly.id)); } });
            const sel = selLayers(), nVis = sel.filter((l) => l.visible).length, nHid = sel.length - nVis;
            selBar.hidden = sel.length === 0;
            bHide.textContent = `隱藏所選 (${nVis})`; bHide.disabled = nVis === 0;
            bShow.textContent = `顯示所選 (${nHid})`; bShow.disabled = nHid === 0;
            bDel.textContent = `刪除所選 (${sel.length})`;
        }
        app.on('active', syncSelection); app.on('layers', syncSelection);
        render();
        return { layoutGrid };
    };
})(window.BA = window.BA || {});
