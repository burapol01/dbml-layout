'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const transfer = import('../src/transfer-sql.mjs');

const schema = `-- One note is not a SQL statement.
/* A nested /* comment */ is safe to ignore. */
CREATE TABLE [sales].[Order] (
  [org_id] int NOT NULL,
  [order_id] bigint IDENTITY(1,1) NOT NULL,
  [name] nvarchar(max) NULL,
  [ordered_at] datetime2(7) NOT NULL,
  [amount] decimal(12, 2) NOT NULL,
  CONSTRAINT [PK O'rder] PRIMARY KEY ([org_id] ASC, [order_id])
);
GO
CREATE TABLE [records].[Order] (
  [org_id] int NULL,
  [purchase_id] bigint NULL,
  [lookup] varchar(13) NOT NULL CONSTRAINT [UQ lookup] UNIQUE,
  [row]]key] uniqueidentifier PRIMARY KEY
);
ALTER TABLE [records].[Order] WITH CHECK ADD CONSTRAINT [FK Order - 1]
  FOREIGN KEY ([org_id], [purchase_id]) REFERENCES [sales].[Order] ([org_id], [order_id])
  ON DELETE SET NULL ON UPDATE NO ACTION;
`;

test('T-SQL → DBML → T-SQL preserves qualified same-named tables, ordered composite keys, types and actions', async () => {
  const {importMssql,exportMssql} = await transfer;
  const a = importMssql('\uFEFF'+schema.replaceAll('\n','\r\n'));
  assert.match(a.text, /Table "sales"\."Order"/);
  assert.match(a.text, /Table "records"\."Order"/);
  assert.match(a.text, /"org_id", "order_id"/);
  assert.match(a.text, /"lookup" varchar\(13\) \[not null\]/);
  assert.match(a.text, /"row\]key" uniqueidentifier \[not null\]/);
  assert.equal(a.warnings.length, 1);
  const b = exportMssql(a.text);
  assert.match(b.text, /\[amount\] decimal\(12,2\) NOT NULL/);
  assert.match(b.text, /\[name\] nvarchar\(max\) NULL/);
  assert.match(b.text, /\[order_id\] bigint IDENTITY\(1,1\) NOT NULL/);
  assert.match(b.text, /CONSTRAINT \[PK O'rder\] PRIMARY KEY \(\[org_id\], \[order_id\]\)/);
  assert.match(b.text, /\[row\]\]key\] uniqueidentifier NOT NULL/);
  assert.match(b.text, /ALTER TABLE \[records\]\.\[Order\] ADD CONSTRAINT \[FK Order - 1\] FOREIGN KEY \(\[org_id\], \[purchase_id\]\) REFERENCES \[sales\]\.\[Order\] \(\[org_id\], \[order_id\]\) ON DELETE SET NULL ON UPDATE NO ACTION;/);
  assert.equal(importMssql(b.text).text, a.text);
});

test('DBML linted cardinalities keep the many-side source, nullable fields, and one-to-one constraints', async () => {
  const {exportMssql} = await transfer;
  const {text,warnings} = exportMssql(`
Table parent {
  id int [pk]
}
Table child {
  id int [pk]
  parent_id int [ref: > parent.id]
  previous_id int [unique]
}
Ref previous: parent.id - child.previous_id
`);
  assert.match(text,/\[parent_id\] int NULL/);
  assert.match(text,/\[previous_id\] int NULL/);
  assert.match(text,/\[dbo\]\.\[child\].*FOREIGN KEY \(\[parent_id\]\) REFERENCES \[dbo\]\.\[parent\] \(\[id\]\)/);
  assert.match(text,/CONSTRAINT \[previous\] FOREIGN KEY \(\[previous_id\]\) REFERENCES \[dbo\]\.\[parent\] \(\[id\]\)/);
  assert.ok(warnings.some(s=>s.includes('dbo')));
});

test('forward and cyclic foreign references become CREATE then ALTER without losing either link', async () => {
  const {importMssql,exportMssql} = await transfer;
  const source = 'CREATE TABLE A (id int PRIMARY KEY, b int NULL REFERENCES B(id));'
    + 'CREATE TABLE B (id int PRIMARY KEY, a int NULL REFERENCES A(id));';
  const {text} = exportMssql(importMssql(source).text);
  assert.ok(text.indexOf('CREATE TABLE [dbo].[B]') < text.indexOf('ALTER TABLE'));
  assert.equal((text.match(/FOREIGN KEY/g)||[]).length,2);
});

