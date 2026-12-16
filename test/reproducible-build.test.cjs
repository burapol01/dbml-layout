'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const { spawnSync } = require('node:child_process');

const root = path.resolve(__dirname, '..');
const digest = file => crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');

test('build output is identical with symlinked and copied dependencies', t => {
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'dbml-repro-build-'));
  t.after(() => fs.rmSync(temp, { recursive: true, force: true }));
  const actualModules = fs.realpathSync(path.join(root, 'node_modules'));
  const projects = ['symlink', 'copy'].map(name => path.join(temp, name));
  for (const dir of projects) {
    fs.mkdirSync(path.join(dir, 'test'), { recursive: true });
    for (const file of ['build.cjs', 'release-path-check.cjs', 'manifest.json', 'styles.css', 'LICENSE'])
      fs.copyFileSync(path.join(root, file), path.join(dir, file));
    for (const folder of ['src', 'vendor-notices'])
      fs.cpSync(path.join(root, folder), path.join(dir, folder), { recursive: true });
  }
  fs.symlinkSync(actualModules, path.join(projects[0], 'node_modules'), 'dir');
  fs.cpSync(actualModules, path.join(projects[1], 'node_modules'), { recursive: true });
  const outputs = projects.map(dir => {
    const run = spawnSync(process.execPath, ['build.cjs'], { cwd: dir, encoding: 'utf8' });
    assert.equal(run.status, 0, run.stderr || run.stdout);
    return path.join(dir, 'release/main.js');
  });
  const hashes = outputs.map(digest);
  console.log(`reproducible main.js SHA-256: ${hashes[0]} = ${hashes[1]}`);
  assert.equal(hashes[0], hashes[1]);
  const bundle = fs.readFileSync(outputs[0], 'utf8');
  assert.match(bundle, /^\/\/ node_modules\/@dbml\/parse\//m);
  assert.match(bundle, /^\/\/ src\/plugin\.mjs$/m);
  assert.ok(bundle.endsWith(fs.readFileSync(path.join(root, 'LICENSE'), 'utf8') + '*/\n'));
});
