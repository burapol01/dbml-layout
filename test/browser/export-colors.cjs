// Export colors (PNG, SVG, Animated SVG) through the real dialog, on a sample with two color
// groups, two ungrouped tables and Thai names. Checks: the option appears only for images and
// starts at Clean light; Preview bytes are the saved bytes; Diagram colors tint only grouped
// headers/borders (ungrouped stays neutral, nothing invented); colors are literal (no theme
// variables); lines neutral, dots one accent; flow still runs PK → FK; nothing else is written.
// Optional argv[2]: a folder for standalone renders of every saved file (comparison images).
const {chromium}=require('playwright-core'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const SAMPLE=fs.readFileSync(path.join(__dirname,'../fixtures/export-colors.dbml'),'utf8');
const shots=process.argv[2]||process.env.RT_OUT;
(async()=>{
 const b=await chromium.launch({channel:'chrome',headless:true});
 try {
  const p=await b.newPage({viewport:{width:1400,height:900}});
  const errors=[];
  p.on('pageerror',e=>errors.push(e.message));
  await p.goto('file://'+__dirname+'/index.html?linked');
  await p.evaluate(s=>{localStorage.clear();localStorage.setItem('fixture-disk-dbml',s);},SAMPLE);
  await p.reload();
  await p.locator('.dbml-edge').first().waitFor();
  const before=await p.evaluate(()=>({saved:window.saved,writes:window.layoutDataWrites??0,
    store:JSON.stringify(Object.entries(localStorage).filter(([k])=>k!=='fixture-disk-dbml').sort())}));
  assert.equal(before.saved,SAMPLE);
  const btn=n=>p.getByRole('button',{name:n,exact:true});
  const pick=(group,value)=>p.locator(`dialog[open] fieldset[aria-label="${group}"] input[value="${value}"]`).check();
  const colorsBox=()=>p.locator('dialog[open] fieldset[aria-label="Export colors"]');
  const outputs=()=>p.evaluate(()=>window.transferOutputs());

  await btn('Import / Export').click();
  for (const f of ['dbml','sql']) { await pick('File format',f); assert.equal(await colorsBox().isVisible(),false,f+' has no color option'); }
  for (const f of ['svg','animated.svg','png']) {
   await pick('File format',f);
   assert.equal(await colorsBox().isVisible(),true,f+' offers colors');
   assert.equal(await colorsBox().evaluate(e=>e.value),'clean','Clean light is the default');
  }
  await pick('Transfer direction','import');
  assert.equal(await colorsBox().isVisible(),false,'import has no color option');
  await btn('Cancel').click();

  const files={};
  for (const format of ['svg','animated.svg','png']) for (const colors of ['clean','diagram']) {
   await btn('Import / Export').click();
   await pick('File format',format); await pick('Export colors',colors);
   const name='colors-'+colors+'-'+format.replace('.','-');
   await p.getByLabel('Output file name',{exact:true}).fill(name);
   await btn('Preview').click();
   await p.waitForFunction(()=>document.querySelector('dialog[open] .dbl-transfer-image')?.naturalWidth>0);
   const shown=await p.evaluate(async()=>[...new Uint8Array(await (await fetch(document.querySelector('dialog[open] .dbl-transfer-image').src)).arrayBuffer())]);
   await btn('Save new file').click();
   await p.locator('dialog[open]').waitFor({state:'detached'}).catch(()=>{});
   const out=(await outputs()).find(x=>x.path===name+'.'+format);
   assert.ok(out,'saved '+name);
   assert.deepEqual(out.bytes,shown,name+': saved file is exactly the previewed image');
   files[format+'|'+colors]=Buffer.from(out.bytes);
  }

  const text=k=>files[k].toString('utf8');
  // Clean light keeps the 1.2.3 palette; Diagram colors only adds literal hex colors.
  for (const f of ['svg','animated.svg']) {
   assert.match(text(f+'|clean'),/fill="#eef2ff"/);
   for (const c of ['clean','diagram']) {
    assert.doesNotMatch(text(f+'|'+c),/var\(|<style|<script|foreignObject|currentColor/,f+' '+c+': self-contained colors');
    assert.match(text(f+'|'+c),/ลูกค้า/,'Thai names kept');
   }
  }
  const check=await p.evaluate(({svg,anim})=>{
   const parse=s=>new DOMParser().parseFromString(s,'image/svg+xml');
   const doc=parse(svg), cards=[...document.querySelectorAll('.dbml-card')];
   const result={};
   for (const card of cards) {
    const name=card.dataset.table, g=[...doc.querySelectorAll('g[clip-path]')].find(x=>x.querySelector('title')?.textContent===name);
    const head=g.querySelectorAll('rect')[1].getAttribute('fill'), strip=g.querySelectorAll('rect')[2].getAttribute('fill');
    result[name]={grouped:card.dataset.ownColor==='1',accent:card.style.getPropertyValue('--dbml-accent').trim().toLowerCase(),head,strip};
   }
   const strokes=[...doc.querySelectorAll('path[stroke-width="2"]')].map(e=>e.getAttribute('stroke'));
   const a=parse(anim);
   const dots=[...a.querySelectorAll('path')].filter(e=>e.querySelector('animate'));
   const anims=dots.map(e=>e.querySelector('animate'));
   // Each flow path starts at the child (FK) card: dots moving toward the path start go PK → FK.
   const rects=new Map(cards.map(c=>[c.dataset.table,[parseFloat(c.style.left),parseFloat(c.style.top),c.offsetWidth,c.offsetHeight]]));
   const near=([x,y],[cx,cy,w,h])=>x>=cx-26&&x<=cx+w+26&&y>=cy-1&&y<=cy+h+1;
   const edges=[...document.querySelectorAll('.dbml-edge')];
   const startsAtChild=edges.every(e=>{
    const [from,to]=e.querySelector('title').textContent.split(' · ')[0].split(/ [→↔] /).map(s=>s.replace(/\.[^.]+$/,'').replace(/^"|"$/g,''));
    const m=/^M\s*([-\d.]+)[ ,]+([-\d.]+)/.exec(e.getAttribute('d'));
    const end=/([-\d.]+)[ ,]+([-\d.]+)\s*$/.exec(e.getAttribute('d'));
    return near([+m[1],+m[2]],rects.get(from)) && near([+end[1],+end[2]],rects.get(to));
   });
   return {result,strokes:[...new Set(strokes)],dotColors:[...new Set(dots.map(e=>e.getAttribute('stroke')))],
    dotCount:dots.length,edgeCount:edges.length,startsAtChild,
    forward:anims.every(x=>+x.getAttribute('from')===0&&+x.getAttribute('to')>0&&x.getAttribute('attributeName')==='stroke-dashoffset'),
    sameRoutes:edges.every(e=>doc.querySelector(`path[d="${CSS.escape(e.getAttribute('d'))}"]`)||[...doc.querySelectorAll('path')].some(x=>x.getAttribute('d')===e.getAttribute('d')))};
  },{svg:text('svg|diagram'),anim:text('animated.svg|diagram')});
  // Base-line dash = relationship kind, in the still and the animated SVG, in both color modes.
  const dashes=await p.evaluate(variants=>{
   const want={declared:null,codepath:'6 4',inferred:'2 4'};
   const edges=[...document.querySelectorAll('.dbml-edge')].map(e=>({d:e.getAttribute('d'),tone:['declared','codepath','inferred'].find(t=>e.classList.contains('is-'+t))}));
   const out={};
   for (const [k,text] of Object.entries(variants)) {
    const doc=new DOMParser().parseFromString(text,'image/svg+xml');
    const base=[...doc.querySelectorAll('path[stroke-width="2"]')];
    out[k]={tones:edges.map(e=>e.tone),mismatch:edges.filter(e=>{
     const el=base.find(x=>x.getAttribute('d')===e.d);
     return !el || el.getAttribute('stroke-dasharray')!==want[e.tone];
    }).map(e=>e.tone)};
   }
   return out;
  },Object.fromEntries(['svg|clean','svg|diagram','animated.svg|clean','animated.svg|diagram'].map(k=>[k,text(k)])));
  for (const [k,r] of Object.entries(dashes)) {
   assert.ok(r.tones.includes('codepath') && r.tones.includes('inferred') && r.tones.includes('declared'),'sample has all three kinds');
   assert.deepEqual(r.mismatch,[],k+': every base line keeps its kind’s dash (solid / 6 4 / 2 4)');
  }
  const tint=(hex,a)=>'#'+[1,3,5].map(i=>Math.round(255+(parseInt(hex.slice(i,i+2),16)-255)*a).toString(16).padStart(2,'0')).join('');
  const groups=new Set();
  for (const [name,r] of Object.entries(check.result)) {
   if (r.grouped) { assert.equal(r.strip,r.accent,name+' strip uses its group color'); assert.equal(r.head,tint(r.accent,.16),name+' light header band'); groups.add(r.accent); }
   else { assert.equal(r.strip,'#64748b',name+' ungrouped stays neutral'); assert.equal(r.head,tint('#64748b',.16)); }
  }
  // DBML colors win: TableGroup [color] for catalog, Table [headercolor] for ผู้จัดส่ง; ฝ่ายขาย keeps the palette.
  assert.equal(check.result.products.accent,'#0e7490'); assert.equal(check.result.categories.accent,'#0e7490');
  assert.equal(check.result['ผู้จัดส่ง'].accent,'#be185d'); assert.equal(check.result['ผู้จัดส่ง'].grouped,true);
  assert.equal(groups.size,3,'palette group, TableGroup color, headercolor');
  assert.deepEqual(Object.values(check.result).filter(r=>!r.grouped).length,2,'two tables with no color of their own');
  assert.deepEqual(check.strokes,['#64748b'],'lines one neutral color');
  assert.deepEqual(check.dotColors,['#ea580c'],'dots one accent color');
  assert.equal(check.dotCount,check.edgeCount);
  assert.equal(check.startsAtChild,true,'every path runs child → parent');
  assert.equal(check.forward,true,'dash offset grows: dots travel toward the child (PK → FK)');
  assert.equal(check.sameRoutes,true,'export keeps the on-screen routes');
  const pngSig=[137,80,78,71,13,10,26,10];
  assert.deepEqual([...files['png|clean'].subarray(0,8)],pngSig);
  assert.notDeepEqual(files['png|clean'],files['png|diagram'],'PNG modes differ');

  const after=await p.evaluate(()=>({saved:window.saved,writes:window.layoutDataWrites??0,
    store:JSON.stringify(Object.entries(localStorage).filter(([k])=>k!=='fixture-disk-dbml').sort())}));
  assert.deepEqual(after,before,'source, layout data and settings untouched');
  assert.equal((await outputs()).length,6,'only the six new files');
  assert.deepEqual(errors,[]);

  if (shots) {
   fs.mkdirSync(shots,{recursive:true});
   for (const [k,buf] of Object.entries(files)) {
    const [f,c]=k.split('|'), file=path.join(shots,`${c}.${f}`);
    fs.writeFileSync(file,buf);
    const q=await b.newPage({viewport:{width:1200,height:760}});
    await q.goto('file://'+file); await q.waitForTimeout(f==='animated.svg'?500:100);
    await q.screenshot({path:file+'.view.png'});
    await q.close();
   }
  }
  console.log('export-colors: base-line dashes kept ×4, image-only option, preview = saved bytes ×6, grouped tint / ungrouped neutral, literal colors, PK → FK flow, routes kept, no writes');
 } finally { await b.close(); }
})().catch(e=>{console.error(e);process.exitCode=1});
