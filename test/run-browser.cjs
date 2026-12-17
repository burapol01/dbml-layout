'use strict';
// Runs every Chromium suite and regression check against release/ on synthetic schemas.
// Needs `npm run build` first, a local Chrome, and playwright-core on NODE_PATH.
// Usage: node test/run-browser.cjs [out dir]
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const root = path.join(__dirname, '..');
const out = path.resolve(process.argv[2] || fs.mkdtempSync(path.join(os.tmpdir(), 'dbml-browser-')));
fs.mkdirSync(out, { recursive: true });
const big = path.join(__dirname, 'fixtures', 'club62.dbml');
const harness = path.join(__dirname, 'browser'); // suites load index.html from here
const args = {
  'toggle-r43': [big], 'zoom-flow-r44': [big], 'layers-r45': [big],
  'beautiful-metrics-r40': [harness, big, path.join(out, 'beautiful-metrics.png')],
  'flow-stop-r40': [harness, big], 'flow-overlay-r42': [harness, big, 'Users'],
};
const suites = [
  ...fs.readdirSync(path.join(__dirname, 'browser')).filter(f => f.endsWith('.cjs')).map(f => path.join('test/browser', f)),
  ...fs.readdirSync(path.join(__dirname, 'regression')).filter(f => /^check-r\d+\.cjs$/.test(f)).map(f => path.join('test/regression', f)),
];
let failed = 0;
for (const suite of suites) {
  const name = path.basename(suite, '.cjs');
  const run = spawnSync(process.execPath, [path.join(root, suite), ...(args[name] || [])], {
    cwd: harness, encoding: 'utf8', timeout: 300000, env: { ...process.env, RT_OUT: out },
  });
  const log = (run.stdout || '') + (run.stderr || '');
  fs.writeFileSync(path.join(out, name + '.log'), log);
  const ok = run.status === 0;
  if (!ok) failed++;
  console.log((ok ? 'PASS ' : 'FAIL ') + suite + (ok ? '' : '  ' + log.trim().split('\n').slice(-16).join('\n').slice(0, 3500)));
}
console.log(failed ? failed + ' of ' + suites.length + ' failed' : 'all ' + suites.length + ' passed', '· logs in', out);
process.exitCode = failed ? 1 : 0;
