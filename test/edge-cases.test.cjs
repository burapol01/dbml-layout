// Regression tests for the pre-submission edge cases: position limits on read and save,
// hand-shaped lines past the limit in mixed saves, and specific draft diagnostics.
const { test } = require('node:test')
const assert = require('node:assert/strict')
const path = require('node:path')
const { buildSync } = require('esbuild')
const { createLayoutStore, COORDINATE_LIMIT } = require('../src/layout-store.cjs')

const out = buildSync({ stdin: { contents: "export * from './layout-save.mjs'; export {parseDiagram} from './diagram-model.mjs'; export {layoutModel,previewRoutes} from './unified.mjs';",
  resolveDir: path.join(__dirname, '..', 'src') }, bundle: true, format: 'cjs', platform: 'node', external: ['obsidian'], write: false, logLevel: 'error' })
const api = { exports: {} }
require('node:vm').runInNewContext(out.outputFiles[0].text, { module: api, exports: api.exports, require: n => n === 'obsidian' ? {} : require(n) })
const { prepareLayoutSave: prepareInVm, savedMessage, LAYOUT_LIMIT, LayoutTooLarge, parseDiagram, layoutModel, previewRoutes } = api.exports
// The bundle runs in its own vm realm; copy results into this realm (as one realm does in Obsidian).
const prepareLayoutSave = (...args) => { const r = prepareInVm(...args); return { ...r, positions: clone(r.positions), routeChanges: clone(r.routeChanges), nextStable: new Map(clone([...r.nextStable])) } }

const clone = v => v === undefined ? v : JSON.parse(JSON.stringify(v))
function host(seed) {
  let data = clone(seed), writes = 0
  return { loadData: async () => clone(data), saveData: async v => { writes++; data = clone(v) },
    get data() { return data }, get writes() { return writes } }
}
const U = '["public","users"]', O = '["public","orders"]'
const NAMES = new Map([[U, 'users'], [O, 'orders']])
const key = (from, to) => JSON.stringify([from, ['user_id'], to, ['id'], ''])
const route = (x0, x1, ends) => ({ points: [[x0, 100], [x1, 100], [x1, 200]], sides: { from: 'R', to: 'L' }, ends })

test('limits agree: store, save preparation and canvas use 30,000', () => {
  assert.equal(COORDINATE_LIMIT, 30000)
  assert.equal(LAYOUT_LIMIT, 30000)
})

test('store: a table position past the limit is refused on save; nothing is written', async () => {
  const h = host({ keep: 1 }), s = createLayoutStore(h)
  for (const p of [{ x: 30001, y: 0 }, { x: 0, y: -30001 }, { x: 1e300, y: 1 }])
    await assert.rejects(s.move('a.dbml', [U], [[U, p]]), JSON.stringify(p))
  assert.equal(h.writes, 0)
  await s.move('a.dbml', [U], [[U, { x: 30000, y: -30000 }]])
  assert.deepEqual((await s.read('a.dbml', [U])).positions.get(U), { x: 30000, y: -30000 })
})

test('store: saved data past the limit (finite, accepted by 1.2.0) is read-only for that file and kept; other files still save', async () => {
  const seed = { dbmlLayoutV1: { version: 1, files: {
    'f:bad.dbml': { ['t:' + U]: { x: 1e300, y: 1 } },
    'f:good.dbml': { ['t:' + U]: { x: 40, y: 50 } } } } }
  const h = host(seed), s = createLayoutStore(h)
  const bad = await s.read('bad.dbml', [U])
  assert.equal(bad.damaged, 'this')
  assert.equal(bad.legacy, true)
  assert.equal(bad.positions.size, 0)
  await assert.rejects(s.move('bad.dbml', [U], [[U, { x: 1, y: 1 }]]), /not overwritten/)
  assert.equal(h.writes, 0)
  const good = await s.read('good.dbml', [U])
  assert.equal(good.damaged, false)
  assert.deepEqual(good.positions.get(U), { x: 40, y: 50 })
  await s.move('good.dbml', [U], [[U, { x: 1, y: 1 }]])
  assert.equal(h.writes, 1)
  assert.equal(JSON.stringify(h.data.dbmlLayoutV1.files['f:bad.dbml']), JSON.stringify(seed.dbmlLayoutV1.files['f:bad.dbml']))
})

