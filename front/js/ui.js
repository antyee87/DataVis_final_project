/* 共用 UI：確認對話框、提示訊息、tooltip（都放在 #stage 內，全螢幕時才看得到） */
(function (BA) {
    'use strict';
    const stage = () => document.getElementById('stage');
    let toastTimer = 0;

    function el(tag, cls, text) {
        const e = document.createElement(tag);
        if (cls) e.className = cls;
        if (text != null) e.textContent = text;
        return e;
    }

    function toast(msg, kind) {
        let t = document.getElementById('toast');
        if (!t) { t = el('div', 'toast'); t.id = 'toast'; t.setAttribute('role', 'status'); stage().appendChild(t); }
        t.textContent = msg;
        t.className = 'toast show' + (kind === 'error' ? ' error' : '');
        clearTimeout(toastTimer);
        toastTimer = setTimeout(() => t.classList.remove('show'), kind === 'error' ? 6000 : 3500);
    }

    function confirm(message, okText, danger) {
        return new Promise((resolve) => {
            const back = el('div', 'dlg-backdrop');
            const box = el('div', 'dlg');
            box.setAttribute('role', 'alertdialog'); box.setAttribute('aria-modal', 'true');
            const msg = el('p', 'dlg-msg', message);
            const row = el('div', 'dlg-actions');
            const no = el('button', 'btn', '取消'); no.type = 'button';
            const ok = el('button', 'btn ' + (danger ? 'btn-danger' : 'btn-primary'), okText || '確定'); ok.type = 'button';
            row.append(no, ok); box.append(msg, row); back.appendChild(box); stage().appendChild(back);
            const done = (v) => { document.removeEventListener('keydown', onKey, true); back.remove(); resolve(v); };
            const onKey = (e) => { if (e.key === 'Escape') { e.stopPropagation(); done(false); } };
            document.addEventListener('keydown', onKey, true);
            no.onclick = () => done(false); ok.onclick = () => done(true);
            back.addEventListener('mousedown', (e) => { if (e.target === back) done(false); });
            no.focus();
        });
    }

    const tip = { el: null };
    function tooltipShow(text, x, y) {
        if (!tip.el) { tip.el = el('div', 'map-tooltip'); stage().appendChild(tip.el); }
        const t = tip.el;
        t.textContent = text; t.style.display = 'block';
        const sr = stage().getBoundingClientRect();
        const w = t.offsetWidth, h = t.offsetHeight;
        let left = x - sr.left + 14, top = y - sr.top + 14;
        if (left + w > sr.width - 8) left = x - sr.left - w - 14;
        if (top + h > sr.height - 8) top = y - sr.top - h - 14;
        t.style.left = Math.max(4, left) + 'px'; t.style.top = Math.max(4, top) + 'px';
    }
    function tooltipHide() { if (tip.el) tip.el.style.display = 'none'; }

    BA.ui = { el, toast, confirm, tooltip: { show: tooltipShow, hide: tooltipHide } };
})(window.BA = window.BA || {});
