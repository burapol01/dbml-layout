'use strict';
// Build the installable assets into release/: main.js, manifest.json, styles.css.
// Root manifest.json and styles.css are canonical; src/ is the only code source.
const fs = require('node:fs');
const path = require('node:path');
const { buildSync } = require('esbuild');
const { containsLocalPath } = require('./release-path-check.cjs');

fs.mkdirSync('release', { recursive: true });
const report = buildSync({
  entryPoints: ['src/plugin.mjs'], outfile: 'release/main.js', bundle: true, format: 'cjs', platform: 'browser',
  target: 'es2022', external: ['obsidian'], nodePaths: [path.resolve('node_modules')], preserveSymlinks: true, legalComments: 'eof',
  metafile: true, logLevel: 'error',
}).metafile;
const output = report.outputs['release/main.js'];
if (!output || output.imports.some(x => x.path !== 'obsidian' || !x.external)) throw new Error('Unexpected external imports');
const libs = Object.keys(report.inputs).filter(x => !x.startsWith('src/'));
if (!libs.every(x => /(^|\/)node_modules\/(@dbml\/parse|lodash-es|luxon|pathe)\//.test(x))) throw new Error('Unexpected bundle dependency');
console.log('Built JS; one external Obsidian import, approved bundle dependency paths only.');

// Obsidian installs the built assets, not this repository: carry the dependency notices in main.js.
// Refuse silent lockfile or license drift.
const noticeSources = [
  ['@dbml/parse', 'Apache-2.0', 'dbml-parse-LICENSE', 'LICENSE'],
  ['lodash-es', 'MIT', 'lodash-es-LICENSE', 'LICENSE'],
  ['luxon', 'MIT', 'luxon-LICENSE.md', 'LICENSE.md'],
  ['pathe', 'MIT', 'pathe-LICENSE', 'LICENSE'],
];
const section = noticeSources.map(([name, license, localName, upstreamName]) => {
  const pkg = JSON.parse(fs.readFileSync('node_modules/' + name + '/package.json', 'utf8'));
  const local = fs.readFileSync('vendor-notices/' + localName, 'utf8');
  const installed = fs.readFileSync('node_modules/' + name + '/' + upstreamName, 'utf8');
  if (pkg.license !== license || local !== installed || !local.trim() || local.includes('*/')) throw new Error('Review third-party notice for ' + name);
  return name + '@' + pkg.version + ' (' + license + ')\n' + local;
}).join('\n\n');
fs.appendFileSync('release/main.js', '\n/* DBML Layout bundled dependency notices (not a license for DBML Layout)\n' + section + '\n*/\n');
// Carry the project MIT notice in the downloaded bundle as well as in the source archive.
const projectLicense = fs.readFileSync('LICENSE', 'utf8');
if (!projectLicense.startsWith('MIT License\n') || projectLicense.includes('*/')) throw new Error('Invalid project license text');
fs.appendFileSync('release/main.js', '\n/* DBML Layout project license\n' + projectLicense + '*/\n');
const bundle = fs.readFileSync('release/main.js', 'utf8');
if (containsLocalPath(bundle))
  throw new Error('Release bundle contains a local filesystem path');
for (const name of ['manifest.json', 'styles.css']) fs.copyFileSync(name, 'release/' + name);

// Browser test harness bundle of the view (test-only, not shipped).
buildSync({ entryPoints: ['src/view.mjs'], outfile: 'test/view-bundle.js', bundle: true, format: 'iife', globalName: 'DBMLView', target: 'es2022', preserveSymlinks: true, logLevel: 'error' });
