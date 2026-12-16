"use strict";
// R50 (RT-04): route an edge around table cards when its default/seeded polyline runs under one.
// Orthogonal A* on the grid of (inflated) card borders, with a bend penalty. Pure: no DOM.

const EPS = 0.5;

/** Does any segment of an orthogonal polyline pass through a card's interior? */
function routeHitsCards(points, rects, shrink = 2) {
  for (let i = 0; i < points.length - 1; i++) {
    const p = points[i], q = points[i + 1];
    const xa = Math.min(p.x, q.x), xb = Math.max(p.x, q.x), ya = Math.min(p.y, q.y), yb = Math.max(p.y, q.y);
    for (const r of rects) {
      if (xb > r.x0 + shrink && xa < r.x1 - shrink && yb > r.y0 + shrink && ya < r.y1 - shrink) return true;
    }
  }
  return false;
}

function lowerIndex(arr, v) { // first index with arr[i] >= v - EPS
  let lo = 0, hi = arr.length;
  while (lo < hi) { const m = (lo + hi) >> 1; if (arr[m] < v - EPS) lo = m + 1; else hi = m; }
  return lo;
}
function upperIndex(arr, v) { // last index with arr[i] <= v + EPS
  let lo = 0, hi = arr.length;
  while (lo < hi) { const m = (lo + hi) >> 1; if (arr[m] <= v + EPS) lo = m + 1; else hi = m; }
  return lo - 1;
}
function uniqSorted(values) {
  const s = values.slice().sort((a, b) => a - b), out = [];
  for (const v of s) if (!out.length || v - out[out.length - 1] > EPS) out.push(v);
  return out;
}

class Heap {
  constructor() { this.k = []; this.v = []; }
  get size() { return this.k.length; }
  push(key, val) {
    const k = this.k, v = this.v; let i = k.length; k.push(key); v.push(val);
    while (i > 0) { const p = (i - 1) >> 1; if (k[p] <= key) break; k[i] = k[p]; v[i] = v[p]; i = p; }
    k[i] = key; v[i] = val;
  }
  pop() {
    const k = this.k, v = this.v, top = v[0], lastK = k.pop(), lastV = v.pop();
    if (k.length) {
      let i = 0; const n = k.length;
      for (;;) { let c = 2 * i + 1; if (c >= n) break; if (c + 1 < n && k[c + 1] < k[c]) c++; if (k[c] >= lastK) break; k[i] = k[c]; v[i] = v[c]; i = c; }
      k[i] = lastK; v[i] = lastV;
    }
    return top;
  }
}

// dir: 0 +x, 1 -x, 2 +y, 3 -y
function search(s, e, startDir, endDir, obstacles, bounds, bend) {
  const xs = uniqSorted([s.x, e.x, bounds.x0, bounds.x1, ...obstacles.flatMap(o => [o.x0, o.x1])]);
  const ys = uniqSorted([s.y, e.y, bounds.y0, bounds.y1, ...obstacles.flatMap(o => [o.y0, o.y1])]);
  const nx = xs.length, ny = ys.length, N = nx * ny;
  const nodeBlocked = new Uint8Array(N), hBlocked = new Uint8Array(N), vBlocked = new Uint8Array(N);
  for (const o of obstacles) {
    const i0 = lowerIndex(xs, o.x0), i1 = upperIndex(xs, o.x1), j0 = lowerIndex(ys, o.y0), j1 = upperIndex(ys, o.y1);
    for (let j = j0 + 1; j < j1; j++) for (let i = i0; i < i1; i++) hBlocked[j * nx + i] = 1; // edge (i,j)->(i+1,j)
    for (let i = i0 + 1; i < i1; i++) for (let j = j0; j < j1; j++) vBlocked[j * nx + i] = 1; // edge (i,j)->(i,j+1)
    for (let j = j0 + 1; j < j1; j++) for (let i = i0 + 1; i < i1; i++) nodeBlocked[j * nx + i] = 1;
  }
  const si = lowerIndex(xs, s.x), sj = lowerIndex(ys, s.y), ei = lowerIndex(xs, e.x), ej = lowerIndex(ys, e.y);
  const start = sj * nx + si, goal = ej * nx + ei;
  nodeBlocked[start] = 0; nodeBlocked[goal] = 0;
  const cost = new Float64Array(N * 4).fill(Infinity), from = new Int32Array(N * 4).fill(-1);
  const h = n => Math.abs(xs[n % nx] - e.x) + Math.abs(ys[(n / nx) | 0] - e.y);
  const heap = new Heap();
  const s0 = start * 4 + startDir;
  cost[s0] = 0; heap.push(h(start), s0);
  const wantEnd = endDir; // direction of travel when leaving e' toward the card
  while (heap.size) {
    const st = heap.pop(), n = st >> 2, d = st & 3, c = cost[st];
    if (n === goal) {
      // The arrival bend is already in the cost, so the first goal pop is the cheapest route.
      const nodes = [];
      for (let t = st; t >= 0; t = from[t]) nodes.push(t >> 2);
      nodes.reverse();
      return { total: c, pts: nodes.map(k => ({ x: xs[k % nx], y: ys[(k / nx) | 0] })) };
    }
    const i = n % nx, j = (n / nx) | 0;
    const moves = [
      [0, i + 1 < nx && !hBlocked[j * nx + i], n + 1],
      [1, i > 0 && !hBlocked[j * nx + i - 1], n - 1],
      [2, j + 1 < ny && !vBlocked[j * nx + i], n + nx],
      [3, j > 0 && !vBlocked[(j - 1) * nx + i], n - nx],
    ];
    for (const [nd, ok, m] of moves) {
      if (!ok || nodeBlocked[m]) continue;
      if ((d ^ 1) === nd) continue; // no U-turn on the spot
      const len = Math.abs(xs[m % nx] - xs[i]) + Math.abs(ys[(m / nx) | 0] - ys[j]);
      const nc = c + len + (nd === d ? 0 : bend) + (m === goal && nd !== wantEnd ? bend : 0);
      const key = m * 4 + nd;
      if (nc < cost[key] - 1e-9) { cost[key] = nc; from[key] = st; heap.push(nc + h(m), key); }
    }
  }
  return null;
}

