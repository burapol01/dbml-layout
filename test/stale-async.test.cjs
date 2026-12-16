'use strict';
// Late async results must not act after they are stale (independent review of 9cc47ee, F1 and F4).
// Loads the built release/main.js with a stand-in Obsidian whose reads and view-state changes can
// be held and released in any order. These are mock-host results: they show what the plugin does
// with each ordering, not which orderings Obsidian itself produces.
const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const bundle = require('node:fs').readFileSync(require.resolve('../release/main.js'), 'utf8');
const flush = async (n = 4) => { for (let i = 0; i < n; i++) await new Promise(r => setImmediate(r)); };
const held = () => { let resolve, reject; const p = new Promise((a, b) => { resolve = a; reject = b; }); return { p, resolve, reject }; };

class Element extends EventTarget {
  constructor(doc, tag) {
    super();
    Object.assign(this, { ownerDocument: doc, tag, children: [], style: {}, dataset: {}, value: '', className: '',
      clientWidth: 320, clientHeight: 500, offsetHeight: 60, scrollLeft: 0, scrollTop: 0 });
  }
  setAttribute(k, v) { this[k] = v; }
  removeAttribute(k) { delete this[k]; }
  get classList() { const el = this; return { add: c => { el.className = (el.className + ' ' + c).trim(); },
    remove: c => { el.className = el.className.split(' ').filter(x => x !== c).join(' '); },
    contains: c => el.className.split(' ').includes(c), toggle() {} }; }
  append(...c) { this.children.push(...c); }
  replaceChildren(...c) { this.children = c; }
  focus() { this.ownerDocument.activeElement = this; }
  setPointerCapture() {} hasPointerCapture() { return false; }
  all() { return [this, ...this.children.flatMap(c => c.all())]; }
  text() { return this.all().map(e => e.textContent ?? '').filter(Boolean).join(' | '); }
}
class TFolder { constructor(path) { this.path = path; this.children = []; } }
class TFile {
  constructor(path, text) { Object.assign(this, { path, text, name: path.split('/').pop(), extension: 'dbml', stat: { size: text.length } }); }
}

function host() {
  const win = Object.assign(new EventTarget(), { AbortController, setTimeout, clearTimeout });
  const doc = { defaultView: win, createElement: t => new Element(doc, t), createElementNS: (_, t) => new Element(doc, t) };
  win.document = doc;
  require('./inline-dom.cjs').install(Element, win);
  const h = { files: new Map(), vaultEvents: {}, loads: [], notices: [], fences: {}, reads: [], superStates: [] };
  h.data = {};
  // loadData: the first call (settings, at onload) answers at once; later calls can be held.
  h.loadData = () => Promise.resolve(h.copy());
  const vault = {
    getAbstractFileByPath: p => h.files.get(p) ?? null,
    getAllLoadedFiles: () => [...h.files.values()], getRoot: () => new TFolder('/'),
    async cachedRead(f) { return f.text; },
    async read(f) { h.reads.push(f.path); return f.text; },
    on(ev, cb) { (h.vaultEvents[ev] ||= []).push(cb); return { ev, cb }; },
  };
  class Component {
    constructor() { this._events = []; }
    registerEvent(e) { this._events.push(e); }
    register() {}
    addChild(c) { c.load?.(); return c; }
  }
  class Plugin extends Component {
    registerView(_, f) { h.factory = f; }
    registerExtensions() {}
    addSettingTab() {} addCommand() {}
    loadData() { return h.loadData(); }
    async saveData(d) { h.data = JSON.parse(JSON.stringify(d)); }
    registerMarkdownCodeBlockProcessor(lang, fn) { h.fences[lang] = fn; }
  }
  class MarkdownRenderChild extends Component {
    constructor(el) { super(); this.containerEl = el; }
    load() { h.lastChild = this; return this.onload?.(); }
    unload() { this.onunload?.(); }
  }
  // FileView stand-in: each setState can be held until the test releases it.
  class FileView {
    constructor(leaf) { this.leaf = leaf; this.app = leaf.app; this.contentEl = doc.createElement('div'); }
    async setState(state) {
      const gate = h.gateNext ? h.gateNext(state.file) : null;
      h.superStates.push(state.file);
      await this.onUnloadFile?.();
      if (gate) await gate;
      // Like Obsidian's FileView, report the loaded file afterwards (h.lateOnLoadFile), so a late
      // callback for an older request is exercised too.
      if (h.lateOnLoadFile) { const f = h.files.get(state.file); if (f) await this.onLoadFile?.(f); }
    }
    async onClose() { h.superCloses = (h.superCloses ?? 0) + 1; }
  }
  const module = { exports: {} };
  const context = vm.createContext({ module, exports: module.exports, require(n) {
    assert.equal(n, 'obsidian');
    return { Plugin, PluginSettingTab: class {}, Modal: class { open() {} close() {} }, FuzzySuggestModal: class {},
      TFile, TFolder, FileView, ItemView: FileView, MarkdownRenderChild, Notice: class { constructor(m) { h.notices.push(m); } } };
  } });
  vm.runInContext(bundle, context);
  // Plugin data as Obsidian hands it over: plain objects of the plugin's own realm.
  const parse = vm.runInContext('JSON.parse', context);
  h.copy = () => parse(JSON.stringify(h.data));
  const plugin = h.plugin = new module.exports.default();
  plugin.app = { vault, workspace: { onLayoutReady: f => f(), on: () => ({}), getLeavesOfType: () => h.leaves ?? [], async revealLeaf() {} } };
  h.add = (path, text) => { const f = new TFile(path, text); h.files.set(path, f); return f; };
  h.fire = (ev, ...args) => { for (const cb of h.vaultEvents[ev] ?? []) cb(...args); };
  return { h, doc };
}

