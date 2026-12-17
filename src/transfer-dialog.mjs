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
    host.classList.add('dbl-edit', 'dbl-create', 'dbl-transfer');
    const { element, field, button, error } = controls(host);
    const { vault } = this.app;
    const active = () => this.session === session && this.plugin.enabled;
    let selected = this.selected;
    let prepared = null, busy = false;
    let rev = 0;
    const direction = field('Transfer direction', this.getDiagram ? [['export','Export diagram'],['import','Import schema']] : [['import','Import schema']]);
    const format = field('File format', []);
    const file = field('Select a .dbml or .sql file');
    file.type = 'file';
    const name = field('Output file name');
    name.autocomplete = 'off';
    const location = element('p');
    const output = element('output');
    const help = element('p');
    const receipt = element('div');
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
    details.append(element('summary','Choose a different vault folder'), picker.search, picker.results);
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
    const resetFormats = () => {
      const inbound = direction.value === 'import';
      const options = [['dbml','DBML (.dbml)'], ['sql','SQL Server (.sql)']];
      if (!inbound) options.push(['svg','SVG image (.svg)'], ['png','PNG image (.png)']);
      format.replaceChildren(...options.map(([value, text]) => {
        const node = element('option', text); node.value = value; return node;
      }));
      file.hidden = !inbound;
      file.accept = '.' + format.value;
      help.textContent = inbound
        ? 'Import creates a new .dbml file. SQL is read as text; it is never executed.'
        : 'Export creates a new file. DBML/SQL export the saved schema, not table positions; images capture the full displayed diagram, including only the column rows shown.';
      invalidate();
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
          if (kind === 'png' || kind === 'svg') {
            const blob = await renderDiagramImage(diagram.host, kind);
            if (!(blob.size > 0)) throw new Error('No image was produced.');
            record = { ext: kind, blob, bytes: await blob.arrayBuffer(), status: kind.toUpperCase() + ' of the current diagram · ' + Math.ceil(blob.size / 1024) + ' KiB' };
          } else {
            if (!await diagram.saved()) throw new Error('The source changed elsewhere. Reopen the diagram before exporting.');
            validateTransferDbml(diagram.source);
            const converted = kind === 'sql' ? exportMssql(diagram.source) : {text: diagram.source, warnings: []};
            record = { ext: kind, ...converted, status: kind.toUpperCase() + ' schema only · no table rows or saved positions' };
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
    const nameLabel = element('label','Output file name ');
    nameLabel.append(name);

    function refresh() {
      location.textContent = 'Save to ' + (selected.path === '/' ? 'Vault root (/)' : '/' + selected.path);
      let good = false;
      try { output.textContent = '/' + transferPath(selected.path, name.value, prepared?.ext ?? (direction.value === 'import' ? 'dbml' : format.value)); good = true; }
      catch { output.textContent = 'Enter a valid file name.'; }
      for (const control of [direction, format, file, name, show, cancel]) control.disabled = busy;
      details.inert = busy;
      save.disabled = busy || !good || !prepared;
    }
    direction.addEventListener('change', () => { file.value = ''; resetFormats(); });
    format.addEventListener('change', () => { file.value = ''; file.accept = '.' + format.value; invalidate(); });
    file.addEventListener('change', () => {
      name.value = (safeName(file.files?.[0]?.name) || 'schema') + '-import';
      invalidate();
    });
    name.addEventListener('input', refresh);
    host.replaceChildren(element('h3','Import / Export'), direction, format, help, file, location, details, nameLabel, output,
      show, save, cancel, receipt, body, picture, error);
    resetFormats();
  }
}
