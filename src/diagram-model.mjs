import { Compiler, DEFAULT_ENTRY, MemoryProjectLayout } from '@dbml/parse';

export const MAX_SOURCE = 250_000;
const schema = (value) => value ?? 'public';
const tableId = (namespace, table) => JSON.stringify([schema(namespace), table]);

// Single source in memory. No file/network adapter and no schema writes.
export function parseDiagram(source, {locateIssue = false} = {}) {
  if (typeof source !== 'string' || source.length > MAX_SOURCE) {
    return { ok: false, reason: 'invalid-input' };
  }
  let database;
  try {
    const layout = new MemoryProjectLayout();
    layout.setSource(DEFAULT_ENTRY, source);
    const result = new Compiler(layout).interpretFile(DEFAULT_ENTRY);
    const errors = result.getErrors();
    if (errors.length !== 0) {
      // No raw source, tokens or file names in the response. Only when the caller asks to
      // locate the issue (the editor and previews of the user's own text) is the first
      // parser diagnostic returned, as one short line of plain text.
      const issue = errors[0]?.start;
      const line = locateIssue && Number.isInteger(issue) && issue >= 0 && issue <= source.length
        ? source.slice(0, issue).split(/\r\n|\r|\n/).length : undefined;
      const raw = locateIssue ? errors[0]?.diagnostic ?? errors[0]?.message : undefined;
      const message = typeof raw === 'string'
        ? raw.replace(/[\x00-\x1f\x7f]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 200) : '';
      return { ok: false, reason: 'parser-error', codes: errors.slice(0, 8).map(e => e.code),
        ...(line === undefined ? {} : {line}), ...(message ? {message} : {}) };
    }
    database = result.getValue() ?? {};
  } catch {
    return { ok: false, reason: 'parser-error', codes: [] };
  }
  const tables = (database.tables ?? []).map(table => {
    const indexes = table.indexes ?? [];
    const primary = new Set(indexes.filter(i => i.pk)
      .flatMap(i => i.columns.filter(c => c.type === 'column').map(c => c.value)));
    const fields = table.fields.map(f => ({
      name: f.name, type: f.type.type_name, args: f.type.args ?? null,
      primary: f.pk || primary.has(f.name)
    }));
    const fieldNames = new Set(fields.map(f => f.name));
    const keys = [];
    for (const index of indexes.filter(i=>i.pk)) {
      const names = index.columns.map(c => c.type === 'column' && c.value);
      if (!names.length || names.some(name => !name || !fieldNames.has(name))) continue;
      keys.push({ kind: 'primary', fields: names });
    }
    for (const field of fields) if (field.primary && !keys.some(key=>key.kind==='primary' && key.fields.includes(field.name)))
      keys.push({kind:'primary',fields:[field.name]});
    for (const index of indexes.filter(i=>!i.pk && i.unique)) {
      const names = index.columns.map(c => c.type === 'column' && c.value);
      if (names.length && names.every(name=>name && fieldNames.has(name))) keys.push({kind:'unique',fields:names});
    }
    for (const field of table.fields) if (field.unique
        && !keys.some(key => key.kind === 'unique' && key.fields.length === 1 && key.fields[0] === field.name))
      keys.push({ kind: 'unique', fields: [field.name] });
    return {
      id: tableId(table.schemaName, table.name),
      schema: schema(table.schemaName),
      name: table.name,
      fields,
      keys
    };
  });
  const fieldsByTable = new Map(tables.map(t => [t.id, new Set(t.fields.map(f => f.name))]));
  if (fieldsByTable.size !== tables.length) return { ok: false, reason: 'parser-contract' };
  const links = [];
  for (const ref of database.refs ?? []) {
    const endpoints = ref.endpoints.map(e => ({
      table: tableId(e.schemaName, e.tableName),
      fields: [...e.fieldNames],
      multiplicity: e.relation
    }));
    if (endpoints.length !== 2 || endpoints.some(e => {
      const fields = fieldsByTable.get(e.table);
      return !fields || !e.fields.length || e.fields.some(f => !fields.has(f));
    })) return { ok: false, reason: 'parser-contract' };
    links.push({ name: ref.name ?? null, endpoints });
  }
  // Colors written in the DBML (Table [headercolor], TableGroup [color]). Non-enumerable, so the
  // schema checks that compare whole models (JSON.stringify, deepEqual) never see them: a color is
  // display only and never makes a schema edit look changed.
  const result = { ok: true, tables, links };
  const hex = value => typeof value === 'string' && /^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/i.test(value) ? value.toLowerCase() : null;
  const tableColors = new Map();
  for (const table of database.tables ?? []) {
    const color = hex(table.headerColor);
    if (color) tableColors.set(tableId(table.schemaName, table.name), color);
  }
  const groups = (database.tableGroups ?? []).map(group => ({
    name: group.name,
    color: hex(group.color),
    tables: (group.tables ?? []).map(t => tableId(t.schemaName, t.name))
  }));
  Object.defineProperty(result, 'colors', { value: Object.freeze({ tables: tableColors, groups }) });
  return result;
}
