'use strict';
// Loads the built release/main.js with a stand-in Obsidian, with and without other plugins
// already owning the .dbml extension or the generic ```dbml fence.
const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');
const path = require('node:path');
const { containsLocalPath } = require('../release-path-check.cjs');
const source = fs.readFileSync(path.resolve(__dirname, '../release/main.js'), 'utf8');

function load({ extensionTaken = false, fenceTaken = false } = {}) {
  const state = { views: [], extensions: [], fences: [], notices: [] };
  class Plugin {
    addSettingTab() {} addCommand() {} registerEvent() {} register() {}
    async loadData() { return {}; } async saveData() {}
    registerView(type) { state.views.push(type); }
    registerExtensions(ext, type) {
      if (extensionTaken) throw new Error('An existing handler already owns dbml');
      state.extensions.push([...ext, type]);
    }
    registerMarkdownCodeBlockProcessor(lang) {
      if (lang === 'dbml' && fenceTaken) throw new Error('Code block processor for dbml is already registered');
      state.fences.push(lang);
    }
  }
  class Notice { constructor(m) { state.notices.push(m); } }
  const module = { exports: {} };
  vm.runInNewContext(source, { module, exports: module.exports, require(n) {
    assert.equal(n, 'obsidian');
    return { Plugin, Notice, PluginSettingTab: class {}, Modal: class {}, FuzzySuggestModal: class {}, TFile: class {},
      TFolder: class {}, FileView: class {}, ItemView: class {}, MarkdownRenderChild: class {} };
  } }, { timeout: 4000 });
  const plugin = new (module.exports.default ?? module.exports)();
  plugin.app = { vault: { on: () => ({}), getAbstractFileByPath: () => null },
    workspace: { on: () => ({}), onLayoutReady() {}, getLeavesOfType: () => [] } };
  plugin.onload();
  return state;
}

test('alone, DBML Layout opens .dbml files and renders both fences', () => {
  const s = load();
  assert.deepEqual(s.views, ['dbml-layout-view']);
  assert.deepEqual(s.extensions, [['dbml', 'dbml-layout-view']]);
  assert.deepEqual(s.fences, ['dbml-layout', 'dbml']);
  assert.deepEqual(s.notices, []);
});

test('if another plugin owns .dbml, loading still succeeds and says what still works', () => {
  const s = load({ extensionTaken: true });
  assert.deepEqual(s.extensions, []);
  assert.deepEqual(s.fences, ['dbml-layout', 'dbml']);
  assert.equal(s.notices.length, 1);
  assert.match(s.notices[0], /another plugin handles them/);
});

test('if another plugin renders ```dbml, keep only the dbml-layout fence', () => {
  const s = load({ fenceTaken: true });
  assert.deepEqual(s.fences, ['dbml-layout']);
  assert.deepEqual(s.extensions, [['dbml', 'dbml-layout-view']]);
});

test('the built main.js carries the dependency notices and only imports obsidian', () => {
  assert.match(source, /DBML Layout bundled dependency notices \(not a license for DBML Layout\)/);
  for (const name of ['@dbml/parse@13.1.1 (Apache-2.0)', 'lodash-es@4.18.1 (MIT)', 'luxon@3.7.2 (MIT)', 'pathe@2.0.3 (MIT)']) assert.ok(source.includes(name), name);
  // Top-level require calls only; lodash's guarded `freeModule.require("util")` probe is not an import.
  const requires = [...source.matchAll(/(?<![.\w])require\(["']([^"']+)["']\)/g)].map(m => m[1]);
  assert.deepEqual([...new Set(requires)], ['obsidian']);
});

test('the built main.js contains no local machine paths', () => {
  assert.equal(containsLocalPath(source), false);
});
