/**
 * Phoenixmap (fixed / optimized version)
 *
 * 主要變更：
 *  - 內接圓圓心改用解析公式（O(N^2) 純數值運算），不再用 turf.circle + booleanContains 二分搜尋
 *  - 修正 km / 度 單位混用、法線平均錯誤、平滑時就地覆寫等 bug
 *  - 密度統計改用網格索引 + 自寫 point-in-polygon，取代 turf.pointsWithinPolygon
 *  - options 缺欄位時自動補預設值，並檢查退化輸入（<3 點、共線）
 */

const PHOENIXMAP_DEFAULTS = { numberOfSamples: 3000, windowSize: 300, legendSlices: 100, legendChunk: 150, hull: 'concaveman', concavity: 10 };
const EARTH_RADIUS_KM = 6371.0088;

function normalizeOptions(options) {
    const opts = { ...PHOENIXMAP_DEFAULTS, ...(options || {}) };
    opts.numberOfSamples = Math.max(3, Math.floor(opts.numberOfSamples));
    // 視窗過大時環狀索引會重複計入同一段，所以限制在 (N-1)/2 以內
    const maxWindow = Math.floor((opts.numberOfSamples - 1) / 2);
    opts.windowSize = Math.max(0, Math.min(Math.floor(opts.windowSize), maxWindow));
    opts.hull = opts.hull === 'turf' ? 'turf' : 'concaveman';
    opts.concavity = Number(opts.concavity) > 0 ? Number(opts.concavity) : PHOENIXMAP_DEFAULTS.concavity;
    opts.legendSlices = Math.max(1, Math.floor(opts.legendSlices));
    opts.legendChunk = Math.max(1, Math.floor(opts.legendChunk));
    return opts;
}

/**
 * @param {Array<Array<number>>} datapoints - [longitude, latitude] 陣列
 * @param {{numberOfSamples: number, windowSize: number}} [options]
 * @param {Array<number>|null} [pointsWeight] - 與 datapoints 等長的權重陣列
 * @returns {{curvePoints: Array<Array<number>>, densities: Array<number>, legendDensities: Promise<Array<number>|null>}}
 *   legendDensities：長度 legendSlices（預設 100）的密度，index 0 = 曲線邊緣，最後 = 內接圓圓心側；被 options.isCancelled() 取消時 resolve 為 null
 */
/**
 * 產生（凹）包外框的閉合座標環。
 *  - hull = 'concaveman'：直接用 concaveman（需要全域 concaveman 函式）
 *  - hull = 'turf'：turf.convex（需包成 GeoJSON）
 * concavity：愈小愈貼合點的分布、形狀愈細碎；愈大愈接近凸包。
 */
function computeHullRing(datapoints, opts) {
    const fail = () => new Error("Invalid input: need at least 3 non-collinear datapoints");
    let ring;
    if (opts.hull === 'turf') {
        const hull = turf.convex(turf.multiPoint(datapoints), { concavity: opts.concavity });
        if (!hull) throw fail();   // 少於 3 個點、或全部共線／重複時 turf.convex 會回傳 null
        ring = hull.geometry.coordinates[0];
    } else {
        if (typeof concaveman !== "function") throw new Error("concaveman 尚未載入");
        ring = concaveman(datapoints, opts.concavity);
        if (!Array.isArray(ring) || ring.length < 3) throw fail();
        const a = ring[0], b = ring[ring.length - 1];
        if (a[0] !== b[0] || a[1] !== b[1]) ring = ring.concat([a]);   // 確保閉合
        if (ring.length < 4) throw fail();
    }
    return ring;
}

function phoenixmap(datapoints, options = {}, pointsWeight = null) {
    if (!Array.isArray(datapoints) || datapoints.length === 0) {
        throw new Error("Invalid input: datapoints must be a non-empty array");
    }
    if (pointsWeight && (!Array.isArray(pointsWeight) || pointsWeight.length !== datapoints.length)) {
        throw new Error("Invalid input: pointsWeight length not equal to datapoints length.");
    }
    const opts = normalizeOptions(options);
    const hullRing = computeHullRing(datapoints, opts);
    const scaledHull = turf.transformScale(turf.polygon([hullRing]), 1.08);
    const hullPoints = scaledHull.geometry.coordinates[0];

    const curvePoints = getBezier(hullPoints, opts.numberOfSamples);
    const ctx = computeDensities(curvePoints, datapoints, opts, pointsWeight);

    // 圖例方塊密度：不阻塞主要結果，呼叫端可稍後 await
    const legendDensities = getLegendDensities(ctx, opts);

    return { curvePoints, densities: ctx.densities, legendDensities };
}

