'use strict'

const name = path => path.split('/').pop()
const inside = (path, root) => path.startsWith(root + '/')

function createRenameNoticeHandler(layouts) {
  const pending = []
  const recentFolders = []
  let scheduled = false

  function event(file, oldPath, isFolder = false) {
    return new Promise(resolve => {
      pending.push({ file, oldPath, isFolder, resolve })
      if (!scheduled) {
        scheduled = true
        queueMicrotask(flush)
      }
    })
  }

  async function flush() {
    scheduled = false
    const events = pending.splice(0)
    const now = Date.now()
    for (let i = recentFolders.length - 1; i >= 0; i--) if (recentFolders[i].until < now) recentFolders.splice(i, 1)
    for (const item of events.filter(e => e.isFolder))
      recentFolders.push({ oldPath: item.oldPath, newPath: item.file.path, until: now + 30000 })
    const folders = events.filter(e => e.isFolder)
    const work = events.filter(item => {
      if (item.isFolder) return true
      return !folders.some(folder => inside(item.oldPath, folder.oldPath)
        && item.file.path === folder.file.path + item.oldPath.slice(folder.oldPath.length))
        && !recentFolders.some(folder => inside(item.oldPath, folder.oldPath)
          && item.file.path === folder.newPath + item.oldPath.slice(folder.oldPath.length))
    })
    await Promise.all(work.map(async item => {
      try {
        const result = await layouts.rename(item.file, item.oldPath, item.isFolder)
        const skipped = result?.skipped || []
        const message = result?.status === 'damaged' ? noticeText(item, 'damaged', result.affected?.length || 0)
          : skipped.length ? noticeText(item, 'collision', skipped.length) : undefined
        item.resolve({ ...result, message })
      } catch (error) {
        // UnconfirmedWrite is thrown only after a write was attempted (the host write failed or its
        // read-back didn't match): the record may already have moved. Other errors stop before writing.
        const unconfirmed = error?.name === 'UnconfirmedWrite'
        item.resolve({ status: unconfirmed ? 'unconfirmed' : 'failed', message: noticeText(item, unconfirmed ? 'unconfirmed' : 'failed', 0) })
      }
    }))
    for (const item of events) if (!work.includes(item)) item.resolve({ status: 'suppressed' })
  }

  return event
}

function noticeText(item, kind, count) {
  const oldName = name(item.oldPath), newName = name(item.file.path)
  const affected = item.isFolder && count > 1 ? ` (${count} files affected)` : ''
  if (kind === 'damaged')
    return `Saved positions for ${oldName} weren’t moved to ${newName} because saved layout data is damaged${affected}. That data was left unchanged.`
  if (kind === 'collision')
    return `Saved positions for ${newName} already existed, so the old positions for ${oldName} were kept separately and not applied${affected}.`
  if (kind === 'unconfirmed')
    return `Couldn’t confirm whether saved positions moved to ${newName}. Check the saved layout before retrying.`
  return `Saved positions couldn’t be moved to ${newName}. Nothing was changed.`
}

module.exports = { createRenameNoticeHandler, noticeText }
