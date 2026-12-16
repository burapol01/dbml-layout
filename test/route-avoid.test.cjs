const test = require('node:test'), assert = require('node:assert/strict');
const { avoidCards, routeHitsCards } = require('../src/route-avoid.cjs');
const ortho = pts => pts.every((p, i) => !i || p.x === pts[i - 1].x || p.y === pts[i - 1].y);
test('clear route is returned unchanged', () => {
  const pts = [{ x: 104, y: 20 }, { x: 150, y: 20 }, { x: 150, y: 80 }, { x: 196, y: 80 }];
  assert.equal(avoidCards(pts, [{ x0: 0, y0: 0, x1: 100, y1: 100 }, { x0: 200, y0: 0, x1: 300, y1: 100 }]), pts);
});
test('self-ref loop that runs under a neighbour is rerouted into the gap', () => {
  const own = { x0: 0, y0: 0, x1: 200, y1: 400 }, nb = { x0: 236, y0: 100, x1: 400, y1: 300 };
  const loop = [{ x: 204, y: 350 }, { x: 252, y: 350 }, { x: 252, y: 40 }, { x: 204, y: 40 }];
  assert.equal(routeHitsCards(loop, [own, nb]), true);
  const out = avoidCards(loop, [own, nb], { startDir: 1, endDir: 1 });
  assert.notEqual(out, loop);
  assert.equal(routeHitsCards(out, [own, nb]), false);
  assert.deepEqual(out[0], loop[0]); assert.deepEqual(out.at(-1), loop.at(-1));
  assert.ok(ortho(out));
});
test('edge through a middle card goes around it', () => {
  const a = { x0: 0, y0: 0, x1: 100, y1: 60 }, mid = { x0: 200, y0: -100, x1: 300, y1: 200 }, b = { x0: 400, y0: 0, x1: 500, y1: 60 };
  const pts = [{ x: 104, y: 30 }, { x: 250, y: 30 }, { x: 250, y: 40 }, { x: 396, y: 40 }];
  const out = avoidCards(pts, [a, mid, b], { startDir: 1, endDir: -1 });
  assert.equal(routeHitsCards(out, [a, mid, b]), false);
  assert.ok(ortho(out));
  assert.ok(out.length <= 8, JSON.stringify(out));
});
test('no route possible → original points', () => {
  const box = { x0: -1000, y0: -1000, x1: 1000, y1: 1000 };
  const pts = [{ x: 0, y: 0 }, { x: 50, y: 0 }];
  assert.equal(avoidCards(pts, [box], { reach: [100] }), pts);
});
