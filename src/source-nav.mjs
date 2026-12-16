// R48: locate `Table … { … }` blocks in DBML text, so the code pane can jump to a table
// and the canvas can show which table the cursor is in. Strings and comments are skipped.
const ident = /^(?:"((?:[^"\\]|\\.)*)"|([A-Za-z_][\w$]*))/;

function skipString(text, i) {
  const q = text[i];
  if (q === "'" && text.startsWith("'''", i)) {
    const end = text.indexOf("'''", i + 3);
    return end < 0 ? text.length : end + 3;
  }
  for (let j = i + 1; j < text.length; j++) {
    if (text[j] === '\\') { j++; continue; }
    if (text[j] === q) return j + 1;
    if (text[j] === '\n' && q !== '`') return j;
  }
  return text.length;
}
function skipComment(text, i) {
  if (text.startsWith('//', i)) { const end = text.indexOf('\n', i); return end < 0 ? text.length : end; }
  if (text.startsWith('/*', i)) { const end = text.indexOf('*/', i + 2); return end < 0 ? text.length : end + 2; }
  return i;
}
function lineAt(text, offset) {
  let line = 0;
  for (let i = text.indexOf('\n'); i >= 0 && i < offset; i = text.indexOf('\n', i + 1)) line++;
  return line;
}

export function tableBlocks(text) {
  const blocks = [];
  let depth = 0, i = 0, open = null;
  while (i < text.length) {
    const c = text[i];
    const skipped = c === '/' ? skipComment(text, i) : i;
    if (skipped !== i) { i = skipped; continue; }
    if (c === '"' || c === "'" || c === '`') {
      // A quoted name right after `Table` is read by the header parser below; elsewhere skip it.
      i = skipString(text, i); continue;
    }
    if (c === '{') { depth++; i++; continue; }
    if (c === '}') {
      depth = Math.max(0, depth - 1);
      if (open && depth === 0) { blocks.push({ ...open, end: i + 1, endLine: lineAt(text, i) }); open = null; }
      i++; continue;
    }
    if (depth === 0 && /[Tt]/.test(c) && /^table\b/i.test(text.slice(i, i + 6)) && (i === 0 || /[\s;}]/.test(text[i - 1]))) {
      let j = i + 5;
      while (/[ \t]/.test(text[j] ?? '')) j++;
      const parts = [];
      for (;;) {
        const m = ident.exec(text.slice(j));
        if (!m) break;
        parts.push(m[1] ?? m[2]);
        j += m[0].length;
        if (text[j] !== '.') break;
        j++;
      }
      const brace = text.indexOf('{', j);
      if (parts.length && brace >= 0 && !/[}\n]/.test(text.slice(j, brace))) {
        const name = (parts.length > 1 && parts[0] === 'public' ? parts.slice(1) : parts).join('.');
        open = { name, start: i, line: lineAt(text, i) };
        depth = 1;
        i = brace + 1;
        continue;
      }
      i = j;
      continue;
    }
    i++;
  }
  return blocks;
}

export function blockAt(blocks, offset) {
  return blocks.find(b => offset >= b.start && offset <= b.end) ?? null;
}

export function findAll(text, query) {
  const q = query.toLowerCase();
  if (!q) return [];
  const hay = text.toLowerCase(), out = [];
  for (let i = hay.indexOf(q); i >= 0 && out.length < 5000; i = hay.indexOf(q, i + q.length)) out.push(i);
  return out;
}
