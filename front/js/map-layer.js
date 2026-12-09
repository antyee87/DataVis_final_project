/* Leaflet 自訂 canvas 圖層：繪製 phoenixmap 線帶、資料點，並做只針對「線帶」的命中偵測 */
(function (BA) {
    'use strict';
    const TWO_PI = Math.PI * 2;
    const mercU = (lon) => lon / 360 + 0.5;
    const mercV = (lat) => {
        const r = Math.max(-85.0511, Math.min(85.0511, lat));
        return 0.5 - Math.log(Math.tan(Math.PI / 4 + (r * Math.PI) / 360)) / TWO_PI;
    };
    BA.mercU = mercU; BA.mercV = mercV;

    const MIN_HIT_W = 8;      // 線太細時的最小可點擊寬度（px）
    const POINT_HIT_R = 8;

    function inTri(px, py, ax, ay, bx, by, cx, cy) {
        const d1 = (px - bx) * (ay - by) - (ax - bx) * (py - by);
        const d2 = (px - cx) * (by - cy) - (bx - cx) * (py - cy);
        const d3 = (px - ax) * (cy - ay) - (cx - ax) * (py - ay);
        const neg = d1 < 0 || d2 < 0 || d3 < 0, pos = d1 > 0 || d2 > 0 || d3 > 0;
        return !(neg && pos);
    }

    BA.createPhoenixLayer = function (app) {
        const Cls = L.Layer.extend({
            initialize() {
                this._raf = 0;
                this.hoverPoint = null;     // {layer, i}
                this.focusPoint = null;     // 已開啟詳細窗的點
            },
            onAdd(map) {
                const pane = map.getPane('phoenix') || map.createPane('phoenix');
                this._canvas = L.DomUtil.create('canvas', 'phoenix-canvas leaflet-zoom-animated', pane);
                this._ctx = this._canvas.getContext('2d');
                map.on({ move: this._onMove, moveend: this._reset, zoomend: this._reset, resize: this._reset, zoomanim: this._animateZoom }, this);
                this._reset();
            },
            onRemove(map) {
                map.off({ move: this._onMove, moveend: this._reset, zoomend: this._reset, resize: this._reset, zoomanim: this._animateZoom }, this);
                L.DomUtil.remove(this._canvas);
            },
            _reset() {
                const map = this._map, size = map.getSize(), dpr = window.devicePixelRatio || 1, c = this._canvas;
                if (c.width !== Math.round(size.x * dpr) || c.height !== Math.round(size.y * dpr)) {
                    c.width = Math.round(size.x * dpr); c.height = Math.round(size.y * dpr);
                    c.style.width = size.x + 'px'; c.style.height = size.y + 'px';
                }
                this._dpr = dpr;
                L.DomUtil.setPosition(c, map.containerPointToLayerPoint([0, 0]));
                this.redraw();
            },
            _onMove() {
                L.DomUtil.setPosition(this._canvas, this._map.containerPointToLayerPoint([0, 0]));
                this.redraw();
            },
            _animateZoom(e) {
                const scale = this._map.getZoomScale(e.zoom);
                const offset = this._map._latLngBoundsToNewLayerBounds(this._map.getBounds(), e.zoom, e.center).min;
                L.DomUtil.setTransform(this._canvas, offset, scale);
            },
            redraw() {
                if (!this._raf && this._map) this._raf = requestAnimationFrame(() => { this._raf = 0; this._draw(); });
            },

            _draw() {
                const map = this._map;
                if (!map) return;
                const size = map.getSize(), ctx = this._ctx, dpr = this._dpr || 1;
                ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
                ctx.clearRect(0, 0, size.x, size.y);

                const z = map.getZoom(), S = 256 * Math.pow(2, z), cp = map.project(map.getCenter(), z);
                this._S = S; this._ox = cp.x - size.x / 2; this._oy = cp.y - size.y / 2;
                const kScale = app.c / app.d, cap = app.settings.widthCap;
                const active = new Set([...app.activeSet()].filter((id) => { const l = app.getLayer(id); return l && l.visible; })); // 隱藏的圖層不影響地圖上的凸顯

                for (let li = app.layers.length - 1; li >= 0; li--) {
                    const ly = app.layers[li];
                    if (ly.visible && ly.curve) this._drawBand(ctx, ly, kScale, cap, active);
                }
                for (let li = app.layers.length - 1; li >= 0; li--) {
                    const ly = app.layers[li];
                    if (active.has(ly.id) && ly.visible && ly.view) this._drawPoints(ctx, ly, size);
                    else if (ly.ptx) { ly.ptx = ly.pty = null; if (ly.view) ly.view.u = ly.view.v = null; } // 釋放未凸顯圖層的暫存
                }
            },

            _drawBand(ctx, ly, kScale, cap, active) {
                const cv = ly.curve, n = cv.n, S = this._S, ox = this._ox, oy = this._oy;
                let r = ly.render;
                if (!r || r.n !== n) {
                    r = ly.render = { n, x: new Float64Array(n + 1), y: new Float64Array(n + 1), nx: new Float64Array(n), ny: new Float64Array(n), w: new Float64Array(n) };
                }
                const { x, y, nx, ny, w } = r;
                for (let i = 0; i <= n; i++) { x[i] = cv.u[i] * S - ox; y[i] = cv.v[i] * S - oy; }
                let area = 0;
                for (let i = 0; i < n; i++) area += x[i] * y[i + 1] - x[i + 1] * y[i];
                // 螢幕座標(y 向下)中：area>0 為視覺順時針，內側 = (-dy, dx)
                const sgn = area > 0 ? 1 : -1;
                const segN = (i, out) => {
                    const dx = x[i + 1] - x[i], dy = y[i + 1] - y[i], len = Math.hypot(dx, dy);
                    if (len < 1e-9) return false;
                    out[0] = (-sgn * dy) / len; out[1] = (sgn * dx) / len;
                    return true;
                };
                const prev = [0, 0], cur = [0, 0];
                for (let k = n - 1; k >= 0 && !segN(k, prev); k--) { /* 找最近一段非零長度 */ }
                for (let i = 0; i < n; i++) {
                    if (!segN(i, cur)) { cur[0] = prev[0]; cur[1] = prev[1]; }
                    let ux = prev[0] + cur[0], uy = prev[1] + cur[1];
                    const ul = Math.hypot(ux, uy);
                    if (ul < 1e-9) { ux = cur[0]; uy = cur[1]; } else { ux /= ul; uy /= ul; }
                    nx[i] = ux; ny[i] = uy;
                    w[i] = Math.min(cap, kScale * cv.dens[i]);
                    prev[0] = cur[0]; prev[1] = cur[1];
                }
                r.valid = true;

                ctx.beginPath();
                ctx.moveTo(x[0], y[0]);
                for (let i = 1; i < n; i++) ctx.lineTo(x[i], y[i]);
                ctx.closePath();
                ctx.moveTo(x[n - 1] + nx[n - 1] * w[n - 1], y[n - 1] + ny[n - 1] * w[n - 1]);
                for (let i = n - 2; i >= 0; i--) ctx.lineTo(x[i] + nx[i] * w[i], y[i] + ny[i] * w[i]);
                ctx.closePath();

                const [R, G, B] = ly.rgb;
                const isActive = active.has(ly.id);
                const dim = active.size > 0 && !isActive;
                ctx.fillStyle = `rgba(${R},${G},${B},${dim ? 0.16 : isActive ? 0.92 : 0.7})`;
                ctx.fill();
                ctx.lineJoin = 'round';
                ctx.lineWidth = isActive ? 2 : 1;
                ctx.strokeStyle = `rgba(${R * 0.55 | 0},${G * 0.55 | 0},${B * 0.55 | 0},${dim ? 0.2 : isActive ? 0.95 : 0.55})`;
                ctx.stroke();
            },

            _drawPoints(ctx, ly, size) {
                const v = ly.view, n = v.n, S = this._S, ox = this._ox, oy = this._oy;
                if (!v.u) { // 延後計算 mercator 座標（只有被凸顯的圖層需要）
                    v.u = new Float64Array(n); v.v = new Float64Array(n);
                    for (let i = 0; i < n; i++) {
                        const ds = ly.sources[v.src[i]].ds, r = v.row[i];
                        v.u[i] = mercU(ds.lon[r]); v.v[i] = mercV(ds.lat[r]);
                    }
                }
                if (!ly.ptx || ly.ptx.length !== n) { ly.ptx = new Float32Array(n); ly.pty = new Float32Array(n); }
                const px = ly.ptx, py = ly.pty, W = size.x, H = size.y;
                ctx.fillStyle = 'rgba(30,41,59,0.8)';
                const small = n <= 5000;
                if (small) ctx.beginPath();
                for (let i = 0; i < n; i++) {
                    const sx = v.u[i] * S - ox, sy = v.v[i] * S - oy;
                    px[i] = sx; py[i] = sy;
                    if (sx < -4 || sx > W + 4 || sy < -4 || sy > H + 4) continue;
                    if (small) { ctx.moveTo(sx + 2.6, sy); ctx.arc(sx, sy, 2.6, 0, TWO_PI); }
                    else ctx.fillRect(sx - 1.2, sy - 1.2, 2.4, 2.4);
                }
                if (small) ctx.fill();
                for (const [pt, color] of [[this.hoverPoint, '#f59e0b'], [this.focusPoint, '#dc2626']]) {
                    if (pt && pt.layer === ly && pt.i < n) {
                        ctx.beginPath(); ctx.arc(px[pt.i], py[pt.i], 6, 0, TWO_PI);
                        ctx.lineWidth = 2.5; ctx.strokeStyle = color; ctx.stroke();
                    }
                }
            },

            /** 命中偵測：只測線帶（outer 曲線到 inner 的帶狀四邊形），不測圍起來的多邊形 */
            hitCurve(px, py) {
                for (const ly of app.layers) {
                    const r = ly.render;
                    if (!ly.visible || !ly.curve || !r || !r.valid || r.n !== ly.curve.n) continue;
                    const { x, y, nx, ny, w, n } = r;
                    for (let i = 0; i < n; i++) {
                        const we = Math.max(w[i], MIN_HIT_W), we2 = Math.max(w[i + 1 < n ? i + 1 : 0], MIN_HIT_W);
                        const ax = x[i], ay = y[i], bx = x[i + 1], by = y[i + 1];
                        const ext = Math.max(we, we2) + Math.abs(bx - ax) + Math.abs(by - ay) + 1;
                        if (Math.abs(px - ax) > ext || Math.abs(py - ay) > ext) continue;
                        const j = i + 1 < n ? i + 1 : 0;
                        const qax = ax + nx[i] * we, qay = ay + ny[i] * we;
                        const qbx = bx + nx[j] * we2, qby = by + ny[j] * we2;
                        if (inTri(px, py, ax, ay, bx, by, qbx, qby) || inTri(px, py, ax, ay, qbx, qby, qax, qay)) return { layer: ly, i };
                    }
                }
                return null;
            },
            hitPoint(px, py) {
                const active = app.activeSet();
                for (const ly of app.layers) { // 由上層往下找
                    if (!active.has(ly.id) || !ly.visible || !ly.view || !ly.ptx || ly.ptx.length !== ly.view.n) continue;
                    const X = ly.ptx, Y = ly.pty, n = ly.view.n;
                    let best = -1, bd = POINT_HIT_R * POINT_HIT_R;
                    for (let i = 0; i < n; i++) {
                        const dx = X[i] - px; if (dx > POINT_HIT_R || dx < -POINT_HIT_R) continue;
                        const dy = Y[i] - py;
                        const d = dx * dx + dy * dy;
                        if (d <= bd) { bd = d; best = i; }
                    }
                    if (best >= 0) return { layer: ly, i: best };
                }
                return null;
            },
        });
        return new Cls();
    };
})(window.BA = window.BA || {});
