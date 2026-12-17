import { registerEmbed, showDiagram } from './unified.mjs';
import { parseDbml } from './canvas.cjs';
import { Plugin, PluginSettingTab, FileView, MarkdownRenderChild, ItemView, Modal, TFolder, FuzzySuggestModal, TFile, Notice } from 'obsidian';
import { parseDiagram } from './diagram-model.mjs';
import { bindObsidianDbmlLayouts, DEFAULT_DISPLAY_PREFS } from './binding.cjs';
import { destination } from './edits.mjs';
import { controls } from './controls.mjs';
import { studio } from './studio.mjs';
import { openDraft, showRecoveryCopy } from './drafts.mjs';
import { createRenameNoticeHandler } from './rename-notices.cjs';
import { createHistory, storedLayoutKey } from './history.mjs';
import { TransferDialog } from './transfer-dialog.mjs';

const TYPE = 'dbml-layout-view';
const damagedOwnMessage = 'Saved layout data couldn’t be read, so this diagram uses the default layout. The data was left unchanged.';
const damagedOtherMessage = 'Positions can’t be saved right now because saved layout data for another file is damaged. That data was left unchanged.';
// Saved by 1.2.0 or earlier past the 30,000 px bound: read-only here, kept as it is (layout-store legacy).
const legacyOwnMessage = 'This diagram’s saved positions are farther than 30,000 px from the canvas origin, which this version can’t show, so it uses the default layout and Save Positions is off for it. The saved positions were left unchanged; see Troubleshooting to restore them.';
const damagedMessage = saved => saved.legacy ? legacyOwnMessage : saved.damaged === 'other' ? damagedOtherMessage : damagedOwnMessage;
const isDbml = file => file instanceof TFile && file.extension.toLowerCase() === 'dbml';

function currentFolder({ workspace, vault }, root) {
  const view = workspace.getActiveViewOfType?.(LayoutView) ?? workspace.activeLeaf?.view;
  if (!(view instanceof LayoutView) || !view.path) return root;
  const file = vault.getAbstractFileByPath(view.path);
  if (!isDbml(file) || file.path !== view.path) return root;
  const parent = file.parent;
  return parent instanceof TFolder && vault.getAbstractFileByPath(parent.path) === parent
    && file.path === parent.path + '/' + file.name ? parent : root;
}

const fold = text => text.normalize().toLowerCase();
function matches(folders, query) {
  const term = fold(query.trim());
  const tokens = term.split(/\s+/);
  function score({ base, full }) {
    if (full === term || (!term && full === '/')) return Infinity;
    let total = 0;
    for (const token of tokens) {
      if (!full.includes(token)) return -1;
      total += base === token ? 8 : base.startsWith(token) ? 4 : base.includes(token) ? 2 : 1;
    }
    return total;
  }
  return folders.map(folder => ({ folder, rank: score(folder) }))
    .filter(hit => hit.rank >= 0)
    .sort((a, b) => b.rank - a.rank || a.folder.path.localeCompare(b.folder.path));
}

function folderList(vault, root) {
  return [root, ...vault.getAllLoadedFiles().filter(f => f instanceof TFolder && f !== root)]
    .map(folder => {
      const path = folder === root ? '/' : folder.path;
      const full = fold(path);
      return { folder, path, full, base: full.split('/').pop() || '/' };
    });
}

function available(vault, entry) {
  return entry.path === '/' ? vault.getRoot() === entry.folder :
    entry.folder.path === entry.path && vault.getAbstractFileByPath(entry.path) === entry.folder;
}

