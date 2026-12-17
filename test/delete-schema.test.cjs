const test = require('node:test');
const assert = require('node:assert/strict');

const id = name => JSON.stringify(['public',name]);
const source = '// parent\nTable parent {\n  id int [pk]\n  extra int\n}\n\n// child\nTable child {\n  parent_id int [ref: > parent.id]\n  second_id int\n}\nRef: child.second_id > parent.id // keep this annotation\n';
const model = import('../src/diagram-model.mjs');
const edit = import('../src/edits.mjs');

test('delete a table and its inline and explicit relationships, keeping peer fields and comments', async () => {
  const {deleteSchema} = await edit, {parseDiagram} = await model;
  const {next,relationshipCount,label} = deleteSchema(source,{tableId:id('parent')});
  assert.equal(relationshipCount,2);
  assert.equal(label,'Delete table parent');
  assert.match(next,/\/\/ parent[\s\S]*\/\/ child[\s\S]*\/\/ keep this annotation/);
  const after = parseDiagram(next);
  assert.ok(after.ok);
  assert.deepEqual(after.tables.map(t=>[t.name,t.fields.map(f=>f.name)]),[['child',['parent_id','second_id']]]);
  assert.deepEqual(after.links,[]);
});

test('delete a column and preserve unrelated objects', async () => {
  const {deleteSchema} = await edit;
  const result = deleteSchema(source,{tableId:id('parent'),column:'extra'});
  assert.equal(result.next,source.replace('  extra int\n',''));
  assert.equal(result.relationshipCount,0);
});

test('reject deleting a column used in an index; stale selection does not edit source', async () => {
  const {deleteSchema} = await edit;
  const s='Table t {\n id int\n other int\n indexes {\n (id, other) [unique]\n }\n}\n';
  assert.throws(()=>deleteSchema(s,{tableId:id('t'),column:'id'}),/indexes/);
  assert.throws(()=>deleteSchema(s,{tableId:id('t'),column:'missing'}),/Select a column/);
});

test('do not orphan a TableGroup; allow deleting the only standalone table', async () => {
  const {deleteSchema} = await edit;
  const s = 'Table t {\n x int\n}\n';
  assert.equal(deleteSchema(s,{tableId:id('t')}).next,'');
  assert.throws(()=>deleteSchema(s+'TableGroup g {\n t\n}\n',{tableId:id('t')}),/affect other DBML/);
});

test('retain CRLF and comments beside remaining fields', async () => {
  const {deleteSchema} = await edit;
  const s = 'Table t {\r\n x int // explanation\r\n y int\r\n}\r\n';
  const n = deleteSchema(s,{tableId:id('t'),column:'x'}).next;
  assert.match(n,/\/\/ explanation\r\n y int\r\n/);
  assert.ok(!/(^|[^\r])\n/.test(n));
});
