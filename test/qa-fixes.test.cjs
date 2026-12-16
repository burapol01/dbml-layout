// Regressions for the 972bfa6 QA findings (synthetic data only):
//  1. a hand-shaped line saved after dragging at a zoom other than 100% must survive reopen + save;
//  3. skipped-route and "too large" wording must match what actually happens;
//  4. a legacy out-of-range record (finite, accepted by 1.2.0) must not block other files, and must
//     be preserved through every write; malformed data still blocks as before;
//  5. direct store.reset() must never drop other files' records.
// "Semantic" = deepEqual of parsed JSON. "Byte" = the exact JSON text a JSON.stringify host writes.
const { test } = require('node:test')
const assert = require('node:assert/strict')
const path = require('node:path')
const { buildSync } = require('esbuild')
const { createLayoutStore } = require('../src/layout-store.cjs')

const out = buildSync({ stdin: { contents: "export * from './layout-save.mjs'; export {parseDiagram} from './diagram-model.mjs'; export {layoutModel,previewRoutes} from './unified.mjs';",
  resolveDir: path.join(__dirname, '..', 'src') }, bundle: true, format: 'cjs', platform: 'node', external: ['obsidian'], write: false, logLevel: 'error' })
const api = { exports: {} }
require('node:vm').runInNewContext(out.outputFiles[0].text, { module: api, exports: api.exports, require: n => n === 'obsidian' ? {} : require(n) })
const { prepareLayoutSave: prepareInVm, savedMessage, LayoutTooLarge, endAt, parseDiagram, layoutModel, previewRoutes } = api.exports
const clone = v => v === undefined ? v : JSON.parse(JSON.stringify(v))
const prepareLayoutSave = (...args) => { const r = prepareInVm(...args); return { ...r, positions: clone(r.positions), routeChanges: clone(r.routeChanges), nextStable: new Map(clone([...r.nextStable])) } }

// A host that keeps data.json as text, like Obsidian (JSON.stringify with 2-space indent).
function textHost(seed) {
  let text = JSON.stringify(seed, null, 2), writes = 0
  return { loadData: async () => JSON.parse(text), saveData: async v => { writes++; text = JSON.stringify(v, null, 2) },
    get text() { return text }, get data() { return JSON.parse(text) }, get writes() { return writes } }
}
// For values JSON can't carry (Infinity, NaN): an in-memory host.
function memHost(seed) {
  let data = structuredClone(seed), writes = 0
  return { loadData: async () => structuredClone(data), saveData: async v => { writes++; data = structuredClone(v) },
    get data() { return data }, get writes() { return writes } }
}
const U = '["public","users"]', O = '["public","orders"]'
const NAMES = new Map([[U, 'users'], [O, 'orders']])
const T = id => 't:' + id
// The exact text of one record inside the stored file (indent as written).
const recordText = (text, file) => {
  const start = text.indexOf(JSON.stringify('f:' + file) + ':')
  assert.ok(start >= 0, file + ' present')
  let depth = 0, i = text.indexOf('{', start)
  for (let j = i; j < text.length; j++) { if (text[j] === '{') depth++; else if (text[j] === '}' && !--depth) return text.slice(start, j + 1) }
}

// ---------- 4 · legacy out-of-range record ----------

const LEGACY = { [T(U)]: { x: 30001.5, y: -30001 }, [T(O)]: { x: 12, y: 30000 } }
function legacySeed() {
  return {
    settings: { folder: 'Diagrams', note: 'unrelated field' },
    dbmlLayoutV1: { version: 1, files: {
      'f:old.dbml': clone(LEGACY),
      'f:good.dbml': { [T(U)]: { x: 42, y: 33 } },
      'f:other.dbml': { [T(U)]: { x: 5, y: 6 } } } },
    dbmlEdgeLabelsV1: { 'f:old.dbml': { ['r:' + JSON.stringify(['orders', ['user_id'], 'users', ['id'], ''])]: 0.25 } },
    dbmlRoutesV1: { version: 1, files: { 'f:old.dbml': { ['r:' + JSON.stringify(['orders', ['user_id'], 'users', ['id'], ''])]:
      { points: [[1, 2], [3, 4]], sides: { from: 'R', to: 'L' }, ends: [{ table: 'orders', x: 1, y: 2 }, { table: 'users', x: 3, y: 4 }] } } } },
    zFuture: [1, 'kept'],
  }
}

