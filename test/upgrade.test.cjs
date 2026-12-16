'use strict'
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { bindObsidianDbmlLayouts } = require('../src/binding.cjs')

const fixtures = path.join(__dirname, 'fixtures/upgrade')
const versions = [
  ['1.0.27', false], ['1.1.0', false], ['1.1.1', false],
  ['1.2.0-before-routes', false], ['1.2.0-with-routes', true], ['main', true]
]
const fileA = 'subfolder/orders.dbml', fileB = '資料/注文.dbml'
const tableA = '["sales","orders"]', tableB = '["顧客","注文"]'
const edge = '["orders",["customer_id"],"customers",["id"],""]'
const clone = value => JSON.parse(JSON.stringify(value))

function hostFor(seed) {
  let data = clone(seed), writes = 0
  const paths = new Map()
  class TFile { constructor(filePath) { this.path = filePath } }
  for (const file of [fileA, fileB]) paths.set(file, new TFile(file))
  const plugin = {
    app: { vault: { getAbstractFileByPath: p => paths.get(p) } },
    loadData: async () => clone(data),
    saveData: async value => { writes++; data = clone(value) }
  }
  return {
    plugin, TFile, paths,
    get data() { return data },
    get writes() { return writes }
  }
}

for (const [version, hasRoutes] of versions) {
  test(`upgrade fixture ${version}: read, save, and rename preserve all unrelated data`, async () => {
    const fixture = JSON.parse(fs.readFileSync(path.join(fixtures, `${version}.json`), 'utf8'))
    const h = hostFor(fixture), layouts = bindObsidianDbmlLayouts(h.plugin, h.TFile)
    assert.equal(h.writes, 0)
    for (const [file, table, position, label] of [
      [fileA, tableA, { x: 120, y: 90 }, .27],
      [fileB, tableB, { x: 260, y: 150 }, .68]
    ]) {
      const token = layouts.attach(h.paths.get(file))
      const read = await token.read([table], true)
      assert.deepEqual(read.positions.get(table), position, `${version} table position ${file}`)
      assert.equal(read.labels.get(edge), label, `${version} edge label ${file}`)
      assert.deepEqual(read.routes.get(edge), hasRoutes ? {
        points: [[120, 90], [180, 90], [180, 150], [260, 150]],
        sides: { from: 'R', to: 'L' },
        ends: [{ table: tableA, x: 120, y: 90 }, { table: tableB, x: 260, y: 150 }]
      } : undefined, `${version} hand-shaped route ${file}`)
      token.close()
    }
    const settings = await layouts.readSettings()
    assert.deepEqual({ folder: settings.folder, initialView: settings.initialView, markdownScroll: settings.markdownScroll },
      { folder: 'projects', initialView: 'actual', markdownScroll: 'canvas' }, `${version} display settings`)
    assert.equal(h.writes, 0, `${version} opening fixture wrote data`)

    const beforeSave = clone(h.data)
    const token = layouts.attach(h.paths.get(fileA))
    await token.move([tableA], [[tableA, { x: 999, y: 777 }]])
    token.close()
    const afterSave = h.data
    const expectedSave = clone(beforeSave)
    expectedSave.dbmlLayoutV1.files['f:' + fileA]['t:' + tableA] = { x: 999, y: 777 }
    assert.deepEqual(afterSave, expectedSave, `${version} Save Positions changed unrelated JSON values`)
    for (const section of Object.keys(beforeSave)) if (section !== 'dbmlLayoutV1')
      assert.equal(JSON.stringify(afterSave[section]), JSON.stringify(beforeSave[section]), `${version} Save Positions changed ${section}`)
    assert.equal(JSON.stringify(afterSave.dbmlLayoutV1.files['f:' + fileB]),
      JSON.stringify(beforeSave.dbmlLayoutV1.files['f:' + fileB]), `${version} Save Positions changed other file positions`)
    assert.equal(h.writes, 1, `${version} normal Save Positions write count`)

    const beforeRename = clone(h.data)
    const file = h.paths.get(fileA)
    const newPath = 'renamed/updated-orders.dbml'
    file.path = newPath
    h.paths.delete(fileA)
    h.paths.set(newPath, file)
    const renameResult = await layouts.rename(file, fileA)
    assert.equal(renameResult.status, 'host-confirmed', `${version} rename status`)
    const expectedRename = clone(beforeRename)
    const moveRecord = box => {
      if (box?.['f:' + fileA] === undefined) return
      box['f:' + newPath] = box['f:' + fileA]
      delete box['f:' + fileA]
    }
    moveRecord(expectedRename.dbmlLayoutV1?.files)
    moveRecord(expectedRename.dbmlEdgeLabelsV1)
    expectedRename.dbmlRoutesV1 ??= { version: 1, files: {} }
    moveRecord(expectedRename.dbmlRoutesV1.files)
    assert.deepEqual(h.data, expectedRename, `${version} rename changed unrelated JSON values`)
    assert.equal(JSON.stringify(h.data.otherPlugin), JSON.stringify(beforeRename.otherPlugin))
    assert.equal(JSON.stringify(h.data.dbmlLayoutSettingsV1), JSON.stringify(beforeRename.dbmlLayoutSettingsV1))
    layouts.dispose()
  })
}

function oldStore(commit) {
  const filename = path.join(fixtures, 'legacy-stores', commit + '.cjs')
  return { module: require(filename), cleanup() {} }
}

for (const [version, commit] of [['1.1.1', 'fecb6dc'], ['1.2.0-before-routes', 'f2c3b7f']]) {
  test(`downgrade to ${version}: routes ignored on read and preserved by old Save Positions`, async () => {
    const fixture = JSON.parse(fs.readFileSync(path.join(fixtures, 'main.json'), 'utf8'))
    const routes = clone(fixture.dbmlRoutesV1)
    const old = oldStore(commit)
    try {
      let data = clone(fixture), writes = 0
      const store = old.module.createLayoutStore({
        loadData: async () => clone(data),
        saveData: async next => { writes++; data = clone(next) }
      })
      const read = await store.read(fileA, [tableA], true)
      assert.deepEqual(read.positions.get(tableA), { x: 120, y: 90 })
      assert.equal(read.labels.get(edge), .27)
      assert.equal(read.routes, undefined, 'older store must ignore unknown route namespace')
      assert.equal(writes, 0, 'opening newer fixture must not write')
      await store.move(fileA, [tableA], [[tableA, { x: 515, y: 415 }]])
      assert.deepEqual(data.dbmlRoutesV1, routes, 'older Save Positions modified newer route namespace')
      assert.deepEqual(data.dbmlLayoutV1.files['f:' + fileA]['t:' + tableA], { x: 515, y: 415 })
      assert.deepEqual(data.dbmlLayoutV1.files['f:' + fileB], fixture.dbmlLayoutV1.files['f:' + fileB])
    } finally { old.cleanup() }
  })
}
