// DBML colors (Table [headercolor], TableGroup [color]) reach the layout model for display only.
const { test } = require('node:test')
const assert = require('node:assert/strict')
const path = require('node:path')
const { buildSync } = require('esbuild')
const out = buildSync({ stdin: { contents: "export {parseDiagram} from './diagram-model.mjs'; export {layoutModel} from './unified.mjs';",
  resolveDir: path.join(__dirname, '..', 'src') }, bundle: true, format: 'cjs', platform: 'node', external: ['obsidian'], write: false, logLevel: 'error' })
const api = { exports: {} }
require('node:vm').runInNewContext(out.outputFiles[0].text, { module: api, exports: api.exports, require: n => n === 'obsidian' ? {} : require(n) })
const { parseDiagram, layoutModel } = api.exports
const same = (a, b, msg) => assert.equal(JSON.stringify(a), JSON.stringify(b), msg) // vm realm: compare by value

const SRC = `Table a [headercolor: #3498DB] { id int [pk] }
Table b {
  id int [pk]
  a_id int
}
Table c [headercolor: #abc] { id int }
Table d { id int }
TableGroup g [color: #E67E22] {
  b
  c
}
Ref: b.a_id > a.id`

test('colors are read but stay out of schema comparisons', () => {
  assert.equal(parseDiagram(SRC.replace('#abc', 'red')).ok, false, 'the compiler itself rejects named colors')
  const m = parseDiagram(SRC)
  assert.equal(m.ok, true)
  same(Object.keys(m), ['ok', 'tables', 'links'])
  assert.equal(JSON.stringify(m).includes('3498'), false, 'JSON (used by schema edit checks) has no color')
  assert.equal(JSON.stringify(parseDiagram(SRC.replace('#3498DB', '#000000'))), JSON.stringify(m), 'a color change is not a schema change')
  same([...m.colors.tables], [['["public","a"]', '#3498db'], ['["public","c"]', '#abc']])
  same(m.colors.groups.map(g => [g.name, g.color, g.tables]), [['g', '#e67e22', ['["public","b"]', '["public","c"]']]])
})

test('layout model: TableGroup with [color] sets membership and color; headercolor per table', () => {
  const model = layoutModel(SRC, parseDiagram(SRC))
  const t = n => model.tableByName.get(n)
  same(['a', 'b', 'c', 'd'].map(n => [n, t(n).group, t(n).headerColor]),
    [['a', '(ungrouped)', '#3498db'], ['b', 'g', null], ['c', 'g', '#abc'], ['d', '(ungrouped)', null]])
  assert.equal(model.groups.find(g => g.name === 'g').color, '#e67e22')
  assert.equal(model.groups.find(g => g.name === '(ungrouped)').color, undefined)
})

test('plain TableGroup without color keeps the palette (no color property)', () => {
  const src = 'Table x { id int }\nTableGroup plain {\n  x\n}'
  const model = layoutModel(src, parseDiagram(src))
  assert.equal(model.tableByName.get('x').group, 'plain')
  assert.equal(model.groups.find(g => g.name === 'plain').color, undefined)
})
