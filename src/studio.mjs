import { prepareLayoutSave, savedMessage, endAt } from './layout-save.mjs';
import { layoutModel } from './unified.mjs';
import { renderDiagram, labelTool } from './canvas.cjs';
import { parseDiagram } from './diagram-model.mjs';
import { linkFields, unlinkRef, keyboardTargets } from './edits.mjs';
import { connectors } from './connect.mjs';
import { controls, editor } from './controls.mjs';
import { showRecoveryCopy } from './drafts.mjs';
import { LARGE_SCHEMA, packCards } from './workspace-layout.mjs';
import { tableBlocks, blockAt, findAll } from './source-nav.mjs';
import { sameLayout, sameSavedLayout, expandedChanged, mergeLayout } from './history.mjs';

const OUTSIDE = 'This file changed outside this diagram, so the undo history was cleared and that change was kept. Close and reopen the diagram to continue.';
const TYPED = 'The DBML draft has typing that Undo doesn’t track. Use Undo in the code panel, or Save DBML or Revert Draft first.';
const UNSAVED = 'Save DBML or Revert Draft first, so the unsaved DBML isn’t lost.';

export function studio(host, filename, original, saved, alive, source, commit, app, saveLayout, savedLabels = new Map(), resume = {}) {
  const {element, button} = controls(host);
  const win = host.ownerDocument.defaultView;
  const shell = element('div');
  shell.className = 'dbl-studio dbl-inline';
  const canvas = element('div');
  canvas.className = 'dbl-canvas dbl-inline-canvas';
  const pane = element('div');
  pane.className = 'dbl-code';
  const header = element('div');
  header.className = 'dbl-code-head';
  const body = element('div');
  body.className = 'dbl-source';
  const gutter = element('div');
  gutter.setAttribute('aria-hidden','true');
  const input = element('textarea');
  input.setAttribute('aria-label','DBML');
  input.spellcheck = false;
  input.wrap = 'off';
  input.placeholder = 'Table users {\n  id int [pk]\n  name text\n}';
  const info = element('div');
  info.className = 'dbl-status';
  info.setAttribute('aria-live','polite');
  const routes = {ways:new Map(), sides:new Map(), stable:new Map(resume.savedRoutes || [])};
  const labelPositions = savedLabels === null ? null : new Map(savedLabels);
  let labelReadback = new Map(labelPositions);
  let dispose, snapshot, refreshGeometry, timer, liveStatus, canvasCommand, cancelLink, valid = false, dirty = false, waiting = false;
  let busy = false, layoutBusy = false, formOpen = false, editing = resume.editing ?? false, closed = false;
  const recovery = resume.recovery;
  let recovered = resume.sessionDraft == null ? recovery?.found ?? null : null;
  let draftStatus = '';
  let blockCache = {text:null, blocks:[]}, bandRange = null, hits = [], hitIx = -1, markedTable = null, currentInline = null;
  // Undo history of this file (kept by the view across reloads after a save), the canvas it acts on,
  // and a check that the file still holds the text this diagram was opened from.
  const history = resume.history ?? null;
  const fileCurrent = resume.fileCurrent ?? (async () => true);
  const notify = resume.notify ?? (() => {});
  let canvasApi = null, travelling = false, historyMessage = '', canvasDraft = false, cleanLayout = null;

  let lastValid = original, lastSource = source.replace(/\r\n?/g,'\n');
  const initial = lastSource;
  const mixed = /\r(?!\n)/.test(source) || (source.includes('\r\n') && /(^|[^\r])\n/.test(source));
  input.value = resume.sessionDraft ?? initial;
  const sourceActions = element('div');
  sourceActions.className = 'dbl-source-actions';
  let toolbarActions;
  const sourceToggle = button('Show DBML', ()=>showSource(pane.hidden));
  const visualToggle = button('Edit Schema', () => {
    if (formOpen || mixed || busy || layoutBusy || recovered) return;
    editing = !editing;
    cancelLink?.();
    refreshMode();
    refreshGeometry?.();
  });
  visualToggle.className = 'dbml-mode-btn';
  sourceToggle.className = 'dbml-mode-btn';
  const reset = button('Revert Draft', () => {
    if (busy || formOpen || recovered) return;
    draftEdit('Revert Draft', () => { input.value = initial; });
  });
  // File text as Save DBML writes it (the draft is kept with \n line endings).
  const toFile = text => source.includes('\r\n') ? text.replace(/\n/g,'\r\n') : text;
  const saveSource = async (next, focusTable, focusColumn, label = 'Save DBML') => {
    if (!valid || waiting || busy || mixed || layoutBusy || travelling || !alive()) throw new Error('The editor is not ready.');
    busy = true;
    refreshMode();
    const restore = history?.commit({fileBefore:source, committed:next, layout:canvasLayout(), label, toFile});
    try {
      const state = snapshot?.();
      if (focusColumn && state) state.expanded = [...new Set([...(state.expanded ?? []), focusTable])];
      await commit(next,{editing,sourceOpen:!pane.hidden,state,focusTable,focusColumn});
    } catch (e) {
      restore?.();
      throw e;
    } finally {
      busy = false;
      if (!closed) refreshMode();
    }
  };
  // A change to the unsaved DBML made from the canvas or a button (not typing): one undo step.
  // The canvas layout for a step; a draft preview keeps the saved-file positions of what it hides.
  const canvasLayout = () => canvasApi ? (canvasDraft ? mergeLayout(canvasApi.take(), cleanLayout) : canvasApi.take()) : null;
  function draftEdit(label, change) {
    const before = {draft:input.value, layout:canvasLayout()};
    change();
    if (history && input.value !== before.draft) {
      history.awaiting = history.record({kind:'draft', label, before, after:{draft:input.value, layout:null}});
      history.notice = '';
    }
    checkpoint();
    numberLines();
    update();
  }
  const historyEnabled = () => !!history && !!canvasApi && !closed && alive() && !busy && !layoutBusy && !formOpen
    && !waiting && !recovered && !travelling;
  function refreshHistory() {
    canvasApi?.history({undo:history?.undoStep?.label ?? null, redo:history?.redoStep?.label ?? null, enabled:historyEnabled()});
  }
  function rebase(message) {
    history?.clear(message);
    report(message, 'error');
    notify(message);
    return false;
  }
  function showLayout(layout, expanded) {
    if (!layout || !canvasApi) return;
    canvasApi.apply(layout, {expanded});
    if (history?.savedLayout) canvasApi.setDirty(!sameSavedLayout(canvasApi.take(), history.savedLayout));
  }
  // Undo (dir -1) or redo (+1) one step. A step that changed the saved file writes the file back
  // through the same save as a schema edit; first the file is checked against the text this diagram
  // was opened from, so a change made outside is never overwritten.
  async function travel(dir) {
    const step = dir < 0 ? history?.undoStep : history?.redoStep;
    if (!step || !historyEnabled() || !canvasApi.idle()) return false;
    const from = dir < 0 ? step.after : step.before, to = dir < 0 ? step.before : step.after;
    const done = (dir < 0 ? 'Undid ' : 'Redid ') + step.label;
    travelling = true;
    refreshMode();
    try {
      if (!(await fileCurrent())) return rebase(OUTSIDE);
      // Something may have changed while the file was read (a drag ended, the view closed).
      if (closed || !alive() || (dir < 0 ? history.undoStep : history.redoStep) !== step || !canvasApi.idle()) return false;
      if (step.kind === 'layout') {
        history.move(dir);
        showLayout(to.layout, expandedChanged(step));
        report(done);
        return true;
      }
      if (step.kind === 'draft') {
        if (input.value !== from.draft) { report(TYPED, 'error'); return false; }
        history.move(dir);
        history.onReady = {layout:to.layout, expanded:expandedChanged(step)};
        historyMessage = done;
        input.value = to.draft;
        travelling = false;
        checkpoint();
        numberLines();
        update();
        return true;
      }
      if (input.value !== initial) { report(UNSAVED, 'error'); return false; }
      if (source !== from.file) return rebase(OUTSIDE);
      history.move(dir);
      history.onReady = {layout:to.layout, expanded:expandedChanged(step), message:done};
      const state = {...snapshot?.(), positions:new Map(to.layout?.positions ?? [])};
      if (expandedChanged(step)) state.expanded = [...to.layout.expanded];
      busy = true;
      refreshMode();
      try {
        await commit(to.file,{editing,sourceOpen:!pane.hidden,state});
      } catch (e) {
        history.onReady = null;
        history.move(-dir);
        busy = false;
        return rebase((e?.message || 'Could not save the file.') + ' Undo history was cleared.');
      }
      return true;
    } finally {
      travelling = false;
      busy = false;
      if (!closed) refreshMode();
    }
  }
  const apply = button('Save DBML', async () => {
    if (apply.disabled) return;
    try {
      await saveSource(source.includes('\r\n') ? input.value.replace(/\n/g,'\r\n') : input.value);
    } catch (e) { report(e.message, 'error'); }
  });
  apply.className = 'mod-cta';
  sourceActions.append(reset,apply);
  header.append(element('strong','‹/›  DBML'));
  // R48: find bar + go-to-table, and a line band that marks the picked table or current match.
  const finder = element('div');
  finder.className = 'dbl-code-find';
  finder.setAttribute('role','search');
  const goTo = element('select');
  goTo.setAttribute('aria-label','Go to table');
  goTo.title = 'Go to table';
  const query = element('input');
  query.type = 'search';
  query.placeholder = 'Find in DBML';
  query.setAttribute('aria-label','Find in DBML');
  query.title = 'Find in DBML (⌘F / Ctrl+F) · Enter next · Shift+Enter previous · Esc back to code';
  query.spellcheck = false;
  query.autocomplete = 'off';
  const count = element('span');
  count.className = 'dbl-find-count';
  count.setAttribute('aria-live','polite');
  const prevHit = button('↑', ()=>stepFind(-1));
  prevHit.setAttribute('aria-label','Previous match');
  prevHit.title = 'Previous match (Shift+Enter)';
  const nextHit = button('↓', ()=>stepFind(1));
  nextHit.setAttribute('aria-label','Next match');
  nextHit.title = 'Next match (Enter)';
  finder.append(goTo,query,count,prevHit,nextHit);
  const band = element('span');
  band.className = 'dbl-source-mark';
  band.hidden = true;
  body.append(gutter,input,band);
  pane.append(header,finder,body,info);
  const dialog = element('dialog');
  dialog.className = 'dbl-inspector dbl-add-table-dialog';
  dialog.setAttribute('aria-label','Add Table');
  const recoveryBar = element('div');
  recoveryBar.className='dbl-draft-recovery';
  recoveryBar.setAttribute('role','status');
  recoveryBar.hidden=true;
  const recoveryNotice=element('span');
  recoveryNotice.className='dbl-draft-notice';
  recoveryNotice.setAttribute('aria-live','polite');
  recoveryBar.append(recoveryNotice);
  if (recovered) {
    const restore=button('Restore Draft',()=>{
      if (!recovered?.matches || mixed || closed) return;
      input.value=recovered.text;
      recovered=null;
      recoveryBar.hidden=true;
      numberLines();
      checkpoint();
      showSource(true);
      update();
      input.focus();
    });
    restore.hidden=!recovered.matches || mixed;
    const view=button('View Draft',()=>{
      if (!closed && recovered) showRecoveryCopy(shell,recovered.text);
    });
    const discard=button('Discard Local Draft',()=>{
      if (!recovered || closed) return;
      if (recovery.discard()!=='saved') {
        recoveryNotice.textContent='Could not discard this recovery copy. It may have changed in another window.';
        return;
      }
      recovered=null;
      recoveryBar.hidden=true;
      update();
    });
    recoveryNotice.textContent=recovered.matches
      ? 'An unsaved local draft is available. Restore it to preview; the file is not changed.'
      : 'The saved file changed since this draft. View or copy the draft to compare; it cannot replace this file.';
    recoveryBar.append(restore,view,discard);
    recoveryBar.hidden=false;
  }
  shell.append(pane,canvas,dialog);
  host.replaceChildren(recoveryBar,shell);
  host.classList.add('dbl-recovery-host');

  function checkpoint() {
    const result=recovery?.persist(input.value);
    draftStatus = result === 'oversize' ? 'Draft exceeds local recovery size. Copy your changes before closing.'
      : result === 'newer' ? 'A different window saved a recovery copy. This draft is not backed up.'
      : result === 'unavailable' && input.value!==initial ? 'Local draft recovery is unavailable. Save or copy before closing.'
      : '';
  }
  function report(text, tone = '') {
    for (const target of [info,liveStatus]) {
      if (!target) continue;
      target.dataset.tone=tone;
      target.textContent=draftStatus ? [text,draftStatus].filter(Boolean).join(' · ') : text;
      // The toolbar copy can be cut off in a very narrow pane; the full text stays on hover.
      target.title=target.textContent;
    }
  }
  function refreshMode() {
    const active = editing && !mixed;
    canvas.classList.toggle('dbml-is-editing',active);
    labelTool(visualToggle, active ? 'check' : 'pencil', active ? 'Done Editing' : 'Edit Schema', active ? 'Done' : 'Edit');
    visualToggle.setAttribute('aria-pressed',String(active));
    visualToggle.disabled = !!recovered || mixed || formOpen || busy || layoutBusy;
    input.readOnly = !!recovered || mixed || busy || layoutBusy || formOpen;
    apply.disabled = !dirty || !valid || waiting || input.readOnly;
    reset.disabled = !!recovered || !dirty || busy || layoutBusy || formOpen;
    sourceActions.hidden = pane.hidden && !dirty;
    canvas.querySelector('.dbml-viewport')?.toggleAttribute('inert',waiting || busy);
    refreshHistory();
  }
  function showSource(open) {
    pane.hidden = !open;
    labelTool(sourceToggle, open ? 'panelClose' : 'panelOpen', open ? 'Hide DBML' : 'Show DBML', open ? 'Hide code' : 'Show code');
    sourceToggle.title = open ? 'Hide the DBML code panel' : 'Show the DBML code panel beside the diagram';
    sourceToggle.setAttribute('aria-pressed', String(open));
    sourceToggle.setAttribute('aria-expanded', String(open));
    (open ? header : toolbarActions ?? header).append(sourceActions);
    if (!open) markCanvas(null);
    paintBand();
    refreshMode();
  }
  showSource(resume.sourceOpen ?? (original.tables.length < LARGE_SCHEMA && !(host.clientWidth > 0 && host.clientWidth < 700)));

  function numberLines() {
    gutter.textContent = Array.from({length:input.value.split('\n').length},(_,i)=>i+1).join('\n');
    gutter.scrollTop = input.scrollTop;
  }
  function draw(model, draft, sourceText) {
    const state = snapshot?.() ?? resume.state;
    dispose?.();
    const events = new win.AbortController();
    const layout = layoutModel(sourceText,model,saved);
    routes.ways.clear(); routes.sides.clear();
    layout.refs.forEach((ref,index)=>{
      const key=JSON.stringify([ref.fromTable,ref.fromCols||[ref.fromCol],ref.toTable,ref.toCols||[ref.toCol],ref.name||""]);
      const route=routes.stable.get(key);
      const ends=route?.ends||[];
      const currentEnds=[ref.fromTable,ref.toTable].map(name=>({name,...layout.positions.get(name)}));
      const fits=ends.length===2&&ends.every((saved,i)=>saved.table===currentEnds[i].name&&endAt(saved,currentEnds[i]));
      if(route&&fits){routes.ways.set(`edge:${index}`,route.points.map(([x,y])=>({x,y})));routes.sides.set(`edge:${index}`,route.sides)}
    });
    const inline = {
      initialView:resume.initialView, state, pickTable:name=>pickTable(name), focusTable: !snapshot && resume.focusTable, focusColumn: !snapshot && resume.focusColumn, balance: model.tables.length >= LARGE_SCHEMA, pack:packCards,
      tables:new Map(model.tables.map(t=>[t.id,t])),
      hold(fn, redraw, command){ snapshot=fn; refreshGeometry=redraw; canvasCommand=command; },
      // The canvas is drawn: fill in or apply what the undo history was waiting for.
      ready(api){
        canvasApi=api;
        canvasDraft=draft;
        if (history) {
          if (!history.savedLayout && !draft) history.savedLayout=api.take();
          const job=history.onReady;
          history.onReady=null;
          if (job) {
            showLayout(job.layout, job.expanded);
            if (job.message) historyMessage=job.message;
          }
          if (history.awaiting) {
            history.awaiting.after.layout=canvasLayout();
            history.awaiting=null;
          }
          if (!draft) cleanLayout=api.take();
        }
        refreshHistory();
      },
      record(label, before, merge){
        if (!history || !canvasApi || closed) return;
        const after=canvasApi.take();
        if (sameLayout(before, after)) return;
        if (!canvasDraft) cleanLayout=after;
        history.record({kind:'layout', label, before:{layout:canvasDraft ? mergeLayout(before, cleanLayout) : before}, after:{layout:canvasDraft ? mergeLayout(after, cleanLayout) : after}}, merge);
        history.notice='';
        refreshHistory();
      },
      travel(dir){ return travel(dir); },
      saved(){ if (history && canvasApi) history.savedLayout=canvasApi.take(); },
      layoutBusy(on){ layoutBusy=on; refreshMode(); },
      // Remove one relationship from the draft; the file changes only on Save DBML.
      unlink(ref){
        if (recovered || !editing || mixed || !valid || waiting || formOpen || busy || layoutBusy || closed || !alive()) return false;
        let next;
        try {
          next=unlinkRef(input.value,ref);
        } catch (err) {
          if (liveStatus) { liveStatus.dataset.tone='error'; liveStatus.textContent=err.message; }
          return false;
        }
        draftEdit('Remove relationship', () => { input.value=next; });
        return true;
      },
      canSaveLayout(){ return !recovered && valid && !dirty && !waiting && !busy && !layoutBusy && !formOpen && !closed && alive(); },
      mount(tools, panel, status){
        liveStatus=status;
        const actions=element('div');
        actions.className='dbl-inline-tools dbml-group is-mode';
        actions.setAttribute('role','group');
        actions.setAttribute('aria-label','Schema mode');
        toolbarActions=element('span');
        toolbarActions.className='dbl-source-toolbar';
        actions.append(visualToggle,sourceToggle,toolbarActions);
        panel.className='dbl-inspector';
        panel.hidden=true;
        if (!mixed && !draft && !recovered) {
          const trigger=editor(actions,panel,model,source,saveSource,open=>{
            formOpen=open;
            if (open) cancelLink?.();
            refreshMode();
          },dialog,events.signal);
          tools.prepend(actions);
          showSource(!pane.hidden);
          return trigger;
        }
        tools.prepend(actions);
        showSource(!pane.hidden);
      },
      ports(stage,svg,status,getZoom,picker) {
        const links = connectors(stage,svg,status,{
          get zoom(){ return getZoom(); },
          targetSelector:'.dbml-row, .dbml-card-head',
          canLink(){ return !recovered && editing && !mixed && valid && !waiting && !formOpen && !busy && !layoutBusy && !closed && alive(); },
          keyboardTargets(from){ return keyboardTargets(model,from); },
          connect(from,to,keyboard) {
            if (!this.canLink()) return;
            const next=linkFields(input.value,model,from,to,to.key);
            draftEdit('Connect foreign key', () => { input.value=next; });
            if (keyboard && !apply.disabled) apply.focus({preventScroll:true});
          }
        },events.signal,picker);
        cancelLink=links.cancelKeyboard;
        return links;
      }
    };
    const cleanup = renderDiagram(canvas,layout,{
      title:filename,source:sourceText,app,routes,inline,initialView:resume.initialView,savedMessage,
      transfer: resume.transfer ? () => resume.transfer(probe => {
        if (probe) return {name: filename};
        if (closed || !alive() || waiting || busy || layoutBusy || formOpen || travelling || input.value !== initial || !canvasApi?.idle()) return null;
        const ownCanvas = canvasApi;
        return {name:filename, source, host:canvas,
          alive:() => !closed && alive() && canvasApi === ownCanvas && input.value === initial,
          saved:resume.transferSaved};
      }) : undefined,
      labelPositions: draft && labelPositions ? new Map(labelPositions) : labelPositions,
      save: draft || resume.layoutDamaged || !model.tables.length ? null : async (positions,labels,routeUpdates)=>{
        const updates=layout.tables.map(t=>{
          const p=positions.get(t.name);
          return [t.id,{x:Math.round(p.x),y:Math.round(p.y)}];
        });
        const prepared=prepareLayoutSave(updates,routeUpdates,routes.stable,new Map(layout.tables.map(t=>[t.id,t.name])));
        const next = new Map(labels);
        const changes = labelPositions ? [...new Set([...labelReadback.keys(),...next.keys()])]
          .filter(key=>labelReadback.get(key)!==next.get(key)).map(key=>[key,next.get(key) ?? null]) : [];
        await saveLayout(prepared.positions,changes,prepared.routeChanges);
        labelReadback=next;
        routes.stable=prepared.nextStable;
        return {skippedRoutes:prepared.skippedRoutes,keptRoutes:prepared.keptRoutes,hiddenRoutes:prepared.hiddenRoutes};
      }
    });
    dispose=()=>{events.abort();cleanup?.();};
    currentInline=inline;
    markedTable=null;
    refreshTables();
    if (win.document.activeElement === input) syncCursor();
    refreshMode();
  }
  // A specific reason for an invalid draft; the generic text stays as the fallback.
  function problem(model) {
    if (model.reason === 'invalid-input') return 'The DBML is over 250,000 characters.';
    if (model.ok) return 'The diagram has more than 500 tables.';
    if (model.message) return (model.line ? 'Line ' + model.line + ': ' : '') + model.message.replace(/[.\s]+$/,'') + '.';
    return (model.line ? 'Check the DBML near line ' + model.line + '.' : 'Check the DBML syntax or size.');
  }
  function update() {
    if (closed || busy || layoutBusy) return;
    if (timer) win.clearTimeout(timer);
    waiting=false;
    dirty=input.value!==initial;
    const model=dirty ? parseDiagram(input.value,{locateIssue:true}) : original;
    valid=model.ok && model.tables.length<=500;
    if (valid) {
      if (lastSource !== input.value) {
        routes.ways.clear();
        routes.sides.clear();
      }
      lastValid=model;
      lastSource=input.value;
    }
    draw(lastValid,dirty || !valid,lastSource);
    report([mixed ? 'Read-only · This file uses mixed line endings.'
      : !valid ? problem(model) + ' Showing the last valid diagram.'
      : dirty ? 'Preview · Unsaved DBML' : '', historyMessage].filter(Boolean).join(' · '), !valid || mixed ? 'error' : '');
    historyMessage = '';
  }
  input.addEventListener('scroll',()=>{ gutter.scrollTop=input.scrollTop; paintBand(); });

  // ---- R48 source navigation ----
  const blocks = () => {
    if (blockCache.text !== input.value) blockCache = {text:input.value, blocks:tableBlocks(input.value)};
    return blockCache.blocks;
  };
  const metric = () => {
    const css = win.getComputedStyle(input);
    return {lh:parseFloat(css.lineHeight) || 22, pad:parseFloat(css.paddingTop) || 16};
  };
  const lineOf = offset => input.value.slice(0, offset).split('\n').length - 1;
  function paintBand() {
    if (!bandRange || pane.hidden) { band.hidden = true; return; }
    const {lh,pad} = metric();
    band.style.left = gutter.offsetWidth + 'px';
    band.style.top = (pad + bandRange.line * lh - input.scrollTop) + 'px';
    band.style.height = ((bandRange.endLine - bandRange.line + 1) * lh) + 'px';
    band.dataset.kind = bandRange.kind;
    band.hidden = false;
  }
  let measure;
  function revealColumn(offset) {
    const css = win.getComputedStyle(input);
    measure ??= win.document.createElement('canvas').getContext('2d');
    measure.font = css.font;
    const prefix = input.value.slice(input.value.lastIndexOf('\n', offset - 1) + 1, offset).replace(/\t/g, '  ');
    const x = (parseFloat(css.paddingLeft) || 10) + measure.measureText(prefix).width;
    const w = input.clientWidth;
    if (x < input.scrollLeft + 24 || x > input.scrollLeft + w - 48) input.scrollLeft = Math.max(0, x - w / 3);
  }
  function showLines(line, endLine, kind) {
    bandRange = {line, endLine, kind};
    const {lh} = metric();
    const top = line * lh, view = input.clientHeight;
    if (top < input.scrollTop + lh || top > input.scrollTop + view - 3 * lh) input.scrollTop = Math.max(0, top - 2 * lh);
    paintBand();
  }
  function markCanvas(name) {
    if (markedTable === name) return;
    markedTable = name;
    currentInline?.markTable?.(name);
  }
  function syncCursor() {
    if (pane.hidden || win.document.activeElement !== input) { markCanvas(null); return; }
    markCanvas(blockAt(blocks(), input.selectionStart)?.name ?? null);
  }
  // Canvas → code: picking a table scrolls the code to its block without taking focus.
  function pickTable(name, focus = false) {
    if (pane.hidden) return false;
    const block = blocks().find(b => b.name === name);
    if (!block) return false;
    if (focus) input.focus({preventScroll:true});
    else if (win.document.activeElement === input) input.blur(); // R48 fix: a card click must not leave typing in the code
    input.setSelectionRange(block.start, block.start);
    input.scrollLeft = 0;
    showLines(block.line, block.endLine, 'table');
    if (goTo.value !== name) goTo.value = [...goTo.options].some(o => o.value === name) ? name : '';
    syncCursor();
    return true;
  }
  function refreshTables() {
    const names = blocks().map(b => b.name).sort((a,b) => a.localeCompare(b));
    const want = '\u0000' + names.join('\u0000');
    if (goTo.dataset.names === want) return;
    goTo.dataset.names = want;
    const keep = goTo.value;
    const first = element('option', 'Go to table…');
    first.value = '';
    goTo.replaceChildren(first, ...names.map(n => { const o = element('option', n); o.value = n; return o; }));
    goTo.value = names.includes(keep) ? keep : '';
  }
  function showHit() {
    if (!hits.length) {
      count.textContent = query.value ? 'No results' : '';
      if (bandRange?.kind === 'hit') { bandRange = null; paintBand(); }
      return;
    }
    const at = hits[hitIx];
    count.textContent = (hitIx + 1) + ' / ' + hits.length + (hits.length >= 5000 ? '+' : '');
    input.setSelectionRange(at, at + query.value.length);
    const line = lineOf(at);
    revealColumn(at);
    showLines(line, line, 'hit');
    goTo.value = blockAt(blocks(), at)?.name ?? '';
  }
  function runFind() {
    hits = findAll(input.value, query.value);
    const from = input.selectionStart;
    hitIx = hits.length ? Math.max(0, hits.findIndex(h => h >= from)) : -1;
    showHit();
  }
  function stepFind(dir) {
    if (!query.value) { query.focus(); return; }
    hits = findAll(input.value, query.value);
    if (!hits.length) { hitIx = -1; showHit(); return; }
    const from = hitIx >= 0 && hitIx < hits.length ? hits[hitIx] : input.selectionStart - (dir > 0 ? 1 : 0);
    hitIx = dir > 0 ? hits.findIndex(h => h > from) : hits.findLastIndex(h => h < from);
    if (hitIx < 0) hitIx = dir > 0 ? 0 : hits.length - 1;
    showHit();
  }
  query.addEventListener('input', runFind);
  query.addEventListener('keydown', e => {
    if (e.isComposing) return;
    if (e.key === 'Enter') { e.preventDefault(); stepFind(e.shiftKey ? -1 : 1); }
    else if (e.key === 'Escape') {
      e.preventDefault(); e.stopPropagation();
      const at = hits[hitIx];
      input.focus({preventScroll:true});
      if (at != null) input.setSelectionRange(at, at + query.value.length);
      bandRange = null; paintBand(); syncCursor();
    }
  });
  goTo.addEventListener('change', () => { if (goTo.value) pickTable(goTo.value, true); });
  input.addEventListener('keydown', e => {
    if ((e.metaKey || e.ctrlKey) && !e.altKey && !e.shiftKey && String(e.key).toLowerCase() === 'f') {
      e.preventDefault(); e.stopPropagation();
      const picked = input.value.slice(input.selectionStart, input.selectionEnd);
      if (picked && !picked.includes('\n')) query.value = picked;
      query.focus(); query.select();
      if (query.value) runFind();
    }
  });
  for (const type of ['keyup','click','focus']) input.addEventListener(type, () => win.requestAnimationFrame(syncCursor));
  input.addEventListener('blur', () => markCanvas(null));
  input.addEventListener('input',()=>{
    if (input.readOnly) return;
    numberLines();
    if (bandRange) { bandRange = null; paintBand(); }
    if (query.value) { // R48 fix: the code changed, so old match positions are stale
      hits = findAll(input.value, query.value);
      hitIx = -1;
      count.textContent = hits.length ? hits.length + (hits.length === 1 ? ' match' : ' matches') : 'No results';
    }
    dirty=input.value!==initial;
    checkpoint();
    waiting=true;
    report('Validating DBML…');
    refreshMode();
    if (timer) win.clearTimeout(timer);
    timer=win.setTimeout(update,260);
  });
  numberLines();
  update();
  const close = () => {
    closed=true;
    if (dialog.open) dialog.close();
    host.classList.remove('dbl-recovery-host');
    if (timer) win.clearTimeout(timer);
    dispose?.();
  };
  close.suspend = () => {
    if (closed || busy || layoutBusy || travelling || recovered || !canvasApi?.idle()) return null;
    return {draft:input.value,layout:canvasLayout(),editing,sourceOpen:!pane.hidden};
  };
  close.command = (id, checking) => {
    if (closed || !alive() || formOpen) return false;
    if (id === 'undo-layout' || id === 'redo-layout') {
      const dir = id === 'undo-layout' ? -1 : 1;
      const ok = historyEnabled() && canvasApi.idle() && !!(dir < 0 ? history.undoStep : history.redoStep);
      if (ok && !checking) void travel(dir);
      return ok;
    }
    const button = id === 'save-dbml' ? apply : id === 'edit-schema' ? visualToggle : null;
    if (!button) return canvasCommand?.(id,checking) ?? false;
    if (button.disabled) return false;
    if (!checking) button.click();
    return true;
  };
  return close;
}
