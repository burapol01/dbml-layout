import { destination } from './edits.mjs';
import { MAX_SOURCE, parseDiagram } from './diagram-model.mjs';

export const MAX_TRANSFER_BYTES = 1024 * 1024;
const formats = new Set(['dbml', 'sql', 'svg', 'animated.svg', 'png']);

export function transferPath(folder, name, format) {
  if (!formats.has(format)) throw new Error('Unsupported file format.');
  if (typeof name !== 'string') throw new Error('Enter a file name.');
  const suffix = '.' + format;
  const base = name.toLowerCase().endsWith(suffix) ? name.slice(0, -suffix.length) : name;
  if (base.includes('.')) throw new Error('Enter a base name without a file extension.');
  return destination(folder, base).replace(/\.dbml$/, suffix);
}

export function assertNewFile(vault, folder, path) {
  const folded = path.normalize().toLowerCase();
  if (vault.getAbstractFileByPath(path)
      || folder.children.some(f => f.path.normalize().toLowerCase() === folded))
    throw new Error('A file with that name already exists. Choose another name.');
}

export async function transferText(file) {
  if (!file || !Number.isSafeInteger(file.size) || file.size <= 0 || file.size > MAX_TRANSFER_BYTES)
    throw new Error('Choose a nonempty text file no larger than 1 MiB.');
  const full = await file.arrayBuffer();
  if (full.byteLength !== file.size) throw new Error('The selected file changed. Select it again.');
  const bytes = new Uint8Array(full);
  const enc = bytes[0] === 0xff && bytes[1] === 0xfe ? 'utf-16le'
    : bytes[0] === 0xfe && bytes[1] === 0xff ? 'utf-16be' : 'utf-8';
  let text;
  try { text = new TextDecoder(enc, {fatal: true}).decode(bytes); }
  catch { throw new Error('Text encoding is unsupported. Use UTF-8 or UTF-16 with a BOM.'); }
  if (text.length > MAX_SOURCE || /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/.test(text))
    throw new Error('The file is not supported text or exceeds the schema limit.');
  return text;
}

export function validateTransferDbml(text) {
  if (typeof text !== 'string' || text.length > MAX_SOURCE) throw new Error('The schema exceeds the source limit.');
  const result = parseDiagram(text, {locateIssue: true});
  if (!result.ok) throw new Error(result.line ? 'DBML could not be parsed near line ' + result.line + '.' : 'DBML could not be parsed.');
  if (result.tables.length === 0 || result.tables.length > 500)
    throw new Error('The file must describe between 1 and 500 tables.');
  return {tables:result.tables.length, links:result.links.length};
}