test('legacy record and unrelated fields survive repeated saves, reset, reload and rename of a good file (semantic and byte)', async () => {
  const seed = legacySeed(), h = textHost(seed)
  const oldText = recordText(h.text, 'old.dbml')
  const unrelated = d => ({ settings: d.settings, labels: d.dbmlEdgeLabelsV1, routes: d.dbmlRoutesV1, zFuture: d.zFuture, other: d.dbmlLayoutV1.files['f:other.dbml'] })
  const unrelatedText = JSON.stringify(unrelated(seed))
  const check = (step, file = 'old.dbml') => {
    assert.deepEqual(h.data.dbmlLayoutV1.files['f:' + file], LEGACY, step + ': legacy record semantic')
    assert.equal(recordText(h.text, file), oldText.replace('"f:old.dbml"', JSON.stringify('f:' + file)), step + ': legacy record byte')
    assert.equal(JSON.stringify(unrelated(h.data)), unrelatedText, step + ': unrelated fields byte (and semantic)')
  }
  let s = createLayoutStore(h)
  const good = await s.read('good.dbml', [U], true)
  assert.equal(good.damaged, false, 'legacy data in another file does not block this one')
  assert.equal(good.legacy, undefined)
  for (const [i, x] of [[1, 44], [2, 45], [3, 46]].map(([i, x]) => [i, x])) {
    assert.equal((await s.move('good.dbml', [U], [[U, { x, y: 34 }]])).status, 'host-confirmed')
    check('save ' + i)
  }
  assert.equal((await s.move('good.dbml', [U], [[U, { x: 46, y: 34 }]])).status, 'unchanged')
  assert.equal(h.writes, 3)
  assert.deepEqual(Object.keys(h.data.dbmlLayoutV1.files), ['f:old.dbml', 'f:good.dbml', 'f:other.dbml'], 'record order kept')
  assert.equal((await s.reset('good.dbml')).status, 'host-confirmed'); check('reset good')
  assert.equal(h.data.dbmlLayoutV1.files['f:good.dbml'], undefined)
  await s.move('good.dbml', [U], [[U, { x: 7, y: 8 }]]); check('save after reset')

  s = createLayoutStore(h) // reload
  const old = await s.read('old.dbml', [U, O], true)
  assert.equal(old.damaged, 'this'); assert.equal(old.legacy, true); assert.equal(old.status, 'missing'); assert.equal(old.positions.size, 0)
  assert.equal(old.labels.size, 1, 'its labels are still read'); assert.equal(old.routes.size, 1)
  const before = h.writes
  await assert.rejects(s.move('old.dbml', [U], [[U, { x: 1, y: 1 }]]), /not overwritten/)
  await assert.rejects(s.move('old.dbml', [U], []), /not overwritten/)
  await assert.rejects(s.reset('old.dbml'), /not overwritten/)
  assert.equal(h.writes, before, 'save/reset of the legacy file write nothing'); check('after refused writes')

  const r = await s.rename('good.dbml', 'moved.dbml')
  assert.equal(r.status, 'host-confirmed'); check('rename good')
  assert.deepEqual(h.data.dbmlLayoutV1.files['f:moved.dbml'], { [T(U)]: { x: 7, y: 8 } })
  // Renaming the legacy file moves its record with it, unchanged (not dropped, not converted).
  assert.equal((await s.rename('old.dbml', 'old2.dbml')).status, 'host-confirmed')
  assert.equal(h.data.dbmlLayoutV1.files['f:old.dbml'], undefined)
  assert.deepEqual(h.data.dbmlLayoutV1.files['f:old2.dbml'], LEGACY)
  assert.equal(recordText(h.text, 'old2.dbml'), oldText.replace('"f:old.dbml"', '"f:old2.dbml"'), 'legacy record byte after its own rename')
  // Labels and routes follow too, as for any file.
  assert.deepEqual(h.data.dbmlEdgeLabelsV1['f:old2.dbml'], seed.dbmlEdgeLabelsV1['f:old.dbml'])
  assert.deepEqual(h.data.dbmlRoutesV1.files['f:old2.dbml'], seed.dbmlRoutesV1.files['f:old.dbml'])
})