/**
 * 沿 hull 取樣後建立 Bezier spline，再等距取樣 numberOfSamples 個點（首尾閉合）。
 * （與原版相同）
 */
function getBezier(points, numberOfSamples) {
    let line = turf.lineString(points);
    let length = turf.length(line);
    let step = length / 50;
    let sampledPoints = [];
    for (let i = 0; i <= 50; i++) {
        sampledPoints.push(turf.along(line, i * step).geometry.coordinates);
    }

    line = turf.lineString(sampledPoints);
    const bezier = turf.bezierSpline(line, { resolution: 10000, sharpness: 0.5 });
    length = turf.length(bezier);
    step = length / numberOfSamples;
    sampledPoints = [];
    for (let i = 0; i < numberOfSamples; i++) {
        sampledPoints.push(turf.along(bezier, i * step).geometry.coordinates);
    }
    sampledPoints.push(sampledPoints[0]);

    return sampledPoints;
}

/**
 * 對曲線上每個取樣點，沿「向內法線」找出與邊界相切的最大內接圓圓心。
 *
 * 解析解：圓心 C = P + r*n，圓與邊界點 Q 相切時 |Q-C| = r，
 * 展開得 r = |Q-P|^2 / (2 * n·(Q-P))。
 * 最大可行半徑 = 對所有 n·(Q-P) > 0 的邊界點 Q 取最小值。
 * 全程在局部等距投影（單位 km）下計算，再轉回經緯度。
 *
 * @param {Array<Array<number>>} curvePoints - 閉合曲線（長度 numberOfSamples + 1）
 * @param {number} numberOfSamples
 * @returns {Array<Array<number>>} 圓心（閉合，長度 numberOfSamples + 1）
 */
function getInscribedCircleCenters(curvePoints, numberOfSamples) {
    const n = numberOfSamples;

    // --- 局部等距圓柱投影 ---
    let lon0 = 0, lat0 = 0;
    for (let i = 0; i < n; i++) {
        lon0 += curvePoints[i][0];
        lat0 += curvePoints[i][1];
    }
    lon0 /= n;
    lat0 /= n;
    const ky = (Math.PI / 180) * EARTH_RADIUS_KM;
    const kx = ky * Math.cos((lat0 * Math.PI) / 180);

    const xs = new Float64Array(n);
    const ys = new Float64Array(n);
    for (let i = 0; i < n; i++) {
        xs[i] = (curvePoints[i][0] - lon0) * kx;
        ys[i] = (curvePoints[i][1] - lat0) * ky;
    }

    // --- 方向（有號面積）與周長 ---
    let area2 = 0;
    let perimeter = 0;
    for (let i = 0; i < n; i++) {
        const j = (i + 1) % n;
        area2 += xs[i] * ys[j] - xs[j] * ys[i];
        perimeter += Math.hypot(xs[j] - xs[i], ys[j] - ys[i]);
    }
    // area2 < 0（順時針）時向內法線為 (dy, -dx)；逆時針則反向。不重排陣列，centers[i] 才會與 curvePoints[i] 對齊
    const orient = area2 <= 0 ? 1 : -1;
    const maxR = perimeter / (2 * Math.PI); // 與原版相同的半徑上限（多邊形為圓時）

    // --- 每段的單位向內法線 ---
    const segNx = new Float64Array(n);
    const segNy = new Float64Array(n);
    for (let i = 0; i < n; i++) {
        const j = (i + 1) % n;
        const dx = xs[j] - xs[i];
        const dy = ys[j] - ys[i];
        const len = Math.hypot(dx, dy) || 1;
        segNx[i] = (orient * dy) / len;
        segNy[i] = (-orient * dx) / len;
    }

    const centers = new Array(n + 1);
    for (let i = 0; i < n; i++) {
        // 頂點法線 = 前後兩段法線的平均
        const prev = (i - 1 + n) % n;
        let ux = segNx[prev] + segNx[i];
        let uy = segNy[prev] + segNy[i];
        const ul = Math.hypot(ux, uy);
        if (ul < 1e-12) {
            ux = segNx[i];
            uy = segNy[i];
        } else {
            ux /= ul;
            uy /= ul;
        }

        const px = xs[i];
        const py = ys[i];
        let r = maxR;
        for (let j = 0; j < n; j++) {
            if (j === i) continue;
            const dx = xs[j] - px;
            const dy = ys[j] - py;
            const proj = dx * ux + dy * uy;
            if (proj > 1e-12) {
                const cand = (dx * dx + dy * dy) / (2 * proj);
                if (cand < r) r = cand;
            }
        }

        centers[i] = [lon0 + (px + r * ux) / kx, lat0 + (py + r * uy) / ky];
    }
    centers[n] = centers[0];
    return centers;
}