test('prepare: positions are shifted onto the canvas; too large throws a clear message', () => {
  const r = prepareLayoutSave([[U, { x: -100, y: 10 }], [O, { x: 300, y: 400 }]], new Map())
  assert.deepEqual(r.positions, [[U, { x: 24, y: 24 }], [O, { x: 424, y: 414 }]])
  assert.throws(() => prepareLayoutSave([[U, { x: 0, y: 0 }], [O, { x: 30001, y: 0 }]], new Map()),
    e => e instanceof LayoutTooLarge && /30,000 px/.test(e.userMessage))
})

test('prepare: mixed save keeps valid lines, skips lines past the limit and never erases their saved shape', () => {
  const ends = [{ table: 'orders', x: 100, y: 100 }, { table: 'users', x: 600, y: 200 }]
  const kA = key('orders', 'users'), kB = key('orders', 'admins'), kC = key('orders', 'teams'), kD = key('orders', 'gone')
  const savedB = route(100, 500, ends), savedD = route(100, 300, ends)
  const stable = new Map([[kB, savedB], [kD, savedD]])
  const updates = new Map([
    [kA, route(100, 900, ends)],     // new, valid → saved
    [kB, route(100, 35000, ends)],   // reshaped past the limit, had a saved shape → skipped, saved shape kept
    [kC, route(100, 40000, ends)],   // new, past the limit → skipped, nothing written
    // kD absent: the user reset it → removed (null), as before
  ])
  const r = prepareLayoutSave([[U, { x: 600, y: 200 }], [O, { x: 100, y: 100 }]], updates, stable, NAMES)
  assert.equal(r.skippedRoutes, 2)
  assert.equal(r.keptRoutes, 1)
  assert.equal(r.hiddenRoutes, 0, 'tables did not move: the kept shape still fits')
  assert.deepEqual(Object.fromEntries(r.routeChanges), { [kA]: route(100, 900, ends), [kD]: null })
  assert.equal(r.routeChanges.some(([k]) => k === kB || k === kC), false, 'skipped lines produce no change')
  assert.deepEqual(r.nextStable.get(kB), savedB, 'earlier shape stays the reference after save')
  assert.equal(r.nextStable.has(kC), false)
  assert.equal(r.nextStable.has(kD), false)
})

test('prepare + store: a skipped line leaves its saved route in data.json byte-for-byte; the rest is saved', async () => {
  const ends = [{ table: 'orders', x: 100, y: 100 }, { table: 'users', x: 600, y: 200 }]
  const kA = key('orders', 'users'), kB = key('orders', 'admins')
  const h = host({}), s = createLayoutStore(h)
  const ids = [U, O]
  await s.move('a.dbml', ids, [[U, { x: 600, y: 200 }], [O, { x: 100, y: 100 }]], [], [[kB, route(100, 500, ends)]])
  const before = JSON.stringify(h.data.dbmlRoutesV1.files['f:a.dbml']['r:' + kB])
  const stable = (await s.read('a.dbml', ids, true)).routes
  const r = prepareLayoutSave([[U, { x: 600, y: 200 }], [O, { x: 100, y: 100 }]],
    new Map([[kA, route(100, 900, ends)], [kB, route(100, 35000, ends)]]), stable, NAMES)
  await s.move('a.dbml', ids, r.positions, [], r.routeChanges)
  const files = h.data.dbmlRoutesV1.files['f:a.dbml']
  assert.equal(JSON.stringify(files['r:' + kB]), before, 'earlier route unchanged')
  assert.deepEqual(files['r:' + kA].points, [[100, 100], [900, 100], [900, 200]], 'valid line saved')
  assert.match(savedMessage(r), /1 hand-shaped line reaches past the 30,000 px saveable area and was not saved\. Its earlier saved shape was kept\./)
})

