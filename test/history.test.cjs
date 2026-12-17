// Undo history core (src/history.mjs): order, Redo dropping, merging, limits, and how Save DBML turns
// unsaved draft steps into file steps. No DOM or Obsidian.
const test = require('node:test');
const assert = require('node:assert/strict');
const load = () => import('../src/history.mjs');

const L = (x, extra = {}) => ({ positions: [['users', { x, y: 10 }]], labels: [], routes: [], expanded: [], ...extra });
const step = (label, a, b) => ({ kind: 'layout', label, before: { layout: L(a) }, after: { layout: L(b) } });

test('record, undo, redo; a new edit after Undo drops Redo', async () => {
  const { createHistory } = await load();
  const h = createHistory('f');
  assert.equal(h.canUndo, false); assert.equal(h.canRedo, false);
  h.record(step('one', 0, 1)); h.record(step('two', 1, 2));
  assert.equal(h.undoStep.label, 'two');
  h.move(-1);
  assert.equal(h.undoStep.label, 'one'); assert.equal(h.redoStep.label, 'two');
  h.record(step('three', 1, 3));
  assert.equal(h.canRedo, false);
  assert.deepEqual(h.steps().map(s => s.label), ['one', 'three']);
  assert.throws(() => h.move(1));
  h.move(-1); h.move(-1);
  assert.throws(() => h.move(-1));
});

test('repeated keys with the same merge key within a second are one step', async () => {
  const { createHistory } = await load();
  let t = 0;
  const h = createHistory('f', { now: () => t });
  h.record(step('nudge', 0, 12), 'k'); t = 400;
  h.record(step('nudge', 12, 24), 'k'); t = 900;
  h.record(step('nudge', 24, 36), 'k');
  assert.equal(h.size, 1);
  assert.equal(h.undoStep.before.layout.positions[0][1].x, 0);
  assert.equal(h.undoStep.after.layout.positions[0][1].x, 36);
  t = 2500; h.record(step('nudge', 36, 48), 'k');
  h.record(step('nudge', 48, 60), 'other');
  assert.equal(h.size, 3, 'a pause or another key starts a new step');
});

test('the oldest steps go past the limit', async () => {
  const { createHistory } = await load();
  const h = createHistory('f', { limit: 3 });
  for (let i = 0; i < 5; i++) h.record(step('s' + i, i, i + 1));
  assert.deepEqual(h.steps().map(s => s.label), ['s2', 's3', 's4']);
  assert.equal(h.position, 3);
});

test('Save DBML turns draft steps into file steps and adds untracked typing as its own steps', async () => {
  const { createHistory } = await load();
  const h = createHistory('f');
  const toFile = d => d.replace(/\n/g, '\r\n');
  const F0 = 'A\r\n';
  h.record({ kind: 'file', label: 'earlier', before: { file: 'Z\r\n', layout: L(0) }, after: { file: F0, layout: L(0) } });
  // typed "A2" before the first draft step, then link, layout move, unlink; then typed again
  h.record({ kind: 'draft', label: 'link', before: { draft: 'A2\n', layout: L(0) }, after: { draft: 'A3\n', layout: L(0) } });
  h.record(step('move', 0, 5));
  h.record({ kind: 'draft', label: 'unlink', before: { draft: 'A3\n', layout: L(5) }, after: { draft: 'A4\n', layout: L(5) } });
  const restore = h.commit({ fileBefore: F0, committed: 'A5\r\n', layout: L(5), label: 'Save DBML', toFile });
  assert.deepEqual(h.steps().map(s => [s.kind, s.label, s.before.file, s.after.file]), [
    ['file', 'earlier', 'Z\r\n', F0],
    ['file', 'Edit DBML in the code panel', F0, 'A2\r\n'],
    ['file', 'link', 'A2\r\n', 'A3\r\n'],
    ['layout', 'move', undefined, undefined],
    ['file', 'unlink', 'A3\r\n', 'A4\r\n'],
    ['file', 'Save DBML', 'A4\r\n', 'A5\r\n'],
  ]);
  assert.equal(h.awaiting, h.undoStep, 'the next canvas fills in the layout after the save');
  assert.equal(h.canRedo, false);
  restore();
  assert.deepEqual(h.steps().map(s => s.kind), ['file', 'draft', 'layout', 'draft'], 'a failed save puts the history back');
  assert.equal(h.awaiting, null);
});

test('Save DBML of exactly the draft steps adds no extra step', async () => {
  const { createHistory } = await load();
  const h = createHistory('f');
  h.record({ kind: 'draft', label: 'Remove relationship', before: { draft: 'A\n', layout: L(0) }, after: { draft: 'B\n', layout: L(0) } });
  h.commit({ fileBefore: 'A\n', committed: 'B\n', layout: L(0), label: 'Save DBML', toFile: d => d });
  assert.deepEqual(h.steps().map(s => [s.kind, s.label]), [['file', 'Remove relationship']]);
  assert.equal(h.awaiting, null);
});

test('a form save (clean draft) is one file step; Redo is dropped', async () => {
  const { createHistory } = await load();
  const h = createHistory('f');
  h.record(step('move', 0, 1)); h.move(-1);
  h.commit({ fileBefore: 'A\n', committed: 'A\nB\n', layout: L(0), label: 'Add table B', toFile: d => d });
  assert.deepEqual(h.steps().map(s => s.label), ['Add table B']);
  assert.equal(h.undoStep.after.layout, null);
});

test('clear starts over and keeps the reason', async () => {
  const { createHistory } = await load();
  const h = createHistory('f');
  h.record(step('one', 0, 1)); h.onReady = {}; h.awaiting = {};
  h.clear('changed outside');
  assert.equal(h.size, 0); assert.equal(h.onReady, null); assert.equal(h.awaiting, null);
  assert.equal(h.notice, 'changed outside');
});

test('layout comparisons: saved fields only vs every detail; draft merge keeps hidden tables', async () => {
  const { sameSavedLayout, sameLayout, mergeLayout, expandedChanged } = await load();
  const a = L(10.2), b = L(10.4);
  assert.equal(sameSavedLayout(a, b), true, 'saved positions are whole pixels');
  assert.equal(sameLayout(a, b), false);
  const auto = L(10, { routes: [['r', { points: [{ x: 1, y: 2 }], sides: null, auto: true }]] });
  assert.equal(sameSavedLayout(auto, L(10)), true, 'automatic lines are not saved');
  assert.equal(sameLayout(auto, L(10)), false);
  const clean = { positions: [['users', { x: 1, y: 1 }], ['items', { x: 9, y: 9 }]], labels: [['r', 0.3]], routes: [['r', { points: null, sides: { from: 'L', to: 'R' } }]], expanded: ['items'] };
  const draft = { positions: [['users', { x: 2, y: 2 }]], labels: [], routes: [], expanded: [] };
  const merged = mergeLayout(draft, clean);
  assert.deepEqual(Object.fromEntries(merged.positions), { users: { x: 2, y: 2 }, items: { x: 9, y: 9 } });
  assert.deepEqual(merged.labels, [['r', 0.3]]);
  assert.equal(merged.routes.length, 1);
  assert.equal(expandedChanged({ before: { layout: L(0) }, after: { layout: L(0, { expanded: ['users'] }) } }), true);
  assert.equal(expandedChanged({ before: { layout: L(0) }, after: { layout: L(1) } }), false);
});
