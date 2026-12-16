'use strict'

// Portable candidate for an Obsidian Plugin.loadData/saveData adapter.
// No source files, host registers, network, DOM, CLI, or static fixture paths.
const NS = 'dbmlLayoutV1'
const LABEL_NS = 'dbmlEdgeLabelsV1'
const ROUTE_NS = 'dbmlRoutesV1'
const LABEL_LIMIT = 2000
const ROUTE_LIMIT = 2000
const LIMIT = 2000
const OBJECT = value => value !== null && typeof value === 'object'
  && [null, Object.prototype].includes(Object.getPrototypeOf(value))
const owns = (value, key) => Object.hasOwn(value, key)
// Same bound as the canvas (view.mjs LIMIT) and saved routes: anything outside is not a position the UI can produce.
const COORDINATE_LIMIT = 30000
const coordinate = n => Number.isFinite(n) && Math.abs(n) <= COORDINATE_LIMIT ? (Object.is(n, -0) ? 0 : n) : undefined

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

// A record that only fails the 30,000 px bound (finite numbers, valid shape) was accepted by
// 1.2.0 and earlier. It is "legacy out of range": that file opens with the default layout and
// can't be saved, but its record is carried through every write with the same parsed values (the
// host serializes the data, so spacing and number spelling are the host's), and it does not
// block saves, renames or resets of other files the way malformed data does.
function legacyRecord(record) {
  if (!OBJECT(record) || Object.keys(record).length > LIMIT) return false
  return Object.entries(record).every(([t, p]) => {
    try { if (tableKey(t.slice(2)) !== t) return false } catch { return false }
    return OBJECT(p) && Object.keys(p).length === 2 && owns(p, 'x') && owns(p, 'y')
      && Number.isFinite(p.x) && Number.isFinite(p.y)
  })
}

// Valid and legacy records in the order the host stored them, so an unchanged record keeps its
// place. Text identity is not promised: it holds only when the host's serializer wrote the original.
function kept(raw, valid, legacy) {
  const order = OBJECT(raw?.[NS]) && OBJECT(raw[NS].files) ? Object.keys(raw[NS].files) : []
  const out = {}
  for (const k of order) if (owns(valid, k)) out[k] = valid[k]; else if (owns(legacy, k)) out[k] = legacy[k]
  for (const k of Object.keys(valid)) if (!owns(out, k)) out[k] = valid[k]
  return out
}

function unpack(raw) {
  if (raw == null) raw = {}
  if (!OBJECT(raw)) throw new Error('Unsupported plugin data; not overwritten')
  if (!owns(raw, NS)) return { raw, files: {}, legacy: {}, damagedFiles: new Set(), unscopedDamage: false, damaged: false }
  try {
    const box = raw[NS]
    if (!OBJECT(box) || Object.keys(box).length !== 2 || !owns(box, 'version')
        || box.version !== 1 || !owns(box, 'files') || !OBJECT(box.files))
      throw new Error()
    const files = {}
    const legacy = {}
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
        let scoped = false
        try { scoped = fileKey(f.slice(2)) === f } catch {}
        if (scoped && legacyRecord(record)) { legacy[f] = record; continue }
        if (f.startsWith('f:') && (()=>{try{return fileKey(f.slice(2))===f}catch{return false}})()) damagedFiles.add(f)
        else unscopedDamage = true
      }
    }
    return { raw, files, legacy, damagedFiles, unscopedDamage, damaged: damagedFiles.size > 0 || unscopedDamage }
  } catch {
    return { raw, files: {}, legacy: {}, damagedFiles: new Set(), unscopedDamage: true, damaged: true }
  }
}