function picker({ field, element, button }, folders, selected, choose) {
  const search = field('Search folders by name or path');
  const results = element('div');
  results.className = 'dbl-folders';
  function select(entry) {
    selected = entry;
    showResults();
    choose(entry);
  }
  function showResults() {
    const hits = matches(folders, search.value);
    const rows = hits.slice(0, 10).map(({ folder: entry }) => {
      const row = button(entry.path === '/' ? '/ (Vault root)' : entry.path, () => select(entry));
      row.setAttribute('aria-pressed', String(entry === selected));
      return row;
    });
    if (!hits.length) rows.push(element('span', 'No matching folders.'));
    if (hits.length > 10) rows.push(element('small', 'Showing 10 of ' + hits.length + ' folders.'));
    results.replaceChildren(...rows);
    results.scrollTop = 0;
  }
  search.addEventListener('input', showResults);
  search.addEventListener('keydown', event => {
    if (event.key !== 'Enter' || event.isComposing || !search.value.trim()) return;
    event.preventDefault();
    const best = matches(folders, search.value)[0]?.folder;
    if (best) select(best);
  });
  showResults();
  return { search, results, showResults, clear() { selected = null; showResults(); } };
}

const readFailure = 'Could not read DBML Layout settings. Open Settings → DBML Layout to retry.';
const saveFailure = 'Could not confirm the settings change. Check the displayed saved values before trying again.';
const missing = path => 'Folder /' + path + ' was moved or deleted. Using Auto until you change this setting.';
const label = path => path === null ? 'Auto' : path === '/' ? '/ (Vault root)' : '/' + path;