const SOURCE = 'Table users {\n  id int [pk]\n}\nTable posts {\n  id int [pk]\n  user_id int\n}\nRef: posts.user_id > users.id\n';

async function linkedPreview() {
  const { h, doc } = host();
  h.add('t.dbml', SOURCE);
  h.plugin.onload();
  await h.plugin.displayPrefsReady;
  // From here on, layout reads wait for the test.
  const gate = held();
  h.loadData = () => gate.p.then(() => h.copy());
  const el = doc.createElement('div');
  h.fences['dbml-layout']('file: t.dbml', el, { sourcePath: 'note.md', addChild: c => { h.child = c; c.load(); } });
  await flush();
  assert.match(el.text(), /Loading DBML preview/, 'the layout read is pending');
  return { h, el, gate };
}

test('F1 linked preview: no render or warning after the child is unloaded mid-read', async () => {
  const { h, el, gate } = await linkedPreview();
  h.child.unload();
  const before = el.text();
  gate.resolve();
  await flush(8);
  assert.equal(el.text(), before, 'nothing drawn into the unloaded block');
  assert.doesNotMatch(el.text(), /damaged|couldn’t be read/);
  assert.ok(!el.all().some(e => /dbml-shell/.test(e.className)), 'no diagram shell');
});

test('F1 linked preview: a deleted file keeps its "not found" notice when the old read finishes', async () => {
  const { h, el, gate } = await linkedPreview();
  const file = h.files.get('t.dbml');
  h.files.delete('t.dbml');
  h.fire('delete', file);
  await flush();
  assert.match(el.text(), /Linked DBML file not found/);
  gate.resolve();
  await flush(8);
  assert.match(el.text(), /Linked DBML file not found/);
  assert.doesNotMatch(el.text(), /damaged|couldn’t be read|Read-only/);
});

test('F1 linked preview: turning the plugin off mid-read leaves no render or damage warning', async () => {
  const { h, el, gate } = await linkedPreview();
  h.plugin.onunload();
  const before = el.text();
  gate.resolve();
  await flush(8);
  assert.equal(el.text(), before);
  assert.doesNotMatch(el.text(), /damaged|couldn’t be read/);
});

test('F1 linked preview: a genuine layout read failure while current still renders, with the read warning', async () => {
  const { el, gate } = await linkedPreview();
  gate.reject(new Error('disk said no'));
  await flush(8);
  assert.match(el.text(), /Saved layout data couldn’t be read/);
  assert.match(el.text(), /t\.dbml · Read-only/);
});

test('F1 linked preview: control — the same held read, resolved while current, renders the diagram', async () => {
  const { el, gate } = await linkedPreview();
  gate.resolve();
  await flush(8);
  assert.match(el.text(), /t\.dbml · Read-only/);
  assert.doesNotMatch(el.text(), /damaged|couldn’t be read/);
});

