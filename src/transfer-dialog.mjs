import { Modal, Notice } from 'obsidian';
import { controls } from './controls.mjs';
import { importMssql, exportMssql } from './transfer-sql.mjs';
import { renderDiagramImage } from './transfer-images.mjs';
import { assertNewFile, transferPath, transferText, validateTransferDbml } from './transfer-files.mjs';

export class TransferDialog extends Modal {
  constructor(plugin, locations, chooseFolder, selected, getDiagram = null) {
    super(plugin.app);
    this.plugin = plugin;
    this.locations = locations;
    this.chooseFolder = chooseFolder;
    this.selected = selected;
    this.getDiagram = getDiagram;
  }

  onClose() {
    this.session = null;
    this.clearImage?.();
    this.clearImage = null;
    this.contentEl.replaceChildren();
  }

  onOpen() {
    const session = this.session = {};
    const host = this.contentEl;
    host.classList.add('dbl-transfer');
    this.modalEl?.classList.add('dbl-transfer-modal');
    const { element, field, button, error } = controls(host);
    const { vault } = this.app;
    const active = () => this.session === session && this.plugin.enabled;
    let selected = this.selected;
    let prepared = null, busy = false;
    let rev = 0;
    let groupId = 0;
    // A radio group in a <fieldset>: one native control to disable, one change event to listen to.
    const choices = (label, cls) => {
      const set = element('fieldset');
      set.className = cls;
      set.setAttribute('role', 'radiogroup');
      set.setAttribute('aria-label', label);
      const groupName = 'dbl-transfer-' + label.toLowerCase().replace(/\W+/g, '-') + '-' + ++groupId;
      Object.defineProperty(set, 'value', {
        get: () => set.querySelector('input:checked')?.value ?? '',
        set: value => { for (const input of set.querySelectorAll('input')) input.checked = input.value === value; }
      });
      set.fill = (options, keep) => {
        set.replaceChildren(...options.map(({value, name, ext, note, a11y}) => {
          const choice = element('label');
          choice.className = 'dbl-choice';
          choice.dataset.value = value;
          const input = element('input');
          input.type = 'radio';
          input.name = groupName;
          input.value = value;
          input.setAttribute('aria-label', a11y ?? name);
          choice.append(input, element('strong', name));
          if (ext) choice.append(element('code', ext));
          if (note) choice.append(element('small', note));
          return choice;
        }));
        set.value = options.some(o => o.value === keep) ? keep : options[0]?.value;
      };
      return set;
    };
    const section = (heading, ...children) => {
      const box = element('section');
      box.className = 'dbl-transfer-section';
      box.append(element('h4', heading), ...children);
      return box;
    };
    const direction = choices('Transfer direction', 'dbl-transfer-tabs');
    direction.fill(this.getDiagram
      ? [{value:'export', name:'Export diagram'}, {value:'import', name:'Import schema'}]
      : [{value:'import', name:'Import schema'}]);
    const format = choices('File format', 'dbl-transfer-formats');
    const FORMATS = {
      dbml: {name:'DBML', ext:'.dbml', note:'Schema text', a11y:'DBML (.dbml)'},
      sql: {name:'SQL Server', ext:'.sql', note:'CREATE TABLE script', a11y:'SQL Server (.sql)'},
      svg: {name:'SVG', ext:'.svg', note:'Vector image', a11y:'SVG image (.svg)'},
      'animated.svg': {name:'Animated SVG', ext:'.animated.svg', note:'PK → FK flow', a11y:'Animated SVG (.animated.svg)'},
      png: {name:'PNG', ext:'.png', note:'Raster image', a11y:'PNG image (.png)'}
    };
    // Image exports only. Not remembered: each dialog starts at Clean light, and no setting is written.
    const colors = choices('Export colors', 'dbl-transfer-formats dbl-transfer-colors');
    colors.fill([
      {value:'clean', name:'Clean light', note:'White, as in 1.2.3', a11y:'Clean light'},
      {value:'diagram', name:'Diagram colors', note:'Group colors on headers', a11y:'Diagram colors'}
    ]);
    const colorsLabel = element('span', 'Export colors');
    colorsLabel.className = 'dbl-transfer-label';
    const isImage = kind => kind === 'svg' || kind === 'animated.svg' || kind === 'png';
    const file = element('input');
    file.type = 'file';
    file.setAttribute('aria-label', 'Select a .dbml or .sql file');
    const drop = element('label');
    drop.className = 'dbl-transfer-drop';
    const dropTitle = element('strong');
    const dropNote = element('small', 'No file selected · it is read locally and never executed');
    drop.append(file, dropTitle, dropNote);
    const name = field('Output file name');
    name.autocomplete = 'off';
    name.spellcheck = false;
    const extBadge = element('code');
    const nameRow = element('div');
    nameRow.className = 'dbl-transfer-name';
    nameRow.append(name, extBadge);
    const location = element('span');
    location.className = 'dbl-transfer-folder';
    const output = element('output');
    const help = element('p');
    help.className = 'dbl-transfer-help';
    const receipt = element('div');
    receipt.className = 'dbl-transfer-receipt';
    receipt.setAttribute('aria-live', 'polite');
    const body = element('pre');
    body.className = 'dbl-transfer-preview';
    body.hidden = true;
    const picture = element('img');
    picture.className = 'dbl-transfer-image';
    picture.alt = 'Preview of the exported diagram';
    picture.hidden = true;
    const urls = host.ownerDocument.defaultView.URL;
    let pictureUrl = null;
    const clearImage = this.clearImage = () => {
      picture.hidden = true;
      picture.removeAttribute('src');
      if (pictureUrl) urls.revokeObjectURL(pictureUrl);
      pictureUrl = null;
    };
    const safeName = raw => (raw || '').replace(/\.[^.]+$/, '').replace(/[.\\/:*?"<>|]/g, '-').trim().slice(0, 80);
    const initialName = this.getDiagram?.(true)?.name;
    name.value = initialName ? (safeName(initialName) || 'diagram') + '-export' : '';
    const picker = this.chooseFolder(controls(host), this.locations, selected, choice => {
      if (busy) return;
      selected = choice;
      refresh();
    });
    const details = element('details');
    details.className = 'dbl-transfer-picker';
    details.append(element('summary','Change folder'), picker.search, picker.results);
    const invalidate = () => {
      ++rev;
      prepared = null;
      clearImage();
      body.hidden = true;
      body.textContent = '';
      receipt.replaceChildren();
      error.textContent = '';
      refresh();
    };
    const describe = () => {
      const inbound = direction.value === 'import';
      drop.hidden = !inbound;
      colors.hidden = colorsLabel.hidden = inbound || !isImage(format.value);
      file.accept = '.' + format.value;
      dropTitle.textContent = 'Choose a ' + FORMATS[format.value].ext + ' file';
      dropNote.textContent = 'No file selected · it is read locally and never executed';
      help.textContent = inbound
        ? 'Import creates a new .dbml file. SQL is read as text; it is never executed.'
        : format.value === 'dbml' || format.value === 'sql'
          ? 'Exports the saved schema only, not table positions.'
          : format.value === 'animated.svg'
            ? 'The full diagram, with dots that flow along each relationship from the parent key (PK) to the child key (FK). Your hand-moved routes are kept.'
            : 'The full diagram as displayed, including your hand-moved routes and only the column rows shown.';
      invalidate();
    };
    const resetFormats = () => {
      const keys = direction.value === 'import' ? ['dbml', 'sql'] : ['dbml', 'sql', 'svg', 'animated.svg', 'png'];
      format.fill(keys.map(value => ({value, ...FORMATS[value]})), format.value);
      describe();
    };

    const show = button('Preview', async () => {
      if (!active() || busy) return;
      const stamp = ++rev;
      prepared = null;
      error.textContent = '';
      receipt.replaceChildren();
      clearImage();
      body.hidden = true;
      busy = true; refresh();
      const inbound = direction.value === 'import';
      const kind = format.value;
      let isCurrent = () => true;
      try {
        let record;
        if (inbound) {
          const chosen = file.files?.[0];
          if (!chosen?.name.toLowerCase().endsWith('.' + kind)) throw new Error('Select a file matching the chosen format.');
          const raw = await transferText(chosen);
          const converted = kind === 'sql' ? importMssql(raw) : {text: raw, warnings: []};
          const metrics = validateTransferDbml(converted.text);
          record = {ext: 'dbml', ...converted, status: metrics.tables + (metrics.tables === 1 ? ' table · ' : ' tables · ') + metrics.links + (metrics.links === 1 ? ' relationship' : ' relationships')};
        } else {
          const diagram = this.getDiagram?.();
          if (!diagram || !diagram.alive()) throw new Error('Open a saved DBML diagram first. Save or revert any draft changes.');
          isCurrent = diagram.alive;
          if (kind === 'png' || kind === 'svg' || kind === 'animated.svg') {
            const blob = await renderDiagramImage(diagram.host, kind, {colors: colors.value});
            if (!(blob.size > 0)) throw new Error('No image was produced.');
            record = { ext: kind, blob, bytes: await blob.arrayBuffer(), status: FORMATS[kind].name + ' · ' + (colors.value === 'diagram' ? 'Diagram colors' : 'Clean light') + ' · ' + Math.ceil(blob.size / 1024) + ' KiB' };
          } else {
            if (!await diagram.saved()) throw new Error('The source changed elsewhere. Reopen the diagram before exporting.');
            validateTransferDbml(diagram.source);
            const converted = kind === 'sql' ? exportMssql(diagram.source) : {text: diagram.source, warnings: []};
            record = { ext: kind, ...converted, status: FORMATS[kind].name + ' schema only · no table rows or saved positions' };
          }
        }
        if (!active() || stamp !== rev || !isCurrent()) return;
        prepared = {...record, isCurrent};
        receipt.append(element('strong', record.status));
        for (const warning of record.warnings ?? []) receipt.append(element('p', warning));
        if (record.blob) {
          pictureUrl = urls.createObjectURL(record.blob);
          picture.src = pictureUrl;
          picture.hidden = false;
        }
        if (record.text != null) {
          body.textContent = record.text.slice(0, 4000) + (record.text.length > 4000 ? '\n… (preview shortened)' : '');
          body.hidden = false;
        }
      } catch (e) {
        if (active() && stamp === rev) error.textContent = e?.message || 'Could not preview the file.';
      } finally {
        if (active()) { busy = false; refresh(); }
      }
    });
    const save = button('Save new file', async () => {
      if (!active() || busy || !prepared) return;
      const record = prepared;
      error.textContent = '';
      try {
        if (!record.isCurrent()) throw new Error('The open diagram changed. Reopen Import / Export and preview again.');
        busy = true; refresh();
        const folder = selected.folder;
        const path = transferPath(selected.path, name.value, record.ext);
        if ((selected.path === '/' ? vault.getRoot() : vault.getAbstractFileByPath(selected.path)) !== folder ||
            (selected.path !== '/' && folder.path !== selected.path)) throw new Error('This folder moved. Choose a folder again.');
        assertNewFile(vault, folder, path);
        try {
          if (record.bytes) await vault.createBinary(path, record.bytes);
          else await vault.create(path, record.text);
        } catch { throw new Error('Could not create a new file. Check the destination and name.'); }
        if (active()) {
          new Notice('Saved new file: ' + path);
          this.close();
        }
      } catch (e) { if (active()) error.textContent = e?.message || 'Could not save the file.'; }
      finally { if (active()) { busy = false; refresh(); } }
    });
    save.className = 'mod-cta';
    const cancel = button('Cancel', () => { if (!busy) this.close(); });
    function refresh() {
      location.textContent = selected.path === '/' ? 'Vault root (/)' : '/' + selected.path;
      const ext = prepared?.ext ?? (direction.value === 'import' ? 'dbml' : format.value);
      extBadge.textContent = '.' + ext;
      let good = false;
      try { output.textContent = '/' + transferPath(selected.path, name.value, ext); good = true; }
      catch { output.textContent = 'Enter a valid file name.'; }
      output.dataset.tone = good ? '' : 'error';
      for (const control of [direction, format, colors, file, name, show, cancel]) control.disabled = busy;
      details.inert = busy;
      host.classList.toggle('is-busy', busy);
      save.disabled = busy || !good || !prepared;
    }
    direction.addEventListener('change', () => { file.value = ''; resetFormats(); });
    format.addEventListener('change', () => { file.value = ''; describe(); });
    colors.addEventListener('change', invalidate);
    file.addEventListener('change', () => {
      const chosen = file.files?.[0];
      dropNote.textContent = chosen ? chosen.name + ' · ' + Math.max(1, Math.ceil(chosen.size / 1024)) + ' KiB' : 'No file selected';
      name.value = (safeName(chosen?.name) || 'schema') + '-import';
      invalidate();
    });
    name.addEventListener('input', refresh);

    const head = element('header');
    head.className = 'dbl-transfer-head';
    head.append(element('h3', 'Import / Export'), element('p', 'Nothing is overwritten: every transfer saves a new file in your vault.'));
    const folderRow = element('div');
    folderRow.className = 'dbl-transfer-folder-row';
    folderRow.append(location, details);
    const nameLabel = element('span', 'File name');
    nameLabel.className = 'dbl-transfer-label';
    const result = element('div');
    result.className = 'dbl-transfer-result';
    result.append(receipt, picture, body);
    const actions = element('footer');
    actions.className = 'dbl-transfer-actions';
    const spacer = element('span');
    spacer.className = 'dbl-transfer-spacer';
    actions.append(error, spacer, cancel, show, save);
    host.replaceChildren(head,
      direction,
      section('Format', format, help, colorsLabel, colors, drop),
      section('Save to', folderRow, nameLabel, nameRow, output),
      result, actions);
    resetFormats();
  }
}