// ---------------------------------------------------------------------------
// 密度計算
// ---------------------------------------------------------------------------

/** 射線法 (even-odd)，與 turf.booleanPointInPolygon 對單一外環的行為一致 */
function pointInRing(x, y, ring) {
    let inside = false;
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
        const xi = ring[i][0], yi = ring[i][1];
        const xj = ring[j][0], yj = ring[j][1];
        if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) {
            inside = !inside;
        }
    }
    return inside;
}

/** 均勻網格索引，讓每個四邊形只檢查附近的資料點 */
function buildGrid(datapoints) {
    const m = datapoints.length;
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    for (const p of datapoints) {
        if (p[0] < minX) minX = p[0];
        if (p[0] > maxX) maxX = p[0];
        if (p[1] < minY) minY = p[1];
        if (p[1] > maxY) maxY = p[1];
    }
    const g = Math.max(1, Math.min(256, Math.ceil(Math.sqrt(m / 4))));
    const w = maxX - minX || 1e-9;
    const h = maxY - minY || 1e-9;
    const clampCell = (v) => Math.min(g - 1, Math.max(0, v));
    const cx = (x) => clampCell(Math.floor(((x - minX) / w) * g));
    const cy = (y) => clampCell(Math.floor(((y - minY) / h) * g));

    const cells = new Array(g * g);
    for (let i = 0; i < cells.length; i++) cells[i] = [];
    for (let i = 0; i < m; i++) {
        cells[cy(datapoints[i][1]) * g + cx(datapoints[i][0])].push(i);
    }
    return { g, minX, minY, maxX, maxY, cx, cy, cells };
}


/** 把落在 ring（閉合多邊形）內的資料點索引 push 進 out */
function collectPointsInRing(grid, datapoints, ring, out) {
    let qMinX = Infinity, qMinY = Infinity, qMaxX = -Infinity, qMaxY = -Infinity;
    for (const p of ring) {
        if (p[0] < qMinX) qMinX = p[0];
        if (p[0] > qMaxX) qMaxX = p[0];
        if (p[1] < qMinY) qMinY = p[1];
        if (p[1] > qMaxY) qMaxY = p[1];
    }
    if (qMaxX < grid.minX || qMinX > grid.maxX || qMaxY < grid.minY || qMinY > grid.maxY) return;
    const c0 = grid.cx(qMinX), c1 = grid.cx(qMaxX);
    const r0 = grid.cy(qMinY), r1 = grid.cy(qMaxY);
    for (let r = r0; r <= r1; r++) {
        for (let c = c0; c <= c1; c++) {
            const bucket = grid.cells[r * grid.g + c];
            for (let k = 0; k < bucket.length; k++) {
                const idx = bucket[k];
                const p = datapoints[idx];
                if (p[0] < qMinX || p[0] > qMaxX || p[1] < qMinY || p[1] > qMaxY) continue;
                if (pointInRing(p[0], p[1], ring)) out.push(idx);
            }
        }
    }
}

/**
 * 計算每個 (曲線段, 圓心段) 四邊形內的密度，並以面積加權做環狀滑動平均。
 */
function getDensities(curvePoints, datapoints, options = {}, pointsWeight = null) {
    return computeDensities(curvePoints, datapoints, options, pointsWeight).densities;
}

