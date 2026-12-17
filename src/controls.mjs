import { preview, deleteSchema } from './edits.mjs';

export function controls(host) {
  function element(tag, text) {
    const el = host.ownerDocument.createElement(tag);
    if (text != null) el.textContent = text;
    return el;
  }
  function button(text, click) {
    const el = element('button', text);
    el.type = 'button';
    el.addEventListener('click', click);
    return el;
  }
  function field(label, options) {
    const el = element(options ? 'select' : 'input');
    el.setAttribute('aria-label', label);
    if (options) {
      for (const [value, text] of options) {
        const option = element('option', text);
        option.value = value;
        el.append(option);
      }
      el.value = options[0]?.[0] ?? '';
    } else el.placeholder = label;
    return el;
  }
  const error = element('span');
  error.className = 'dbl-status';
  error.dataset.tone = 'error';
  error.setAttribute('role','alert');
  return { element, field, button, error };
}

const TYPE_CHOICES = ['text','int','bigint','uuid','boolean','timestamp','date','varchar(50)'];
const TYPE_LIST = ['text','int','integer','bigint','smallint','boolean','date','datetime','timestamp','uuid','float','double','varchar(50)','varchar(100)','varchar(255)'];

// R38: Add Column / Change Type open as a popover beside the card; Add Table stays a modal
// with optional starting columns. Every form shows the DBML it will write while typing.
export function editor(tool, panel, model, source, commit, onOpen = () => {}, dialog, signal) {
  const { element, field, button, error } = controls(panel);
  const doc = panel.ownerDocument;
  const win = doc.defaultView;
  panel.className = 'dbl-inspector';
  panel.hidden = true;
  const triggers = [];
  let origin, surface, busy = false, liveTimer;
  function trigger(text, action, table, column) {
    const btn = button(text, () => {
      if (surface) return;
      origin = btn;
      surface = (action === 'table' || action === 'delete') && dialog ? dialog : panel;
      for (const item of triggers) item.disabled = true;
      if (surface === dialog) dialog.showModal();
      else panel.hidden = false;
      onOpen(true);
      if (action === 'delete') drawDelete();
      else draw(action, table?.id, column?.name);
      if (surface === panel) { place(btn); follow(btn); }
    });
    triggers.push(btn);
    return btn;
  }
  const add = trigger('＋ Add Table', 'table');
  add.className = 'mod-cta dbl-add';
  tool.append(add);
  if (model.tables.length) {
    const remove = trigger('Delete…', 'delete');
    remove.className = 'dbl-delete';
    tool.append(remove);
  }

  // The popover grows after it opens (Preview, errors) and the window can shrink: place it
  // again so its actions never end up outside the canvas, where they cannot be clicked.
  let watcher;
  function follow(anchor) {
    watcher?.disconnect?.();
    const Observer = win?.ResizeObserver;
    if (!Observer) return;
    let last = '';
    watcher = new Observer(() => {
      if (panel.hidden) return;
      // Width counts too: a window made narrower (height unchanged) must move the form back
      // inside, or Save Changes ends up past the right edge.
      const parent = panel.offsetParent;
      const key = [panel.scrollHeight, panel.offsetWidth, parent?.clientWidth ?? 0, parent?.clientHeight ?? 0].join('x');
      if (key === last) return;
      last = key;
      place(anchor);
    });
    watcher.observe(panel);
    if (panel.offsetParent) watcher.observe(panel.offsetParent);
  }
  signal?.addEventListener?.('abort', () => watcher?.disconnect?.(), { once: true });

  // Beside the card when there is room, otherwise below it; always inside the canvas.
  function place(anchor) {
    const parent = panel.offsetParent;
    if (!parent?.getBoundingClientRect || !anchor?.getBoundingClientRect) return;
    const box = parent.getBoundingClientRect();
    const card = (anchor.closest?.('.dbml-card') ?? anchor).getBoundingClientRect();
    const spot = anchor.getBoundingClientRect();
    const gap = 12, pad = 8;
    const floor = (parent.querySelector?.('.dbml-toolbar')?.getBoundingClientRect().bottom ?? box.top) - box.top + pad;
    // Never taller than the room between the toolbar and the canvas bottom; the form scrolls.
    const room = Math.max(120, Math.floor(box.height - floor - pad));
    panel.style.maxHeight = room + 'px';
    const w = panel.offsetWidth, h = Math.min(panel.offsetHeight, room);
    let side = 'right', left = card.right - box.left + gap;
    if (left + w > box.width - pad) { side = 'left'; left = card.left - box.left - w - gap; }
    if (left < pad) { side = 'below'; left = Math.min(Math.max(pad, spot.left - box.left - 24), box.width - w - pad); }
    // The card can sit partly or wholly outside a narrowed canvas (it doesn't pan), so a
    // "left of the card" spot can still run past the right edge: keep the whole form inside.
    left = Math.max(pad, Math.min(left, box.width - w - pad));
    let top = side === 'below' ? spot.bottom - box.top + gap : spot.top - box.top - 18;
    top = Math.max(floor, Math.min(top, box.height - h - pad));
    panel.style.left = Math.round(left) + 'px';
    panel.style.top = Math.round(top) + 'px';
    panel.dataset.side = side;
  }

  function close() {
    if (busy || !surface) return;
    win?.clearTimeout?.(liveTimer);
    surface.replaceChildren();
    if (surface === dialog) dialog.close();
    else panel.hidden = true;
    watcher?.disconnect?.(); watcher = undefined;
    surface = undefined;
    for (const item of triggers) item.disabled = false;
    onOpen(false);
    origin.focus();
  }
  panel.addEventListener('keydown', event => {
    if (event.key === 'Escape') {
      event.stopPropagation();
      close();
    }
  });
  // R46: the dialog outlives each render; without the render's signal this kept every old canvas alive.
  dialog?.addEventListener('cancel', event => {
    event.preventDefault();
    close();
  }, { signal });

  function typeField(label, value = '') {
    const input = field(label);
    input.placeholder = 'text, int, varchar(100)…';
    input.value = value;
    input.autocomplete = 'off';
    input.spellcheck = false;
    input.setAttribute('list', 'dbl-type-list');
    return input;
  }
  function typeList() {
    const list = element('datalist');
    list.id = 'dbl-type-list';
    for (const value of TYPE_LIST) { const o = element('option'); o.value = value; list.append(o); }
    return list;
  }

  function drawDelete() {
    error.textContent = '';
    const table = field('Table', []);
    const object = field('Item', []);
    const label = (name, input) => {
      const wrapper = element('label', name + ' ');
      wrapper.append(input);
      return wrapper;
    };
    const option = (value, title) => {
      const opt = element('option', title);
      opt.value = value;
      return opt;
    };
    for (const t of model.tables) table.append(option(t.id, t.schema === 'public' ? t.name : t.schema + '.' + t.name));
    const cancel = button('Cancel', close);
    const confirm = button('Confirm delete', async () => {
      if (busy || !draft || confirm.disabled) return;
      busy = true;
      table.disabled = object.disabled = cancel.disabled = confirm.disabled = true;
      try { await commit(draft.next, undefined, undefined, draft.label); }
      catch (e) {
        error.textContent = e.message;
        busy = false;
        table.disabled = object.disabled = cancel.disabled = confirm.disabled = false;
      }
    });
    confirm.className = 'mod-warning';
    const summary = element('p');
    summary.setAttribute('aria-live','polite');
    const footer = element('div');
    footer.className = 'dbl-actions';
    footer.append(cancel, confirm);
    let draft;
    function update() {
      draft = null;
      error.textContent = '';
      confirm.disabled = true;
      if (!object.value) { summary.textContent = 'Select a table or column to preview what will be removed.'; return; }
      try {
        draft = deleteSchema(source,{tableId:table.value,column:JSON.parse(object.value)[0]});
        summary.textContent = draft.label + ' and ' + draft.relationshipCount + ' related foreign key relationship(s). This edits the DBML file, not a database.';
        confirm.disabled = false;
      } catch (e) { summary.textContent = ''; error.textContent = e.message; }
    }
    function pickTable() {
      const target = model.tables.find(t => t.id === table.value);
      object.replaceChildren(option('', 'Choose what to delete'), option(JSON.stringify([null]), 'Entire table'));
      for (const f of target?.fields ?? []) object.append(option(JSON.stringify([f.name]), 'Column: ' + f.name));
      update();
    }
    table.addEventListener('change',pickTable);
    object.addEventListener('change',update);
    surface.replaceChildren(element('h3','Delete schema item'),label('Table',table),label('Item',object),summary,error,footer);
    pickTable();
    table.focus();
  }

  function draw(action, id, selected) {
    error.textContent = '';
    const target = model.tables.find(t => t.id === id);
    const header = element('div');
    header.className = 'dbl-pop-head';
    const heading = element('h3', {table:'Add Table', column:'Add Column', type:'Change Data Type'}[action]);
    const context = element('span', action === 'table' ? 'Primary key first; clear its name to skip it' : target ? 'in ' + target.name : '');
    context.className = 'dbl-pop-context';
    const titles = element('div');
    titles.append(heading, context);
    const dismiss = button('×', close);
    dismiss.className = 'dbl-pop-close';
    dismiss.setAttribute('aria-label', 'Close');
    header.append(titles, dismiss);

    const form = element('div');
    form.className = 'dbl-pop-form';
    const table = field('Table', model.tables.map(t => [t.id, t.schema + '.' + t.name]));
    table.value = id ?? '';
    const name = field(action === 'table' ? 'Table name' : 'Column name');
    name.placeholder = action === 'table' ? 'e.g. customers' : 'e.g. email';
    name.autocomplete = 'off';
    name.spellcheck = false;
    const column = element('select');
    column.setAttribute('aria-label', 'Column');
    const current = () => model.tables.find(t => t.id === table.value)?.fields.find(f => f.name === column.value);
    const type = typeField('Data type (e.g. int or text)');
    function refresh() {
      const fields = model.tables.find(t => t.id === table.value)?.fields ?? [];
      column.replaceChildren(...fields.map(f => {
        const option = element('option', f.name + ' · ' + f.type);
        option.value = f.name;
        return option;
      }));
      column.value = selected ?? fields[0]?.name ?? '';
      selected = undefined;
    }
    function labeled(text, input, parent = form, cls = '') {
      const label = element('label');
      if (cls) label.className = cls;
      label.append(element('span', text), input);
      parent.append(label);
      return label;
    }
    // The table is known from the card that opened the form; keep the select for keyboard/tests, hidden.
    if (action !== 'table') labeled('Table', table).hidden = true;
    if (action === 'type') {
      refresh();
      table.addEventListener('change', refresh);
      labeled('Column', column).hidden = !!column.value;
      context.textContent = (target?.name ?? '') + '.' + column.value + ' · now ' + (current()?.type ?? '');
    }

    const rows = [];
    const rowsBox = element('div');
    let addRow = () => {}, pkName, pkType;
    if (action === 'table') {
      labeled('Table name', name);
      rowsBox.className = 'dbl-col-rows';
      // Primary key row: prefilled from the schema's most common single-column key, editable.
      const counts = new Map();
      for (const t of model.tables) {
        const keys = t.fields.filter(f => f.primary);
        if (keys.length !== 1) continue;
        const k = keys[0].name + '\u0000' + keys[0].type;
        counts.set(k, (counts.get(k) ?? 0) + 1);
      }
      const usual = [...counts].sort((a, b) => b[1] - a[1])[0]?.[0].split('\u0000') ?? ['id', 'int'];
      const fixed = element('div');
      fixed.className = 'dbl-col-row is-key';
      pkName = field('Primary key name');
      pkName.value = /^[A-Za-z_]\w*$/.test(usual[0]) ? usual[0] : 'id';
      pkName.placeholder = 'no primary key';
      pkName.autocomplete = 'off';
      pkName.spellcheck = false;
      pkType = typeField('Primary key type', usual[1] ?? 'int');
      const badge = element('em', 'PK');
      badge.title = 'Primary key. Clear the name to create the table without one.';
      fixed.append(pkName, pkType, badge);
      const caption = element('div', 'Columns');
      caption.className = 'dbl-pop-caption';
      const more = button('＋ Add column', () => addRow(true));
      more.className = 'dbl-add-row';
      form.append(caption, rowsBox, more);
      rowsBox.append(fixed);
      addRow = focus => {
        const n = rows.length + 1;
        const row = element('div');
        row.className = 'dbl-col-row';
        const cn = field('Column ' + n + ' name');
        cn.placeholder = 'column_name';
        cn.autocomplete = 'off';
        cn.spellcheck = false;
        const ct = typeField('Column ' + n + ' type');
        ct.placeholder = 'type';
        const drop = button('×', () => {
          rows.splice(rows.indexOf(item), 1);
          row.remove();
          rows.forEach((r, i) => {
            r.cn.setAttribute('aria-label', 'Column ' + (i + 1) + ' name');
            r.ct.setAttribute('aria-label', 'Column ' + (i + 1) + ' type');
            r.drop.setAttribute('aria-label', 'Remove column ' + (i + 1));
          });
          schedule();
          (rows.at(-1)?.cn ?? more).focus();
        });
        drop.className = 'dbl-row-remove';
        drop.setAttribute('aria-label', 'Remove column ' + n);
        row.append(cn, ct, drop);
        rowsBox.append(row);
        const item = { row, cn, ct, drop };
        rows.push(item);
        if (focus) cn.focus();
        return item;
      };
    } else {
      const pair = element('div');
      pair.className = 'dbl-pop-pair';
      if (action === 'column') labeled('Column name', name, pair, 'is-name');
      labeled(action === 'type' ? 'New data type' : 'Data type', type, pair, 'is-type');
      form.append(pair);
      const choices = element('div');
      choices.className = 'dbl-choices';
      choices.setAttribute('role', 'group');
      choices.setAttribute('aria-label', 'Common data types');
      const chips = TYPE_CHOICES.map(value => {
        const chip = button(value, () => {
          type.value = value;
          error.textContent = '';
          sync();
          schedule(0);
          (action === 'column' && !name.value.trim() ? name : submit).focus();
        });
        choices.append(chip);
        return chip;
      });
      const sync = () => chips.forEach(c => c.setAttribute('aria-pressed', String(c.textContent === type.value.trim())));
      type.addEventListener('input', sync);
      sync();
      form.append(choices);
    }
    form.append(typeList());

    // What will be written, updated as you type (debounced; the same validator as Save).
    const live = element('pre');
    live.className = 'dbl-live';
    live.setAttribute('aria-live', 'polite');
    live.setAttribute('aria-label', 'DBML to be written');
    form.append(live);
    const draftArgs = () => ({ action, tableId: table.value, column: column.value, name: name.value.trim(), type: type.value.trim(),
      columns: rows.map(r => ({ name: r.cn.value, type: r.ct.value })),
      ...(pkName ? { pk: { name: pkName.value, type: pkType.value } } : {}) });
    function render() {
      const args = draftArgs();
      const started = action === 'type' ? !!args.type : action === 'column' ? !!(args.name || args.type) : !!args.name || rows.some(r => r.cn.value || r.ct.value);
      if (!started) {
        live.textContent = action === 'table' ? 'Table … {' + (pkName?.value.trim() ? '\n  ' + pkName.value.trim() + ' ' + pkType.value.trim() + ' [pk]' : '') + '\n}' : '';
        live.dataset.tone = 'idle';
        return;
      }
      try {
        const { diff } = preview(source, args);
        live.textContent = diff.split('\n').filter(l => /^[+-] /.test(l)).join('\n');
        live.dataset.tone = 'ok';
      } catch (e) {
        live.textContent = e.message;
        live.dataset.tone = 'hint';
      }
    }
    function schedule(delay = 140) {
      win?.clearTimeout?.(liveTimer);
      if (!win?.setTimeout || delay === 0) return render();
      liveTimer = win.setTimeout(render, delay);
    }
    form.addEventListener('input', () => { error.textContent = ''; schedule(); });

    const cancel = button('Cancel', close);
    const footer = element('div');
    footer.className = 'dbl-actions';
    const build = () => {
      error.textContent = '';
      const args = draftArgs();
      try {
        // R47 (RT-08): after Add Column, expand and show the card so the new row is not hidden under "+N more".
        const owner = action === 'column' ? model.tables.find(t => t.id === args.tableId)?.name : undefined;
        // The undo history names the step after what the form did.
        const label = action === 'table' ? 'Add table ' + args.name : action === 'column' ? 'Add column ' + owner + '.' + args.name
          : 'Change type of ' + (model.tables.find(t => t.id === args.tableId)?.name ?? '') + '.' + args.column;
        return {...preview(source, args), focusTable: action === 'table' ? args.name : owner, focusColumn: owner ? args.name : undefined, label};
      } catch (e) { error.textContent = e.message; return null; }
    };
    async function persist(draft, submitBtn, alternates) {
      if (busy || submitBtn.disabled || !draft) return;
      busy = true;
      const buttons = [submitBtn,cancel,dismiss,...alternates];
      for (const b of buttons) b.disabled = true;
      const label = submitBtn.textContent;
      submitBtn.classList.add('is-busy');
      name.readOnly = true;
      try { await commit(draft.next, draft.focusTable, draft.focusColumn, draft.label); }
      catch (e) {
        error.textContent = e.message;
        name.readOnly = busy = false;
        submitBtn.classList.remove('is-busy');
        submitBtn.textContent = label;
        for (const b of buttons) b.disabled = false;
      }
    }
    const review = button('Preview', () => {
      const draft = build();
      if (!draft) return;
      const back = button('Back', edit);
      const save = button('Save Changes', () => persist(draft,save,[back]));
      save.className = 'mod-cta';
      footer.replaceChildren(back, cancel, save);
      surface.replaceChildren(element('h3', 'Review changes'), element('pre', draft.diff), error, footer);
      back.focus();
    });
    review.className = 'dbl-review';
    review.title = 'Show the full change before saving';
    const submit = button(action === 'table' && dialog ? 'Save Table' : action === 'type' ? 'Change Type' : 'Add Column',
      () => persist(build(), submit, [review]));
    submit.className = 'mod-cta';
    function edit() {
      error.textContent = '';
      footer.replaceChildren(review, cancel, submit);
      surface.replaceChildren(header, form, error, footer);
      render();
      (action === 'type' ? type : name).focus();
    }
    form.addEventListener('keydown', e => {
      if (e.key !== 'Enter' || e.isComposing || e.target?.tagName === 'BUTTON') return;
      if (e.target === name || e.target === type || e.target === pkName || e.target === pkType || rows.some(r => r.cn === e.target || r.ct === e.target)) {
        e.preventDefault();
        // In the last starting-column row, Enter on a filled name moves to the next row's type.
        const last = rows.at(-1);
        if (action === 'table' && last && e.target === last.ct && last.cn.value.trim() && last.ct.value.trim() && !(e.metaKey || e.ctrlKey)) {
          addRow(true);
          schedule();
          return;
        }
        submit.click();
      }
    });
    edit();
  }
  return trigger;
}
