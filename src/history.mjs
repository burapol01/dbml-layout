// Undo/redo for one open .dbml diagram, for this Obsidian session only (not kept after closing).
// No DOM or Obsidian: the view applies steps; this file only keeps them in order.
//
// A step is { kind, label, before, after }. Each side holds what the step changes:
//   layout: the canvas layout (table positions, label positions, line shapes, expanded cards)
//   draft:  the unsaved DBML text in the code panel (kind 'draft')
//   file:   the saved file text (kind 'file')
// 'layout' steps change only the canvas; the file and the saved layout are written only by
// Save Positions, as before. 'draft' steps (Connect FK, Remove Relationship, Revert Draft) change the
// unsaved DBML; Save DBML turns them into 'file' steps. 'file' steps write the file through the same
// save path as a schema edit, which refuses when the file changed outside this view.

export const HISTORY_LIMIT = 500;
const MERGE_MS = 1000;

const round = n => Math.round(n * 100) / 100;
const points = list => (list ?? []).map(p => [round(p.x), round(p.y)]);

// Same layout as far as saving goes: positions (whole pixels, as saved), label positions and the
// hand-shaped lines (automatic Beautiful lines are not saved, so they don't count).
export function sameSavedLayout(a, b) {
  if (!a || !b) return false;
  const key = l => JSON.stringify([
    [...l.positions].map(([n, p]) => [n, Math.round(p.x), Math.round(p.y)]).sort((x, y) => x[0] < y[0] ? -1 : x[0] > y[0] ? 1 : 0),
    [...l.labels].sort(),
    l.routes.filter(([, r]) => !r.auto && r.points).map(([k, r]) => [k, points(r.points), r.sides ?? null]).sort(),
  ]);
  return key(a) === key(b);
}

// Every layout detail a step can change, including automatic lines and expanded cards.
export function sameLayout(a, b) {
  if (!a || !b) return false;
  const key = l => JSON.stringify([
    [...l.positions].map(([n, p]) => [n, round(p.x), round(p.y)]).sort(),
    [...l.labels].sort(),
    l.routes.map(([k, r]) => [k, points(r.points), r.sides ?? null, !!r.auto]).sort(),
    [...l.expanded].sort(),
  ]);
  return key(a) === key(b);
}

// A draft preview no longer shows the tables and lines it deletes. For the step that saves it, keep
// their positions, labels and lines from the last saved-file view, so Undo puts them back where they were.
export function mergeLayout(current, fallback) {
  if (!current || !fallback) return current ?? fallback ?? null;
  const positions = new Map(fallback.positions);
  for (const [name, p] of current.positions) positions.set(name, p);
  const labels = new Map(fallback.labels);
  for (const [key, value] of current.labels) labels.set(key, value);
  const routes = new Map(fallback.routes);
  for (const [key, route] of current.routes) routes.set(key, route);
  return { positions: [...positions], labels: [...labels], routes: [...routes], expanded: [...new Set([...fallback.expanded, ...current.expanded])] };
}

export const expandedChanged = step => !!step.before.layout && !!step.after.layout
  && JSON.stringify([...step.before.layout.expanded].sort()) !== JSON.stringify([...step.after.layout.expanded].sort());

// A suspended history belongs to both its source and its persisted layout.
export function storedLayoutKey(saved) {
  const ordered = entries => [...(entries ?? [])].sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0);
  return JSON.stringify([saved.damaged === 'this', ordered(saved.positions),
    ordered(saved.labels), ordered(saved.routes), saved.hidden ?? 0]);
}

export function createHistory(file, { limit = HISTORY_LIMIT, now = () => Date.now() } = {}) {
  let steps = [];
  let index = 0; // steps[0 .. index) are done; the rest can be redone
  const h = {
    file,
    savedLayout: null, // the layout as loaded or last saved with Save Positions
    onReady: null,     // { layout, expanded } to apply when the next canvas is drawn
    awaiting: null,    // a step whose after.layout the next canvas fills in
    notice: '',        // why the history was last cleared, if it was
    get canUndo() { return index > 0; },
    get canRedo() { return index < steps.length; },
    get undoStep() { return steps[index - 1] ?? null; },
    get redoStep() { return steps[index] ?? null; },
    get size() { return steps.length; },
    get position() { return index; },
    steps: () => steps.slice(),
    // A new edit: drop what could be redone. Repeated small moves (arrow keys) with the same
    // merge key within a second extend the last step instead of adding one.
    record(step, merge) {
      const t = now();
      const last = steps[index - 1];
      steps.length = index;
      if (merge && last && last.merge === merge && t - last.at < MERGE_MS && last.kind === step.kind) {
        last.after = step.after;
        last.at = t;
        return last;
      }
      const entry = { ...step, merge, at: t };
      steps.push(entry);
      index = steps.length;
      if (steps.length > limit) {
        steps.splice(0, steps.length - limit);
        index = steps.length;
      }
      return entry;
    },
    // After an undo (-1) or redo (+1) was applied, or to put it back when applying failed.
    move(dir) {
      const next = index + dir;
      if (next < 0 || next > steps.length) throw new Error('No step to move to');
      index = next;
    },
    // Start over from what is on screen now, for example after the file changed outside this view.
    clear(notice = '') {
      steps = [];
      index = 0;
      h.onReady = h.awaiting = null;
      h.notice = notice;
    },
    // Save DBML or a form save wrote `committed` (file text) over `fileBefore`. Unsaved draft steps
    // become file steps (their texts were validated DBML when they were made), so each can be undone
    // on its own. Typing in the code panel between them, which the history doesn't track, becomes
    // a step of its own. Returns a function that puts the history back if the save fails.
    commit({ fileBefore, committed, layout, label, toFile }) {
      const saved = { steps: steps.slice(), index, awaiting: h.awaiting };
      const done = steps.slice(0, index).map(s => ({ ...s, before: { ...s.before }, after: { ...s.after } }));
      const out = [];
      let cursor = fileBefore;
      const typed = (from, to, at) => ({ kind: 'file', label: 'Edit DBML in the code panel',
        before: { file: from, layout: at }, after: { file: to, layout: at }, at: now() });
      for (const s of done) {
        if (s.kind !== 'draft') { out.push(s); continue; }
        const before = toFile(s.before.draft), after = toFile(s.after.draft);
        if (before !== cursor) out.push(typed(cursor, before, s.before.layout));
        out.push({ ...s, kind: 'file', merge: undefined, before: { ...s.before, file: before }, after: { ...s.after, file: after } });
        cursor = after;
      }
      let last = null;
      if (cursor !== committed) {
        last = { kind: 'file', label, before: { file: cursor, layout }, after: { file: committed, layout: null }, at: now() };
        out.push(last);
      }
      steps = out.slice(-limit);
      index = steps.length;
      h.awaiting = last;
      return () => { steps = saved.steps; index = saved.index; h.awaiting = saved.awaiting; };
    },
  };
  return h;
}
