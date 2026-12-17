'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const mod = import('../src/transfer-files.mjs');

test('new-file targets do not accept paths, reserved filenames, or conflicting extensions', async () => {
  const { transferPath } = await mod;
  assert.equal(transferPath('/', 'Example', 'png'), 'Example.png');
  assert.equal(transferPath('Out', 'Flow', 'animated.svg'), 'Out/Flow.animated.svg');
  assert.equal(transferPath('Out', 'Flow.Animated.SVG', 'animated.svg'), 'Out/Flow.animated.svg');
  assert.equal(transferPath('Diagrams', 'ชื่อ.DBML', 'dbml'), 'Diagrams/ชื่อ.dbml');
  for (const name of ['../outside', 'report.pdf', 'CON', 'NUL', 'a\\b', '.hidden', 'name '])
    assert.throws(() => transferPath('/', name, 'svg'));
  assert.throws(() => transferPath('A/../B', 'name', 'sql'));
  assert.throws(() => transferPath('/', 'name', 'pdf'));
});

test('collision guard treats case and Unicode-equivalent names as the same', async () => {
  const { assertNewFile } = await mod;
  const folder = { children: [{ path: 'in/Café.dbml' }] };
  const vault = { getAbstractFileByPath(path) { return path === 'in/existing.dbml' ? {} : null; } };
  assert.throws(() => assertNewFile(vault, folder, 'in/CAFE\u0301.dbml'), /already exists/);
  assert.throws(() => assertNewFile(vault, folder, 'in/existing.dbml'), /already exists/);
  assert.doesNotThrow(() => assertNewFile(vault, folder, 'in/new.dbml'));
});

test('bounded UTF-8/UTF-16 BOM import and binary rejection', async () => {
  const { transferText } = await mod;
  const wrap = bytes => ({size:bytes.length,arrayBuffer:async()=>Uint8Array.from(bytes).buffer});
  const source = 'Table test { id int [pk] } // ไทย';
  assert.equal(await transferText(wrap(Buffer.from(source))), source);
  assert.equal(await transferText(wrap(Buffer.concat([Buffer.from([255,254]),Buffer.from(source,'utf16le')]))), source);
  await assert.rejects(transferText(wrap([255,253,11,0])), /encoding/);
  await assert.rejects(transferText(wrap([0,65,10])), /text/);
  await assert.rejects(transferText({size:1024*1024+1,arrayBuffer(){throw Error('must not read');}}), /1 MiB/);
});

test('import validates schema before it can be saved', async () => {
  const { validateTransferDbml } = await mod;
  assert.deepEqual(validateTransferDbml('Table test { id int [pk] }'), {tables:1,links:0});
  assert.throws(() => validateTransferDbml('bad statement'), /parsed/);
  assert.throws(() => validateTransferDbml('// empty'), /between 1 and 500/);
});