class FolderSettings extends PluginSettingTab {
  constructor(plugin) {
    super(plugin.app, plugin);
    this.owner = plugin;
  }
  hide() { this.session = null; }
  async display() {
    const session = this.session = {};
    const plugin = this.owner;
    const active = () => this.session === session && plugin.enabled;
    const host = this.containerEl;
    const ui = controls(host);
    const { element, button, field, error } = ui;
    function retryPanel(message, recover) {
      const panel = element('div');
      panel.className = 'dbl-edit dbl-create';
      error.textContent = message;
      const retry = button('Retry', () => { if (active()) void nextDisplay(); });
      panel.append(element('h3', 'DBML Layout settings'), error, retry);
      if (recover) {
        const repair = button('Reset default folder to Auto', async () => {
          if (!active() || repair.disabled) return;
          repair.disabled = retry.disabled = true;
          try {
            plugin.setDisplayPrefs(await recover());
            if (active()) new Notice('The default folder is now Auto.');
          } catch {
            if (active()) new Notice(saveFailure);
          }
          if (active()) await nextDisplay();
        });
        panel.append(repair);
      }
      host.replaceChildren(panel);
    }
    const nextDisplay = () => this.display();
    host.replaceChildren(element('p', 'Reading DBML Layout settings…'));
    let stored;
    try { stored = await plugin.layouts.readSettings(); }
    catch {
      if (active()) retryPanel('Could not read settings. No data was changed. Retry after any temporary storage problem is resolved.');
      return;
    }
    if (!active()) return;
    plugin.setDisplayPrefs(stored);
    if (stored.repairFolder) {
      retryPanel('The saved default folder value is invalid. Reset only this preference to Auto, or retry. Saved layouts and other preferences will be kept.',
        stored.repairFolder);
      return;
    }
    const { vault } = plugin.app;
    const folders = folderList(vault, vault.getRoot());
    let draft = stored.folder === null ? null :
      folders.find(item => item.path === stored.folder && available(vault, item));
    const current = element('strong');
    const pending = element('output');
    pending.className = 'dbl-settings-pending';
    pending.setAttribute('aria-live', 'polite');
    const saveState = element('span');
    saveState.setAttribute('role', 'status');
    let browseAll = false;
    const initialView = field('Initial canvas view', [['fit','Fit diagram'], ['actual','100% (actual size)']]);
    const markdownScroll = field('Markdown scrolling', [['page','Scroll the note'], ['canvas','Pan the diagram']]);
    initialView.value = stored.initialView;
    markdownScroll.value = stored.markdownScroll;
    const changedFolder = () => draft !== undefined && (draft?.path ?? null) !== stored.folder;
    const refresh = () => {
      current.textContent = 'Saved folder: ' + label(stored.folder);
      pending.textContent = draft === undefined ? 'Choose a replacement folder or return to Auto.' :
        'Selected folder: ' + label(draft?.path ?? null);
      save.disabled = saving || !(changedFolder() || initialView.value !== stored.initialView ||
        markdownScroll.value !== stored.markdownScroll);
      save.textContent = saving ? 'Saving…' : 'Save';
      saveState.textContent = saving ? 'Saving your preferences.' :
        save.disabled ? 'Settings are up to date.' : 'Unsaved changes';
      reset.disabled = browse.disabled = saving;
      list.search.disabled = saving;
      refreshResults();

      list.results.inert = saving;
      initialView.disabled = markdownScroll.disabled = saving;
    };
    let saving = false;
    const list = picker(ui, folders, draft, entry => {
      if (saving) return;
      draft = entry;
      refresh();
      list.search.focus();
    });
    const refreshResults = () => {
      list.results.hidden = !browseAll && !list.search.value.trim();
      browse.textContent = list.results.hidden ? 'Browse folders' : 'Hide folders';
      browse.setAttribute('aria-expanded', String(!list.results.hidden));
    };
    const browse = button('Browse folders', () => {
      if (list.results.hidden) browseAll = true;
      else {
        browseAll = false;
        list.search.value = '';
        list.showResults();
      }
      refreshResults();
    });
    list.results.id = 'dbl-settings-folder-results';
    browse.setAttribute('aria-controls', list.results.id);
    list.search.addEventListener('input', refreshResults);
    const reset = button('Use Auto', () => {
      if (saving) return;
      draft = null;
      list.search.value = '';
      browseAll = false;
      list.clear();
      refresh();
    });
    const save = button('Save', async () => {
      if (save.disabled || !active()) return;
      const choice = changedFolder() ? draft : undefined;
      const next = { folder: choice === undefined ? stored.folder : choice?.path ?? null,
        initialView: initialView.value, markdownScroll: markdownScroll.value };
      saving = true;
      refresh();
      try {
        stored = await plugin.layouts.saveSettings(next, stored,
          () => !choice || available(vault, choice));
        plugin.setDisplayPrefs(stored);
        if (!active()) return;
        error.textContent = draft === undefined ? missing(stored.folder) : '';
        new Notice('DBML Layout settings saved.');
      } catch {
        if (active()) {
          new Notice(saveFailure);
          await this.display();
        }
      } finally {
        saving = false;
        if (active()) refresh();
      }
    });
    initialView.addEventListener('change', refresh);
    markdownScroll.addEventListener('change', refresh);
    if (draft === undefined) error.textContent = missing(stored.folder);
    refresh();
    function row(title, input, details) {
      const row = element('label');
      row.className = 'dbl-settings-row';
      const copy = element('span');
      copy.append(element('b', title), element('small', details));
      row.append(copy, input);
      return row;
    }
    function section(title) {
      const card = element('section');
      card.className = 'dbl-settings-card';
      const heading = element('h3', title);
      card.append(heading);
      return card;
    }
    const panel = element('div');
    panel.className = 'dbl-settings';
    const header = element('header');
    header.className = 'dbl-settings-header';
    const kicker = element('span', 'PLUGIN PREFERENCES');
    kicker.className = 'dbl-settings-kicker';
    header.append(kicker, element('h2', 'DBML Layout'),
      element('p', 'Choose where new diagrams are saved and how they open.'));

    const folder = section('Default folder for .dbml files');
    const state = element('div');
    state.className = 'dbl-settings-folder-state';
    state.append(current, pending);
    const actions = element('div');
    actions.className = 'dbl-settings-folder-actions';
    actions.append(list.search, browse, reset);
    folder.append(element('small', 'Auto uses the folder of the active .dbml canvas pane, or the vault root if no canvas is active.'),
      state, error, actions, list.results);

    const display = section('Display');
    display.append(
      row('Initial canvas view', initialView, 'Fit the diagram to the window or start at actual size.'),
      row('Markdown scrolling', markdownScroll, 'Choose whether scrolling moves the note or pans the diagram.'),
      element('small', 'Colors follow your active Obsidian theme.'));

    const footer = element('footer');
    footer.className = 'dbl-settings-footer';
    save.className = 'mod-cta';
    footer.append(saveState, save);
    panel.append(header, folder, display, footer);
    host.replaceChildren(panel);
  }
}