test('reproduce B (supplement): x=30001 in old.dbml no longer blocks good.dbml; x=30000 control unchanged', async () => {
  for (const x of [30001, 30000]) {
    const id = U, h = memHost({ dbmlLayoutV1: { version: 1, files: { 'f:old.dbml': { [T(id)]: { x, y: 24 } }, 'f:good.dbml': { [T(id)]: { x: 42, y: 33 } } } } })
    const s = createLayoutStore(h)
    const o = await s.read('old.dbml', [id], true), g = await s.read('good.dbml', [id], true)
    assert.equal(g.damaged, false, 'x=' + x)
    assert.equal(o.damaged, x > 30000 ? 'this' : false)
    assert.equal((await s.move('good.dbml', [id], [[id, { x: 44, y: 34 }]])).status, 'host-confirmed')
    assert.equal((await s.rename('good.dbml', 'moved.dbml')).status, 'host-confirmed')
    assert.deepEqual(h.data.dbmlLayoutV1.files, { 'f:old.dbml': { [T(id)]: { x, y: 24 } }, 'f:moved.dbml': { [T(id)]: { x: 44, y: 34 } } })
    assert.equal(h.writes, 2)
  }
})

test('boundary: ±30000 (and -0) is valid; just past it is legacy; malformed values still block everything', async () => {
  for (const v of [30000, -30000, 0, -0, 29999.999]) {
    const s = createLayoutStore(memHost({ dbmlLayoutV1: { version: 1, files: { 'f:a.dbml': { [T(U)]: { x: v, y: -v } } } } }))
    const r = await s.read('a.dbml', [U])
    assert.equal(r.damaged, false, String(v)); assert.equal(r.legacy, undefined)
    assert.equal(r.status, 'restored')
  }
  for (const v of [30000.0001, 30001, -30001, 1e300, -1e300, Number.MAX_VALUE]) {
    const h = memHost({ dbmlLayoutV1: { version: 1, files: { 'f:a.dbml': { [T(U)]: { x: 1, y: v } }, 'f:b.dbml': { [T(U)]: { x: 1, y: 2 } } } } })
    const s = createLayoutStore(h)
    const a = await s.read('a.dbml', [U])
    assert.equal(a.legacy, true, String(v)); assert.equal(a.damaged, 'this')
    assert.equal((await s.read('b.dbml', [U])).damaged, false)
    await s.move('b.dbml', [U], [[U, { x: 3, y: 4 }]])
    assert.equal(Object.is(h.data.dbmlLayoutV1.files['f:a.dbml'][T(U)].y, v), true, 'kept exactly: ' + v)
    // Writes are still bounded: the plugin never writes a new out-of-range position.
    await assert.rejects(s.move('b.dbml', [U], [[U, { x: 30001, y: 0 }]]))
  }
  const malformed = [{ x: Infinity, y: 1 }, { x: NaN, y: 1 }, { x: null, y: 1 }, { x: '5', y: 1 }, { x: 1 }, { x: 1, y: 2, z: 3 }, [1, 2], 'x']
  for (const bad of malformed) {
    const seed = { keep: 'me', dbmlLayoutV1: { version: 1, files: { 'f:bad.dbml': { [T(U)]: bad }, 'f:good.dbml': { [T(U)]: { x: 1, y: 2 } } } } }
    const h = memHost(seed), s = createLayoutStore(h), label = JSON.stringify(bad) ?? String(bad)
    const b = await s.read('bad.dbml', [U])
    assert.equal(b.damaged, 'this', label); assert.equal(b.legacy, undefined, label)
    assert.equal((await s.read('good.dbml', [U])).damaged, 'other', label)
    await assert.rejects(s.move('good.dbml', [U], [[U, { x: 3, y: 4 }]]), /not overwritten/)
    await assert.rejects(s.reset('good.dbml'), /not overwritten/)
    assert.equal((await s.rename('good.dbml', 'moved.dbml')).status, 'damaged')
    assert.equal(h.writes, 0, label)
    assert.deepEqual(h.data, seed, label)
  }
  // A structurally broken table key is malformed, not legacy, even with finite numbers.
  const h = memHost({ dbmlLayoutV1: { version: 1, files: { 'f:a.dbml': { 'nope': { x: 40000, y: 1 } } } } })
  assert.equal((await createLayoutStore(h).read('a.dbml', [U])).legacy, undefined)
})

