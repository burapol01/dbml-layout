// Offline, deliberately conservative SQL Server schema exchange. No executor, I/O or adapter.
import { Compiler, DEFAULT_ENTRY, MemoryProjectLayout } from '@dbml/parse';

const MAX_SOURCE = 250_000;
const INT = /^(?:0|[1-9][0-9]*)$/;
const BARE_TYPES = new Set(('bigint int smallint tinyint bit money smallmoney real date datetime smalldatetime uniqueidentifier text ntext image rowversion timestamp sql_variant xml hierarchyid geography geometry').split(' '));
const SIZED = new Set(['char', 'nchar', 'varchar', 'nvarchar', 'binary', 'varbinary']);
const IDENTITY_TYPES = new Set(['bigint', 'int', 'smallint', 'tinyint']);
const ACTIONS = new Set(['no action', 'cascade', 'set null']);

function fail(reason, line) {
  throw new Error(line == null ? reason : reason + ' (line ' + line + ').');
}

function checkedSource(source) {
  if (typeof source !== 'string' || !source.trim() || source.length > MAX_SOURCE) {
    fail('Provide a non-empty schema of at most 250,000 characters.');
  }
  return source.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
}

function checkId(s) {
  if (typeof s !== 'string' || !s || s.length > 128 || /[\x00-\x1f\x7f]/.test(s) || s.startsWith('#')) {
    fail('Unsupported SQL Server identifier. Empty, temporary, over-length and control-character names are not supported.');
  }
  return s;
}

function typeOf(raw, line) {
  const m = /^([a-z_][a-z_0-9]*)(?:\s*\(([^()]*)\))?$/i.exec(raw.trim());
  if (!m) fail('Unsupported SQL Server column type or type arguments.', line);
  const kind = m[1].toLowerCase();
  const args = m[2] === undefined ? null : m[2].toLowerCase().split(',').map(v => v.trim());
  const count = (s, lo, hi) => INT.test(s ?? '') && Number(s) >= lo && Number(s) <= hi;
  let valid = false;
  if (BARE_TYPES.has(kind)) valid = args === null;
  else if (SIZED.has(kind)) {
    valid = args?.length === 1 && (count(args[0], 1, kind.startsWith('n') ? 4000 : 8000)
      || (['varchar', 'nvarchar', 'varbinary'].includes(kind) && args[0] === 'max'));
  } else if (kind === 'decimal' || kind === 'numeric') {
    valid = args === null || (args.length === 1 || args.length === 2) && count(args[0], 1, 38)
      && (args.length === 1 || count(args[1], 0, Number(args[0])));
  } else if (['time', 'datetime2', 'datetimeoffset', 'float'].includes(kind)) {
    valid = args === null || args.length === 1 && count(args[0], kind === 'float' ? 1 : 0, kind === 'float' ? 53 : 7);
  }
  if (!valid) fail('Unsupported SQL Server column type or type arguments. Spell out lengths for character and binary types.', line);
  return kind + (args === null ? '' : '(' + args.join(',') + ')');
}