class CreateDialog extends Modal {
  constructor(plugin, stored) {
    super(plugin.app);
    this.plugin = plugin;
    this.stored = stored;
  }
  onOpen() {
    const { vault } = this.app;
    const root = vault.getRoot();
    const folders = folderList(vault, root);
    const fixed = folders.find(item => item.path === this.stored && available(vault, item));
    const initial = fixed?.folder ?? currentFolder(this.app, root);
    let selected = folders.find(entry => entry.folder === initial) ?? folders[0];
    const host = this.contentEl;
    const ui = controls(host);
    const { element, button, field, error } = ui;
    const { search, results } = picker(ui, folders, selected, entry => {
      selected = entry;
      update();
      name.focus();
    });
    const location = element('strong');
    const preview = element('output');
    const name = field('File name');
    function update() {
      error.textContent = '';
      location.textContent = selected.folder === root ? 'Save to Vault root (/)' : 'Save to /' + selected.path;
      try {
        preview.textContent = '/' + destination(selected.path, name.value || 'File name');
      } catch (e) {
        preview.textContent = e.message;
      }
    }
    name.addEventListener('input', update);
    update();
    const cancel = button('Cancel', () => this.close());
    const create = button('Create', async () => {
      if (create.disabled || !this.plugin.enabled) return;
      create.disabled = cancel.disabled = true;
      let file;
      try {
        const path = destination(selected.path, name.value);
        const parent = selected.folder;
        if (!available(vault, selected))
          throw new Error('This folder is no longer available. Reopen the command and try again.');
        if (vault.getAbstractFileByPath(path) || parent.children.some(f =>
          f.path.normalize().toLowerCase() === path.normalize().toLowerCase()))
          throw new Error('A file with that name already exists.');
        if (!parseDiagram('').ok) throw new Error('Could not validate a new DBML file.');
        file = await vault.create(path, '').catch(() => {
          throw new Error('Could not create the file. Check the name and folder.');
        });
      } catch (e) {
        error.textContent = e.message;
        create.disabled = cancel.disabled = false;
        return;
      }
      this.close();
      this.plugin.openSafely(file);
    });
    host.className += ' dbl-edit dbl-create';
    host.replaceChildren(element('h3','Create a .dbml file'), location,
      element('small', (this.stored !== null && !fixed ? missing(this.stored) + ' ' : '') + 'Choose a folder to override the destination for this file only. Press Enter in search to choose the top match.'),
      search, results, name, preview, create, cancel, error);
  }
}

class FilePicker extends FuzzySuggestModal {
  constructor(app, select) {
    super(app);
    this.select = select;
    this.setPlaceholder('Choose a .dbml file to open');
  }
  getItems() { return this.app.vault.getFiles().filter(isDbml); }
  getItemText(file) { return file.path; }
  onChooseItem(file) { this.select(file); }
}

