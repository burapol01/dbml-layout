// R48: canvas↔code navigation + find bar in the DBML pane.
const L=require('./lib.cjs'); const fs=require('fs');
const fails=[]; const check=(id,ok,info)=>{console.log(`${ok?'PASS':'FAIL'} ${id} ${JSON.stringify(info)}`); if(!ok) fails.push(id);};
const st=p=>p.evaluate(()=>{const ta=document.querySelector('.dbl-code textarea'), band=document.querySelector('.dbl-source-mark'), body=document.querySelector('.dbl-source');
  const lh=parseFloat(getComputedStyle(ta).lineHeight), pad=parseFloat(getComputedStyle(ta).paddingTop);
  const caretLine=ta.value.slice(0,ta.selectionStart).split('\n').length-1, firstVisible=Math.floor((ta.scrollTop)/lh), lastVisible=Math.floor((ta.scrollTop+ta.clientHeight-pad)/lh)-1;
  const b=band&&!band.hidden?band.getBoundingClientRect():null, r=body.getBoundingClientRect();
  return {sel:[ta.selectionStart,ta.selectionEnd], selText:ta.value.slice(ta.selectionStart,ta.selectionEnd), caretLine, caretVisible:caretLine>=firstVisible&&caretLine<=lastVisible,
    lineAtCaret:ta.value.split('\n')[caretLine], active:document.activeElement===ta?'textarea':document.activeElement?.getAttribute('aria-label')||document.activeElement?.className,
    band:b?{kind:band.dataset.kind, inBody:b.top>=r.top-1&&b.top<r.bottom, h:Math.round(b.height)}:null, count:document.querySelector('.dbl-find-count')?.textContent,
    marked:[...document.querySelectorAll('.dbml-card.is-source-cursor')].map(c=>c.dataset.table), options:document.querySelectorAll('.dbl-code-find select option').length};});
