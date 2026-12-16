import { connectors } from './connect.mjs';
import { CARD_WIDTH as W, LARGE_SCHEMA, packCards, relatedOrder } from './workspace-layout.mjs';
const START = 24;
const LIMIT = 30_000;

export function render(host, filename, model, saved, save, alive = () => true, mountEditor, ui = {zoom:1}) {
  const doc = host.ownerDocument;
  const win = doc.defaultView;
  const events = new win.AbortController();
  const globalOptions = { capture: true, signal: events.signal };
  const node = (tag, cls, text) => {
    const el = doc.createElement(tag);
    if (cls) el.className = cls;
    if (text != null) el.textContent = text;
    return el;
  };
  const root = node('div', 'dbl-root');
  const tool = node('div', 'dbl-toolbar');
  const title = node('span', 'dbl-title', filename);
  const summary = node('span', 'dbl-status', `${model.tables.length} table${model.tables.length === 1 ? "" : "s"} · ${model.links.length} relationship${model.links.length === 1 ? "" : "s"}`);
  const status = node('span', 'dbl-status', saved.size ? 'Saved positions restored' : 'Drag table headers to move tables and save their positions');
  status.setAttribute('role', 'status');
  const viewport = node('div', 'dbl-scroll');
  const stage = node('div', 'dbl-stage');
  const ns = 'http://www.w3.org/2000/svg';
  const svg = doc.createElementNS(ns, 'svg');
  svg.setAttribute('class', 'dbl-lines');
  svg.setAttribute('aria-hidden', 'true');
  if (ui.toggle) tool.append(ui.toggle);
  const sourceActions = node('div','dbl-source-toolbar');
  if (ui.mountSourceActions) {
    tool.append(sourceActions);
    ui.mountSourceActions(sourceActions);
  }
  if (ui.draft) status.textContent = 'Preview · Unsaved DBML';
  tool.append(title, summary, status);
  const workspace = node('div','dbl-workspace-tools');
  tool.append(workspace);
  stage.append(svg);
  if (!model.tables.length) stage.append(node('div','dbl-empty','Add a table or write a Table block in the DBML editor.'));
  viewport.append(stage);
  root.append(tool);
  let trigger;
  if (mountEditor) {
    const panel = node('div');
    root.append(panel);
    trigger = mountEditor(tool, panel);
  }
  root.append(viewport);
  host.replaceChildren(root);

  const cards = new Map();
  const zoom = node('div','dbl-zoom');
  function control(label, hint, click) {
    const btn = node('button','',label);
    btn.type = 'button';
    btn.title = hint;
    btn.setAttribute('aria-label',hint);
    btn.addEventListener('click',click);
    zoom.append(btn);
    return btn;
  }
  function scale(value, anchorX = viewport.clientWidth / 2, anchorY = viewport.clientHeight / 2) {
    const ratio = Math.min(2,Math.max(.01,value));
    const factor = ratio / ui.zoom;
    const x = (viewport.scrollLeft + anchorX) * factor - anchorX;
    const y = (viewport.scrollTop + anchorY) * factor - anchorY;
    ui.zoom = ratio;
    stage.style.zoom = String(ratio);
    percent.textContent = Math.round(ratio * 100) + '%';
    area();
    viewport.scrollLeft = Math.max(0,x);
    viewport.scrollTop = Math.max(0,y);
  }
  function fitAll() {
    const items = [...cards.values()];
    if (!items.length || !viewport.clientWidth || !viewport.clientHeight) return;
    const left = Math.min(...items.map(c=>c.p.x));
    const top = Math.min(...items.map(c=>c.p.y));
    const right = Math.max(...items.map(c=>c.p.x+W));
    const bottom = Math.max(...items.map(c=>c.p.y+c.el.offsetHeight));
    const pad = viewport.clientWidth < 420 ? 32 : 50;
    scale(Math.min(1, Math.max(1, viewport.clientWidth-pad)/Math.max(1,right-left),
      Math.max(1,viewport.clientHeight-pad)/Math.max(1,bottom-top)));
    viewport.scrollLeft = Math.max(0, (left + right) * ui.zoom / 2 - viewport.clientWidth/2);
    viewport.scrollTop = Math.max(0, (top + bottom) * ui.zoom / 2 - viewport.clientHeight/2);
  }
  const stepZoom = dir => scale(ui.zoom * (dir > 0 ? 1.25 : .8));
  control('−','Zoom out',()=>stepZoom(-1));
  const percent = control('100%','Actual size',()=>scale(1));
  control('＋','Zoom in',()=>stepZoom(1));
  control('⛶','Fit diagram to view',fitAll);
  root.append(zoom);
  viewport.addEventListener('wheel', e=>{
    if ((!e.ctrlKey && !e.metaKey) || activeDrag || !alive()) return;
    e.preventDefault();
    const box = viewport.getBoundingClientRect();
    scale(ui.zoom * Math.exp(-Math.min(120,Math.max(-120,e.deltaY)) * .012),
      e.clientX-box.left,e.clientY-box.top);
  },{passive:false});
  let pan;
  viewport.addEventListener('pointerdown', e=>{
    if (e.target !== stage || e.button !== 0) return;
    viewport.setPointerCapture(e.pointerId);
    pan = {id:e.pointerId,x:e.clientX+viewport.scrollLeft,y:e.clientY+viewport.scrollTop};
  });
  viewport.addEventListener('pointermove', e=>{
    if (pan?.id !== e.pointerId) return;
    viewport.scrollLeft = pan.x-e.clientX;
    viewport.scrollTop = pan.y-e.clientY;
  });
  viewport.addEventListener('lostpointercapture',()=>{ pan = null; });
  const edges = new Map();
  let failed = false;
  let activeDrag = null;
  let arranging = null, batchBusy = false, writes = 0;
  let highlighted = null, lastQuery = '', findIndex = 0;
  const bounded = n => Math.min(LIMIT, Math.max(0, Math.round(n)));
  const same = (a, b) => a.x === b.x && a.y === b.y;
  const allowedKeys = { ArrowRight:[1,0], ArrowDown:[0,1], ArrowLeft:[-1,0], ArrowUp:[0,-1] };

  function position(card, point) {
    card.p = { x: bounded(point.x), y: bounded(point.y) };
    card.el.style.left = card.p.x + 'px';
    card.el.style.top = card.p.y + 'px';
  }
  function area() {
    let right = Math.max(viewport.clientWidth / ui.zoom, 620);
    let bottom = Math.max(viewport.clientHeight / ui.zoom, 560);
    for (const c of cards.values()) {
      right = Math.max(right, c.p.x + W + 120);
      bottom = Math.max(bottom, c.p.y + c.el.offsetHeight + 120);
    }
    stage.style.width = right + 'px';
    stage.style.height = bottom + 'px';
  }
  function lines(card) {
    for (const edge of card ? edges.get(card.id) ?? [] : allEdges) {
      const [a, b] = edge.ends;
      const ay = a.p.y + edge.offsets[0], by = b.p.y + edge.offsets[1];
      const right = a.p.x <= b.p.x;
      const x1 = a.p.x + (right ? W : 0), x2 = b.p.x + (right && a !== b ? 0 : W);
      const mid = (x1+x2)/2;
      edge.dots.forEach((dot,i)=>{
        dot.setAttribute('cx',i ? x2 : x1);
        dot.setAttribute('cy',i ? by : ay);
      });
      edge.path.setAttribute('d', a === b
        ? `M ${a.p.x+W} ${ay} C ${x1+60} ${ay-12}, ${x1+60} ${by+12}, ${x2} ${by}`
        : `M ${x1} ${ay} C ${mid} ${ay}, ${mid} ${by}, ${x2} ${by}`);
    }
  }
  const tableSearch = node('div','dbl-search-tools');
  const find = node('input','dbl-table-search');
  find.type = 'search';
  find.placeholder = 'Find a table…';
  find.setAttribute('aria-label','Find a table');
  const jump = node('button','', 'Find');
  jump.type = 'button';
  jump.title = 'Go to the first or next matching table';
  tableSearch.append(find,jump);
  workspace.append(tableSearch);
  function findTable() {
    const query = find.value.trim().toLocaleLowerCase();
    if (!query) return;
    const matches = [...cards.values()].filter(c=>c.label.toLocaleLowerCase().includes(query));
    const exact = matches.findIndex(c=>c.label.toLocaleLowerCase()===query);
    if (exact>0) matches.unshift(matches.splice(exact,1)[0]);
    if (lastQuery !== query) { lastQuery=query; findIndex=0; }
    status.dataset.tone='';
    if (!matches.length) {
      highlighted?.el.classList.remove('is-found');
      highlighted=null;
      status.textContent='No matching table';
      return;
    }
    const card = matches[findIndex++ % matches.length];
    highlighted?.el.classList.remove('is-found');
    highlighted=card;
    card.el.classList.add('is-found');
    if (ui.zoom < .85) scale(.85);
    viewport.scrollLeft=Math.max(0,(card.p.x+W/2)*ui.zoom-viewport.clientWidth/2);
    const headerOffset=Math.min(card.el.offsetHeight/2,viewport.clientHeight/3/ui.zoom);
    viewport.scrollTop=Math.max(0,(card.p.y+headerOffset)*ui.zoom-viewport.clientHeight/2);
    status.textContent=matches.length===1 ? `Showing ${card.label}` :
      `Showing ${card.label} (${(findIndex-1)%matches.length+1}/${matches.length})`;
  }
  jump.addEventListener('click',findTable);
  find.addEventListener('keydown',e=>{
    if (e.key==='Enter') { e.preventDefault(); findTable(); }
    if (e.key==='Escape') {
      find.value=''; lastQuery=''; highlighted?.el.classList.remove('is-found');
    }
  });
  find.disabled=jump.disabled=model.tables.length===0;

  const arrangement = node('div','dbl-arrange-tools');
  function arrangeButton(label, action) {
    const b=node('button','',label); b.type='button'; b.addEventListener('click',action);
    arrangement.append(b); return b;
  }
  const snapshot = () => {
    // Chromium's CSS zoom rounds some row heights differently; pack in 100% world units.
    const zoom = stage.style.zoom;
    try {
      if (zoom && zoom !== '1') stage.style.zoom='1';
      return [...cards.values()].map(c=>({id:c.id,height:c.el.offsetHeight}));
    } finally {
      if (zoom && zoom !== '1') stage.style.zoom=zoom;
    }
  };
  const pack = order => packCards(order,viewport.offsetWidth || viewport.clientWidth,
    viewport.offsetHeight || viewport.clientHeight);
  function drawPositions(positions) {
    for (const [id,p] of positions) if (cards.has(id)) position(cards.get(id),p);
    area();
    lines();
  }
  const canArrange=()=>!ui.draft && typeof ui.saveArrangement==='function' &&
    (!ui.canArrange || ui.canArrange()) && !failed && !batchBusy && !writes && !activeDrag && alive();
  const auto=arrangeButton('Auto Arrange',()=>{
    if (!canArrange() || cards.size<2) return;
    if (!arranging) arranging = new Map([...cards].map(([id,c])=>[id,{...c.p}]));
    drawPositions(pack(relatedOrder(snapshot(),model.links)));
    fitAll();
    status.dataset.tone='';
    status.textContent='Layout preview · Save positions or undo';
    updateArrangementControls();
  });
  const saveAll=arrangeButton('Save Positions',async()=>{
    if (!canArrange() || !arranging) return;
    if (![...cards].some(([id,c])=>!same(arranging.get(id),c.p))) {
      arranging=null; updateArrangementControls(); status.textContent='Positions unchanged'; return;
    }
    // Pin every card; unsaved defaults depend on the viewport width and could shift on reopen.
    const moves=[...cards].map(([id,c])=>[id,{...c.p}]);
    batchBusy=true;
    updateArrangementControls();
    status.textContent='Saving positions…';
    try {
      const receipt=await ui.saveArrangement(moves);
      if (!alive() || events.signal.aborted) return;
      if (!['host-confirmed','unchanged'].includes(receipt?.status)) throw Error('Unconfirmed');
      arranging=null;
      status.textContent='Positions saved';
    } catch {
      if (!alive() || events.signal.aborted) return;
      drawPositions(arranging);
      arranging=null; failed=true;
      status.dataset.tone='error';
      status.textContent='Could not confirm that positions were saved. Close and reopen the diagram.';
    } finally { batchBusy=false; updateArrangementControls(); }
  });
  const undo=arrangeButton('Undo Layout',()=>{
    if (!arranging || batchBusy || !alive()) return;
    drawPositions(arranging);
    arranging=null;
    status.dataset.tone='';
    status.textContent='Layout restored';
    updateArrangementControls();
  });
  function updateArrangementControls() {
    auto.disabled=!!ui.draft || typeof ui.saveArrangement!=='function' || failed || batchBusy || !!writes || cards.size<2;
    saveAll.hidden=undo.hidden=!arranging;
    saveAll.disabled=undo.disabled=batchBusy;
    ui.hasLayoutPreview=!!arranging;
    if (ui.layoutButton) ui.layoutButton.disabled=!!ui.draft || !cards.size || !!arranging;
  }
  workspace.append(arrangement);
  if (ui.layoutButton) workspace.append(ui.layoutButton);

  async function persist(card, before) {
    if (same(card.p, before) || !alive()) return;
    if (failed || card.saving || batchBusy || arranging) return;
    const next = { ...card.p };
    card.saving = true;
    writes++;
    updateArrangementControls();
    status.dataset.tone = '';
    status.textContent = 'Saving positions…';
    try {
      const receipt = await save(card.id, next);
      if (!alive()) return;
      if (receipt.status !== 'host-confirmed' && receipt.status !== 'unchanged') throw new Error('Unconfirmed');
      if (!failed) status.textContent = 'Positions saved';
    } catch {
      if (!alive()) return;
      failed = true;
      position(card, before);
      lines(card);
      area();
      status.dataset.tone = 'error';
      status.textContent = 'Could not confirm that positions were saved. Close and reopen the diagram.';
      if (activeDrag) endDrag(true);
    } finally {
      card.saving = false; writes--; updateArrangementControls();
    }
  }

  function endDrag(cancelled) {
    const d = activeDrag;
    if (!d) return;
    activeDrag = null;
    if (d.btn.hasPointerCapture(d.pointer)) d.btn.releasePointerCapture(d.pointer);
    if (cancelled || failed) {
      position(d.card, d.before);
      lines(d.card);
      area();
    } else {
      area();
      void persist(d.card, d.before);
    }
  }

  // Release may arrive outside the originating grip after capture in Obsidian.
  // Observer accepts only the active pointer or primary mouse release, and never saves twice.
  win.addEventListener('pointerup', e => {
    if (activeDrag?.pointer === e.pointerId) endDrag(false);
  }, globalOptions);
  win.addEventListener('mouseup', e => {
    if (activeDrag?.mouse && e.button === 0) endDrag(false);
  }, globalOptions);
  win.addEventListener('pointercancel', e => {
    if (activeDrag?.pointer === e.pointerId) endDrag(true);
  }, globalOptions);
  win.addEventListener('blur', () => endDrag(true), globalOptions);
  win.addEventListener('keydown', e => {
    if (activeDrag && e.key === 'Escape') { e.preventDefault(); endDrag(true); }
  }, globalOptions);

  const ports = ui.connect ? connectors(stage,svg,status,ui,events.signal) : null;
  const foreign = new Map();
  for (const link of model.links) {
    for (const endpoint of link.endpoints) {
      if (endpoint.multiplicity !== '*') continue;
      if (!foreign.has(endpoint.table)) foreign.set(endpoint.table,new Set());
      for (const name of endpoint.fields) foreign.get(endpoint.table).add(name);
    }
  }
  const allEdges = [];
  for (const table of model.tables) {
    const label = table.schema === 'public' ? table.name : table.schema + '.' + table.name;
    const el = node('section', 'dbl-card');
    const grip = node('button', 'dbl-grip', label);
    ports?.target(grip,table);
    grip.type = 'button';
    grip.setAttribute('aria-label', 'Move table ' + label);
    grip.title = 'Drag the table header or use the arrow keys to move it.';
    const list = node('ul', 'dbl-fields');
    const rows = new Map();
    for (const field of table.fields) {
      const row = node('li', 'dbl-field');
      ports?.add(row,table,field);
      if (field.primary) row.append(node('span', 'dbl-key', 'PK'));
      if (foreign.get(table.id)?.has(field.name)) row.append(node('span','dbl-key dbl-fk','FK'));
      row.append(node('span', 'dbl-name', field.name));
      const value = field.type;
      const type = trigger ? trigger(value, 'type', table, field) : node('span', '', value);
      type.className = 'dbl-type';
      type.title = 'Change data type for ' + label + '.' + field.name;
      type.setAttribute('aria-label', type.title + ' (' + value + ')');
      row.append(type);
      rows.set(field.name,row);
      list.append(row);
    }
    el.append(grip, list);
    if (trigger) {
      const plus = trigger('＋ Add Column', 'column', table);
      plus.className = 'dbl-column';
      plus.title = 'Add column to ' + label;
      plus.setAttribute('aria-label', plus.title);
      el.append(plus);
    }
    stage.append(el);
    const card = { id: table.id, label, rows, el, p:{x:START,y:START}, saving: false };
    cards.set(table.id, card);

    if (ui.draft) {
      grip.disabled = true;
      grip.title = 'Save the DBML before moving tables.';
      continue;
    }
    grip.addEventListener('pointerdown', e => {
      if (activeDrag || failed || card.saving || batchBusy || e.button !== 0 || !alive()) return;
      grip.setPointerCapture(e.pointerId);
      activeDrag = { btn: grip, card, before: {...card.p}, pointer:e.pointerId, mouse:e.pointerType==='mouse', x:e.clientX, y:e.clientY,
        left:viewport.scrollLeft, top:viewport.scrollTop };
    });
    grip.addEventListener('pointermove', e => {
      const d = activeDrag;
      if (d?.pointer !== e.pointerId || d.btn !== grip || !alive()) return;
      if (d.mouse && (e.buttons & 1) === 0) { endDrag(false); return; }
      position(card, {x:d.before.x + (e.clientX - d.x + viewport.scrollLeft - d.left)/ui.zoom,
        y:d.before.y + (e.clientY - d.y + viewport.scrollTop - d.top)/ui.zoom});
      lines(card);
    });
    grip.addEventListener('pointerup', e => {
      if (activeDrag?.btn === grip && activeDrag.pointer === e.pointerId) endDrag(false);
    });
    for (const event of ['pointercancel','lostpointercapture']) {
      grip.addEventListener(event, e => {
        if (activeDrag?.btn === grip && activeDrag.pointer === e.pointerId) endDrag(true);
      });
    }
    grip.addEventListener('keydown', e => {
      if (!Object.hasOwn(allowedKeys, e.key)) return;
      e.preventDefault();
      if (activeDrag || failed || card.saving || batchBusy || !alive()) return;
      const before = { ...card.p };
      const [dx,dy] = allowedKeys[e.key];
      const jump = e.shiftKey ? 48 : 12;
      position(card, {x:before.x + dx * jump, y:before.y + dy * jump});
      lines(card);
      area();
      void persist(card, before);
    });
  }
  for (const link of model.links) {
    const ends = link.endpoints.map(e => cards.get(e.table));
    if (!ends.every(Boolean)) continue;
    const path = doc.createElementNS(ns, 'path');
    path.setAttribute('fill', 'none');
    path.setAttribute('stroke', 'currentColor');
    path.setAttribute('stroke-width', '2');
    path.setAttribute('opacity', '0.8');
    svg.append(path);
    const offsets = link.endpoints.map((e,i)=>{
      const row = ends[i].rows.get(e.fields[0]);
      return row ? row.offsetTop + row.offsetHeight/2 : 23;
    });
    const dots = link.endpoints.map(endpoint=>{
      const dot = doc.createElementNS(ns,'circle');
      dot.setAttribute('r',endpoint.multiplicity === '*' ? '5' : '3');
      dot.setAttribute('fill','currentColor');
      svg.append(dot);
      return dot;
    });
    const edge = { ends, path, offsets, dots };
    allEdges.push(edge);
    for (const card of new Set(ends)) {
      const adjacent = edges.get(card.id) ?? [];
      edges.set(card.id, [...adjacent, edge]);
    }
  }
  const initialPositions=pack(snapshot());
  for (const [id,card] of cards) position(card,saved.get(id) ?? initialPositions.get(id));
  scale(ui.zoom);
  viewport.scrollLeft = ui.left ?? 0;
  viewport.scrollTop = ui.top ?? 0;
  if (!ui.overviewOpened && cards.size>=LARGE_SCHEMA) {
    fitAll();
    ui.overviewOpened=true;
  }
  lines();
  updateArrangementControls();
  const resize = win.ResizeObserver ? new win.ResizeObserver(area) : null;
  resize?.observe(viewport);
  return () => {
    resize?.disconnect();
    ui.left = viewport.scrollLeft;
    ui.top = viewport.scrollTop;
    activeDrag = null; events.abort(); };
}