class LayoutView extends (FileView ?? ItemView) {
  constructor(leaf, plugin) {
    super(leaf);
    this.plugin = plugin;
    this.path = '';
    this.token = null;
    this.disposeView = null;
    this.rev = 0;
    this.request = 0; // setState calls
    this.epoch = 0;   // bumped on close/release: pending state changes from before are dropped
    this.pending = 0; // setState calls still waiting on the host
    this.released = false; // set by release/close until a newer setState completes
    this.file = null; // the TFile the diagram was loaded from
    this.history = null;
    this.suspendedHistories = new WeakMap(); // independent file histories for this pane; not persisted
    this.suspendHistory = null;
  }
  getViewType() { return TYPE; }
  getDisplayText() { return this.path?.split('/').pop() || 'DBML Layout'; }
  getIcon() { return 'database'; }
  getState() { return {path:this.path, file:this.path}; }
  // The host reports the file it loaded. While a setState is in flight, that setState decides the
  // path after its own staleness check (a late callback for an older request must not win), and a
  // released or closed view keeps the path it had.
  async onLoadFile(file) { if (this.pending === 0 && !this.released) this.path = file.path; }
  async onUnloadFile() {
    if (!this.released) this.suspendHistory?.();
    this.suspendHistory = null;
    this.rev++;
    this.file = null;
    this.history = null;
    this.disposeView?.();
    this.disposeView = null;
    this.token?.close();
    this.token = null;
  }
  async setState(state, result) {
    const path = typeof state?.file === 'string' ? state.file : state?.path ?? '';
    // Claim this request before the host's await. A newer setState, a close or a release makes
    // it stale: then it must not dispose the newer view or load its own file. (rev can't be used
    // here: FileView.setState calls onUnloadFile, which bumps rev, during this very await.)
    const request = ++this.request, epoch = this.epoch;
    this.pending++;
    try { await super.setState({...state,file:path}, result); }
    finally { this.pending--; }
    if (request !== this.request || epoch !== this.epoch || !this.plugin.enabled) return;
    const rev = ++this.rev;
    this.released = false;
    this.path = path;
    this.suspendHistory?.();
    this.suspendHistory = null;
    this.disposeView?.();
    this.disposeView = null;
    this.token?.close();
    this.token = null;
    const show = () => {
      if (rev !== this.rev || !this.plugin.enabled) return;
      void this.load(path, rev);
    };
    if (this.plugin.ready) show();
    else this.app.workspace.onLayoutReady(show);
  }
  // After a vault rename: follow the loaded TFile (Obsidian renames it in place, also for folder
  // moves). Returns true if the path changed.
  followRename() {
    const f = this.file;
    if (!f || f.path === this.path || this.app.vault.getAbstractFileByPath(f.path) !== f) return false;
    this.path = f.path;
    this.leaf?.updateHeader?.();
    this.app.workspace.requestSaveLayout?.();
    return true;
  }
  // Plugin unloading: stop pending reads and timers (rev, token, disposeView) and leave a
  // plain message instead of a canvas whose handlers no longer work.
  release() {
    this.epoch++;
    this.released = true;
    this.suspendedHistories = new WeakMap();
    void this.onUnloadFile();
    if (this.contentEl?.ownerDocument) this.message('DBML Layout is turned off. Turn it on again to show this diagram.');
  }
  async onClose() {
    this.epoch++;
    this.released = true;
    this.suspendedHistories = new WeakMap();
    await this.onUnloadFile();
    await super.onClose?.();
  }
  message(text) {
    this.contentEl.replaceChildren();
    const el = this.contentEl.ownerDocument.createElement('p');
    el.className = 'dbl-message';
    el.textContent = text;
    this.contentEl.append(el);
  }
  async load(path, rev, resume) {
    const again = () => rev === this.rev && this.plugin.enabled;
    this.message('Opening the DBML diagram…');
    try {
      const file = this.app.vault.getAbstractFileByPath(path);
      if (!isDbml(file)) {
        this.message('No .dbml file found. Select a file using the DBML Layout command.');
        return;
      }
      const token = this.plugin.layouts.attach(file);
      this.token = token;
      this.file = file;
      const previous = this.history?.file === file ? this.history : null;
      const vault = this.app.vault;
      const source = await vault.read(file);
      const data = parseDiagram(source);
      if (!again()) return;
      const recovery = openDraft(this.app,path,source,file.stat?.ctime);
      const showDetachedRecovery = () => {
        if (!recovery.found) return;
        const button = this.contentEl.ownerDocument.createElement('button');
        button.type='button';
        button.textContent='View Local Draft';
        button.addEventListener('click',()=>{
          if (again()) showRecoveryCopy(this.contentEl,recovery.found.text);
        });
        this.contentEl.append(button);
      };
      if (!data.ok || data.tables.length > 500) {
        const legacy = parseDbml(source);
        if (legacy.tables.length) {
          this.disposeView = showDiagram(this.contentEl,source,this.app,file.name+' · Read-only',{ok:false});
          showDetachedRecovery();
          return;
        }
      }
      if (!data.ok) {
        this.message(data.reason === 'invalid-input' ? 'This file exceeds the supported size.' : 'Could not read the DBML. Check the file structure.');
        showDetachedRecovery();
        return;
      }
      if (data.tables.length > 500) {
        this.message('This version supports up to 500 tables per file.');
        showDetachedRecovery();
        return;
      }
      const ids = data.tables.map(table => table.id);
      const saved = await token.read(ids, true);
      await this.plugin.displayPrefsReady;
      if (!again()) return;
      let layoutKey = storedLayoutKey(saved);
      const suspended = !resume ? this.suspendedHistories.get(file) : null;
      this.suspendedHistories.delete(file);
      const canResume = suspended && !saved.damaged && suspended.source === source
        && suspended.layoutKey === layoutKey
        && (!recovery.found || (recovery.found.matches && recovery.found.text === suspended.state.draft));
      const history = this.history = resume && previous ? previous
        : canResume ? suspended.history : createHistory(file);
      if (canResume) {
        history.onReady = {layout:suspended.state.layout, expanded:true};
        resume = {editing:suspended.state.editing, sourceOpen:suspended.state.sourceOpen,
          sessionDraft:suspended.state.draft};
      } else if (suspended) {
        new Notice('DBML or saved positions changed while this diagram was away. Undo history was reset.');
      }
      // Damage in this file's own saved data: show the default layout, as the notice says and as the
      // linked preview does. The stored data is left as it is (Save Positions is off).
      const ownDamage = saved.damaged === 'this';
      const positions = new Map(ownDamage ? [] : saved.positions);
      for (const [name,p] of parseDbml(source).positions) {
        const t=data.tables.find(t=>(t.schema==='public'?t.name:t.schema+'.'+t.name)===name);
        if (t && !positions.has(t.id)) positions.set(t.id,p);
      }
      const saveLayout = async (updates, labelChanges = [], routeChanges = [])=>{
        if (saved.damaged) throw Error(damagedMessage(saved));
        if (!again() || file.path!==path || vault.getAbstractFileByPath(path)!==file) throw Error('Stale view');
        const receipt = await token.move(ids,updates,labelChanges,routeChanges);
        if (!['host-confirmed','unchanged'].includes(receipt.status)) throw Error('Unconfirmed');
        for (const [id,p] of updates) positions.set(id,p);
        const verified = await token.read(ids, true);
        if (!verified || verified.damaged === 'this') throw Error('Could not verify saved positions');
        layoutKey = storedLayoutKey(verified);
        if (typeof this.app.workspace.trigger === 'function') this.app.workspace.trigger('dbml-layout:layout-saved',path);
        return receipt;
      };
      const commit = async (next, resume) => {
        const current = () => again() && file.path === path && vault.getAbstractFileByPath(path) === file;
        const stale = new Error('The file has changed. Close and reopen the diagram.');
        if (!current()) throw stale;
        try {
          await vault.process(file, text => {
            if (!current() || text !== source) throw stale;
            return next;
          });
        } catch (e) {
          if (e === stale) throw stale;
          throw new Error('Could not confirm that the DBML was saved. Close the tab and check the file.');
        }
        recovery.afterCommit(next);
        if (!again()) return;
        this.suspendHistory = null; // schema save reloads the active view, not a file switch
        this.disposeView?.();
        this.disposeView = null;
        token.close();
        await this.load(path, ++this.rev, resume);
      };
      // Undo and redo first check that the file still holds the text this diagram was opened from.
      const fileCurrent = async () => {
        if (!again() || file.path !== path || vault.getAbstractFileByPath(path) !== file || this.history !== history) return false;
        try {
          if (await vault.read(file) !== source || !again()) return false;
          const latest = await token.read(ids, true);
          return !!latest && storedLayoutKey(latest) === layoutKey && again();
        } catch { return false; }
      };
      this.disposeView = studio(this.contentEl,file.name,data,positions,again,
        source,commit,this.app,saveLayout,ownDamage ? null : saved.labels,{...resume,recovery,initialView:this.plugin.displayPrefs?.initialView,layoutDamaged:saved.damaged,savedRoutes:ownDamage ? undefined : saved.routes,
          history,fileCurrent,notify:message => new Notice(message, 8000),
          transfer: getDiagram => this.plugin.openTransfer(getDiagram),
          transferSaved: async () => {
            try { return again() && file.path === path && vault.getAbstractFileByPath(path) === file
              && await vault.read(file) === source && again() && file.path === path; }
            catch { return false; }
          }});
      this.suspendHistory = () => {
        if (!history.size) return;
        const state = this.disposeView?.suspend?.();
        if (state) this.suspendedHistories.set(file,{source,layoutKey,history,state});
      };
      if (saved.damaged) new Notice(damagedMessage(saved));
    } catch {
      if (again()) this.message('Could not open the diagram. Close the tab and try again.');
    }
  }
}

