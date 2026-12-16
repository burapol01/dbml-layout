'use strict';
const {chromium}=require('playwright-core'),assert=require('node:assert/strict');
const long='name_'+ 'VeryLong'.repeat(24);
const name='PendingRegistrationTrackingIdentifier';
const schema=`// @pos key_table 120 40
// @pos wide_table 800 100
// @pos capped_table 120 450
Table key_table {
  id int [pk]
}
Table wide_table {
  ${name} "timestamp with time zone" [not null, unique]
  StartDateTimestamp "timestamp with time zone" [not null]
  parent_key int [not null]
  a text
  b text
  c text
  d text
  e text
  f text
  g text
  ExtremelyLongAdditionalNameToWidenTheTableAfterExpanding "timestamp with time zone"
}
Table capped_table {
  ${long} "timestamp with time zone" [not null]
}
Ref: wide_table.parent_key > key_table.id
`;
const boot=async(p,source)=>{await p.goto('file://'+process.cwd()+'/index.html');await p.waitForSelector('.dbml-card');await p.evaluate(async s=>{window.saved=s;await view.setState({file:file.path});},source);};
const card=(p,n)=>p.locator('.dbml-card[data-table="'+n+'"]').first();
const metrics=(p,n)=>card(p,n).evaluate(e=>({w:e.offsetWidth,x:e.offsetLeft,y:e.offsetTop,h:e.offsetHeight}));
const zone=p=>p.evaluate(()=>document.querySelector('.dbml-canvas').style.transform);
const rel=p=>p.evaluate(()=>({
 d:document.querySelector('.dbml-edge').getAttribute('d'),
 hit:document.querySelector('.dbml-edge-hit').getAttribute('d'),
 from:document.querySelector('[data-table="wide_table"]').offsetLeft,
 to:document.querySelector('[data-table="key_table"]').offsetLeft,
 fromW:document.querySelector('[data-table="wide_table"]').offsetWidth,
 toW:document.querySelector('[data-table="key_table"]').offsetWidth
}));
const anchors=({d,hit,from,to,fromW,toW})=>{
 assert.equal(d,hit,'hit path uses identical geometry');
 const coords=d.match(/-?(?:\d+\.?\d*|\.\d+)/g).map(Number);
 const ends=[coords[0],coords.at(-2)];
 const near=(x,a,w)=>Math.min(Math.abs(x-a),Math.abs(x-a-w))<30;
 assert.ok(near(ends[0],from,fromW) || near(ends[0],to,toW),[ends,from,to]);
 assert.ok((near(ends[0],from,fromW)&&near(ends[1],to,toW))||(near(ends[0],to,toW)&&near(ends[1],from,fromW)),JSON.stringify({ends,from,to,fromW,toW}));
};
const nonOverlap=async p=>{
 const rs=await p.locator('.dbml-card').evaluateAll(cs=>cs.map(c=>[c.dataset.table,c.offsetLeft,c.offsetTop,c.offsetWidth,c.offsetHeight]));
 for(let i=0;i<rs.length;i++)for(let j=i+1;j<rs.length;j++){
  const [a,x,y,w,h]=rs[i], [b,X,Y,W,H]=rs[j];
  assert.ok(x+w<=X||X+W<=x||y+h<=Y||Y+H<=y, `${a} overlaps ${b}`);
 }
};
(async()=>{
 const b=await chromium.launch({channel:'chrome',headless:true});
 const p=await b.newPage({viewport:{width:1250,height:720}});const errors=[];p.on('pageerror',e=>errors.push(e.message));
 try {
  await boot(p,schema);
  assert.deepEqual(await p.locator('.dbml-card').count(),3);
  const compact=await metrics(p,'key_table'),wide=await metrics(p,'wide_table'),cap=await metrics(p,'capped_table');
  assert.equal(compact.w,250,'short table remains compact');
  assert.ok(wide.w>compact.w && wide.w<560,`real content controls card width: ${wide.w}`);
  assert.equal(cap.w,560);
  assert.equal(compact.x,120);assert.equal(wide.x,800);assert.equal(wide.y,100);
  const field=card(p,'wide_table').locator('[data-col="'+name+'"]');
  const measure=()=>field.evaluate(e=>{
   const name=e.querySelector('.dbml-col-name'), meta=e.querySelector('.dbml-col-type:not(.dbml-change-type)'),
   edit=e.querySelector('.dbml-change-type');
   return {name:name.scrollWidth,nameVisible:name.clientWidth,type:meta.scrollWidth,typeVisible:meta.clientWidth,edit:edit.scrollWidth,editVisible:edit.clientWidth,
    separation:Math.min(...[meta,edit].filter(x=>x.clientWidth).map(x=>x.getBoundingClientRect().left))-name.getBoundingClientRect().right};
  });
  let sizes=await measure();
  assert.ok(sizes.name<=sizes.nameVisible+1 && sizes.type<=sizes.typeVisible+1 && sizes.separation>=0,JSON.stringify(sizes));
  anchors(await rel(p));
  const clipped=card(p,'capped_table').locator('.dbml-col-name');
  assert.equal(await clipped.getAttribute('title'),long);
  await p.waitForFunction(()=>document.querySelector('[data-table="capped_table"] .dbml-col-name').tabIndex===0);
  await p.keyboard.press('Tab');
  await clipped.focus();
  await p.waitForFunction(()=>document.querySelector('[data-table="capped_table"] .dbml-col-name').matches(':focus-visible'));
  const full=await clipped.evaluate(e=>getComputedStyle(e.parentElement,'::after').content);
  assert.ok(full.includes(long),'tab focus renders the full name visually');
  const click=name=>p.getByRole('button',{name,exact:true}).click();
  await click('Edit Schema');
  sizes=await measure();
  assert.ok(sizes.name<=sizes.nameVisible+1 && sizes.edit<=sizes.editVisible+1 && sizes.separation>=0,JSON.stringify(sizes));
  assert.equal(await card(p,'wide_table').locator('.dbl-port:visible').count(),10);
  anchors(await rel(p));
  await click('Done Editing');
  await card(p,'wide_table').getByRole('button',{name:'+1 more columns',exact:true}).click();
  const grown=await metrics(p,'wide_table');
  assert.ok(grown.w>wide.w,`expanded card grew ${wide.w} → ${grown.w}`);
  assert.equal(grown.x,wide.x);
  anchors(await rel(p));
  await click('Fit');
  const before=await zone(p);
  await p.locator('.dbml-viewport').evaluate(e=>e.dispatchEvent(new WheelEvent('wheel',{deltaX:29,deltaY:18,bubbles:true,cancelable:true})));
  assert.notEqual(await zone(p),before,'two-finger wheel pan updates camera');
  const beforeZoom=await zone(p);
  await p.locator('.dbml-viewport').evaluate(e=>e.dispatchEvent(new WheelEvent('wheel',{deltaY:-28,ctrlKey:true,clientX:250,clientY:200,bubbles:true,cancelable:true})));
  assert.notEqual(await zone(p),beforeZoom,'pinch zoom updates camera');
  await click('Auto Arrange'); await nonOverlap(p); anchors(await rel(p));
  await click('Undo Layout'); assert.equal((await metrics(p,'wide_table')).x,wide.x);
  await click('Beautiful'); await nonOverlap(p); anchors(await rel(p));
  await p.setViewportSize({width:650,height:510}); await click('Fit'); await nonOverlap(p); anchors(await rel(p));
  const disk=await p.evaluate(()=>window.saved); assert.equal(disk,schema);
  assert.equal(await p.evaluate(()=>Object.hasOwn(data,'dbmlLayoutV1')),false);
  const linked=await p.evaluate(()=>{
    const v=host.createDiv(); window._linked=v;
    plug.md(window.saved,v,{addChild:c=>{window._preview=c; c.onload();}});
    return true;
  });
  assert.equal(linked,true);
  const preview=p.locator('#host > div').last(); await p.waitForFunction(()=>window._linked.querySelectorAll('.dbml-card').length===3);
  const previewSizes=await preview.locator('.dbml-card').evaluateAll(els=>els.map(x=>x.offsetWidth));
  assert.ok(previewSizes.includes(250) && previewSizes.includes(560));
  assert.deepEqual(errors,[]);
  console.log(JSON.stringify({compact:compact.w,wide:wide.w,expanded:grown.w,cap:cap.w,previewSizes,passed:[
   'saved coordinates, width per schema, no crowding','metadata readable in read and edit','keyboard full identifier and hover title','full FK and hit paths reanchor after expand, arrange, undo and zoom','small viewport fit, wheel pan + pinch simulation','read-only Markdown uses same geometry','no file writes or preferences writes'
  ]},null,2));
 }finally{await b.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