/**
 * points: orthogonal polyline whose first/last segments leave the card sides horizontally.
 * rects: [{x0,y0,x1,y1}] card boxes. startDir/endDir: +1 = the end sits on a card's right side.
 * Returns the original points when they are already clear or no clear route is found.
 */
function avoidCards(points, rects, { startDir = 1, endDir = 1, stub = 18, pad = 10, bend, reach = [260, 900, Infinity], maxRects = 1000 } = {}) {
  if (!points || points.length < 2 || !routeHitsCards(points, rects)) return points;
  const s = points[0], e = points[points.length - 1];
  // Long edges cross many gaps: a higher bend price keeps them to a few clean turns.
  bend ??= Math.max(36, Math.min(160, (Math.abs(s.x - e.x) + Math.abs(s.y - e.y)) / 40));
  const s1 = { x: s.x + startDir * stub, y: s.y }, e1 = { x: e.x + endDir * stub, y: e.y };
  const inflated = rects.map(r => ({ x0: r.x0 - pad, y0: r.y0 - pad, x1: r.x1 + pad, y1: r.y1 + pad }));
  for (const R of reach) {
    const b = { x0: Math.min(s1.x, e1.x) - R, x1: Math.max(s1.x, e1.x) + R, y0: Math.min(s1.y, e1.y) - R, y1: Math.max(s1.y, e1.y) + R };
    if (!Number.isFinite(R)) {
      for (const o of inflated) { b.x0 = Math.min(b.x0, o.x0 - pad); b.x1 = Math.max(b.x1, o.x1 + pad); b.y0 = Math.min(b.y0, o.y0 - pad); b.y1 = Math.max(b.y1, o.y1 + pad); }
    }
    const near = inflated.filter(o => o.x1 > b.x0 && o.x0 < b.x1 && o.y1 > b.y0 && o.y0 < b.y1);
    if (near.length > maxRects) break;
    // stay inside the box: obstacles beyond it are not considered, so keep the route within it.
    const found = search(s1, e1, startDir > 0 ? 0 : 1, endDir > 0 ? 1 : 0, near, b, bend);
    if (found) {
      const route = [s, ...found.pts, e];
      const out = [];
      for (const p of route) {
        const a = out[out.length - 1], z = out[out.length - 2];
        if (a && Math.abs(a.x - p.x) < EPS && Math.abs(a.y - p.y) < EPS) continue;
        if (a && z && ((Math.abs(z.x - a.x) < EPS && Math.abs(a.x - p.x) < EPS) || (Math.abs(z.y - a.y) < EPS && Math.abs(a.y - p.y) < EPS))) out[out.length - 1] = p;
        else out.push(p);
      }
      if (!routeHitsCards(out, rects)) return out;
    }
  }
  return points;
}

module.exports = { avoidCards, routeHitsCards };
