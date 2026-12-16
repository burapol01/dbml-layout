const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs');
const load = () => import('../src/source-nav.mjs');
test('tableBlocks finds quoted, schema, alias and settings headers; skips strings/comments', async () => {
  const { tableBlocks, blockAt, findAll } = await load();
  const src = `// Table fake {\nProject P {\n  Note: 'Table nope { }'\n}\nTable "A" {\n  id int [pk, note: '}{']\n  indexes {\n    (id) [name: "x"]\n  }\n}\n/* Table hidden { } */\ntable public.b as B [headercolor: #fff] {\n  id int\n  Note: '''multi\n } line'''\n}\nTable "s"."C" {\n  x int\n}\n`;
  const b = tableBlocks(src);
  assert.deepEqual(b.map(x => [x.name, x.line, x.endLine]), [['A', 4, 9], ['b', 11, 15], ['s.C', 16, 18]]);
  assert.equal(src.slice(b[0].start, b[0].end).trim().endsWith('}'), true);
  assert.equal(blockAt(b, src.indexOf('(id)')).name, 'A');
  assert.equal(blockAt(b, src.indexOf('Project')), null);
  assert.deepEqual(findAll('aXa xa', 'xa'), [1, 4]);
});
test('tableBlocks covers every table of a real schema fixture', async () => {
  const { tableBlocks } = await load();
  const { parseDiagram } = await import('../src/diagram-model.mjs');
  for (const f of fs.readdirSync(__dirname + '/fixtures').filter(f => f.endsWith('.dbml'))) {
    const text = fs.readFileSync(__dirname + '/fixtures/' + f, 'utf8');
    const model = parseDiagram(text);
    if (!model.ok) continue;
    const names = tableBlocks(text).map(b => b.name).sort();
    const want = model.tables.map(t => t.schema === 'public' ? t.name : t.schema + '.' + t.name).sort();
    assert.deepEqual(names, want, f);
  }
});
