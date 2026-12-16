export function connectors(stage, svg, status, ui, signal, picker) {
  const doc = stage.ownerDocument;
  const win = doc.defaultView;
  const release = {capture:true,signal};
  const targets = new WeakMap();
  let drag, keyboard;
  const tableName = table => table.schema === 'public' ? table.name : table.schema + '.' + table.name;
  const identify = ({table,field}) => field ? tableName(table) + '.' + field.name : tableName(table);
  const element = (tag,text) => {
    const node = doc.createElement(tag);
    if (text != null) node.textContent = text;
    return node;
  };
  const button = (text,fn) => {
    const node = element('button',text);
    node.type = 'button';
    node.addEventListener('click',fn,{signal});
    return node;
  };
  function closeKeyboard(restore = false) {
    if (!keyboard) return;
    const {port,previous,previousTone,error} = keyboard;
    keyboard = undefined;
    if (error != null && status.textContent === error && status.dataset.tone === 'error') {
      status.textContent = previous;
      status.dataset.tone = previousTone;
    }
    picker.hidden = true;
    picker.replaceChildren();
    port.removeAttribute('aria-pressed');
    port.closest('.dbml-row')?.classList.remove('dbl-keyboard-from');
    if (restore && port.isConnected) port.focus({preventScroll:true});
  }
  function connect(from,to,byKeyboard = false) {
    if (!ui.canLink()) return false;
    try { ui.connect(from,to,byKeyboard); return true; }
    catch (err) {
      if (byKeyboard && keyboard) keyboard.error = err.message;
      status.dataset.tone = 'error';
      status.textContent = err.message;
      return false;
    }
  }
  function startKeyboard(port,from) {
    if (!picker || !ui.canLink() || drag) return;
    closeKeyboard();
    const candidates = ui.keyboardTargets(from);
    const origin = element('strong','Connect FK from ' + identify(from));
    const help = element('span','Choose an endpoint. Preview does not change the file until you save DBML.');
    const endpoint = element('select');
    endpoint.setAttribute('aria-label','Foreign key endpoint');
    const placeholder = element('option',candidates.length ? 'Choose an endpoint' : 'No compatible endpoints');
    placeholder.value = '';
    endpoint.append(placeholder);
    for (const [i, candidate] of candidates.entries()) {
      const option = element('option',identify(candidate) + (candidate.hint ? ' · ' + candidate.hint : candidate.field ? (candidate.field.primary ? ' · Primary key' : '') : ' · Create or reuse an FK column'));
      option.value = String(i);
      endpoint.append(option);
    }
    const review = button('Preview Relationship',()=>{
      const to = endpoint.value === '' ? null : candidates[Number(endpoint.value)];
      if (!to || !ui.canLink()) return;
      if (!connect(from,to,true)) endpoint.focus({preventScroll:true});
    });
    review.disabled = true;
    endpoint.addEventListener('change',()=>{review.disabled = endpoint.value === '';},{signal});
    const cancel = button('Cancel',()=>closeKeyboard(true));
    picker.replaceChildren(origin,help,endpoint,review,cancel);
    picker.hidden = false;
    keyboard = {port,previous:status.textContent,previousTone:status.dataset.tone ?? ''};
    port.setAttribute('aria-pressed','true');
    port.closest('.dbml-row')?.classList.add('dbl-keyboard-from');
    endpoint.focus({preventScroll:true});
  }
  function target(el, table, field) {
    targets.set(el,{table,field});
  }
  function hit(e) {
    const el = doc.elementFromPoint(e.clientX,e.clientY)?.closest(ui.targetSelector ?? '.dbl-field, .dbl-grip');
    return targets.has(el) ? el : null;
  }
  function finish(e, drop = false) {
    if (!drag) return;
    if (e?.type === 'mouseup' ? !drag.mouse || e.button !== 0 : e && e.pointerId !== drag.id) return;
    const {path,from,hover,port,id,previous,previousTone} = drag;
    drag = null;
    path.remove();
    hover?.classList.remove('dbl-target');
    stage.classList.remove('dbl-linking');
    if (port.hasPointerCapture(id)) port.releasePointerCapture(id);
    status.textContent = previous;
    status.dataset.tone = previousTone;
    const to = drop && targets.get(hit(e));
    if (to && to !== from) connect(from,to);
  }
  function add(row,table,field) {
    target(row,table,field);
    const port = element('button');
    port.type = 'button';
    port.className = 'dbl-port';
    const keys = (table.keys ?? []).filter(key=>key.fields.includes(field.name));
    port.title = keys.length > 1 ? 'This column belongs to multiple keys. Press Enter to choose a key.'
      : keys.length ? 'Drag key to a column or table header, or press Enter to choose a key.'
        : 'Drag to a primary or unique key, or press Enter to choose one.';
    port.setAttribute('aria-label','Connect foreign key: ' + identify({table,field}));
    row.append(port);
    port.addEventListener('click',e=>{
      // Native keyboard and assistive-technology activation. The pointer path remains drag-to-connect.
      if (e.detail === 0) startKeyboard(port,targets.get(row));
    });
    port.addEventListener('pointerdown',e=>{
      if (e.button !== 0 || drag || !ui.canLink()) return;
      closeKeyboard();
      e.preventDefault();
      port.setPointerCapture(e.pointerId);
      const path = doc.createElementNS('http://www.w3.org/2000/svg','path');
      path.setAttribute('class','dbl-wire');
      svg.append(path);
      const rect = port.getBoundingClientRect();
      const box = stage.getBoundingClientRect();
      drag = {id:e.pointerId,mouse:e.pointerType==='mouse',port,path,from:targets.get(row),previous:status.textContent,
        previousTone:status.dataset.tone ?? '',
        x:(rect.left+rect.width/2-box.left)/ui.zoom,y:(rect.top+rect.height/2-box.top)/ui.zoom};
      stage.classList.add('dbl-linking');
      status.dataset.tone = '';
      status.textContent = port.title;
    });
    port.addEventListener('pointermove',e=>{
      if (drag?.id !== e.pointerId) return;
      const box = stage.getBoundingClientRect();
      const x = (e.clientX-box.left)/ui.zoom, y = (e.clientY-box.top)/ui.zoom;
      const mid = (x+drag.x)/2;
      drag.path.setAttribute('d',`M${drag.x} ${drag.y} C${mid} ${drag.y} ${mid} ${y} ${x} ${y}`);
      drag.hover?.classList.remove('dbl-target');
      drag.hover = hit(e);
      drag.hover?.classList.add('dbl-target');
    });
    port.addEventListener('pointerup',e=>finish(e,true));
    for (const event of ['pointercancel','lostpointercapture']) port.addEventListener(event,e=>finish(e));
  }
  // Obsidian can dispatch the release outside the originating control. Observe
  // it on this view's window as well; finish clears the session before re-render.
  win.addEventListener('pointerup',e=>finish(e,true),release);
  win.addEventListener('mouseup',e=>finish(e,true),release);
  win.addEventListener('pointercancel',e=>finish(e),release);
  picker?.addEventListener('keydown',e=>{
    if (e.key !== 'Escape' || !keyboard || e.isComposing) return;
    e.preventDefault();
    e.stopPropagation();
    closeKeyboard(true);
  },{signal});
  win.addEventListener('keydown',e=>{ if (e.key==='Escape') finish(); },{signal});
  win.addEventListener('blur',()=>finish(),{signal});
  signal.addEventListener('abort',()=>{closeKeyboard();finish();});
  return {add,target,cancelKeyboard:closeKeyboard};
}
