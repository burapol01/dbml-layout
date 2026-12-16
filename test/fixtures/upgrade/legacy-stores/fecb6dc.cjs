'use strict'

// Portable candidate for an Obsidian Plugin.loadData/saveData adapter.
// No source files, host registers, network, DOM, CLI, or static fixture paths.
const NS = 'dbmlLayoutV1'
const LABEL_NS = 'dbmlEdgeLabelsV1'
const LABEL_LIMIT = 2000
const LIMIT = 2000
const OBJECT = value => value !== null && typeof value === 'object'
  && [null, Object.prototype].includes(Object.getPrototypeOf(value))
const owns = (value, key) => Object.hasOwn(value, key)
const coordinate = n => Number.isFinite(n) ? (Object.is(n, -0) ? 0 : n) : undefined

class UnconfirmedWrite extends Error {
  constructor(reason) {
    super('Layout write not confirmed; reload before retrying.')
    this.name = 'UnconfirmedWrite'
    this.reason = reason
  }
}

function fileKey(file) {
  if (typeof file !== 'string' || file.length > 4096 || !/\.dbml$/i.test(file)
      || /[\\\x00-\x1f\x7f]/u.test(file) || file.split('/').some(s => !s || s === '.' || s === '..'))
    throw new TypeError('Expected the vault-relative DBML TFile.path')
  return 'f:' + file
}

function tableKey(table) {
  if (typeof table !== 'string' || !table.length || table.length > 1024
      || /[\x00-\x1f\x7f]/u.test(table))
    throw new TypeError('Expected a stable qualified table ID')
  return 't:' + table
}

function point(value) {
  if (!OBJECT(value) || Object.keys(value).length !== 2 || !owns(value, 'x') || !owns(value, 'y'))
    throw new TypeError('Expected x and y only')
  const x = coordinate(value.x)
  const y = coordinate(value.y)
  if (x === undefined || y === undefined) throw new TypeError('Expected finite coordinates')
  return { x, y }
}

function unpack(raw) {
  if (raw == null) raw = {}
  if (!OBJECT(raw)) throw new Error('Unsupported plugin data; not overwritten')
  if (!owns(raw, NS)) return { raw, files: {}, damagedFiles: new Set(), unscopedDamage: false, damaged: false }
  try {
    const box = raw[NS]
    if (!OBJECT(box) || Object.keys(box).length !== 2 || !owns(box, 'version')
        || box.version !== 1 || !owns(box, 'files') || !OBJECT(box.files))
      throw new Error()
    const files = {}
    const damagedFiles = new Set()
    let unscopedDamage = false
    for (const [f, record] of Object.entries(box.files)) {
      try {
        if (fileKey(f.slice(2)) !== f || !OBJECT(record) || Object.keys(record).length > LIMIT)
          throw new Error()
        files[f] = Object.fromEntries(Object.entries(record).map(([t, p]) => {
          if (tableKey(t.slice(2)) !== t) throw new Error()
          return [t, point(p)]
        }))
      } catch {
        if (f.startsWith('f:') && (()=>{try{return fileKey(f.slice(2))===f}catch{return false}})()) damagedFiles.add(f)
        else unscopedDamage = true
      }
    }
    return { raw, files, damagedFiles, unscopedDamage, damaged: damagedFiles.size > 0 || unscopedDamage }
  } catch {
    return { raw, files: {}, damagedFiles: new Set(), unscopedDamage: true, damaged: true }
  }
}

function labelKey(key) {
  if (typeof key !== 'string' || !key.startsWith('[') || key.length > 4096)
    throw new TypeError('Expected a stable relationship key')
  return 'r:' + key
}

function labelPosition(n) {
  if (!Number.isFinite(n) || n < 0 || n > 1) throw new TypeError('Expected a fraction along the line')
  return n
}

function validLabelRow(row) {
  if (!OBJECT(row) || Object.keys(row).length > LABEL_LIMIT) throw new Error('Invalid relationship label data')
  for (const [id, value] of Object.entries(row)) {
    if (labelKey(id.slice(2)) !== id) throw new Error('Invalid relationship label key')
    labelPosition(value)
  }
}

function labelDamage(raw, f) {
  if (!owns(raw, LABEL_NS)) return { own: false, other: false }
  const box = raw[LABEL_NS]
  if (!OBJECT(box)) return { own: true, other: true }
  let own = false, other = false
  for (const [key, row] of Object.entries(box)) {
    let scoped = false
    try { scoped = fileKey(key.slice(2)) === key } catch {}
    try { validLabelRow(row) }
    catch {
      if (!scoped) own = other = true
      else if (key === f) own = true
      else other = true
    }
  }
  return { own, other }
}

function readLabels(raw, f) {
  const box = owns(raw, LABEL_NS) ? raw[LABEL_NS] : {}
  if (!OBJECT(box)) throw new Error('Invalid relationship label data; not overwritten')
  const row = owns(box, f) ? box[f] : {}
  validLabelRow(row)
  return { box, row }
}

function sameData(a, b) {
  if (a === b) return true
  if (Array.isArray(a) || Array.isArray(b))
    return Array.isArray(a) && Array.isArray(b) && a.length === b.length
      && a.every((item, i) => sameData(item, b[i]))
  return OBJECT(a) && OBJECT(b) && Object.keys(a).length === Object.keys(b).length
    && Object.entries(a).every(([key, value]) => owns(b, key) && sameData(value, b[key]))
}

