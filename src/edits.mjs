import { Compiler, DEFAULT_ENTRY, MemoryProjectLayout } from '@dbml/parse';
import { parseDiagram } from './diagram-model.mjs';

const simple = /^[A-Za-z_][A-Za-z0-9_]*$/;
const supported = /^(?:int|integer|bigint|smallint|text|boolean|bool|date|datetime|timestamp|uuid|float|double|varchar(?:\([1-9]\d{0,4}\))?)$/i;
const ambiguous = 'This DBML format cannot be edited visually.';
function check(ok, message = ambiguous) {
  if (!ok) throw new Error(message);
}

export function destination(folder, name) {
  const base = name.replace(/\.dbml$/i, '');
  const valid = s => s && s === s.trim() && !/[\\/:*?"<>|\x00-\x1f\x7f]/.test(s)
    && !/^[.]|[.]$/.test(s) && !/^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i.test(s);
  check(folder === '/' || folder.split('/').every(valid), 'Invalid folder path.');
  check(valid(base) && !base.includes('.') && base.length <= 100, 'Enter a valid file name without a folder path.');
  const path = (folder === '/' ? '' : folder + '/') + base + '.dbml';
  check(path.length <= 4096, 'The file path is too long.');
  return path;
}

// Use the compiler's source spans only for locating edits. Check the projected
// diagram independently on both sides, including field order and every link.
function locate(source, index) {
  const layout = new MemoryProjectLayout();
  layout.setSource(DEFAULT_ENTRY, source);
  const result = new Compiler(layout).interpretFile(DEFAULT_ENTRY);
  check(!result.getErrors().length);
  const table = result.getValue().tables[index];
  check(table && !table.partials?.length);
  return table;
}

export function preview(source, { action, tableId, column, name, type, columns = [], pk = { name: 'id', type: 'int' } }) {
  const expected = parseDiagram(source);
  check(expected.ok, 'The original DBML is not valid.');
  check(!/\r(?!\n)/.test(source) && !(source.includes('\r\n') && /(^|[^\r])\n/.test(source)),
    'This file uses mixed line endings.');
  const nl = source.includes('\r\n') ? '\r\n' : '\n';
  const args = type?.match(/\((\d+)\)/)?.[1] ?? null;
  const duplicate = item => item.name.toLowerCase() === name.toLowerCase();
  if (action !== 'type') check(simple.test(name), 'Use English letters, numbers or underscores. Do not start with a number.');
  if (action !== 'table') check(supported.test(type), 'Unsupported data type. Try int, text or varchar(50).');
  let start, end, insert, diff;
  if (action === 'table') {
    check(expected.tables.length < 500, 'Up to 500 tables are supported.');
    check(!expected.tables.some(duplicate), 'A table with this name already exists.');
    start = end = source.length;
    // Optional starting columns (R38). Blank rows are ignored; every other row must be complete.
    const extra = columns.map(c => ({ name: (c.name ?? '').trim(), type: (c.type ?? '').trim() }))
      .filter(c => c.name || c.type);
    for (const c of extra) {
      check(simple.test(c.name), c.name ? 'Column "' + c.name + '": use English letters, numbers or underscores.' : 'Enter a name for each column, or remove the empty row.');
      check(supported.test(c.type), 'Column "' + c.name + '": unsupported data type. Try int, text or varchar(50).');
    }
    // R39: the primary key is editable (name/type), or omitted when its name is blank.
    const key = { name: (pk?.name ?? '').trim(), type: (pk?.type ?? '').trim() };
    if (key.name) {
      check(simple.test(key.name), 'Primary key "' + key.name + '": use English letters, numbers or underscores.');
      check(supported.test(key.type), 'Primary key "' + key.name + '": unsupported data type. Try int, uuid or bigint.');
    }
    // R47 (RT-07): DBML rejects an empty table; say so instead of the generic validation error.
    check(key.name || extra.length, 'Add a primary key or at least one column.');
    const seen = [...(key.name ? [key.name.toLowerCase()] : []), ...extra.map(c => c.name.toLowerCase())];
    check(new Set(seen).size === seen.length, 'Column names must be unique.');
    const block = ['Table ' + name + ' {', ...(key.name ? ['  ' + key.name + ' ' + key.type + ' [pk]'] : []),
      ...extra.map(c => '  ' + c.name + ' ' + c.type), '}'];
    insert = (source && !source.endsWith('\n') ? nl : '') + block.join(nl) + nl;
    diff = block.map(line => '+ ' + line).join('\n');
    expected.tables.push({ id: JSON.stringify(['public', name]), schema: 'public', name,
      fields: [...(key.name ? [{name:key.name, type:key.type, args:key.type.match(/\((\d+)\)/)?.[1] ?? null, primary:true}] : []),
        ...extra.map(c => ({ name: c.name, type: c.type, args: c.type.match(/\((\d+)\)/)?.[1] ?? null, primary: false }))],
      keys: key.name ? [{kind:'primary',fields:[key.name]}] : [] });
  } else {
    const index = expected.tables.findIndex(t => t.id === tableId);
    const table = expected.tables[index];
    check(table, 'Select a table.');
    const raw = locate(source, index);
    const left = raw.token.start.offset, right = raw.token.end.offset - 1;
    check(source[right] === '}' && raw.name === table.name);
    const context = table.schema + '.' + table.name + '\n';
    if (action === 'column') {
      check(!table.fields.some(duplicate), 'A column with this name already exists.');
      const line = source.lastIndexOf('\n', right) + 1;
      const prefix = source.slice(line, right);
      const first = raw.fields[0]?.token.start.offset;
      const indent = first == null ? '' : source.slice(source.lastIndexOf('\n', first) + 1, first);
      const ownLine = /^[ \t]*$/.test(prefix);
      start = end = ownLine ? line : right;
      const added = (/^[ \t]+$/.test(indent) ? indent : (ownLine ? prefix : '') + '  ') + name + ' ' + type;
      insert = (ownLine ? '' : nl) + added + nl;
      diff = context + '+ ' + added;
      table.fields.push({ name, type, args, primary:false });
    } else {
      check(action === 'type');
      const i = table.fields.findIndex(f => f.name === column);
      const field = table.fields[i];
      check(field, 'Select a column.');
      check(!expected.links.some(link => link.endpoints.some(e =>
        e.table === tableId && e.fields.includes(column))), 'Cannot change the type of a column used in a relationship.');
      const original = raw.fields[i];
      const a = original.token.start.offset, b = original.token.end.offset;
      check(a > left && b <= right && simple.test(column) && supported.test(field.type)
        && !original.type.schemaName && !original.inline_refs?.length);
      const match = /^([A-Za-z_]\w*[ \t]+)([A-Za-z]+(?:\(\d+\))?)(?=[ \t]*(?:\[|$))/.exec(source.slice(a,b));
      check(match && match[1].trim() === column && match[2] === field.type);
      check(type !== field.type, 'The new data type is the same as the current one.');
      start = a + match[1].length;
      end = start + field.type.length;
      insert = type;
      diff = context + '- ' + column + ' ' + field.type + '\n+ ' + column + ' ' + type;
      field.type = type;
      field.args = args;
    }
  }
  const next = source.slice(0,start) + insert + source.slice(end);
  const after = parseDiagram(next);
  check(after.ok && JSON.stringify(after) === JSON.stringify(expected), 'The change could not be validated without affecting other parts of the DBML.');
  return { next, diff };
}

const keysFor = (table, field) => (table.keys ?? []).filter(key => key.fields.includes(field.name));

export function keyboardTargets(model, {table,field}) {
  const sameType = name => name.toLowerCase().replace(/^integer$/,'int').replace(/^bool$/,'boolean');
  const keys = keysFor(table,field);
  const keyHint = key => (key.kind === 'primary' ? 'Link the whole key (' : 'Link unique key (')
    + key.fields.join(', ') + ')';
  if (keys.length > 1) return keys.flatMap(key=>model.tables.filter(candidate=>candidate.id !== table.id)
    .map(candidate=>({table:candidate,hint:keyHint(key),key})));
  const sourceKey = keys[0];
  if (sourceKey?.fields.length > 1) return model.tables.filter(candidate=>candidate.id !== table.id)
    .map(candidate=>({table:candidate,hint:keyHint(sourceKey),key:sourceKey}));
  const type = sameType(field.type);
  if (sourceKey) return model.tables.filter(candidate=>candidate.id !== table.id).flatMap(candidate=>[
    ...candidate.fields.filter(target=>!target.primary && sameType(target.type)===type)
      .map(target=>({table:candidate,field:target})),
    {table:candidate,...(sourceKey.kind==='unique'?{hint:keyHint(sourceKey)}:{}),key:sourceKey}
  ]);
  return model.tables.flatMap(candidate => {
    const eligible = new Set((candidate.keys ?? []).filter(key=>key.fields.length===1).map(key=>key.fields[0]));
    const names = new Set();
    return candidate.fields.filter(target=>eligible.has(target.name) && sameType(target.type)===type
      && !names.has(target.name) && names.add(target.name)).map(target=>({table:candidate,field:target}));
  });
}

// Dropping on a table header creates a column. Dropping on a row uses that row.
export function linkFields(source, model, start, end, selectedKey) {
  const draggedKeys = start.field ? keysFor(start.table, start.field) : [];
  check(!selectedKey || draggedKeys.some(key=>key.kind===selectedKey.kind
      && key.fields.length===selectedKey.fields.length && key.fields.every((name,i)=>name===selectedKey.fields[i])),
    'Choose a key that belongs to this column.');
  check(selectedKey || draggedKeys.length <= 1,
    'This column belongs to multiple keys. Press Enter on its circle to choose a key.');
  const draggedKey = selectedKey ?? draggedKeys[0];
  if (draggedKey?.fields.length > 1) {
    const message = draggedKey.kind === 'primary'
      ? 'This primary key has several columns. Drop it on another table header to link the whole key.'
      : 'This unique key has several columns. Drop it on another table header to link the whole key.';
    check(!end.field && end.table.id !== start.table.id, message);
    return linkKey(source, model, start.table, end.table, draggedKey);
  }
  if (draggedKey?.fields.length === 1) {
    const parentField = start.table.fields.find(f => f.name === draggedKey.fields[0]);
    return linkSingleKey(source, model, start.table, parentField, end.table, end.field);
  }
  const targetKeys = end.field ? keysFor(end.table, end.field) : [];
  const targetKey = targetKeys.find(key => key.fields.length === 1);
  check(targetKey && start.field && !start.field.primary,
    'Connect a regular column to a primary key, or drop a primary key on a table header.');
  const parentField = end.table.fields.find(f => f.name === targetKey.fields[0]);
  return linkSingleKey(source, model, end.table, parentField, start.table, start.field);
}

function linkSingleKey(source, model, parentTable, parentField, childTable, childField) {
  check(parentField && !childField?.primary,
    'Connect a regular column to a primary key, or drop a primary key on a table header.');
  const qualified = ({schema,name}) => {
    check(simple.test(schema) && simple.test(name), 'Write the Ref manually for this table name.');
    return schema === 'public' ? name : schema + '.' + name;
  };
  const a = qualified(parentTable), b = qualified(childTable);
  check(simple.test(parentField.name), 'Write the Ref manually for this primary key name.');
  let fk = childField;
  if (!fk) {
    const name = parentTable.name + '_' + parentField.name;
    fk = childTable.fields.find(f=>f.name.toLowerCase() === name.toLowerCase());
    if (!fk && /s$/i.test(parentTable.name)) {
      const singular = parentTable.name.slice(0,-1) + '_' + parentField.name;
      fk = childTable.fields.find(f=>f.name.toLowerCase() === singular.toLowerCase());
    }
    if (!fk) {
      source = preview(source,{action:'column',tableId:childTable.id,name,type:parentField.type}).next;
      fk = {name,type:parentField.type};
    }
  }
  check(!fk.primary && simple.test(fk.name), 'Select a foreign-key column that is not a primary key.');
  const normal = t=>t.toLowerCase().replace(/^integer$/,'int').replace(/^bool$/,'boolean');
  check(normal(fk.type) === normal(parentField.type), 'Data types do not match · ' + fk.type + ' and ' + parentField.type);
  check(!model.links.some(link=>link.endpoints.some(e=>e.table === childTable.id && e.fields.includes(fk.name))),
    'This column already has a relationship.');
  const ref = 'Ref: ' + b + '.' + fk.name + ' > ' + a + '.' + parentField.name;
  const next = source + (source.endsWith('\n') ? '' : '\n') + ref + '\n';
  const parsed = parseDiagram(next);
  const matches = (e,t,f,m)=>e.table===t.id && e.fields.length===1 && e.fields[0]===f.name && e.multiplicity===m;
  check(parsed.ok && parsed.links.length === model.links.length+1 && parsed.links.some(({endpoints:[left,right]})=>
    matches(left,childTable,fk,'*') && matches(right,parentTable,parentField,'1')), 'Could not create the Ref. Check the DBML structure.');
  return next;
}

// A multi-column key dropped on a table header: map every key column to a child column
// by name (<table>_<column>, singular <table>, then the same name), creating missing ones.
function linkKey(source, model, parentTable, childTable, selectedKey = {kind:'primary', fields:parentTable.fields.filter(f=>f.primary).map(f=>f.name)}) {
  const qualified = ({schema,name}) => {
    check(simple.test(schema) && simple.test(name), 'Write the Ref manually for this table name.');
    return schema === 'public' ? name : schema + '.' + name;
  };
  const a = qualified(parentTable), b = qualified(childTable);
  const keys = selectedKey.fields.map(name=>parentTable.fields.find(f=>f.name===name));
  check(keys.length <= 32 && keys.every(k=>simple.test(k.name)), 'Write the Ref manually for these key column names.');
  const normal = t=>t.toLowerCase().replace(/^integer$/,'int').replace(/^bool$/,'boolean');
  const find = name => childTable.fields.find(f=>f.name.toLowerCase() === name.toLowerCase());
  const childKeys = childTable.fields.filter(f=>f.primary).length;
  const used = new Set();
  const mapped = [];
  for (const key of keys) {
    const prefixed = parentTable.name + '_' + key.name;
    const singular = /s$/i.test(parentTable.name) ? parentTable.name.slice(0,-1) + '_' + key.name : null;
    let fk = find(prefixed) || (singular && find(singular));
    if (!fk) {
      // The same name, unless that column is the child's own single primary key (an own "id").
      const same = find(key.name);
      if (same && !(same.primary && childKeys === 1)) fk = same;
    }
    if (!fk) {
      check(!find(prefixed), 'Write the Ref manually: ' + prefixed + ' is already used.');
      source = preview(source,{action:'column',tableId:childTable.id,name:prefixed,type:key.type}).next;
      fk = {name:prefixed,type:key.type};
    }
    check(simple.test(fk.name), 'Write the Ref manually for this column name · ' + fk.name);
    check(!used.has(fk.name.toLowerCase()), 'Two key columns map to ' + fk.name + '. Write the Ref manually.');
    used.add(fk.name.toLowerCase());
    check(normal(fk.type) === normal(key.type), 'Data types do not match · ' + fk.name + ' ' + fk.type + ' and ' + key.name + ' ' + key.type);
    mapped.push(fk.name);
  }
  const names = keys.map(k=>k.name);
  const same = (x,y)=>x.length===y.length && x.every((v,i)=>v===y[i]);
  check(!model.links.some(({endpoints:[left,right]})=>left.table===childTable.id && right.table===parentTable.id
    && same(left.fields,mapped) && same(right.fields,names)), 'This relationship already exists.');
  const ref = 'Ref: ' + b + '.(' + mapped.join(', ') + ') > ' + a + '.(' + names.join(', ') + ')';
  const next = source + (source.endsWith('\n') ? '' : '\n') + ref + '\n';
  const parsed = parseDiagram(next);
  check(parsed.ok && parsed.links.length === model.links.length+1 && parsed.links.some(({endpoints:[left,right]})=>
    left.table===childTable.id && same(left.fields,mapped) && left.multiplicity==='*'
    && right.table===parentTable.id && same(right.fields,names) && right.multiplicity==='1'),
    'Could not create the Ref. Check the DBML structure.');
  return next;
}

// Remove one relationship from the draft: a top-level `Ref` (line or block) or an inline
// `[ref: …]` column setting. `ref` names the ends as the diagram shows them
// ({fromTable, fromCols, toTable, toCols}, tables as `schema.table` or `table` for public).
// Columns are kept: they may hold data or be used elsewhere.
export function unlinkRef(source, ref, { preserveComment = false } = {}) {
  const before = parseDiagram(source);
  check(before.ok, 'The original DBML is not valid.');
  const layout = new MemoryProjectLayout();
  layout.setSource(DEFAULT_ENTRY, source);
  const result = new Compiler(layout).interpretFile(DEFAULT_ENTRY);
  check(!result.getErrors().length);
  const label = (table, fields) => JSON.stringify([String(table).replace(/^public\./, ''), fields]);
  const want = [label(ref.fromTable, ref.fromCols), label(ref.toTable, ref.toCols)].sort().join('|');
  const name = e => (e.schemaName && e.schemaName !== 'public' ? e.schemaName + '.' : '') + e.tableName;
  const found = (result.getValue().refs ?? []).filter(r => r.endpoints.length === 2
    && r.endpoints.map(e => label(name(e), [...e.fieldNames])).sort().join('|') === want);
  const manual = 'Remove this relationship in the DBML text.';
  check(found.length === 1, manual);
  const start = found[0].token?.start?.offset, end = found[0].token?.end?.offset;
  check(Number.isSafeInteger(start) && Number.isSafeInteger(end) && start >= 0 && end > start && end <= source.length, manual);
  const text = source.slice(start, end);
  let next;
  if (/^Ref\b/.test(text)) {
    // Whole line(s) when the Ref stands alone on them; otherwise just its span.
    const lineStart = source.lastIndexOf('\n', start - 1) + 1;
    const nl = source.indexOf('\n', end);
    const lineEnd = nl === -1 ? source.length : nl + 1;
    // A trailing // comment on the same line belongs to this Ref and goes with it.
    const rest = source.slice(end, nl === -1 ? source.length : nl).replace(/\r$/, '').trim();
    const alone = !source.slice(lineStart, start).trim() && (!rest || (!preserveComment && rest.startsWith('//')));
    next = alone ? source.slice(0, lineStart) + source.slice(lineEnd) : source.slice(0, start) + source.slice(end);
  } else {
    check(/^ref\s*:/i.test(text), manual);
    const open = source.lastIndexOf('[', start), close = source.indexOf(']', end);
    check(open !== -1 && close !== -1 && !source.slice(open, close).includes('\n'), manual);
    const inner = (source.slice(open + 1, start) + '\u0000' + source.slice(end, close))
      .replace(/,\s*\u0000/, '').replace(/\u0000\s*,\s*/, '').replace('\u0000', '').trim();
    next = inner ? source.slice(0, open + 1) + inner + source.slice(close)
      : source.slice(0, open).replace(/[ \t]+$/, '') + source.slice(close + 1);
  }
  const after = parseDiagram(next);
  const links = d => d.links.map(l => JSON.stringify(l)).sort();
  const kept = links(before);
  const gone = links(after);
  check(after.ok && JSON.stringify(after.tables) === JSON.stringify(before.tables) && gone.length === kept.length - 1
    && gone.every(l => kept.includes(l)), 'Could not remove the relationship without changing anything else.');
  return next;
}


// Visual deletion operates on compiler spans and independently verifies the intended model.
export function deleteSchema(source, { tableId, column = null }) {
  const before = parseDiagram(source);
  check(before.ok, 'The original DBML is not valid.');
  const index = before.tables.findIndex(t => t.id === tableId);
  const table = before.tables[index];
  check(table, 'Select a table.');
  const fieldIndex = column === null ? -1 : table.fields.findIndex(f => f.name === column);
  check(column === null || fieldIndex !== -1, 'Select a column.');
  const affected = link => link.endpoints.some(e => e.table === tableId && (column === null || e.fields.includes(column)));
  const refs = before.links.filter(affected);
  const asName = key => {
    const t = before.tables.find(t => t.id === key);
    return t.schema === 'public' ? t.name : t.schema + '.' + t.name;
  };
  let next = source;
  for (const link of refs) {
    const [a,b] = link.endpoints;
    next = unlinkRef(next, { fromTable:asName(a.table), fromCols:a.fields, toTable:asName(b.table), toCols:b.fields },
      {preserveComment:true});
  }
  const raw = locate(next,index);
  const original = column === null ? raw : raw.fields[fieldIndex];
  check(raw.name === table.name && original?.name === (column ?? table.name));
  if (column !== null) {
    // Index expressions can reference a field without a dedicated identifier span.
    check(!(raw.indexes ?? []).some(i => i.columns.some(c => c.type !== 'column' || c.value === column)),
      'Remove or update indexes on this column in the DBML text first.');
  }
  let start = original.token?.start?.offset, end = original.token?.end?.offset;
  check(Number.isSafeInteger(start) && Number.isSafeInteger(end) && start >= 0 && end > start && end <= next.length);
  if (column === null) check(/^Table\b/i.test(next.slice(start,end)) && next[end-1] === '}');
  else check(start > raw.token.start.offset && end < raw.token.end.offset && !/\r?\n/.test(next.slice(start,end)));
  const line = next.lastIndexOf('\n',start-1)+1;
  const newline = next.indexOf('\n',end);
  if (!next.slice(line,start).trim() && !next.slice(end,newline < 0 ? next.length : newline).trim()) {
    start = line;
    end = newline < 0 ? next.length : newline + 1;
  }
  next = next.slice(0,start) + next.slice(end);
  const expected = { ...before, links: before.links.filter(r => !affected(r)),
    tables: column === null ? before.tables.filter(t => t.id !== tableId) : before.tables.map(t => t.id !== tableId ? t : {
      ...t, fields:t.fields.filter(f => f.name !== column), keys:t.keys.filter(k => !k.fields.includes(column))
    }) };
  check(JSON.stringify(parseDiagram(next)) === JSON.stringify(expected),
    'This change would affect other DBML. Edit the source directly instead.');
  return { next, relationshipCount: refs.length, label: column === null ? 'Delete table ' + table.name : 'Delete column ' + table.name + '.' + column };
}
