// Recovery is vault-specific and local to this Obsidian installation. It never
// calls vault.process(), changes a file, or shares a setting sync payload.
const PREFIX = 'dbml-layout:draft:v1:';
const MAX = 250_000;
const normalized = s => s.replace(/\r\n?/g,'\n');

function valid(record, path) {
  return record && record.v === 1 && record.path === path &&
    (record.created === null || Number.isFinite(record.created)) &&
    typeof record.base === 'string' && record.base.length <= MAX &&
    typeof record.text === 'string' && record.text.length <= MAX;
}
function equal(a, b) {
  return a === b || (!!a && !!b && a.v === b.v && a.path === b.path &&
    a.created === b.created && a.base === b.base && a.text === b.text);
}

export function openDraft(app, path, source, created) {
  const key = PREFIX + path;
  const original = normalized(source);
  created = Number.isFinite(created) ? created : null;
  const available = typeof app?.loadLocalStorage === 'function' && typeof app?.saveLocalStorage === 'function';
  let witness = null, blocked = false, unavailable = !available;
  if (available) {
    try {
      const stored = app.loadLocalStorage(key);
      if (stored != null && !valid(stored,path)) blocked = true;
      else witness = stored ?? null;
    } catch { unavailable = true; }
  }
  function replace(next) {
    if (unavailable || blocked) return 'unavailable';
    try {
      const stored = app.loadLocalStorage(key) ?? null;
      if (!equal(stored,witness)) return 'newer';
      if (equal(stored,next)) return 'saved';
      app.saveLocalStorage(key,next);
      const readback = app.loadLocalStorage(key) ?? null;
      if (!equal(readback,next)) return 'unavailable';
      witness = readback;
      return 'saved';
    } catch { return 'unavailable'; }
  }
  // A write may have committed just before the app closed. If the file already
  // contains the exact draft, clear that redundant record, never reapply it.
  if (witness && witness.created === created && witness.text === original) replace(null);
  const found = witness && witness.text !== original ? Object.freeze({...witness,
    matches: witness.base === source && witness.created === created}) : null;

  return {
    found,
    persist(text) {
      if (source.length > MAX || typeof text !== 'string' || text.length > MAX) return 'oversize';
      return replace(text === original ? null : {v:1,path,created,base:source,text});
    },
    discard() { return replace(null); },
    afterCommit(next) {
      // Clear only this session's identical draft after an acknowledged write.
      // If another window took over recovery, don't erase its snapshot.
      if (witness?.text === normalized(next)) return replace(null);
      return 'saved';
    }
  };
}

export function showRecoveryCopy(host, text) {
  const d=host.ownerDocument;
  const dialog=d.createElement('dialog');
  dialog.className='dbl-draft-copy';
  dialog.setAttribute('aria-label','Recovered DBML draft');
  const heading=d.createElement('h3');
  heading.textContent='Recovered DBML draft';
  const note=d.createElement('p');
  note.textContent='This is a local recovery copy. Compare or copy it manually; the current file will not change.';
  const copy=d.createElement('textarea');
  copy.setAttribute('aria-label','Recovered DBML text');
  copy.readOnly=true;
  copy.value=text;
  const done=d.createElement('button');
  done.type='button';
  done.textContent='Close';
  done.addEventListener('click',()=>dialog.close());
  dialog.addEventListener('close',()=>dialog.remove(),{once:true});
  dialog.append(heading,note,copy,done);
  host.append(dialog);
  dialog.showModal();
  copy.focus();
}