test('reject unsupported or ambiguous SQL before generating a candidate', async t => {
  const {importMssql} = await transfer;
  const safe = 'CREATE TABLE x (id int PRIMARY KEY, name nvarchar(20) NULL);';
  const patterns = [
    ['row inserts', safe + "INSERT INTO x VALUES (1, 'LiteralMustNotLeak');", /Only CREATE TABLE/],
    ['SQL outside allowlist', safe + 'DROP TABLE x;', /Only CREATE TABLE/],
    ['filtered unique index', safe + 'CREATE UNIQUE INDEX uq ON x(name) WHERE name IS NOT NULL;', /Only CREATE TABLE/],
    ['missing explicit nullability', 'CREATE TABLE x (name int);', /Specify NULL or NOT NULL/],
    ['unsafe non-default identity', 'CREATE TABLE x (id int IDENTITY(10,1));', /IDENTITY\(1,1\)/],
    ['column text default', "CREATE TABLE x (name nvarchar(20) DEFAULT 'LiteralMustNotLeak' NULL);", /Defaults/],
    ['standalone named check', 'CREATE TABLE x (id int NOT NULL, CONSTRAINT chk CHECK (id));', /Only PRIMARY KEY/],
    ['foreign key target not present', 'CREATE TABLE x (id int NULL REFERENCES y(id));', /table defined in the same input/],
    ['foreign key not pointing to unique', 'CREATE TABLE x (id int NOT NULL); CREATE TABLE y (x int NULL REFERENCES x(id));', /ordered PRIMARY KEY or UNIQUE/],
    ['foreign key wrong composite order', 'CREATE TABLE x (a int NOT NULL, b int NOT NULL, PRIMARY KEY (a,b)); CREATE TABLE y (x int NULL,y int NULL, FOREIGN KEY (x,y) REFERENCES x(b,a));', /ordered PRIMARY KEY or UNIQUE/],
    ['untrusted ALTER', safe + 'ALTER TABLE x WITH NOCHECK ADD FOREIGN KEY (id) REFERENCES x(id);', /Untrusted or disabled/],
    ['GO repeat count', safe + '\nGO 2', /GO must be on its own line/],
    ['cross-database name', 'CREATE TABLE x.y.z (id int PRIMARY KEY);', /Cross-database/],
    ['sort direction', 'CREATE TABLE x (id int NOT NULL, PRIMARY KEY (id DESC));', /sort direction/],
    ['missing type length', 'CREATE TABLE x (name varchar NULL);', /Spell out lengths/],
  ];
  for (const [label,source,why] of patterns) await t.test(label,()=>{
    assert.throws(()=>importMssql(source), error => why.test(error.message) && !error.message.includes('LiteralMustNotLeak'));
  });
});

test('reject DBML semantics outside release scope such as defaults, indexes and many-to-many', async t => {
  const {exportMssql} = await transfer;
  const cases = [
    ['default', "Table T { a int [default: 7] }", /defaults/],
    ['many-to-many', 'Table x { i int [pk] }\nTable y { i int [pk] }\nRef: x.i <> y.i', /Many-to-many/],
    ['non-unique index', 'Table T {\n a int\n indexes {\n a\n }\n}', /other indexes/],
    ['records are not exported as data', 'Table x { i int }\nRecords x(i) {\n1\n}', /contain rows/],
    ['unsupported action', 'Table x { i int [pk] }\nTable y { i int [pk] }\nRef r: y.i > x.i [delete: restrict]', /Only CASCADE/],
    ['one-to-one without explicit unique key', 'Table x { i int [pk] }\nTable y { i int }\nRef r: x.i - y.i', /requires a UNIQUE or PRIMARY KEY/],
    ['postgres-only type', 'Table T { a jsonb }', /column type/],
    ['external identifier', 'Table x { i int }\nRef: x.i > y.i', /Invalid DBML schema/],
  ];
  for (const [label,source,why] of cases) await t.test(label,()=>assert.throws(()=>exportMssql(source),why));
});

test('reject oversized, empty and non-strings without damage', async () => {
  const {importMssql,exportMssql} = await transfer;
  for(const fn of [importMssql,exportMssql]) for(const bad of [' ',null,'x'.repeat(250001)]) {
    assert.throws(()=>fn(bad),/250,000/);
  }
});
