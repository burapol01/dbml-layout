// Turns what the canvas wants to save into store updates, without DOM or Obsidian.
// Positions are shifted so nothing sits left of or above the canvas, then checked against
// the canvas limit. A hand-shaped line that still reaches past the limit is skipped:
// it is not written, and any shape saved for it earlier is kept unchanged (never erased).
// A kept shape stores absolute points plus the positions its two tables had when it was
// saved (ends). The view and previews draw it only while both tables are still exactly
// there, so a kept shape is never drawn out of line with moved or shifted tables. Such a
// hidden shape is a stale route under the 1.2.0 rule: once the diagram is reopened it shows
// the automatic line, and the first Save Positions after that drops the shape, like any line
// whose tables moved. While the line on screen is still past the limit, saves keep skipping it
// and keep the old shape. The message says this instead of promising either outcome sooner.
// Table positions are saved rounded to whole pixels; the route ends are rounded the same way,
// so a shape saved after dragging at any zoom still matches its tables when reopened.
export const LAYOUT_LIMIT = 30000;

export class LayoutTooLarge extends Error {
  constructor() {
    super('Layout too large');
    this.userMessage = 'Positions weren’t saved: a table would be more than 30,000 px right of or below the canvas origin. Move the tables back toward the top-left of the canvas, or use Reset Layout, then save again.';
  }
}

const inside = n => Number.isFinite(n) && Math.abs(n) <= LAYOUT_LIMIT;
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

// A saved route end belongs to its table when both round to the same whole pixel. Tables are
// stored rounded; ends saved by 1.2.0 and the 972bfa6 review build could keep the fractional
// position from a drag at a zoom other than 100%. Matching on the rounded value draws those
// shapes again instead of dropping them on the next save.
export const endAt = (end, pos) => !!end && !!pos && Number.isFinite(end.x) && Number.isFinite(end.y)
  && Math.round(end.x) === Math.round(pos.x) && Math.round(end.y) === Math.round(pos.y);

// updates: [[tableId, {x, y}]] (rounded); routeUpdates: Map(key -> {points, sides, ends});
// stableRoutes: Map(key -> route) as last read or saved; tableNames: Map(tableId -> name used in ends).
export function prepareLayoutSave(updates, routeUpdates, stableRoutes = new Map(), tableNames = new Map()) {
  const dx = Math.min(0, ...updates.map(([, p]) => p.x - 24));
  const dy = Math.min(0, ...updates.map(([, p]) => p.y - 24));
  const positions = updates.map(([id, p]) => [id, { x: p.x - dx, y: p.y - dy }]);
  if (positions.some(([, p]) => p.x > LAYOUT_LIMIT || p.y > LAYOUT_LIMIT)) throw new LayoutTooLarge();

  const valid = new Map(), skipped = [];
  for (const [key, route] of routeUpdates) {
    const moved = { ...route, points: route.points.map(([x, y]) => [x - dx, y - dy]),
      ends: route.ends.map(end => ({ ...end, x: Math.round(end.x) - dx, y: Math.round(end.y) - dy })) };
    const ok = moved.points.every(([x, y]) => inside(x) && inside(y)) && moved.ends.every(e => inside(e.x) && inside(e.y));
    if (ok) valid.set(key, moved); else skipped.push(key);
  }
  const skip = new Set(skipped);
  const routeChanges = [...new Set([...stableRoutes.keys(), ...valid.keys()])]
    .filter(key => !skip.has(key) && !same(stableRoutes.get(key), valid.get(key)))
    .map(key => [key, valid.get(key) ?? null]);
  const nextStable = new Map(valid);
  const at = new Map(positions.map(([id, p]) => [tableNames.get(id) ?? id, p]));
  const kept = [], hidden = [];
  for (const key of skipped) if (stableRoutes.has(key)) {
    const old = stableRoutes.get(key);
    nextStable.set(key, old);
    kept.push(key);
    const fits = Array.isArray(old?.ends) && old.ends.length === 2
      && old.ends.every(e => endAt(e, at.get(e.table)));
    if (!fits) hidden.push(key);
  }
  return { positions, routeChanges, nextStable, skippedRoutes: skipped.length, keptRoutes: kept.length, hiddenRoutes: hidden.length };
}

export function savedMessage({ skippedRoutes = 0, keptRoutes = 0, hiddenRoutes = 0 } = {}) {
  if (!skippedRoutes) return 'Table, label and line positions saved.';
  const one = skippedRoutes === 1;
  const lines = one ? '1 hand-shaped line reaches' : skippedRoutes + ' hand-shaped lines reach';
  let kept = '';
  if (keptRoutes) {
    kept = keptRoutes === skippedRoutes ? (one ? ' Its earlier saved shape was kept' : ' Their earlier saved shapes were kept')
      : ` Earlier saved shapes were kept for ${keptRoutes} of them`;
    const drop = ' After you reopen the diagram it shows the automatic line, and the first Save Positions then removes '
      + (hiddenRoutes === 1 ? 'that hidden shape.' : 'those hidden shapes.');
    kept += hiddenRoutes === 0 ? '.'
      : hiddenRoutes === keptRoutes ? (keptRoutes === 1 ? ' for now, but it isn’t shown because the tables it joins have moved since it was saved.' + drop
        : ' for now, but they aren’t shown because the tables they join have moved since they were saved.' + drop)
      : `; ${hiddenRoutes} of them aren’t shown because the tables they join have moved since they were saved.` + drop;
  }
  return `Table and label positions saved. ${lines} past the 30,000 px saveable area and ${one ? 'was' : 'were'} not saved.${kept}`;
}