test('savedMessage wording', () => {
  assert.equal(savedMessage({}), 'Table, label and line positions saved.')
  assert.equal(savedMessage({ skippedRoutes: 1, keptRoutes: 0 }),
    'Table and label positions saved. 1 hand-shaped line reaches past the 30,000 px saveable area and was not saved.')
  assert.equal(savedMessage({ skippedRoutes: 3, keptRoutes: 3 }),
    'Table and label positions saved. 3 hand-shaped lines reach past the 30,000 px saveable area and were not saved. Their earlier saved shapes were kept.')
  assert.match(savedMessage({ skippedRoutes: 3, keptRoutes: 1 }), /Earlier saved shapes were kept for 1 of them\.$/)
  assert.equal(savedMessage({ skippedRoutes: 1, keptRoutes: 1, hiddenRoutes: 1 }),
    'Table and label positions saved. 1 hand-shaped line reaches past the 30,000 px saveable area and was not saved. Its earlier saved shape was kept for now, but it isn’t shown because the tables it joins have moved since it was saved. After you reopen the diagram it shows the automatic line, and the first Save Positions then removes that hidden shape.')
  assert.match(savedMessage({ skippedRoutes: 3, keptRoutes: 2, hiddenRoutes: 1 }), /; 1 of them aren’t shown .* After you reopen the diagram it shows the automatic line, and the first Save Positions then removes that hidden shape\.$/)
  assert.match(savedMessage({ skippedRoutes: 3, keptRoutes: 2, hiddenRoutes: 2 }), /removes those hidden shapes\.$/)
  assert.doesNotMatch(savedMessage({ skippedRoutes: 1, keptRoutes: 1, hiddenRoutes: 1 }), /next Save Positions/)
})

// --- Save, reopen, save again, through the real store and the preview drawing rule ---
const SRC = 'Table users { id int [pk] }\nTable orders { id int [pk]\n user_id int }\nRef: orders.user_id > users.id\n'
const ROUTE_KEY = key('orders', 'users')
const IDS = [U, O]
// What a reopened diagram draws for the saved route (the same rule the .dbml view uses).
async function reopen(s) {
  const read = await s.read('a.dbml', IDS, true)
  const diagram = layoutModel(SRC, parseDiagram(SRC), read.positions)
  const drawn = previewRoutes(diagram, read.routes).ways.has('edge:0')
  return { read, drawn, at: Object.fromEntries([...read.positions].map(([id, p]) => [NAMES.get(id), p])) }
}
const endsAt = at => [{ table: 'orders', ...at.orders }, { table: 'users', ...at.users }]
async function seeded() {
  const h = host({}), s = createLayoutStore(h)
  const ends = [{ table: 'orders', x: 100, y: 100 }, { table: 'users', x: 600, y: 200 }]
  await s.move('a.dbml', IDS, [[U, { x: 600, y: 200 }], [O, { x: 100, y: 100 }]], [], [[ROUTE_KEY, route(100, 500, ends)]])
  return { h, s, saved: () => JSON.stringify(h.data.dbmlRoutesV1.files['f:a.dbml']?.['r:' + ROUTE_KEY]) }
}

test('e2e: kept shape whose tables did not move is still drawn and survives a later save', async () => {
  const { h, s, saved } = await seeded(), before = saved()
  let o = await reopen(s)
  assert.equal(o.drawn, true)
  // Save 1: the user drags the line past the limit; tables stay.
  const r1 = prepareLayoutSave([[U, o.at.users], [O, o.at.orders]], new Map([[ROUTE_KEY, route(100, 35000, endsAt(o.at))]]), o.read.routes, NAMES)
  await s.move('a.dbml', IDS, r1.positions, [], r1.routeChanges)
  assert.equal(savedMessage(r1), 'Table and label positions saved. 1 hand-shaped line reaches past the 30,000 px saveable area and was not saved. Its earlier saved shape was kept.')
  assert.equal(saved(), before)
  // Reopen: drawn, so the canvas hands it back on the next save; it stays byte-for-byte.
  o = await reopen(s)
  assert.equal(o.drawn, true)
  const shown = o.read.routes.get(ROUTE_KEY)
  const r2 = prepareLayoutSave([[U, o.at.users], [O, o.at.orders]], new Map([[ROUTE_KEY, clone(shown)]]), o.read.routes, NAMES)
  assert.deepEqual(r2.routeChanges, [])
  await s.move('a.dbml', IDS, r2.positions, [], r2.routeChanges)
  assert.equal(saved(), before)
  assert.equal(h.data.dbmlRoutesV1.files['f:a.dbml'] !== undefined, true)
})