/** 回傳 densities 以及圖例計算需要的中間結果 */
function computeDensities(curvePoints, datapoints, options = {}, pointsWeight = null) {
    const { numberOfSamples, windowSize } = normalizeOptions(options);
    const n = numberOfSamples;

    if (pointsWeight && (!Array.isArray(pointsWeight) || datapoints.length !== pointsWeight.length)) {
        throw Error("Invalid input: pointsWeight length not equal to datapoints length.");
    }

    const circleCenters = getInscribedCircleCenters(curvePoints, n);
    const grid = buildGrid(datapoints);

    const weights = new Array(n);
    const areas = new Array(n);
    const hitsBuf = [];

    for (let i = 0; i < n; i++) {
        const ring = [curvePoints[i], curvePoints[i + 1], circleCenters[i + 1], circleCenters[i], curvePoints[i]];

        let total = 0;
        hitsBuf.length = 0;
        collectPointsInRing(grid, datapoints, ring, hitsBuf);
        for (let h = 0; h < hitsBuf.length; h++) {
            total += pointsWeight ? pointsWeight[hitsBuf[h]] : 1;
        }

        const area = 1e-6 * turf.area(turf.polygon([ring])); // m2 -> km2
        areas[i] = area;
        weights[i] = area > 0 ? total : 0;
    }

    const densities = new Array(n);
    let weightedSum = 0;
    let totalArea = 0;
    for (let j = -windowSize; j <= windowSize; j++) {
        const index = (j + n) % n;
        weightedSum += weights[index];
        totalArea += areas[index];
    }
    densities[0] = totalArea > 0 ? weightedSum / totalArea : 0;

    for (let i = 1; i < n; i++) {
        let index = (i - 1 - windowSize + n) % n;
        weightedSum -= weights[index];
        totalArea -= areas[index];

        index = (i + windowSize + n) % n;
        weightedSum += weights[index];
        totalArea += areas[index];

        densities[i] = totalArea > 1e-12 ? Math.max(0, weightedSum) / totalArea : 0;
    }

    return { densities, areas, circleCenters, grid, curvePoints, datapoints, pointsWeight, n };
}


// ---------------------------------------------------------------------------
// 圖例方塊密度（論文做法）
//   每個四邊形 (curve[i], curve[i+1], center[i+1], center[i]) 依「邊長」由曲線邊緣到圓心側
//   等分成 S 份；把 n 個四邊形第 k 份的權重與面積各自相加，density[k] = Σ權重 / Σ面積。
// ---------------------------------------------------------------------------

const yieldToEventLoop = () => new Promise((resolve) => setTimeout(resolve, 0));

function cross(ax, ay, bx, by) {
    return ax * by - ay * bx;
}

/**
 * 反雙線性內插：求點 p 在四邊形 A,B,C,D 中沿 A→D（曲線→圓心）方向的參數 t ∈ [0,1]。
 * P(s,t) = A + s*E + t*F + s*t*G，E=B-A, F=D-A, G=A-B+C-D
 */
function quadParamT(px, py, A, B, C, D) {
    const Ex = B[0] - A[0], Ey = B[1] - A[1];
    const Fx = D[0] - A[0], Fy = D[1] - A[1];
    const Gx = A[0] - B[0] + C[0] - D[0], Gy = A[1] - B[1] + C[1] - D[1];
    const hx = px - A[0], hy = py - A[1];

    const a = -cross(Fx, Fy, Gx, Gy);
    const b = cross(hx, hy, Gx, Gy) + cross(Ex, Ey, Fx, Fy);
    const c = cross(hx, hy, Ex, Ey);

    const roots = [];
    const scale = Math.abs(cross(Ex, Ey, Fx, Fy)) + 1e-30;
    if (Math.abs(a) < 1e-9 * scale) {
        if (Math.abs(b) > 1e-30) roots.push(-c / b);
    } else {
        let disc = b * b - 4 * a * c;
        if (disc < 0) disc = 0;
        const sq = Math.sqrt(disc);
        roots.push((-b + sq) / (2 * a), (-b - sq) / (2 * a));
    }

    const dist01 = (v) => (v < 0 ? -v : v > 1 ? v - 1 : 0);
    let bestT = null, bestScore = Infinity;
    for (const t of roots) {
        if (!Number.isFinite(t)) continue;
        const ex = Ex + t * Gx, ey = Ey + t * Gy;
        const den = ex * ex + ey * ey;
        const s = den > 1e-30 ? ((hx - t * Fx) * ex + (hy - t * Fy) * ey) / den : 0.5;
        const score = dist01(t) + dist01(s);
        if (score < bestScore) { bestScore = score; bestT = t; }
    }
    if (bestT === null) {
        // 退化：以邊中點連線投影近似
        const mx0 = (A[0] + B[0]) / 2, my0 = (A[1] + B[1]) / 2;
        const mx1 = (D[0] + C[0]) / 2, my1 = (D[1] + C[1]) / 2;
        const vx = mx1 - mx0, vy = my1 - my0;
        const len2 = vx * vx + vy * vy;
        bestT = len2 > 1e-30 ? ((px - mx0) * vx + (py - my0) * vy) / len2 : 0;
    }
    return Math.min(1, Math.max(0, bestT));
}

