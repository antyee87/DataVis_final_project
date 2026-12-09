/* 經緯度線圖層：依縮放自動選擇間距，標示在上緣與左緣 */
(function (BA) {
    'use strict';
    const STEPS = [0.005, 0.01, 0.02, 0.05, 0.1, 0.2, 0.25, 0.5, 1, 2, 5, 10, 15, 30];
    const fmt = (v) => String(+v.toFixed(3));
    const unmercLat = (v) => (2 * Math.atan(Math.exp((0.5 - v) * 2 * Math.PI)) - Math.PI / 2) * 180 / Math.PI;

    BA.createGraticuleLayer = function () {
        const Cls = L.Layer.extend({
            initialize() { this.enabled = true; this._raf = 0; },
            onAdd(map) {
                const pane = map.getPane('graticule') || map.createPane('graticule');
                pane.style.zIndex = 420; pane.style.pointerEvents = 'none';
                this._canvas = L.DomUtil.create('canvas', 'graticule-canvas leaflet-zoom-animated', pane);
                this._ctx = this._canvas.getContext('2d');
                map.on({ move: this._onMove, moveend: this._reset, zoomend: this._reset, resize: this._reset, zoomanim: this._animateZoom }, this);
                this._reset();
            },
            onRemove(map) {
                map.off({ move: this._onMove, moveend: this._reset, zoomend: this._reset, resize: this._reset, zoomanim: this._animateZoom }, this);
                L.DomUtil.remove(this._canvas);
            },
            setEnabled(on) { this.enabled = on; this.redraw(); },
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
            _onMove() { L.DomUtil.setPosition(this._canvas, this._map.containerPointToLayerPoint([0, 0])); this.redraw(); },
            _animateZoom(e) {
                const scale = this._map.getZoomScale(e.zoom);
                const offset = this._map._latLngBoundsToNewLayerBounds(this._map.getBounds(), e.zoom, e.center).min;
                L.DomUtil.setTransform(this._canvas, offset, scale);
            },
            redraw() { if (!this._raf && this._map) this._raf = requestAnimationFrame(() => { this._raf = 0; this._draw(); }); },
            _draw() {
                const map = this._map; if (!map) return;
                const size = map.getSize(), ctx = this._ctx, dpr = this._dpr || 1;
                ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.clearRect(0, 0, size.x, size.y);
                if (!this.enabled) return;
                const z = map.getZoom(), S = 256 * Math.pow(2, z), cp = map.project(map.getCenter(), z);
                const ox = cp.x - size.x / 2, oy = cp.y - size.y / 2;
                const raw = (120 * 360) / S;
                const step = STEPS.find((s) => s >= raw) || 30;
                const west = (ox / S - 0.5) * 360, east = ((ox + size.x) / S - 0.5) * 360;
                const north = unmercLat(oy / S), south = unmercLat((oy + size.y) / S);

                ctx.lineWidth = 1; ctx.strokeStyle = 'rgba(51,65,85,0.3)';
                ctx.font = '12px system-ui, "Noto Sans TC", "Microsoft JhengHei", sans-serif'; ctx.lineJoin = 'round';
                const labels = [];
                ctx.beginPath();
                for (let k = Math.ceil(west / step); k <= Math.floor(east / step); k++) {
                    const x = Math.round(((k * step) / 360 + 0.5) * S - ox) + 0.5;
                    ctx.moveTo(x, 0); ctx.lineTo(x, size.y); labels.push([fmt(k * step) + '°E', x + 3, 14]);
                }
                for (let k = Math.ceil(south / step); k <= Math.floor(north / step); k++) {
                    const lat = k * step; if (Math.abs(lat) > 85) continue;
                    const y = Math.round((0.5 - Math.log(Math.tan(Math.PI / 4 + (lat * Math.PI) / 360)) / (2 * Math.PI)) * S - oy) + 0.5;
                    ctx.moveTo(0, y); ctx.lineTo(size.x, y); labels.push([fmt(lat) + '°N', 4, y - 3]);
                }
                ctx.stroke();
                ctx.lineWidth = 3; ctx.strokeStyle = 'rgba(255,255,255,0.9)'; ctx.fillStyle = '#334155';
                for (const [t, x, y] of labels) { ctx.strokeText(t, x, y); ctx.fillText(t, x, y); }
            },
        });
        return new Cls();
    };
})(window.BA = window.BA || {});