test('e2e: normalization shift hides a kept shape (never drawn misaligned); the message says the next save removes it, and it does', async () => {
  const { s, saved } = await seeded(), before = saved()
  let o = await reopen(s)
  // Save 1: orders dragged left of the canvas (x=-200) -> everything shifts right by 224,
  // and the line is reshaped past the limit.
  const r1 = prepareLayoutSave([[U, o.at.users], [O, { x: -200, y: 100 }]],
    new Map([[ROUTE_KEY, route(-200, 34900, [{ table: 'orders', x: -200, y: 100 }, { table: 'users', ...o.at.users }])]]), o.read.routes, NAMES)
  assert.deepEqual(r1.positions, [[U, { x: 824, y: 200 }], [O, { x: 24, y: 100 }]])
  assert.equal(r1.skippedRoutes, 1); assert.equal(r1.keptRoutes, 1); assert.equal(r1.hiddenRoutes, 1)
  assert.match(savedMessage(r1), /isn’t shown because the tables it joins have moved.*After you reopen the diagram it shows the automatic line, and the first Save Positions then removes that hidden shape\.$/)
  await s.move('a.dbml', IDS, r1.positions, [], r1.routeChanges)
  assert.equal(saved(), before, 'first save keeps the old route byte-for-byte')
  // Its absolute points belong to the old table positions: it must not be drawn.
  o = await reopen(s)
  assert.equal(o.drawn, false, 'kept shape is not drawn against shifted tables')
  // Save 2 after reopen: the line was automatic on screen, so (1.2.0 stale rule) it is removed.
  const r2 = prepareLayoutSave([[U, o.at.users], [O, o.at.orders]], new Map(), o.read.routes, NAMES)
  assert.deepEqual(r2.routeChanges, [[ROUTE_KEY, null]])
  await s.move('a.dbml', IDS, r2.positions, [], r2.routeChanges)
  assert.equal(saved(), undefined)
})

test('e2e: intentional reset of a drawn line still removes its saved route', async () => {
  const { s, saved } = await seeded()
  const o = await reopen(s)
  assert.equal(o.drawn, true)
  const r = prepareLayoutSave([[U, o.at.users], [O, o.at.orders]], new Map(), o.read.routes, NAMES)
  assert.deepEqual(r.routeChanges, [[ROUTE_KEY, null]])
  assert.equal(r.skippedRoutes, 0)
  assert.equal(savedMessage(r), 'Table, label and line positions saved.')
  await s.move('a.dbml', IDS, r.positions, [], r.routeChanges)
  assert.equal(saved(), undefined)
})

test('diagnostic: a Ref to a missing column names the column, table and line when asked', () => {
  const src = 'Table qa_parent { id int [pk] }\nTable qa_child { id int [pk]\n parent_id int }\nRef: qa_child.no_such_column > qa_parent.id\n'
  const located = parseDiagram(src, { locateIssue: true })
  assert.equal(located.ok, false)
  assert.equal(located.line, 4)
  assert.equal(located.message, "Column 'no_such_column' does not exist in Table 'public.qa_child'")
  const plain = parseDiagram(src)
  assert.equal(plain.message, undefined, 'no diagnostic text unless the caller asks to locate the issue')
  assert.equal(plain.line, undefined)
})

test('diagnostic: message is one short plain line', () => {
  const long = 'Table t { id int [pk] }\nRef: t.' + 'x'.repeat(400) + ' > t.id\n'
  const m = parseDiagram(long, { locateIssue: true })
  assert.equal(m.ok, false)
  assert.ok(m.message.length <= 200)
  assert.doesNotMatch(m.message, /[\x00-\x1f\x7f]/)
})