export default class DbmlLayoutPlugin extends Plugin {
  onload() {
    this.enabled = true;
    this.ready = false;
    this.displayPrefs = DEFAULT_DISPLAY_PREFS;
    this.displayPrefsHydrated = false;
    this.layouts = bindObsidianDbmlLayouts(this, TFile);
    const notifyRename = createRenameNoticeHandler(this.layouts);
    if (typeof this.app.vault.on === 'function') this.registerEvent(this.app.vault.on('rename', (file, oldPath) => {
      void notifyRename(file, oldPath, file instanceof TFolder).then(result => {
        if (result.message) {
          const at = Math.max(Date.now(), (this.lastRenameNotice?.at ?? 0) + 1);
          this.lastRenameNotice = { message: result.message, at };
          new Notice(result.message, 8000);
        }
      }).catch(error => console.error('DBML rename Notice failed:', error));
      // An open tab keeps its diagram (it may hold unsaved table moves, which can't be detected), but
      // records the new path so the workspace restores the right file. Its save handlers still refuse
      // (they check the path they opened), so the user is told to reopen it.
      const followed = [];
      for (const leaf of this.app.workspace.getLeavesOfType(TYPE)) {
        const view = leaf.view;
        if (view instanceof LayoutView && view.followRename()) followed.push(view.path);
      }
      if (followed.length) new Notice(followed.length === 1
        ? `${followed[0].split('/').pop()} was renamed while open. Close and reopen its tab before saving there again.`
        : `${followed.length} open diagrams were renamed. Close and reopen those tabs before saving there again.`, 8000);
    }));
    this.displayPrefsReady = this.layouts.readSettings().then(
      prefs => this.setDisplayPrefs(prefs), () => {}
    ).finally(()=>{ this.displayPrefsHydrated = true; });
    this.addSettingTab(new FolderSettings(this));
    this.registerView(TYPE, leaf => new LayoutView(leaf, this));
    if (this.registerMarkdownCodeBlockProcessor) registerEmbed(this,MarkdownRenderChild);
    try { this.registerExtensions?.(['dbml'],TYPE); }
    catch {
      // A file extension has one handler in Obsidian. Keep Markdown diagrams and the
      // "Open current DBML file as a diagram" command working without taking it over.
      new Notice('DBML Layout could not open .dbml files by default because another plugin handles them. Markdown diagrams and the "Open current DBML file as a diagram" command still work.');
    }
    // Commands are bindable in Obsidian Hotkeys without taking over host defaults.
    for (const [id,name] of [
      ['save-dbml','Save DBML'],
      ['save-positions','Save Positions'],
      ['find-table','Find a Table'],
      ['edit-schema','Toggle Edit Schema'],
      // 'undo-layout' keeps its id so existing hotkeys still work; it now undoes any diagram change.
      ['undo-layout','Undo diagram change'],
      ['redo-layout','Redo diagram change']
    ]) this.addCommand({id,name,checkCallback:checking=>{
      const view=this.app.workspace.getActiveViewOfType?.(LayoutView) ?? this.app.workspace.activeLeaf?.view;
      return this.enabled && view instanceof LayoutView && (view.disposeView?.command?.(id,checking) ?? false);
    }});
    this.addCommand({id:'open-current-dbml',name:'Open current DBML file as a diagram',checkCallback:checking=>{
      const file=this.app.workspace.getActiveFile();
      if (!isDbml(file)) return false;
      if (!checking) this.openSafely(file);
      return true;
    }});
    this.app.workspace.onLayoutReady(() => { if (this.enabled) this.ready = true; });
    this.registerEvent(this.app.workspace.on('file-menu', (menu, file) => {
      if (isDbml(file)) menu.addItem(item => item.setTitle('Open with DBML Layout')
        .setIcon('database').onClick(() => this.openSafely(file)));
    }));
    this.addCommand({ id: 'create-dbml', name: 'Create a .dbml file',
      callback: async () => {
        const binding = this.layouts;
        try {
          const stored = await binding.readFolder();
          if (this.enabled && this.layouts === binding) new CreateDialog(this, stored).open();
        } catch { if (this.enabled) new Notice(readFailure); }
      } });
    this.addCommand({ id: 'open-dbml', name: 'Open a DBML diagram',
      callback: () => new FilePicker(this.app, file => this.openSafely(file)).open() });
    this.addCommand({ id: 'import-schema', name: 'Import a DBML or SQL Server schema',
      callback: () => this.openTransfer() });
  }
  openTransfer(getDiagram) {
    if (!this.enabled) return;
    const { vault } = this.app;
    const root = vault.getRoot();
    const folders = folderList(vault, root);
    const current = currentFolder(this.app, root);
    const selected = folders.find(entry => entry.folder === current) ?? folders[0];
    new TransferDialog(this, folders, picker, selected, getDiagram).open();
  }
  setDisplayPrefs({ initialView, markdownScroll }) {
    if (this.enabled) this.displayPrefs = Object.freeze({ initialView, markdownScroll });
  }
  openSafely(file) {
    this.open(file).catch(() => new Notice('DBML Layout: Could not open the file.'));
  }
  async open(file) {
    if (!this.enabled || !isDbml(file) || this.app.vault.getAbstractFileByPath(file.path) !== file) return;
    const ws = this.app.workspace;
    const ownLeaves = ws.getLeavesOfType(TYPE);
    const same = ownLeaves.find(leaf => leaf.getViewState().state?.path === file.path);
    if (same) { await ws.revealLeaf(same); return; }
    const leaf = ownLeaves[0] ?? ws.getLeaf('tab');
    await leaf.setViewState({ type: TYPE, active: true, state: { path: file.path, file:file.path } });
    if (this.enabled) await ws.revealLeaf(leaf);
  }
  onunload() {
    this.enabled = this.ready = false;
    this.layouts?.dispose();
    // Obsidian's plugin guidelines: don't detach leaves in onunload. Obsidian restores this
    // plugin's leaves where the user left them on update, re-enable or restart. Release each
    // loaded view in place instead (deferred leaves have no LayoutView yet and own nothing).
    // Local drafts are not touched: they stay for recovery when the file is opened again.
    for (const leaf of this.app.workspace.getLeavesOfType(TYPE)) {
      const view = leaf.view;
      if (view instanceof LayoutView) view.release();
    }
  }
}