function lex(source) {
  const ts = [];
  let i = 0, line = 1;
  while (i < source.length) {
    const c = source[i], n = source[i + 1];
    if (/\s/.test(c)) { if (c === '\n') line++; i++; continue; }
    if (c === '-' && n === '-') { while (i < source.length && source[i] !== '\n') i++; continue; }
    if (c === '/' && n === '*') {
      i += 2;
      let depth = 1;
      while (i < source.length && depth) {
        if (source.startsWith('/*', i)) { i += 2; depth++; }
        else if (source.startsWith('*/', i)) { i += 2; depth--; }
        else { if (source[i] === '\n') line++; i++; }
      }
      if (depth) fail('Unclosed SQL block comment.', line);
      continue;
    }
    if (c === '[' || c === '"' || c === "'") {
      const close = c === '[' ? ']' : c;
      const start = line;
      let val = '', done = false; i++;
      while (i < source.length) {
        const ch = source[i++];
        if (ch === close) {
          if (source[i] === close) { val += close; i++; continue; }
          done = true; break;
        }
        if (ch === '\n') line++;
        val += ch;
      }
      if (!done) fail('Unclosed quoted SQL token.', start);
      ts.push({kind: c === "'" ? 'literal' : 'id', val, line: start});
      continue;
    }
    if ('(),.;'.includes(c)) { ts.push({kind:'punct',val:c,line}); i++; continue; }
    if (/[0-9]/.test(c)) {
      let start = i++;
      while (i < source.length && /[0-9]/.test(source[i])) i++;
      ts.push({kind:'number',val:source.slice(start,i),line}); continue;
    }
    if (/[\p{L}_@#$]/u.test(c)) {
      let start = i++;
      while (i < source.length && /[\p{L}\p{N}\p{M}_@#$]/u.test(source[i])) i++;
      ts.push({kind:'word',val:source.slice(start,i),line}); continue;
    }
    fail('Unsupported SQL syntax. Only table definitions and key constraints can be converted.', line);
  }
  return ts;
}

const tableKey = (schema, name) => JSON.stringify([schema,name]);
const dbmlId = v => JSON.stringify(checkId(v));
const dbmlString = v => "'" + String(v).replaceAll('\\','\\\\').replaceAll("'","\\'") + "'";
const sqlId = v => '[' + checkId(v).replaceAll(']',']]') + ']';
const formatTable = (t, quote) => quote(t.schema) + '.' + quote(t.name);

function readMssql(source) {
  const ts = lex(source);
  let i = 0;
  const tables = new Map(), fks = [], warnings = new Set();
  const tok = () => ts[i];
  const line = () => tok()?.line ?? ts.at(-1)?.line ?? 1;
  const is = v => !!tok() && (tok().kind === 'word' || tok().kind === 'punct') && tok().val.toUpperCase() === v;
  const take = v => is(v) && (++i > 0);
  const expect = (v, why = 'Malformed or unsupported table definition.') => { if (!take(v)) fail(why, line()); };
  function ident() {
    const t = tok();
    if (!t || !['id','word'].includes(t.kind)) fail('Expected a SQL Server identifier.', line());
    i++; return checkId(t.val);
  }
  function name() {
    const first = ident();
    if (take('.')) {
      const second = ident();
      if (is('.')) fail('Cross-database and three-part SQL Server names are not supported.',line());
      return {schema:first,name:second};
    }
    warnings.add('Unqualified table names are treated as dbo.');
    return {schema:'dbo',name:first};
  }
  function ids(orderAllowed = false) {
    expect('(');
    const out = [];
    do {
      out.push(ident());
      if (orderAllowed) take('ASC');
      if (is('ASC') || is('DESC')) fail('This key sort direction cannot be preserved in DBML.', line());
    } while (take(','));
    expect(')');
    return out;
  }
  function action() {
    if (take('NO')) { expect('ACTION'); return 'no action'; }
    if (take('CASCADE')) return 'cascade';
    if (take('SET')) { expect('NULL', 'Only SET NULL is supported in this referential action.'); return 'set null'; }
    fail('Unsupported referential action.', line());
  }
  function fk(t, fields, constraint) {
    const target = name();
    const foreign = {source:t, fields, target, targetFields:ids(), name:constraint};
    while (take('ON')) {
      const k = take('DELETE') ? 'onDelete' : take('UPDATE') ? 'onUpdate' : null;
      if (!k || foreign[k] !== undefined) fail('Unsupported or repeated referential action.',line());
      foreign[k] = action();
    }
    fks.push(foreign);
  }
  function constraint(t) {
    const label = take('CONSTRAINT') ? ident() : undefined;
    if (take('PRIMARY')) {
      expect('KEY');
      t.keys.push({kind:'primary',fields:ids(true),name:label});
    } else if (take('UNIQUE')) {
      t.keys.push({kind:'unique',fields:ids(true),name:label});
    } else if (take('FOREIGN')) {
      expect('KEY'); const fields = ids(); expect('REFERENCES'); fk(t,fields,label);
    } else fail('Only PRIMARY KEY, UNIQUE and FOREIGN KEY constraints are supported.',line());
  }
  function column(t) {
    const label = ident(), at = line(), raw = ident();
    let type = raw;
    if (take('(')) {
      const args = [];
      do {
        const a = tok();
        if (!a || !['word','number'].includes(a.kind)) fail('Invalid column type argument.',line());
        args.push(a.val); i++;
      } while (take(','));
      expect(')'); type += '(' + args.join(',') + ')';
    }
    const c = {name:label,type:typeOf(type,at),notNull:undefined,identity:false};
    let cn;
    while (tok() && !is(',') && !is(')')) {
      if (take('CONSTRAINT')) {
        if (cn !== undefined) fail('Repeated inline constraint name.',line());
        cn = ident(); continue;
      }
      if (is('NOT') || is('NULL')) {
        const notNull = take('NOT');
        if (cn !== undefined || c.notNull !== undefined) fail('Unsupported named or repeated nullability.',line());
        expect('NULL'); c.notNull = notNull;
      } else if (take('IDENTITY')) {
        if (cn !== undefined || c.identity || !IDENTITY_TYPES.has(c.type)) fail('Unsupported IDENTITY column.',line());
        if (take('(')) {
          const one = () => { if (tok()?.kind !== 'number' || tok().val !== '1') fail('Only IDENTITY(1,1) can be preserved.', line()); i++; };
          one(); expect(','); one(); expect(')');
        }
        c.identity = true;
      } else if (take('PRIMARY')) {
        expect('KEY'); t.keys.push({kind:'primary',fields:[label],name:cn}); cn = undefined;
      } else if (take('UNIQUE')) {
        t.keys.push({kind:'unique',fields:[label],name:cn}); cn = undefined;
      } else if (take('REFERENCES')) {
        fk(t,[label],cn); cn = undefined;
      } else {
        fail('Unsupported column option. Defaults, computed columns, collation and check constraints are not converted.',line());
      }
    }
    if (cn !== undefined) fail('A constraint name must be followed by a supported key constraint.',line());
    t.columns.push(c);
  }
  while (tok()) {
    if (take(';')) continue;
    if (is('GO')) {
      const l = line();
      if (ts[i-1]?.line === l || ts[i+1]?.line === l) fail('GO must be on its own line with no repeat count.',l);
      i++; continue;
    }
    if (take('CREATE')) {
      expect('TABLE','Only CREATE TABLE and ALTER TABLE … ADD key constraints are supported.');
      const n = name(), t = {...n,columns:[],keys:[]}, k = tableKey(n.schema,n.name);
      if (tables.has(k)) fail('Duplicate SQL Server table definition.',line());
      tables.set(k,t); expect('(');
      do {
        if (['CONSTRAINT','PRIMARY','UNIQUE','FOREIGN','CHECK'].some(is)) constraint(t);
        else column(t);
      } while (take(','));
      expect(')');
    } else if (take('ALTER')) {
      expect('TABLE');
      const n = name(), t = tables.get(tableKey(n.schema,n.name));
      if (!t) fail('ALTER TABLE must refer to a previously defined table in the same input.',line());
      if (take('WITH')) expect('CHECK','Untrusted or disabled foreign keys cannot be converted.');
      expect('ADD','Only ALTER TABLE … ADD key constraints can be converted.');
      do { constraint(t); } while (take(','));
    } else fail('Only CREATE TABLE and ALTER TABLE … ADD key constraints are supported. No SQL is executed.',line());
  }
  return {tables,fks,warnings};
}

function compileDbml(source) {
  try {
    const layout = new MemoryProjectLayout();
    layout.setSource(DEFAULT_ENTRY, source);
    const result = new Compiler(layout).interpretFile(DEFAULT_ENTRY);
    if (!result.getErrors().length && result.getValue()) return result.getValue();
  } catch {
    // Compiler diagnostics can include input text. Keep the public error generic.
  }
  fail('Invalid DBML schema. Open the source in DBML Layout to find the syntax issue.');
}

function readDbml(source) {
  const model = compileDbml(source);
  const tables = new Map(), fks = [], warnings = new Set();
  if (model.records?.length) fail('DBML Records contain rows; this SQL Server export only converts schema.');
  if (['schemas','enums','tablePartials','deps'].some(k => model[k]?.length)
      || Object.values(model.externals ?? {}).some(list => Array.isArray(list) && list.length)) {
    fail('DBML enum, partial table, dependency, module or external references cannot be preserved in this SQL Server export.');
  }
  if (model.notes?.length || model.tableGroups?.length || model.diagramViews?.length) {
    warnings.add('Diagram groups, views and notes are not stored in SQL Server output.');
  }
  const schema = n => {
    if (n == null) warnings.add('Unqualified table names are treated as dbo.');
    return checkId(n ?? 'dbo');
  };
  for (const raw of model.tables ?? []) {
    if (raw.partials?.length || raw.checks?.length) fail('DBML field/table checks and partial tables cannot be preserved.');
    if (raw.note || (raw.metadata && Object.keys(raw.metadata).length)) warnings.add('Diagram annotations are not stored in SQL Server output.');
    const t = {schema:schema(raw.schemaName),name:checkId(raw.name),columns:[],keys:[]};
    const k = tableKey(t.schema,t.name);
    if (tables.has(k)) fail('Duplicate table name after mapping an unqualified name to dbo.');
    tables.set(k,t);
    for (const f of raw.fields ?? []) {
      if (f.dbdefault !== undefined || f.checks?.length || f.inline_deps?.length) fail('DBML defaults, checks and dependencies cannot be preserved in this SQL Server export.');
      if (f.type?.schemaName != null) fail('User-defined SQL Server types are not supported.');
      if (f.note || (f.metadata && Object.keys(f.metadata).length)) warnings.add('Diagram annotations are not stored in SQL Server output.');
      t.columns.push({name:checkId(f.name),type:typeOf(f.type.type_name),notNull:f.not_null,identity:!!f.increment});
      if (f.pk) t.keys.push({kind:'primary',fields:[f.name]});
      if (f.unique) t.keys.push({kind:'unique',fields:[f.name]});
    }
    for (const idx of raw.indexes ?? []) {
      if ((!idx.pk && !idx.unique) || idx.type != null || !idx.columns?.length || idx.columns.some(c=>c.type !== 'column')) {
        fail('Only column-based PRIMARY KEY and UNIQUE definitions can be exported; other indexes cannot be preserved.');
      }
      if (idx.note) warnings.add('Diagram annotations are not stored in SQL Server output.');
      t.keys.push({kind:idx.pk?'primary':'unique',fields:idx.columns.map(c=>checkId(c.value)),name:idx.name ?? undefined});
    }
  }
  for (const ref of model.refs ?? []) {
    if (ref.inactive || ref.schemaName != null || ref.endpoints?.length !== 2) {
      fail('Inactive, schema-named and unresolved DBML relationships cannot be preserved.');
    }
    if (ref.metadata && Object.keys(ref.metadata).length) warnings.add('Diagram annotations are not stored in SQL Server output.');
    const [a,b] = ref.endpoints;
    let from,to,oneToOne = false;
    if (a.relation === '*' && b.relation === '1') [from,to] = [a,b];
    else if (a.relation === '1' && b.relation === '*') [from,to] = [b,a];
    else if (a.relation === '1' && b.relation === '1') { [from,to] = [b,a]; oneToOne = true; }
    else fail('Many-to-many or unsupported DBML relationship. Model it with explicit foreign keys first.');
    const endpoint = x => ({schema:schema(x.schemaName),name:checkId(x.tableName)});
    fks.push({source:endpoint(from),fields:from.fieldNames.map(checkId),target:endpoint(to),
      targetFields:to.fieldNames.map(checkId),name:ref.name ?? undefined,
      onDelete:ref.onDelete ?? undefined,onUpdate:ref.onUpdate ?? undefined,oneToOne});
  }
  return {tables,fks,warnings};
}

const sameColumns = (a,b) => a.length === b.length && a.every((f,i)=>f === b[i]);
const notIndexable = new Set(['text','ntext','image','xml','geometry','geography','varchar(max)','nvarchar(max)','varbinary(max)']);
function validate({tables,fks,warnings}, {sqlInput = false} = {}) {
  if (!tables.size) fail('The input does not contain any tables.');
  const names = new Set();
  function checkName(schema,name) {
    if (name == null) return;
    const key = JSON.stringify([schema.toLowerCase(),checkId(name).toLowerCase()]);
    if (names.has(key)) fail('Duplicate named constraint in a SQL Server schema.');
    names.add(key);
  }
  function checkedFields(t, names) {
    if (!names.length || new Set(names).size !== names.length || names.some(n=>!t.byColumn.has(n))) {
      fail('A key or relationship refers to a missing or repeated column.');
    }
    return names.map(n=>t.byColumn.get(n));
  }
  for (const t of tables.values()) {
    if (t.schema !== 'dbo') warnings.add('Non-dbo schema names are preserved. The schemas must already exist to run the exported SQL in SQL Server.');
    t.byColumn = new Map(t.columns.map(c=>[c.name,c]));
    if (!t.columns.length || t.byColumn.size !== t.columns.length) fail('Empty tables and duplicate columns are unsupported.');
    const primary = t.keys.filter(k=>k.kind === 'primary');
    if (primary.length > 1) fail('A table may have only one PRIMARY KEY. Use a single composite key definition.');
    for (const k of t.keys) {
      checkName(t.schema,k.name);
      const cols = checkedFields(t,k.fields);
      if (cols.some(c=>notIndexable.has(c.type))) fail('At least one named key uses a type that cannot be exported as a SQL Server key.');
      if (k.kind === 'primary') for (const c of cols) {
        if (c.notNull === false) fail('A SQL Server primary key column cannot be nullable.');
        c.notNull = true;
      }
    }
    if (t.columns.filter(c=>c.identity).length > 1) fail('A SQL Server table may have only one IDENTITY column.');
    for (const c of t.columns) {
      if (c.identity) {
        if (!IDENTITY_TYPES.has(c.type) || c.notNull === false) fail('Only non-null integer IDENTITY(1,1) columns are supported.');
        c.notNull = true;
      }
      if (c.notNull === undefined) {
        if (sqlInput) fail('Specify NULL or NOT NULL for every non-primary-key/non-identity SQL column. SQL Server can infer different defaults.');
        c.notNull = false; // DBML columns are nullable unless otherwise specified.
      }
    }
  }
  const endpoints = new Set();
  for (const fk of fks) {
    const source = tables.get(tableKey(fk.source.schema,fk.source.name)), target = tables.get(tableKey(fk.target.schema,fk.target.name));
    if (!source || !target) fail('Every foreign key endpoint must be a table defined in the same input.');
    const from = checkedFields(source,fk.fields), to = checkedFields(target,fk.targetFields);
    if (from.length !== to.length || !target.keys.some(k=>sameColumns(k.fields,fk.targetFields))) {
      fail('Foreign keys must reference an ordered PRIMARY KEY or UNIQUE key of the same size.');
    }
    if (fk.oneToOne && !source.keys.some(k=>sameColumns(k.fields,fk.fields))) {
      fail('One-to-one export requires a UNIQUE or PRIMARY KEY on the foreign-key columns.');
    }
    const signature = JSON.stringify([source.schema,source.name,fk.fields,target.schema,target.name,fk.targetFields]);
    if (endpoints.has(signature)) fail('Duplicate relationship between the same columns cannot be preserved.');
    endpoints.add(signature);
    checkName(source.schema,fk.name);
    for (const a of [fk.onDelete,fk.onUpdate]) {
      if (a != null && !ACTIONS.has(a)) fail('Only CASCADE, SET NULL and NO ACTION can be preserved.');
      if (a === 'set null' && from.some(c=>c.notNull)) fail('SET NULL requires nullable foreign-key columns.');
    }
  }
}

function renderDbml({tables,fks}) {
  const lines = [];
  const dbmlFields = fields => fields.length === 1 ? dbmlId(fields[0]) : '(' + fields.map(dbmlId).join(', ') + ')';
  for (const t of tables.values()) {
    lines.push('Table ' + formatTable(t,dbmlId) + ' {');
    for (const c of t.columns) {
      const settings = [c.notNull?'not null':'null'];
      if (c.identity) settings.push('increment');
      lines.push('  ' + dbmlId(c.name) + ' ' + c.type + ' [' + settings.join(', ') + ']');
    }
    if (t.keys.length) {
      lines.push('', '  indexes {');
      for (const k of t.keys) {
        const settings = [k.kind === 'primary' ? 'pk' : 'unique'];
        if (k.name != null) settings.push('name: '+dbmlString(k.name));
        lines.push('    ' + dbmlFields(k.fields) + ' [' + settings.join(', ') + ']');
      }
      lines.push('  }');
    }
    lines.push('}','');
  }
  for (const fk of fks) {
    const from = formatTable(fk.source,dbmlId)+'.'+dbmlFields(fk.fields);
    const to = formatTable(fk.target,dbmlId)+'.'+dbmlFields(fk.targetFields);
    const actions = [['delete',fk.onDelete],['update',fk.onUpdate]].filter(([,action])=>action != null);
    lines.push('Ref' + (fk.name != null ? ' ' + dbmlId(fk.name) : '') + ': ' + from + ' > ' + to
      + (actions.length ? ' [' + actions.map(([k,a])=>k+': '+a).join(', ') + ']' : ''));
  }
  return lines.join('\n').trimEnd()+'\n';
}

function renderSql({tables,fks}) {
  const lines = [];
  const sqlFields = fields => '(' + fields.map(sqlId).join(', ') + ')';
  const named = n => n == null ? '' : 'CONSTRAINT ' + sqlId(n) + ' ';
  for (const t of tables.values()) {
    const fields = t.columns.map(c=>'  '+sqlId(c.name)+' '+c.type+(c.identity?' IDENTITY(1,1)':'')+(c.notNull?' NOT NULL':' NULL'));
    for (const k of t.keys) {
      fields.push('  ' + named(k.name) + (k.kind === 'primary' ? 'PRIMARY KEY' : 'UNIQUE') + ' ' + sqlFields(k.fields));
    }
    lines.push('CREATE TABLE ' + formatTable(t,sqlId) + ' (', fields.join(',\n'), ');', '');
  }
  for (const fk of fks) {
    lines.push('ALTER TABLE ' + formatTable(fk.source,sqlId) + ' ADD ' + named(fk.name)
      + 'FOREIGN KEY ' + sqlFields(fk.fields) + ' REFERENCES ' + formatTable(fk.target,sqlId)
      + ' ' + sqlFields(fk.targetFields)
      + (fk.onDelete ? ' ON DELETE ' + fk.onDelete.toUpperCase() : '')
      + (fk.onUpdate ? ' ON UPDATE ' + fk.onUpdate.toUpperCase() : '') + ';');
  }
  return lines.join('\n').trimEnd()+'\n';
}

function signature({tables,fks}) {
  return JSON.stringify([
    [...tables.values()].map(t => [t.schema,t.name,t.columns.map(c=>[c.name,c.type,c.notNull,c.identity]),
      t.keys.map(k=>[k.kind,k.fields,k.name??null])]),
    fks.map(f => [f.source.schema,f.source.name,f.fields,f.target.schema,f.target.name,f.targetFields,
      f.name??null,f.onDelete??null,f.onUpdate??null]),
  ]);
}

export function importMssql(sql) {
  const model = readMssql(checkedSource(sql));
  validate(model,{sqlInput:true});
  const text = renderDbml(model);
  if (text.length > MAX_SOURCE) fail('Converted output exceeds the 250,000-character schema limit.');
  // Confirm the generated file will open in the same parser used by the diagram, with
  // every supported schema field, key and relationship preserved. Never return a lossy file.
  const check = readDbml(text);
  validate(check);
  if (signature(model) !== signature(check)) fail('The DBML parser could not preserve this SQL Server schema exactly.');
  return {text,warnings:[...model.warnings]};
}

export function exportMssql(dbml) {
  const model = readDbml(checkedSource(dbml));
  validate(model);
  const text = renderSql(model);
  if (text.length > MAX_SOURCE) fail('Converted output exceeds the 250,000-character schema limit.');
  const check = readMssql(text);
  validate(check,{sqlInput:true});
  if (signature(model) !== signature(check)) fail('The SQL Server export cannot preserve this DBML schema exactly.');
  return {text,warnings:[...model.warnings]};
}