test('direct store.reset(): keeps other files\' legacy records; refuses (no write) when malformed data exists', async () => {
  // Supplement case: legacy old.dbml outside demo/, reset demo/good.dbml.
  const h = textHost({ dbmlLayoutV1: { version: 1, files: { 'f:old.dbml': { [T(U)]: { x: 30001, y: 24 } }, 'f:demo/good.dbml': { [T(U)]: { x: 42, y: 33 } } } } })
  const oldText = recordText(h.text, 'old.dbml')
  const s = createLayoutStore(h)
  assert.equal((await s.reset('demo/good.dbml')).status, 'host-confirmed')
  assert.deepEqual(h.data.dbmlLayoutV1.files, { 'f:old.dbml': { [T(U)]: { x: 30001, y: 24 } } })
  assert.equal(recordText(h.text, 'old.dbml'), oldText)
  assert.equal((await s.reset('demo/good.dbml')).status, 'unchanged')
  assert.equal(h.writes, 1)
  // Folder rename with a legacy record outside the folder: moves only the folder's records.
  const h2 = memHost({ dbmlLayoutV1: { version: 1, files: { 'f:old.dbml': { [T(U)]: { x: 30001, y: 24 } }, 'f:demo/good.dbml': { [T(U)]: { x: 42, y: 33 } } } } })
  assert.equal((await createLayoutStore(h2).rename('demo', 'new', true)).status, 'host-confirmed')
  assert.deepEqual(h2.data.dbmlLayoutV1.files, { 'f:old.dbml': { [T(U)]: { x: 30001, y: 24 } }, 'f:new/good.dbml': { [T(U)]: { x: 42, y: 33 } } })
  // Malformed record elsewhere: before this fix reset wrote the parsed subset and dropped it.
  const seed = { dbmlLayoutV1: { version: 1, files: { 'f:bad.dbml': { [T(U)]: { x: null, y: 1 } }, 'f:good.dbml': { [T(U)]: { x: 1, y: 2 } } } } }
  const h3 = memHost(seed)
  await assert.rejects(createLayoutStore(h3).reset('good.dbml'), /not overwritten/)
  assert.equal(h3.writes, 0); assert.deepEqual(h3.data, seed)
})

test('rename never overwrites a legacy record at the destination', async () => {
  const h = memHost({ dbmlLayoutV1: { version: 1, files: { 'f:moved.dbml': { [T(U)]: { x: 30001, y: 1 } }, 'f:good.dbml': { [T(U)]: { x: 1, y: 2 } } } } })
  const r = await createLayoutStore(h).rename('good.dbml', 'moved.dbml')
  assert.equal(r.status, 'unchanged'); assert.deepEqual(r.skipped, ['good.dbml'])
  assert.equal(h.writes, 0)
})

test('legacy flag is only set when the legacy bound is the sole problem for this file', async () => {
  const s = createLayoutStore(memHost({ dbmlLayoutV1: { version: 1, files: { 'f:a.dbml': { [T(U)]: { x: 30001, y: 1 } } } }, dbmlEdgeLabelsV1: { 'f:a.dbml': { bad: 1 } } }))
  const r = await s.read('a.dbml', [U], true)
  assert.equal(r.damaged, 'this'); assert.equal(r.legacy, undefined)
})

// ---------- 1 · hand-shaped line after a drag at 160% ----------