function createLayoutStore(host) {
  if (!host || typeof host.loadData !== 'function' || typeof host.saveData !== 'function')
    throw new TypeError('Expected a loadData/saveData host')
  let tail = Promise.resolve()
  function serial(fn) {
    const result = tail.then(fn)
    tail = result.catch(() => {})
    return result
  }

  async function persist(raw, expected, labels) {
    const payload = { ...raw, [NS]: { version: 1, files: expected } }
    if (labels !== undefined) payload[LABEL_NS] = labels
    // Snapshot before save: an adapter rewriting its input must not rewrite the expectation.
    const intended = JSON.parse(JSON.stringify(payload))
    try { await host.saveData(payload) }
    catch { throw new UnconfirmedWrite('HOST_WRITE_FAILED') }
    let observed
    try { observed = unpack(await host.loadData()).raw }
    catch { throw new UnconfirmedWrite('HOST_READBACK_INVALID_OR_UNAVAILABLE') }
    if (!sameData(intended, observed)) throw new UnconfirmedWrite('READBACK_MISMATCH')
    return { status: 'host-confirmed' }
  }

  return Object.freeze({
    async read(file, tableIds, includeLabels = false) {
      const f = fileKey(file)
      if (!Array.isArray(tableIds) || tableIds.length > LIMIT)
        throw new TypeError('Expected a bounded list of parsed table IDs')
      const keys = tableIds.map(tableKey)
      if (new Set(keys).size !== keys.length) throw new TypeError('Duplicate parsed table IDs')
      return serial(async () => {
        const { raw, files, damagedFiles, unscopedDamage } = unpack(await host.loadData())
        const labelsDamage = includeLabels ? labelDamage(raw, f) : { own: false, other: false }
        const ownDamage = unscopedDamage || damagedFiles.has(f) || labelsDamage.own
        const otherDamage = damagedFiles.size > (damagedFiles.has(f) ? 1 : 0)
          || (unscopedDamage && !ownDamage) || labelsDamage.other
        const result = { status: 'missing', positions: new Map(), hidden: 0,
          damaged: ownDamage ? 'this' : otherDamage ? 'other' : false }
        if (owns(files, f)) {
          result.status = 'restored'
          result.positions = new Map(keys.filter(t => owns(files[f], t))
            .map(t => [t.slice(2), { ...files[f][t] }]))
          result.hidden = Object.keys(files[f]).length - result.positions.size
        }
        if (includeLabels) {
          try {
            result.labels = new Map(Object.entries(readLabels(raw, f).row).map(([id, value]) => [id.slice(2), value]))
          } catch {
            // A broken label preference should not prevent opening the diagram or editing DBML.
            result.labels = null
            result.damaged = 'this'
          }
        }
        return result
      })
    },
    async move(file, tableIds, changes, labelChanges = []) {
      const f = fileKey(file)
      if (!Array.isArray(tableIds) || tableIds.length > LIMIT || !Array.isArray(changes)
          || changes.length > LIMIT)
        throw new TypeError('Expected parsed table IDs and move entries')
      const parsed = tableIds.map(tableKey)
      const allowed = new Set(parsed)
      if (allowed.size !== parsed.length) throw new TypeError('Duplicate parsed table IDs')
      const update = new Map()
      for (const pair of changes) {
        if (!Array.isArray(pair) || pair.length !== 2) throw new TypeError('Expected [table ID, point]')
        const key = tableKey(pair[0])
        if (!allowed.has(key) || update.has(key)) throw new TypeError('Unknown or duplicate moved table')
        update.set(key, point(pair[1]))
      }
      if (!Array.isArray(labelChanges) || labelChanges.length > LABEL_LIMIT)
        throw new TypeError('Expected relationship label updates')
      const labels = new Map()
      for (const pair of labelChanges) {
        if (!Array.isArray(pair) || pair.length !== 2) throw new TypeError('Expected [relationship key, fraction]')
        const id = labelKey(pair[0])
        if (labels.has(id)) throw new TypeError('Duplicate relationship label')
        labels.set(id, pair[1] === null ? null : labelPosition(pair[1]))
      }
      return serial(async () => {
        const { raw, files, damaged } = unpack(await host.loadData())
        if (damaged) throw new Error('Unsupported or damaged DBML layout data; not overwritten')
        const labelIssues = labelDamage(raw, f)
        if (labelIssues.own || labelIssues.other) throw new Error('Invalid relationship label data; not overwritten')
        try { readLabels(raw, f) }
        catch { throw new Error('Invalid relationship label data; not overwritten') }
        let expected = files
        let updatedLabels
        if (update.size) {
          const positions = { ...files[f], ...Object.fromEntries(update) }
          if (Object.keys(positions).length > LIMIT) throw new Error('Layout position limit reached')
          expected = { ...files, [f]: positions }
        }
        if (labels.size) {
          let parsed
          try { parsed = readLabels(raw, f) }
          catch { throw new Error('Invalid relationship label data; not overwritten') }
          const {box, row} = parsed
          const next = { ...row }
          for (const [id, value] of labels) {
            if (value === null) delete next[id]
            else next[id] = value
          }
          if (Object.keys(next).length > LABEL_LIMIT) throw new Error('Relationship label limit reached')
          if (!sameData(next, row)) {
            updatedLabels = { ...box }
            if (Object.keys(next).length) updatedLabels[f] = next
            else delete updatedLabels[f]
          }
        }
        return sameData(expected, files) && updatedLabels === undefined
          ? { status: 'unchanged' } : persist(raw, expected, updatedLabels)
      })
    },
    async reset(file) {
      const f = fileKey(file)
      return serial(async () => {
        const { raw, files } = unpack(await host.loadData())
        if (!owns(files, f)) return { status: 'unchanged' }
        delete files[f]
        return persist(raw, files)
      })
    }
  })
}

module.exports = { createLayoutStore, UnconfirmedWrite }
