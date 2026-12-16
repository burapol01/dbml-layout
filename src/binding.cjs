'use strict'

const { createLayoutStore } = require('./layout-store.cjs')

const DEFAULT_DISPLAY_PREFS = Object.freeze({ initialView: 'fit', markdownScroll: 'page' });
const validInitialView = value => value === 'fit' || value === 'actual';
const validMarkdownScroll = value => value === 'page' || value === 'canvas';

// Call once on the verified original Obsidian plugin instance.
// This helper contains no Plugin registration, trust changes, or installer.
function bindObsidianDbmlLayouts(plugin, TFile) {
  const vault = plugin?.app?.vault
  if (typeof TFile !== 'function' || typeof vault?.getAbstractFileByPath !== 'function'
      || typeof plugin.loadData !== 'function' || typeof plugin.saveData !== 'function')
    throw new TypeError('Live Obsidian plugin, vault and TFile class are required')

  let enabled = true
  let active
  let tail = Promise.resolve()

  function current(token) {
    if (!enabled) throw new Error('Layout adapter was unloaded')
    if (token.closed) throw new Error('DBML view closed')
    if (token.file.path !== token.path || vault.getAbstractFileByPath(token.path) !== token.file)
      throw new Error('DBML file moved or replaced; reopen the diagram before saving')
  }

  const store = createLayoutStore({
    async loadData() {
      current(active)
      const data = await plugin.loadData()
      current(active)
      return data
    },
    async saveData(data) {
      current(active)
      await plugin.saveData(data)
    }
  })

  // One queue across both namespaces, including validation and read-back.
  function serial(fn) {
    const result = tail.then(fn)
    tail = result.catch(() => {})
    return result
  }

  function run(token, fn) {
    return serial(async () => {
      current(token)
      active = token
      try { return await fn() }
      finally { active = undefined }
    })
  }

  const key = 'dbmlLayoutSettingsV1'
  function checkEnabled() {
    if (!enabled) throw new Error('Plugin unloaded')
  }
  async function preference() {
    checkEnabled()
    const raw = (await plugin.loadData()) ?? {}
    checkEnabled()
    if (!record(raw)) throw new Error('Unsupported plugin data')
    if (!Object.hasOwn(raw, key)) return { raw, folder: null, ...DEFAULT_DISPLAY_PREFS }
    const settings = raw[key]
    if (!record(settings) || !Object.hasOwn(settings, 'folder')
        || (Object.hasOwn(settings, 'version') && settings.version !== 1))
      throw new Error('Unsupported settings data')
    const initialView = Object.hasOwn(settings, 'initialView') ? settings.initialView : DEFAULT_DISPLAY_PREFS.initialView
    const markdownScroll = Object.hasOwn(settings, 'markdownScroll') ? settings.markdownScroll : DEFAULT_DISPLAY_PREFS.markdownScroll
    if (!validInitialView(initialView) || !validMarkdownScroll(markdownScroll))
      throw new Error('Unsupported display setting')
    return { raw, folder: settings.folder, initialView, markdownScroll, damagedFolder: !valid(settings.folder) }
  }

  async function persistSettings(raw, changes) {
    checkEnabled()
    const payload = { ...raw, [key]: { ...raw[key], ...changes } }
    const expected = JSON.parse(JSON.stringify(payload))
    await plugin.saveData(payload)
    const observed = await preference()
    if (observed.damagedFolder || !same(expected, observed.raw))
      throw new Error('Settings read-back mismatch')
    return observed
  }

  const publicSettings = ({ folder, initialView, markdownScroll }) =>
    Object.freeze({ folder, initialView, markdownScroll })

  return Object.freeze({
    readSettings: () => serial(async () => {
      const prefs = await preference()
      if (!prefs.damagedFolder) return publicSettings(prefs)
      // Compare the original bad value with a fresh read inside the shared queue.
      // Unknown fields, schema/label layouts, and all other namespaces are preserved.
      const previous = prefs.folder === undefined ? undefined : JSON.parse(JSON.stringify(prefs.folder))
      return Object.freeze({
        ...publicSettings({ ...prefs, folder: null }),
        repairFolder: () => serial(async () => {
          const current = await preference()
          if (!current.damagedFolder || !same(current.folder, previous))
            throw new Error('The folder setting changed; retry')
          return publicSettings(await persistSettings(current.raw, { folder: null }))
        })
      })
    }),
    saveSettings: (next, prior, verify) => serial(async () => {
      const current = await preference()
      if (current.damagedFolder || !same(publicSettings(current), prior)
          || !valid(next.folder) || !validInitialView(next.initialView) || !validMarkdownScroll(next.markdownScroll)
          || !verify())
        throw new Error('Invalid or changed settings; retry')
      return publicSettings(await persistSettings(current.raw, publicSettings(next)))
    }),
    readFolder: () => serial(async () => {
      const prefs = await preference()
      if (prefs.damagedFolder) throw new Error('Unsupported folder setting')
      return prefs.folder
    }),
    rename: (file, oldPath, isFolder = false) => serial(async () => {
      checkEnabled()
      if (!file || typeof file.path !== 'string' || file.path === oldPath) return { status: 'unchanged' }
      const token = { file, path: file.path, closed: false }
      current(token)
      active = token
      try { return await store.rename(oldPath, file.path, isFolder) }
      finally { active = undefined }
    }),
    attach(file) {
      if (!(file instanceof TFile) || typeof file.path !== 'string' || !/\.dbml$/i.test(file.path))
        throw new Error('Expected an Obsidian .dbml TFile; Markdown fences are unchanged')
      const token = { file, path: file.path, closed: false }
      current(token)
      return Object.freeze({
        read: async (tableIds, includeLabels = false) => {
          const ids = tableIds.slice()
          return run(token, () => store.read(token.path, ids, includeLabels))
        },
        move: async (tableIds, changes, labelChanges = [], routeChanges = []) => {
          // Snapshot in the view turn before waiting on another view's queued operation.
          const ids = tableIds.slice()
          const updates = changes.map(pair => {
            if (!Array.isArray(pair) || pair.length !== 2) throw new TypeError('Expected [table ID, point]')
            const [table, pos] = pair
            return [table, { ...pos }]
          })
          const labelUpdates = labelChanges.map(pair => {
            if (!Array.isArray(pair) || pair.length !== 2) throw new TypeError('Expected [relationship key, fraction]')
            return [...pair]
          })
          const routeUpdates = routeChanges.map(pair => {
            if (!Array.isArray(pair) || pair.length !== 2) throw new TypeError('Expected [relationship key, route]')
            return [pair[0], pair[1] === null ? null : structuredClone(pair[1])]
          })
          return run(token, () => store.move(token.path, ids, updates, labelUpdates, routeUpdates))
        },
        reset: async () => run(token, () => store.reset(token.path)),
        close: () => { token.closed = true }
      })
    },
    dispose: () => { enabled = false }
  })
}

module.exports = { bindObsidianDbmlLayouts, DEFAULT_DISPLAY_PREFS }

function record(value) {
  return value !== null && typeof value === 'object'
    && [null, Object.prototype].includes(Object.getPrototypeOf(value))
}

function valid(path) {
  return path === null || path === '/' || (typeof path === 'string' && path.length <= 4096
    && !/[\\\x00-\x1f\x7f]/u.test(path)
    && path.split('/').every(part => part && part !== '.' && part !== '..'))
}

function same(a, b) {
  if (a === b) return true
  if (Array.isArray(a)) return Array.isArray(b) && a.length === b.length
    && a.every((item, i) => same(item, b[i]))
  return record(a) && record(b) && Object.keys(a).length === Object.keys(b).length
    && Object.entries(a).every(([k, v]) => Object.hasOwn(b, k) && same(v, b[k]))
}