const SRC = 'Table users { id int [pk]\n name text\n email text }\nTable orders { id int [pk]\n user_id int\n amount int }\nRef: orders.user_id > users.id\n'
const RK = JSON.stringify(['orders', ['user_id'], 'users', ['id'], ''])
const IDS = [U, O]
async function reopen(s) {
  const read = await s.read('test.dbml', IDS, true)
  const diagram = layoutModel(SRC, parseDiagram(SRC), read.positions)
  const drawn = previewRoutes(diagram, read.routes)
  return { read, drawn: drawn.ways.has('edge:0'), at: Object.fromEntries([...read.positions].map(([id, p]) => [NAMES.get(id), p])) }
}
// The values QA measured in Chromium at 160% (Reproduce A / supplement table 1).
const FRACTIONAL = { x: 425.352434, y: 58.612625 }
const draggedRoute = () => ({ points: [[FRACTIONAL.x, 80.4], [300.5, 80.4], [300.5, 52], [240, 52]], sides: { from: 'L', to: 'R' },
  ends: [{ table: 'orders', ...FRACTIONAL }, { table: 'users', x: 120, y: 30 }] })

test('route saved after a fractional drag survives save → reopen → save → reopen (count 1 → 1 → 1)', async () => {
  const h = textHost({}), s = createLayoutStore(h)
  // Save 1: the canvas hands fractional positions and route ends; the view rounds the tables.
  const updates = [[U, { x: 120, y: 30 }], [O, { x: Math.round(FRACTIONAL.x), y: Math.round(FRACTIONAL.y) }]]
  const r1 = prepareLayoutSave(updates, new Map([[RK, draggedRoute()]]), new Map(), NAMES)
  assert.deepEqual(r1.routeChanges[0][1].ends, [{ table: 'orders', x: 425, y: 59 }, { table: 'users', x: 120, y: 30 }], 'ends saved rounded like the cards')
  await s.move('test.dbml', IDS, r1.positions, [], r1.routeChanges)
  const count = () => Object.keys(h.data.dbmlRoutesV1?.files?.['f:test.dbml'] ?? {}).length
  assert.equal(count(), 1)
  // Reopen: the saved shape is drawn (before the fix: not drawn, so the next save deleted it).
  let o = await reopen(s)
  assert.equal(o.drawn, true)
  assert.equal(count(), 1)
  // Save 2 without touching anything: the canvas hands the drawn shape back.
  const shown = o.read.routes.get(RK)
  const r2 = prepareLayoutSave([[U, o.at.users], [O, o.at.orders]], new Map([[RK, clone(shown)]]), o.read.routes, NAMES)
  assert.deepEqual(r2.routeChanges, [])
  assert.equal(savedMessage(r2), 'Table, label and line positions saved.')
  await s.move('test.dbml', IDS, r2.positions, [], r2.routeChanges)
  assert.equal(count(), 1)
  o = await reopen(s)
  assert.equal(o.drawn, true)
})

test('a line the user resets to automatic after reopening is still removed (intent kept)', async () => {
  const s = createLayoutStore(textHost({}))
  const r1 = prepareLayoutSave([[U, { x: 120, y: 30 }], [O, { x: 425, y: 59 }]], new Map([[RK, draggedRoute()]]), new Map(), NAMES)
  await s.move('test.dbml', IDS, r1.positions, [], r1.routeChanges)
  const o = await reopen(s)
  const r2 = prepareLayoutSave([[U, o.at.users], [O, o.at.orders]], new Map(), o.read.routes, NAMES)
  assert.deepEqual(r2.routeChanges, [[RK, null]])
})

test('routes already saved with fractional ends (by 1.2.0 / 972bfa6) are drawn again and re-saved rounded, not deleted', async () => {
  const route = draggedRoute()
  const h = textHost({ dbmlLayoutV1: { version: 1, files: { 'f:test.dbml': { [T(U)]: { x: 120, y: 30 }, [T(O)]: { x: 425, y: 59 } } } },
    dbmlRoutesV1: { version: 1, files: { 'f:test.dbml': { ['r:' + RK]: route } } } })
  const s = createLayoutStore(h)
  const o = await reopen(s)
  assert.equal(o.drawn, true, 'drawn with the rounded match')
  assert.equal(h.writes, 0, 'opening does not convert anything')
  const r = prepareLayoutSave([[U, o.at.users], [O, o.at.orders]], new Map([[RK, clone(o.read.routes.get(RK))]]), o.read.routes, NAMES)
  assert.equal(r.routeChanges.length, 1)
  assert.notEqual(r.routeChanges[0][1], null, 'not removed')
  assert.deepEqual(r.routeChanges[0][1].ends, [{ table: 'orders', x: 425, y: 59 }, { table: 'users', x: 120, y: 30 }])
  assert.deepEqual(r.routeChanges[0][1].points, route.points, 'shape kept')
})

