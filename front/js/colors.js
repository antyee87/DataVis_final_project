/* 配色：OKLCH 產生色彩，自動超出色域時降低彩度 */
(function (BA) {
    'use strict';
    const rad = Math.PI / 180;
    const gamma = (x) => (x <= 0.0031308 ? 12.92 * x : 1.055 * Math.pow(x, 1 / 2.4) - 0.055);
    const ungamma = (x) => (x <= 0.04045 ? x / 12.92 : Math.pow((x + 0.055) / 1.055, 2.4));

    function oklchToLinear(L, C, h) {
        const a = C * Math.cos(h * rad), b = C * Math.sin(h * rad);
        const l = Math.pow(L + 0.3963377774 * a + 0.2158037573 * b, 3);
        const m = Math.pow(L - 0.1055613458 * a - 0.0638541728 * b, 3);
        const s = Math.pow(L - 0.0894841775 * a - 1.2914855480 * b, 3);
        return [
            4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
            -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
            -0.0041960863 * l - 0.7034186147 * m + 1.7076147010 * s,
        ];
    }
    const inGamut = (rgb) => rgb.every((v) => v >= -1e-4 && v <= 1 + 1e-4);

    function oklchToHex(L, C, h) {
        let lo = 0, hi = C, rgb = oklchToLinear(L, C, h);
        if (!inGamut(rgb)) {
            for (let k = 0; k < 24; k++) {
                const mid = (lo + hi) / 2;
                if (inGamut(oklchToLinear(L, mid, h))) lo = mid; else hi = mid;
            }
            rgb = oklchToLinear(L, lo, h);
        }
        return '#' + rgb.map((v) => Math.round(Math.min(1, Math.max(0, gamma(Math.min(1, Math.max(0, v))))) * 255).toString(16).padStart(2, '0')).join('');
    }

    function hexToRgb(hex) {
        const m = /^#?([0-9a-f]{6})$/i.exec(hex);
        const v = m ? parseInt(m[1], 16) : 0x888888;
        return [(v >> 16) & 255, (v >> 8) & 255, v & 255];
    }

    function hexToOklch(hex) {
        const [r, g, b] = hexToRgb(hex).map((v) => ungamma(v / 255));
        const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
        const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
        const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
        const L = 0.2104542553 * l + 0.7936177850 * m - 0.0040720468 * s;
        const a = 1.9779984951 * l - 2.4285922050 * m + 0.4505937099 * s;
        const bb = 0.0259040371 * l + 0.7827717662 * m - 0.8086757660 * s;
        return { L, C: Math.hypot(a, bb), h: (Math.atan2(bb, a) / rad + 360) % 360 };
    }

    const GOLDEN = 137.508;
    /** 第 k 個「新色系」：黃金角旋轉色相，亮度、彩度固定 → 與淺色底圖保持足夠對比 */
    const autoHue = (k) => (k * GOLDEN + 28) % 360;
    const BASE_L = 0.56, BASE_C = 0.16;
    /** 同一色系 n 個成員的明度階梯（index 0 最亮 → 最暗），用來表達時間先後 */
    function ramp(hue, n) {
        if (n <= 1) return [oklchToHex(BASE_L, BASE_C, hue)];
        const out = [];
        for (let i = 0; i < n; i++) out.push(oklchToHex(0.82 - (0.44 * i) / (n - 1), 0.15, hue));
        return out;
    }
    const SEASON_HUES = { spring: 145, summer: 30, autumn: 80, winter: 250 };
    const seasonColor = (key) => oklchToHex(0.6, 0.16, SEASON_HUES[key]);
    const monthColor = (m) => oklchToHex(0.6, 0.15, (m * 30 + 15) % 360);

    BA.colors = { oklchToHex, hexToOklch, hexToRgb, autoHue, ramp, seasonColor, monthColor, BASE_L, BASE_C };
    if (typeof module !== 'undefined' && module.exports) module.exports = BA.colors;
})(typeof window !== 'undefined' ? (window.BA = window.BA || {}) : {});