(async()=>{
  const src=fs.readFileSync(L.TRIP,'utf8');
  const {b,p,errs}=await L.open(src,{hide:false});
  if(await p.getByRole('button',{name:'Show DBML',exact:true}).count()) await p.getByRole('button',{name:'Show DBML',exact:true}).click();
  await p.waitForTimeout(300);
  const ta=p.locator('.dbl-code textarea'), q=p.getByLabel('Find in DBML');
  let s=await st(p); check('go-to list', s.options===63, {options:s.options});
  // canvas → code
  const lay=await L.layers(p,async()=>{ await L.clickHead(p,'Votes'); });
  s=await st(p);
  check('click table → code jumps', /^Table "Votes"/.test(s.lineAtCaret) && s.caretVisible && s.band?.kind==='table' && s.band.inBody && s.band.h>22 && s.active!=='textarea', s);
  // Baseline R47 with the code pane open: 7 layers / 3 drawing; the tall one is the textarea scroller (RT-06).
  check('no new layers on jump', lay.layers<=7 && lay.draw<=3, lay);
  await p.locator('.dbml-card[data-table="AuditEvents"] .dbml-card-head').focus(); await p.keyboard.press('Enter'); await p.waitForTimeout(150);
  s=await st(p); check('Enter on head → code jumps', /^Table "AuditEvents"/.test(s.lineAtCaret) && s.caretVisible, {line:s.lineAtCaret});
  // find
  await ta.focus(); await p.keyboard.press(process.platform==='darwin'?'Meta+f':'Control+f');
  s=await st(p); check('Cmd/Ctrl+F focuses find', s.active==='Find in DBML', {active:s.active});
  await q.fill('recordedat'); await p.waitForTimeout(100); s=await st(p);
  const n=(src.match(/recordedat/gi)||[]).length;
  check('find counts + selects', s.count===`1 / ${n}` && /recordedat/i.test(s.selText) && s.band?.kind==='hit' && s.caretVisible, {count:s.count,sel:s.selText,n});
  await q.press('Enter'); const s2=await st(p); await q.press('Shift+Enter'); const s3=await st(p);
  await q.press('Shift+Enter'); const s4=await st(p);
  check('Enter / Shift+Enter step + wrap', s2.count===`2 / ${n}` && s3.count===`1 / ${n}` && s4.count===`${n} / ${n}` && s4.caretVisible, [s2.count,s3.count,s4.count]);
  await q.press('Escape'); s=await st(p);
  check('Esc → back to code at match', s.active==='textarea' && /recordedat/i.test(s.selText) && !s.band, {active:s.active,sel:s.selText,band:s.band});
  await q.fill('zzzz_nope'); await p.waitForTimeout(80); s=await st(p); check('no results', s.count==='No results', {count:s.count});
  // bug A: far-right match scrolls horizontally into view
  await q.fill('not migration DDL'); await p.waitForTimeout(100);
  const far=await p.evaluate(()=>{const ta=document.querySelector('.dbl-code textarea');const s=ta.selectionStart;const ls=ta.value.lastIndexOf('\n',s-1)+1;
    const c=document.createElement('canvas').getContext('2d');c.font=getComputedStyle(ta).font;const x=10+c.measureText(ta.value.slice(ls,s)).width;
    return {x:Math.round(x),scrollLeft:ta.scrollLeft,w:ta.clientWidth,inView:x>=ta.scrollLeft&&x<=ta.scrollLeft+ta.clientWidth-40};});
  check('far-right match visible', far.inView && far.scrollLeft>0, far);
  // bug B: count after editing code
  await q.fill('recordedat'); await p.waitForTimeout(80); await ta.focus(); await p.keyboard.press('ArrowRight'); await p.keyboard.type('RecordedAt'); await p.waitForTimeout(80);
  s=await st(p); check('count refreshed after edit', s.count===`${n+1} matches`, {count:s.count});
  for(let i=0;i<10;i++) await p.keyboard.press('Backspace'); await p.waitForTimeout(400);
  // bug C: card click while code focused releases code focus and marker
  await ta.focus(); await p.evaluate(()=>{const ta=document.querySelector('.dbl-code textarea');const i=ta.value.indexOf('Table "Users"');ta.setSelectionRange(i,i);}); await p.keyboard.press('ArrowRight'); await p.waitForTimeout(100);
  await L.clickHead(p,'Events'); await p.waitForTimeout(120); s=await st(p);
  check('card click leaves code', s.active!=='textarea' && s.marked.length===0 && /^Table "Events"/.test(s.lineAtCaret), {active:s.active,marked:s.marked,line:s.lineAtCaret});
  // go to table
  await p.getByLabel('Go to table').selectOption('Events'); await p.waitForTimeout(150); s=await st(p);
  check('go to table → focus + marker', /^Table "Events"/.test(s.lineAtCaret) && s.active==='textarea' && s.marked.join()==='Events' && s.caretVisible, {line:s.lineAtCaret,marked:s.marked,active:s.active});
  // code → canvas: move cursor into another block
  await p.evaluate(()=>{const ta=document.querySelector('.dbl-code textarea'); const i=ta.value.indexOf('"ResourceType"'); ta.setSelectionRange(i,i);});
  await p.keyboard.press('ArrowRight'); await p.waitForTimeout(120); s=await st(p);
  check('cursor → canvas marker', s.marked.join()==='AuditEvents', {marked:s.marked});
  await p.locator('.dbml-viewport').click({position:{x:5,y:5}}); await p.waitForTimeout(100); s=await st(p);
  check('blur clears marker', s.marked.length===0, {marked:s.marked});
  // typing clears band; diagram still valid
  await L.clickHead(p,'Votes'); await ta.focus(); await p.keyboard.type(' '); await p.waitForTimeout(400); s=await st(p);
  check('typing clears band', !s.band, {band:s.band});
  await p.keyboard.press('Backspace'); await p.waitForTimeout(500);
  // hidden pane: click must not throw
  await p.getByRole('button',{name:'Hide DBML',exact:true}).click(); await L.clickHead(p,'Votes'); s=await st(p);
  check('hidden pane: no band', !s.band, {band:s.band});
  check('no page/console errors', errs.length===0, {count:errs.length,first:errs.slice(0,3)});
  await b.close();
  if(fails.length){console.error('FAILED',fails);process.exit(1);} console.log('check-r48 ok');
})().catch(e=>{console.error(e);process.exit(1)});