test('endAt: matches on the whole pixel only', () => {
  assert.equal(endAt({ x: 425.352434, y: 58.612625 }, { x: 425, y: 59 }), true)
  assert.equal(endAt({ x: 425.5, y: 59 }, { x: 425, y: 59 }), false)
  assert.equal(endAt({ x: 424, y: 59 }, { x: 425, y: 59 }), false)
  assert.equal(endAt({ x: 1, y: 1 }, undefined), false)
  assert.equal(endAt({ x: NaN, y: 1 }, { x: NaN, y: 1 }), false)
})

test('a shifted save still records ends on the shifted, rounded card positions', () => {
  const r = prepareLayoutSave([[U, { x: -100, y: 10 }], [O, { x: 300, y: 400 }]],
    new Map([[RK, { points: [[300.4, 400.6], [-100.2, 10.3]], sides: { from: 'L', to: 'R' }, ends: [{ table: 'orders', x: 300.4, y: 400.4 }, { table: 'users', x: -100.2, y: 10.3 }] }]]), new Map(), NAMES)
  const at = Object.fromEntries(r.positions.map(([id, p]) => [NAMES.get(id), p]))
  assert.deepEqual(r.routeChanges[0][1].ends, [{ table: 'orders', ...at.orders }, { table: 'users', ...at.users }])
})

// ---------- 3 · wording ----------

test('"too large" names the real condition (distance from the origin), not the arrangement size', () => {
  let err
  try { prepareLayoutSave([[U, { x: 30001, y: 100 }], [O, { x: 30101, y: 100 }]], new Map()) } catch (e) { err = e }
  assert.ok(err instanceof LayoutTooLarge)
  assert.doesNotMatch(err.userMessage, /wider or taller|closer together/)
  assert.match(err.userMessage, /more than 30,000 px right of or below the canvas origin/)
  assert.match(err.userMessage, /toward the top-left/)
})

test('skipped-route message: repeated skip keeps the shape; removal only after reopening, as worded', () => {
  const route = x => ({ points: [[51, 50], [x, 50], [x, 150], [150, 150]], ends: [{ table: 'a', x: 51, y: 50 }, { table: 'b', x: 150, y: 150 }], sides: { from: 'R', to: 'L' } })
  const pos = [['a', { x: 51, y: 50 }], ['b', { x: 150, y: 150 }]]
  const old = new Map([['ab', { ...route(100), ends: [{ table: 'a', x: 50, y: 50 }, { table: 'b', x: 150, y: 150 }] }]])
  const far = new Map([['ab', route(30001)]])
  const a = prepareLayoutSave(pos, far, old), b = prepareLayoutSave(pos, far, a.nextStable)
  for (const z of [a, b]) {
    assert.deepEqual(z.routeChanges, []); assert.equal(z.nextStable.size, 1); assert.equal(z.hiddenRoutes, 1)
    assert.match(savedMessage(z), /After you reopen the diagram it shows the automatic line, and the first Save Positions then removes that hidden shape\.$/)
  }
  const c = prepareLayoutSave(pos, new Map(), b.nextStable)
  assert.deepEqual(c.routeChanges, [['ab', null]])
  // Bringing the line back inside the area replaces the shape on that save.
  const d = prepareLayoutSave(pos, new Map([['ab', route(400)]]), b.nextStable)
  assert.equal(d.routeChanges.length, 1); assert.notEqual(d.routeChanges[0][1], null)
})

// ---------- independent review of 9cc47ee: F5 (reset vs sidecar guards), F7 (label file keys), F3, F6 ----------