/**
 * @param {object} ctx - computeDensities 的回傳值
 * @param {{legendSlices:number, legendChunk:number, isCancelled?: function(): boolean}} opts
 * @returns {Promise<Array<number>|null>}
 */
async function getLegendDensities(ctx, opts) {
    const { curvePoints, circleCenters, datapoints, pointsWeight, grid, areas, n } = ctx;
    const S = opts.legendSlices;
    const sliceW = new Float64Array(S);
    const sliceA = new Float64Array(S);

    // 局部等距投影（km），與內接圓計算一致
    let lat0 = 0;
    for (let i = 0; i < n; i++) lat0 += curvePoints[i][1];
    lat0 /= n;
    const ky = (Math.PI / 180) * EARTH_RADIUS_KM;
    const kx = ky * Math.cos((lat0 * Math.PI) / 180);
    const proj = (p) => [p[0] * kx, p[1] * ky];

    const hits = [];
    await yieldToEventLoop();
    for (let i = 0; i < n; i++) {
        if (i % opts.legendChunk === 0 && i > 0) {
            if (opts.isCancelled && opts.isCancelled()) return null;
            await yieldToEventLoop();
        }
        if (!(areas[i] > 0)) continue;

        const rawA = curvePoints[i], rawB = curvePoints[i + 1], rawC = circleCenters[i + 1], rawD = circleCenters[i];
        const A = proj(rawA), B = proj(rawB), C = proj(rawC), D = proj(rawD);

        // 平面面積（km²）與切片面積，按 turf 的測地面積等比例縮放
        const quadPlanar = 0.5 * Math.abs(cross(C[0] - A[0], C[1] - A[1], D[0] - B[0], D[1] - B[1]));
        if (!(quadPlanar > 1e-15)) continue;
        const k = areas[i] / quadPlanar;
        const dB = [C[0] - B[0], C[1] - B[1]], dA = [D[0] - A[0], D[1] - A[1]];
        for (let s = 0; s < S; s++) {
            const t0 = s / S, t1 = (s + 1) / S;
            const l0x = A[0] + dA[0] * t0, l0y = A[1] + dA[1] * t0;
            const r0x = B[0] + dB[0] * t0, r0y = B[1] + dB[1] * t0;
            const l1x = A[0] + dA[0] * t1, l1y = A[1] + dA[1] * t1;
            const r1x = B[0] + dB[0] * t1, r1y = B[1] + dB[1] * t1;
            sliceA[s] += k * 0.5 * Math.abs(cross(r1x - l0x, r1y - l0y, l1x - r0x, l1y - r0y));
        }

        // 四邊形內的資料點
        const ring = [rawA, rawB, rawC, rawD, rawA];
        hits.length = 0;
        collectPointsInRing(grid, datapoints, ring, hits);
        for (let h = 0; h < hits.length; h++) {
            const idx = hits[h];
            const p = proj(datapoints[idx]);
            const t = quadParamT(p[0], p[1], A, B, C, D);
            const slot = Math.min(S - 1, Math.floor(t * S));
            sliceW[slot] += pointsWeight ? pointsWeight[idx] : 1;
        }
    }

    const out = new Array(S);
    for (let s = 0; s < S; s++) out[s] = sliceA[s] > 0 ? sliceW[s] / sliceA[s] : 0;
    return out;
}

if (typeof module !== "undefined" && module.exports) {
    module.exports = { phoenixmap, computeHullRing, getBezier, getInscribedCircleCenters, getDensities, computeDensities, getLegendDensities, quadParamT };
}