async function view() {
  const { h } = host();
  h.add('a.dbml', SOURCE); h.add('b.dbml', SOURCE); h.add('c.dbml', SOURCE); h.add('d.dbml', SOURCE);
  h.plugin.onload();
  await h.plugin.displayPrefsReady;
  const gates = {};
  h.gateNext = file => (gates[file] = held()).p;
  const leaf = { app: h.plugin.app };
  const v = h.factory(leaf);
  return { h, v, gates };
}

test('F4 view state: B requested after A wins even if A’s host step finishes last', async () => {
  const { h, v, gates } = await view();
  const a = v.setState({ file: 'a.dbml' }, {});
  const b = v.setState({ file: 'b.dbml' }, {});
  await flush();
  gates['b.dbml'].resolve(); await b; await flush(8);
  gates['a.dbml'].resolve(); await a; await flush(8);
  assert.deepEqual(JSON.parse(JSON.stringify(v.getState())), { path: 'b.dbml', file: 'b.dbml' });
  assert.deepEqual(h.reads, ['b.dbml'], 'only the newest file is read');
});

test('F4 view state: a request pending across disable, close and re-enable does not load', async () => {
  const { h, v, gates } = await view();
  const c = v.setState({ file: 'c.dbml' }, {});
  await flush();
  h.plugin.onunload();
  v.release();
  await v.onClose(); await v.onClose();
  h.plugin.onload(); await h.plugin.displayPrefsReady;
  gates['c.dbml'].resolve(); await c; await flush(8);
  assert.deepEqual(h.reads, [], 'the released view never loads the old request');
});

test('F4 view state: closing before the host step finishes stops the load', async () => {
  const { h, v, gates } = await view();
  const d = v.setState({ file: 'd.dbml' }, {});
  await flush();
  await v.onClose();
  gates['d.dbml'].resolve(); await d; await flush(8);
  assert.deepEqual(h.reads, []);
});

test('F4 view state: control — an undelayed request loads its file', async () => {
  const { h, v, gates } = await view();
  const a = v.setState({ file: 'a.dbml' }, {});
  await flush();
  gates['a.dbml'].resolve(); await a; await flush(8);
  assert.deepEqual(h.reads, ['a.dbml']);
  assert.equal(v.getState().path, 'a.dbml');
});

// ---- HOLD review of bf76d86: a late onLoadFile must not move the path; renames are followed ----

async function lateView() { const r = await view(); r.h.lateOnLoadFile = true; return r; }
const state = v => JSON.parse(JSON.stringify(v.getState()));

test('F4 late onLoadFile: A then B, B finishes first, A’s host callback last → content and path stay B', async () => {
  const { h, v, gates } = await lateView();
  const a = v.setState({ file: 'a.dbml' }, {}), b = v.setState({ file: 'b.dbml' }, {});
  await flush();
  gates['b.dbml'].resolve(); await b; await flush(8);
  gates['a.dbml'].resolve(); await a; await flush(8);
  assert.deepEqual(h.reads, ['b.dbml']);
  assert.deepEqual(state(v), { path: 'b.dbml', file: 'b.dbml' });
});

test('F4 late onLoadFile: a request pending across release, two closes and re-enable leaves the path alone', async () => {
  const { h, v, gates } = await lateView();
  const a = v.setState({ file: 'a.dbml' }, {}); await flush();
  gates['a.dbml'].resolve(); await a; await flush(8);
  const c = v.setState({ file: 'c.dbml' }, {}); await flush();
  h.plugin.onunload(); v.release(); await v.onClose(); await v.onClose();
  h.plugin.onload(); await h.plugin.displayPrefsReady;
  gates['c.dbml'].resolve(); await c; await flush(8);
  assert.deepEqual(h.reads, ['a.dbml']);
  assert.equal(state(v).path, 'a.dbml', 'kept for workspace restoration');
});

test('F4 late onLoadFile: closing before the host finishes leaves the path alone', async () => {
  const { h, v, gates } = await lateView();
  const d = v.setState({ file: 'd.dbml' }, {}); await flush();
  await v.onClose();
  gates['d.dbml'].resolve(); await d; await flush(8);
  assert.deepEqual(h.reads, []);
  assert.equal(state(v).path, '');
});

test('F4 control: a host-initiated onLoadFile with no request in flight still sets the path', async () => {
  const { v } = await lateView();
  await v.onLoadFile(new TFile('x.dbml', SOURCE));
  assert.equal(state(v).path, 'x.dbml');
});

