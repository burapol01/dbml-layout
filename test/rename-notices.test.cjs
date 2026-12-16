'use strict'
const test = require('node:test')
const assert = require('node:assert/strict')
const { createRenameNoticeHandler } = require('../src/rename-notices.cjs')

const eventLoop = () => new Promise(resolve => setImmediate(resolve))
function setup(rename) { return createRenameNoticeHandler({ rename }) }

test('damaged-data rename reports exact Notice text', async () => {
  const notify = setup(async () => ({ status: 'damaged', affected: ['old.dbml'] }))
  assert.equal((await notify({ path: 'new.dbml' }, 'old.dbml')).message,
    'Saved positions for old.dbml weren’t moved to new.dbml because saved layout data is damaged. That data was left unchanged.')
})

test('destination collision reports exact Notice text', async () => {
  const notify = setup(async () => ({ status: 'unchanged', skipped: ['old.dbml'], affected: ['old.dbml'] }))
  assert.equal((await notify({ path: 'new.dbml' }, 'old.dbml')).message,
    'Saved positions for new.dbml already existed, so the old positions for old.dbml were kept separately and not applied.')
})

test('a rename that stopped before writing reports "Nothing was changed"', async () => {
  const notify = setup(async () => { throw new Error('DBML file moved or replaced; reopen the diagram before saving') })
  const r = await notify({ path: 'new.dbml' }, 'old.dbml')
  assert.equal(r.status, 'failed')
  assert.equal(r.message, 'Saved positions couldn’t be moved to new.dbml. Nothing was changed.')
})

test('an unconfirmed write (written, read-back failed) never claims "Nothing was changed"', async () => {
  const { UnconfirmedWrite } = require('../src/layout-store.cjs')
  for (const reason of ['HOST_WRITE_FAILED', 'HOST_READBACK_INVALID_OR_UNAVAILABLE', 'READBACK_MISMATCH']) {
    const notify = setup(async () => { throw new UnconfirmedWrite(reason) })
    const r = await notify({ path: 'lab/moved.dbml' }, 'lab/good.dbml')
    assert.equal(r.status, 'unconfirmed', reason)
    assert.equal(r.message, 'Couldn’t confirm whether saved positions moved to moved.dbml. Check the saved layout before retrying.', reason)
  }
})

test('end to end with the real store: record moved, read-back fails → unconfirmed notice; data kept at the destination', async () => {
  const { createLayoutStore } = require('../src/layout-store.cjs')
  let data = { keep: 1, dbmlLayoutV1: { version: 1, files: { 'f:lab/good.dbml': { 't:["users"]': { x: 42, y: 33 } } } } }, writes = 0, failRead = false
  const store = createLayoutStore({
    loadData: async () => { if (failRead) throw new Error('simulated read-back failure'); return structuredClone(data) },
    saveData: async v => { writes++; data = structuredClone(v); failRead = true } })
  const notify = setup((file, oldPath) => store.rename(oldPath, file.path))
  const r = await notify({ path: 'lab/moved.dbml' }, 'lab/good.dbml')
  assert.equal(writes, 1)
  assert.deepEqual(Object.keys(data.dbmlLayoutV1.files), ['f:lab/moved.dbml'], 'the write did happen')
  assert.equal(data.keep, 1)
  assert.equal(r.status, 'unconfirmed')
  assert.doesNotMatch(r.message, /Nothing was changed/)
})

test('success, unchanged and extension changes report no Notice', async () => {
  for (const status of [{ status: 'host-confirmed', skipped: [] }, { status: 'unchanged', skipped: [] }]) {
    const notify = setup(async () => status)
    assert.equal((await notify({ path: 'new.dbml' }, 'old.dbml')).message, undefined)
  }
  const notify = setup(async () => ({ status: 'unchanged', skipped: [] }))
  assert.equal((await notify({ path: 'new.txt' }, 'old.dbml')).message, undefined)
})

test('folder collision and child events yield one folder Notice', async () => {
  let calls = 0
  const notify = setup(async (_file, oldPath, isFolder) => {
    calls++
    assert.equal(oldPath, 'old')
    assert.equal(isFolder, true)
    return { status: 'unchanged', skipped: ['old/a.dbml', 'old/b.dbml'], affected: ['old/a.dbml', 'old/b.dbml'] }
  })
  const parent = notify({ path: 'new' }, 'old', true)
  const child = notify({ path: 'new/a.dbml' }, 'old/a.dbml')
  const [result] = await Promise.all([parent, child])
  assert.equal(result.message, 'Saved positions for new already existed, so the old positions for old were kept separately and not applied (2 files affected).')
  assert.equal((await notify({ path: 'new/b.dbml' }, 'old/b.dbml')).status, 'suppressed')
  await eventLoop()
  assert.equal(calls, 1)
})

test('folder move with child event and no collisions reports no Notice', async () => {
  let calls = 0
  const notify = setup(async () => { calls++; return { status: 'host-confirmed', skipped: [], affected: ['old/a.dbml'] } })
  await Promise.all([notify({ path: 'new' }, 'old', true), notify({ path: 'new/a.dbml' }, 'old/a.dbml')])
  assert.equal(calls, 1)
})

test('folder damage reports folder names and affected file count', async () => {
  const notify = setup(async () => ({ status: 'damaged', affected: ['old/a.dbml', 'old/b.dbml'] }))
  assert.equal((await notify({ path: 'new' }, 'old', true)).message,
    'Saved positions for old weren’t moved to new because saved layout data is damaged (2 files affected). That data was left unchanged.')
})