const REL = 'r:' + JSON.stringify(['users', ['x'], 'b', ['x'], ''])
const ROUTE = { points: [[42, 33], [80, 33]], sides: { from: 'R', to: 'L' }, ends: [{ table: 'users', x: 42, y: 33 }, { table: 'b', x: 80, y: 33 }] }
function sidecarSeed(kind, owner) {
  const seed = { other: { a: [1, true] }, dbmlLayoutV1: { version: 1, files: {
    'f:old.dbml': { [T(U)]: { x: 100, y: 24 } }, 'f:lab/good.dbml': { [T(U)]: { x: 42, y: 33 } } } } }
  if (kind === 'label') seed.dbmlEdgeLabelsV1 = { ['f:' + owner]: { [REL]: 2 } }
  if (kind === 'route-point') seed.dbmlRoutesV1 = { version: 1, files: { ['f:' + owner]: { [REL]: { ...clone(ROUTE), points: [[30001, 50], [80, 33]] } } } }
  if (kind === 'route-version') seed.dbmlRoutesV1 = { version: 2, files: {} }
  return seed
}
test('F5 direct store.reset() refuses, like move and rename, when label or route data is malformed (own or other file)', async () => {
  for (const kind of ['label', 'route-point', 'route-version'])
    for (const owner of ['lab/good.dbml', 'old.dbml']) {
      const host = textHost(sidecarSeed(kind, owner)), before = host.text
      const store = createLayoutStore(host)
      await assert.rejects(store.move('lab/good.dbml', [U], [[U, { x: 44, y: 34 }]]), undefined, kind + ' ' + owner + ': move refuses')
      await assert.rejects(store.reset('lab/good.dbml'), /not overwritten/, kind + ' ' + owner + ': reset refuses')
      assert.equal(host.writes, 0, kind + ' ' + owner)
      assert.equal(host.text, before, kind + ' ' + owner + ': data.json text unchanged')
    }
  // Control: with well-formed sidecars the same reset writes and removes only good's positions.
  const host = textHost({ ...sidecarSeed('none'), dbmlEdgeLabelsV1: { 'f:lab/good.dbml': { [REL]: 0.5 } } })
  assert.equal((await createLayoutStore(host).reset('lab/good.dbml')).status, 'host-confirmed')
  assert.equal(host.writes, 1)
  assert.ok(!Object.hasOwn(host.data.dbmlLayoutV1.files, 'f:lab/good.dbml'))
  assert.deepEqual(host.data.dbmlLayoutV1.files['f:old.dbml'], { [T(U)]: { x: 100, y: 24 } })
  assert.deepEqual(host.data.other, { a: [1, true] })
})

test('F7 contract: a label row under a key that is not "f:<path>.dbml" is reported as damage, blocks writes and is kept', async () => {
  for (const bad of ['not-a-file', 'f:notes.md', 'f:../x.dbml', 'g:x.dbml']) {
    const seed = { dbmlLayoutV1: { version: 1, files: { 'f:good.dbml': { [T(U)]: { x: 42, y: 33 } } } },
      dbmlEdgeLabelsV1: { [bad]: { [REL]: 0.5 } } }
    const host = textHost(seed), before = host.text
    const store = createLayoutStore(host)
    const r = await store.read('good.dbml', [U], true)
    assert.ok(r.damaged, bad + ': reported as damage')
    await assert.rejects(store.move('good.dbml', [U], [[U, { x: 44, y: 34 }]]), undefined, bad + ': move refuses')
    await assert.rejects(store.reset('good.dbml'), undefined, bad + ': reset refuses')
    assert.equal(host.writes, 0); assert.equal(host.text, before, bad + ': kept as it is')
  }
})

test('F3 recovery arithmetic: saveable origins are 24..30000 per axis, and a span over 29,976 cannot be translated into range', () => {
  const at = (a, b) => [[U, { x: a, y: 24 }], [O, { x: b, y: 24 }]]
  const save = (a, b) => prepareLayoutSave(at(a, b), new Map(), new Map(), NAMES)
  // Subtracting 1 from (30001, 24) gives (30000, 23): the 24 px margin shifts it back to 30001.
  assert.throws(() => save(30000, 23), e => e instanceof LayoutTooLarge || /30,000/.test(e.userMessage ?? ''))
  assert.doesNotThrow(() => save(30000, 24))
  assert.doesNotThrow(() => save(24, 30000))       // span 29,976: the widest that fits
  assert.throws(() => save(23, 30000))             // span 29,977: no translation fits
  assert.throws(() => save(-30001, 30000))
})