test('rename while open: the tab follows the moved file for workspace restoration and says to reopen before saving', async () => {
  const { h, v, gates } = await view();
  h.leaves = [{ view: v }];
  const a = v.setState({ file: 'a.dbml' }, {}); await flush();
  gates['a.dbml'].resolve(); await a; await flush(8);
  const f = h.files.get('a.dbml');
  h.files.delete('a.dbml'); f.path = 'lab/moved.dbml'; f.name = 'moved.dbml'; h.files.set(f.path, f);
  h.fire('rename', f, 'a.dbml');
  await flush(8);
  assert.deepEqual(state(v), { path: 'lab/moved.dbml', file: 'lab/moved.dbml' });
  assert.ok(h.notices.some(n => /moved\.dbml was renamed while open\. Close and reopen its tab/.test(n)), JSON.stringify(h.notices));
  assert.ok(!h.notices.some(n => /moved with it/.test(n)), 'no claim about positions before the store result');
});

test('rename control: renaming another file leaves the open tab alone and shows no reopen notice', async () => {
  const { h, v, gates } = await view();
  h.leaves = [{ view: v }];
  const a = v.setState({ file: 'a.dbml' }, {}); await flush();
  gates['a.dbml'].resolve(); await a; await flush(8);
  const f = h.files.get('b.dbml'); h.files.delete('b.dbml'); f.path = 'b2.dbml'; h.files.set(f.path, f);
  h.fire('rename', f, 'b.dbml'); await flush(8);
  assert.equal(state(v).path, 'a.dbml');
  assert.ok(!h.notices.some(n => /renamed while open/.test(n)));
});

// ---- HOLD review (F7 follow-up): own-file damage → the editor shows the default layout, as its notice says ----

async function openWith(data) {
  const { h } = host(); h.add('a.dbml', SOURCE); h.data = data;
  h.plugin.onload(); await h.plugin.displayPrefsReady;
  const v = h.factory({ app: h.plugin.app }); await v.setState({ file: 'a.dbml' }, {}); await flush(12);
  // The mock DOM's setAttribute sets a property, so data-table is e['data-table'].
  const card = t => v.contentEl.all().find(e => (e.dataset?.table ?? e['data-table']) === t && e.style?.left);
  return { h, v, at: t => { const c = card(t); assert.ok(c, 'card for ' + t + ' rendered'); return [c.style.left, c.style.top]; } };
}
const SAVED = () => ({ dbmlLayoutV1: { version: 1, files: { 'f:a.dbml': { 't:["public","users"]': { x: 1234, y: 777 } } } } });

test('F7 follow-up: damaged label data for this file → default layout in the editor, matching the notice and the preview', async () => {
  const data = SAVED(); data.dbmlEdgeLabelsV1 = { 'not-a-file': { ['r:' + JSON.stringify(['posts', ['user_id'], 'users', ['id'], ''])]: 0.5 } };
  const { h, at } = await openWith(data);
  assert.ok(h.notices.some(n => /uses the default layout/.test(n)), JSON.stringify(h.notices));
  assert.notDeepEqual(at('users'), ['1234px', '777px'], 'saved positions not shown');
  assert.deepEqual(at('users'), ['24px', '48px'], 'default layout position');
  assert.deepEqual(h.data, data, 'stored data unchanged');
});

test('F7 follow-up control: undamaged data → saved positions shown, no notice', async () => {
  const { h, at } = await openWith(SAVED());
  assert.deepEqual(at('users'), ['1234px', '777px']);
  assert.deepEqual(h.notices, []);
});

test('F1 follow-up: a new delete event after the plugin is turned off does not rewrite the block', async () => {
  const { h, el, gate } = await linkedPreview();
  gate.resolve(); await flush(8);
  assert.match(el.text(), /t\.dbml · Read-only/);
  h.plugin.onunload();
  const before = el.text(), file = h.files.get('t.dbml');
  h.files.delete('t.dbml'); h.fire('delete', file); await flush(8);
  assert.equal(el.text(), before);
  assert.doesNotMatch(el.text(), /Linked DBML file not found/);
});

test('F1 follow-up control: while enabled, a delete event shows "not found"', async () => {
  const { h, el, gate } = await linkedPreview();
  gate.resolve(); await flush(8);
  const file = h.files.get('t.dbml');
  h.files.delete('t.dbml'); h.fire('delete', file); await flush(8);
  assert.match(el.text(), /Linked DBML file not found/);
});
