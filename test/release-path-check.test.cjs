'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { containsLocalPath } = require('../release-path-check.cjs');

test('detects Unix and Windows local absolute paths', () => {
  for (const text of ['/Users/x/project/file.js', '/home/x/project/file.js', 'C:\\Users\\x\\project\\file.js', '\\\\server\\share\\file.js']) {
    assert.equal(containsLocalPath(text, { homeDir: '/unrelated/home', username: 'other' }), true, text);
  }
});

test('detects module comments with relative parent or absolute paths', () => {
  assert.equal(containsLocalPath('// ../src/plugin.js', { homeDir: '/unrelated/home', username: 'other' }), true);
  assert.equal(containsLocalPath('// /opt/build/plugin.js', { homeDir: '/unrelated/home', username: 'other' }), true);
});

test('detects home folder and username as path segment', () => {
  assert.equal(containsLocalPath('source /Users/homeowner/project', { homeDir: '/Users/homeowner', username: 'dev' }), true);
  assert.equal(containsLocalPath('source path /dev/project/file', { homeDir: '/unrelated/home', username: 'dev' }), true);
  assert.equal(containsLocalPath('source path C:\\dev\\project', { homeDir: '/unrelated/home', username: 'dev' }), true);
  assert.equal(containsLocalPath('source path /dev', { homeDir: '/unrelated/home', username: 'dev' }), true);
});

test('ignores username as ordinary code or word', () => {
  assert.equal(containsLocalPath('const devMode = 1; "node"', { homeDir: '/unrelated/home', username: 'dev' }), false);
  assert.equal(containsLocalPath('const mode = "node";', { homeDir: '/unrelated/home', username: 'node' }), false);
});