test('F6 scope: noncanonical legacy number spellings keep their values (semantic), not their text, through a JSON host', async () => {
  const raw = '{"dbmlLayoutV1":{"version":1,"files":{"f:old.dbml":{"t:x":{"x":3.0001e4, "y":24.00}},"f:good.dbml":{"t:x":{"x":42,"y":33}}}}}'
  let text = raw, writes = 0
  const store = createLayoutStore({ loadData: async () => JSON.parse(text), saveData: async v => { writes++; text = JSON.stringify(v) } })
  assert.equal((await store.move('good.dbml', ['x'], [['x', { x: 44, y: 34 }]])).status, 'host-confirmed')
  assert.equal(writes, 1)
  assert.deepEqual(JSON.parse(text).dbmlLayoutV1.files['f:old.dbml'], { 't:x': { x: 30001, y: 24 } }, 'same values')
  assert.ok(!text.includes('3.0001e4') && !text.includes('24.00'), 'the spelling is the serializer’s, not the original text')
})

// ---------- HOLD review of bf76d86: malformed relationship keys are damage, never deleted ----------

test('malformed relationship keys (routes and labels) are reported as damage, block writes and are kept', async () => {
  const route = { points: [[42, 33], [80, 33]], sides: { from: 'R', to: 'L' }, ends: [{ table: 'users', x: 42, y: 33 }, { table: 'b', x: 80, y: 33 }] }
  const bad = ['r:[', 'r:[not json', 'r:[1,2,3]', 'r:["users",[],"b",["x"],""]', 'r:["users",["x"],"b",["x"]]', 'r:{"a":1}'.replace('r:{', 'r:[{') ]
  for (const key of bad) for (const ns of ['routes', 'labels']) {
    const seed = { other: { keep: true }, dbmlLayoutV1: { version: 1, files: { 'f:lab/good.dbml': { [T(U)]: { x: 42, y: 33 } } } } }
    if (ns === 'routes') seed.dbmlRoutesV1 = { version: 1, files: { 'f:lab/good.dbml': { [key]: clone(route) } } }
    else seed.dbmlEdgeLabelsV1 = { 'f:lab/good.dbml': { [key]: 0.5 } }
    const host = textHost(seed), before = host.text, store = createLayoutStore(host)
    const read = await store.read('lab/good.dbml', [U], true)
    assert.ok(read.damaged, `${ns} ${key}: damage reported`)
    // The review's flow: saved routes as the stable map, no current routes → the helper proposes a deletion.
    const prep = prepareLayoutSave([[U, { x: 42, y: 33 }]], new Map(), new Map(read.routes ?? []), NAMES)
    await assert.rejects(store.move('lab/good.dbml', [U], prep.positions, [], prep.routeChanges), undefined, `${ns} ${key}: move refuses`)
    await assert.rejects(store.reset('lab/good.dbml'), undefined, `${ns} ${key}: reset refuses`)
    assert.equal(host.writes, 0); assert.equal(host.text, before, `${ns} ${key}: kept as it is`)
  }
})

test('control: well-formed relationship keys of every shape the plugin writes still read and save', async () => {
  const keys = ['r:' + JSON.stringify(['users', ['x'], 'b', ['x'], '']), 'r:' + JSON.stringify(['public.orders', ['a', 'b'], 'users', ['id', 'k'], 'fk_name']),
    'r:[ "users" , ["x"] , "b" , ["x"] , "" ]']
  for (const key of keys) {
    const host = textHost({ dbmlLayoutV1: { version: 1, files: { 'f:g.dbml': { [T(U)]: { x: 42, y: 33 } } } }, dbmlEdgeLabelsV1: { 'f:g.dbml': { [key]: 0.5 } } })
    const store = createLayoutStore(host)
    assert.ok(!(await store.read('g.dbml', [U], true)).damaged, key)
    assert.equal((await store.move('g.dbml', [U], [[U, { x: 44, y: 34 }]])).status, 'host-confirmed', key)
    assert.equal(host.data.dbmlEdgeLabelsV1['f:g.dbml'][key], 0.5, key + ' kept')
  }
})