// A relationship key is the JSON array every version since 1.0.27 writes:
// [fromTable, fromColumns, toTable, toColumns, name] (strings and arrays of strings).
// Anything else is reported as damage, so it blocks writes and is kept as it is; it is never
// treated as a relationship that no longer exists (which would let a save delete it).
function relationshipKey(key) {
  if (typeof key !== 'string' || !key.startsWith('[') || key.length > 4096)
    throw new TypeError('Expected a stable relationship key')
  let parts
  try { parts = JSON.parse(key) } catch { throw new TypeError('Relationship key is not valid JSON') }
  const columns = c => Array.isArray(c) && c.length > 0 && c.every(n => typeof n === 'string')
  if (!Array.isArray(parts) || parts.length !== 5 || typeof parts[0] !== 'string' || !columns(parts[1])
      || typeof parts[2] !== 'string' || !columns(parts[3]) || typeof parts[4] !== 'string')
    throw new TypeError('Relationship key has an unknown shape')
  return 'r:' + key
}
const labelKey = relationshipKey

function labelPosition(n) {
  if (!Number.isFinite(n) || n < 0 || n > 1) throw new TypeError('Expected a fraction along the line')
  return n
}

const routeKey = relationshipKey
function routeRecord(value) {
  if (!OBJECT(value) || Object.keys(value).length !== 3 || !owns(value, 'points') || !owns(value, 'sides') || !owns(value,'ends')) throw new TypeError('Invalid route')
  const {points,sides,ends}=value
  if (!Array.isArray(points) || points.length < 2 || points.length > 256) throw new TypeError('Invalid route points')
  const checked=points.map(p=>{
    if (!Array.isArray(p) || p.length!==2 || !p.every(n=>Number.isFinite(n) && Math.abs(n)<=COORDINATE_LIMIT)) throw new TypeError('Invalid route point')
    return [Object.is(p[0],-0)?0:p[0],Object.is(p[1],-0)?0:p[1]]
  })
  if (!OBJECT(sides) || Object.keys(sides).length!==2 || !['L','R'].includes(sides.from) || !['L','R'].includes(sides.to)) throw new TypeError('Invalid route sides')
  if (!Array.isArray(ends)||ends.length!==2||ends.some(e=>!OBJECT(e)||Object.keys(e).length!==3||typeof e.table!=='string'||!e.table.length||e.table.length>1024||!Number.isFinite(e.x)||!Number.isFinite(e.y)||Math.abs(e.x)>COORDINATE_LIMIT||Math.abs(e.y)>COORDINATE_LIMIT)) throw new TypeError('Invalid route endpoint cards')
  return {points:checked,sides:{from:sides.from,to:sides.to},ends:ends.map(e=>({table:e.table,x:e.x,y:e.y}))}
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
    // A row under a key that isn't "f:<path>.dbml" is never written by this plugin: report it as
    // damage, like routes, so it blocks writes and is kept as it is (not silently carried as valid).
    try { if (!scoped) throw new Error('Unscoped label row'); validLabelRow(row) }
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
function routeDamage(raw,f) {
  if (!owns(raw,ROUTE_NS)) return {own:false,other:false}
  const box=raw[ROUTE_NS]
  if (!OBJECT(box) || Object.keys(box).length!==2 || box.version!==1 || !OBJECT(box.files)) return {own:true,other:true}
  let own=false,other=false
  for (const [key,row] of Object.entries(box.files)) {
    let scoped=false; try { scoped=fileKey(key.slice(2))===key } catch {}
    try { if (!scoped || !OBJECT(row) || Object.keys(row).length>ROUTE_LIMIT) throw new Error(); for (const [id,v] of Object.entries(row)) { if (routeKey(id.slice(2))!==id) throw new Error(); routeRecord(v) } }
    catch { if (!scoped) own=other=true; else if(key===f) own=true; else other=true }
  }
  return {own,other}
}
function readRoutes(raw,f) {
  if (!owns(raw,ROUTE_NS)) return {box:{version:1,files:{}},row:{}}
  const box=raw[ROUTE_NS]; if (!OBJECT(box)||box.version!==1||!OBJECT(box.files)) throw new Error('Invalid route data')
  const row=owns(box.files,f)?box.files[f]:{}
  if (!OBJECT(row)||Object.keys(row).length>ROUTE_LIMIT) throw new Error('Invalid route data')
  const out={}; for(const [id,v] of Object.entries(row)){if(routeKey(id.slice(2))!==id) throw new Error('Invalid route data');out[id]=routeRecord(v)}
  return {box,row:out}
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

  async function persist(raw, expected, labels, routes) {
    const payload = { ...raw, [NS]: { version: 1, files: expected } }
    if (labels !== undefined) payload[LABEL_NS] = labels
    if (routes !== undefined) payload[ROUTE_NS] = {version:1,files:routes}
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
        const { raw, files, legacy, damagedFiles, unscopedDamage } = unpack(await host.loadData())
        const labelsDamage = includeLabels ? labelDamage(raw, f) : { own: false, other: false }
        const routesDamage = includeLabels ? routeDamage(raw,f) : {own:false,other:false}
        const ownDamage = unscopedDamage || damagedFiles.has(f) || owns(legacy, f) || labelsDamage.own || routesDamage.own
        const otherDamage = damagedFiles.size > (damagedFiles.has(f) ? 1 : 0)
          || (unscopedDamage && !ownDamage) || labelsDamage.other || routesDamage.other
        const result = { status: 'missing', positions: new Map(), hidden: 0,
          damaged: ownDamage ? 'this' : otherDamage ? 'other' : false }
        // Only legacy out-of-range positions for this file: the view explains it instead of "damaged".
        if (owns(legacy, f) && !(unscopedDamage || damagedFiles.has(f) || labelsDamage.own || routesDamage.own)) result.legacy = true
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
          try { result.routes = new Map(Object.entries(readRoutes(raw,f).row).map(([id,value])=>[id.slice(2),value])) }
          catch { result.routes=null; result.damaged='this' }
        }
        if (result.labels === null || result.routes === null) delete result.legacy
        return result
      })
    },
    async move(file, tableIds, changes, labelChanges = [], routeChanges = []) {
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
      if (!Array.isArray(routeChanges)||routeChanges.length>ROUTE_LIMIT) throw new TypeError('Expected relationship route updates')
      const routes=new Map()
      for(const pair of routeChanges){if(!Array.isArray(pair)||pair.length!==2)throw new TypeError('Expected [relationship key, route]');const id=routeKey(pair[0]);if(routes.has(id))throw new TypeError('Duplicate relationship route');routes.set(id,pair[1]===null?null:routeRecord(pair[1]))}
      return serial(async () => {
        const { raw, files: valid, legacy, damaged } = unpack(await host.loadData())
        if (damaged || owns(legacy, f)) throw new Error('Unsupported or damaged DBML layout data; not overwritten')
        const files = kept(raw, valid, legacy)
        const labelIssues = labelDamage(raw, f)
        if (labelIssues.own || labelIssues.other) throw new Error('Invalid relationship label data; not overwritten')
        const routeIssues=routeDamage(raw,f)
        if(routeIssues.own||routeIssues.other) throw new Error('Invalid relationship route data; not overwritten')
        try { readLabels(raw, f) }
        catch { throw new Error('Invalid relationship label data; not overwritten') }
        let expected = files
        let updatedLabels
        let updatedRoutes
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
        if(routes.size){
          const parsed=readRoutes(raw,f), next={...parsed.row}
          for(const [id,value] of routes){if(value===null)delete next[id];else next[id]=value}
          if(Object.keys(next).length>ROUTE_LIMIT)throw new Error('Relationship route limit reached')
          if(!sameData(next,parsed.row)){updatedRoutes={...parsed.box.files};if(Object.keys(next).length)updatedRoutes[f]=next;else delete updatedRoutes[f]}
        }
        return sameData(expected, files) && updatedLabels === undefined && updatedRoutes===undefined
          ? { status: 'unchanged' } : persist(raw, expected, updatedLabels,updatedRoutes)
      })
    },
    async reset(file) {
      const f = fileKey(file)
      return serial(async () => {
        // Like move: never rewrite the store while any record is malformed (writing the parsed
        // subset would drop other files' records). Legacy out-of-range records are kept as they are,
        // including this file's own: the store never removes one (no UI calls reset today).
        const { raw, files: valid, legacy, damaged } = unpack(await host.loadData())
        if (damaged || owns(legacy, f)) throw new Error('Unsupported or damaged DBML layout data; not overwritten')
        // Same sidecar guards as move and rename: never write while labels or routes are malformed.
        const labelIssues = labelDamage(raw, f)
        if (labelIssues.own || labelIssues.other) throw new Error('Invalid relationship label data; not overwritten')
        const routeIssues = routeDamage(raw, f)
        if (routeIssues.own || routeIssues.other) throw new Error('Invalid relationship route data; not overwritten')
        const files = kept(raw, valid, legacy)
        if (!owns(files, f)) return { status: 'unchanged' }
        delete files[f]
        return persist(raw, files)
      })
    },
    async rename(oldPath, newPath, isFolder = false) {
      if (typeof oldPath !== 'string' || typeof newPath !== 'string'
          || oldPath.length > 4096 || newPath.length > 4096
          || /[\\\x00-\x1f\x7f]/u.test(oldPath + newPath)
          || oldPath.split('/').some(s => !s || s === '.' || s === '..')
          || newPath.split('/').some(s => !s || s === '.' || s === '..'))
        throw new TypeError('Expected vault-relative rename paths')
      const folder = isFolder === true
      if (typeof isFolder !== 'boolean') throw new TypeError('Expected rename type')
      if (!folder && (!/\.dbml$/i.test(oldPath) || !/\.dbml$/i.test(newPath)))
        return { status: 'unchanged' }
      return serial(async () => {
        // Legacy out-of-range records move with their file unchanged, like any other record.
        const { raw, files: valid, legacy, damaged } = unpack(await host.loadData())
        const files = kept(raw, valid, legacy)
        const matches = key => {
          if (!key.startsWith('f:')) return false
          const path = key.slice(2)
          return folder ? path.startsWith(oldPath + '/') && /\.dbml$/i.test(path) : path === oldPath
        }
        const labels = owns(raw, LABEL_NS) && OBJECT(raw[LABEL_NS]) ? raw[LABEL_NS] : {}
        const routesBox = owns(raw, ROUTE_NS) && OBJECT(raw[ROUTE_NS]) && OBJECT(raw[ROUTE_NS].files)
          ? raw[ROUTE_NS] : { version: 1, files: {} }
        const routes = routesBox.files
        const namespaces = [files, labels, routes]
        const rawLayout = OBJECT(raw) && OBJECT(raw[NS]) && OBJECT(raw[NS].files) ? raw[NS].files : {}
        const rawLabels = OBJECT(raw) && OBJECT(raw[LABEL_NS]) ? raw[LABEL_NS] : {}
        const rawRoutes = OBJECT(raw) && OBJECT(raw[ROUTE_NS]) && OBJECT(raw[ROUTE_NS].files) ? raw[ROUTE_NS].files : {}
        const affected = [...new Set([...namespaces, rawLayout, rawLabels, rawRoutes]
          .flatMap(box => Object.keys(box).filter(matches)))].map(key => key.slice(2))
        const labelIssues = labelDamage(raw, '')
        const routeIssues = routeDamage(raw, '')
        if (damaged || labelIssues.own || labelIssues.other || routeIssues.own || routeIssues.other)
          return { status: 'damaged', affected }
        const moves = []
        const skipped = []
        for (const source of new Set(namespaces.flatMap(box => Object.keys(box).filter(matches)))) {
          const path = source.slice(2)
          const destinationPath = folder ? newPath + path.slice(oldPath.length) : newPath
          const destination = fileKey(destinationPath)
          if (namespaces.some(box => owns(box, destination))) { skipped.push(path); continue }
          moves.push([source, destination])
        }
        if (!moves.length) return { status: 'unchanged', skipped, affected }
        const nextFiles = { ...files }, nextLabels = { ...labels }, nextRoutes = { ...routes }
        for (const [source, destination] of moves) for (const box of [nextFiles, nextLabels, nextRoutes]) {
          if (owns(box, source)) { box[destination] = box[source]; delete box[source] }
        }
        return { ...await persist(raw, nextFiles, nextLabels, nextRoutes), skipped, affected }
      })
    }
  })
}

module.exports = { createLayoutStore, UnconfirmedWrite, COORDINATE_LIMIT }
