'use strict';
// Chromium regressions for the 972bfa6 QA findings, on the synthetic harness (index.html):
//  A. a hand-shaped line saved after dragging at 148/160/133 % survives reload + a second save;
//  B. the confirm step (Back / Cancel / Save Changes) of Add Column and Change Type stays inside the
//     canvas and hit-testable while the window narrows with the form open; Tab + Enter saves at 390 px;
//  C. a legacy out-of-range record in another file doesn't block Save Positions and is kept as text;
//     in this file it is explained, Save Positions is off and nothing is written.
// DOM hit tests only (elementFromPoint): they don't see OS windows above the browser.
const {chromium}=require('playwright-core'),assert=require('node:assert/strict'),path=require('node:path');
const url='file://'+path.join(__dirname,'index.html');
const U='t:["public","users"]',O='t:["public","orders"]';
// Same path within 1 px per number: saved cards are whole pixels, so a reopened line is re-anchored
// up to 0.5 px from where it was drawn during the fractional drag.
const nums=d=>(d||'').match(/-?\d+(\.\d+)?/g)?.map(Number)||[];
// Same SVG commands in the same order, and every number within 1 px (M0 0 L40 0 is not near M0 0 M40 0).
const cmds=d=>(d||'').match(/[A-Za-z]/g)?.join('')||'';
const near=(a,b)=>{const x=nums(a),y=nums(b);return x.length>0&&cmds(a)===cmds(b)&&x.length===y.length&&x.every((v,i)=>Math.abs(v-y[i])<=1);};
(async()=>{
 const browser=await chromium.launch({channel:'chrome',headless:true});
 const errors=[];
 const fresh=async(viewport={width:1250,height:780})=>{const ctx=await browser.newContext({viewport});const p=await ctx.newPage();p.on('pageerror',e=>errors.push(e.message));p.setDefaultTimeout(5000);return {ctx,p};};
 const button=(p,name)=>p.getByRole('button',{name,exact:true});
 const drag=async(p,locator,dx,dy)=>{const b=await locator.boundingBox();const x=b.x+b.width/2,y=b.y+b.height/2;
  await p.mouse.move(x,y);await p.mouse.down();await p.mouse.move(x+dx,y+dy,{steps:8});await p.mouse.up();await p.waitForTimeout(250);};
 try {
  // ---- A
  const zooms=[];
  for (const [zoomIn,zoomOut] of [[0,0],[1,0],[0,1]]) {
   const {ctx,p}=await fresh();
   await p.goto(url+'?routes'); await p.locator('.dbml-edge-hit').first().waitFor();
   for(let i=0;i<zoomIn;i++) await button(p,'Zoom in').click();
   for(let i=0;i<zoomOut;i++) await button(p,'Zoom out').click();
   const zoom=await p.locator('.dbml-zoom-level').first().innerText();
   zooms.push(zoom);
   await drag(p,p.locator('.dbml-card[data-table="orders"] .dbml-card-head'),31,17);
   const auto=await p.evaluate(()=>document.querySelector('.dbml-edge')?.getAttribute('d'));
   await p.locator('.dbml-edge-hit').first().evaluate(el=>el.dispatchEvent(new PointerEvent('pointerdown',{bubbles:true,pointerId:1,button:0,buttons:1,clientX:1,clientY:1})));
   await p.locator('.dbml-edge-handle').first().waitFor(); await drag(p,p.locator('.dbml-edge-handle').first(),36,22);
   const save=async()=>{await button(p,'Save Positions').click();await p.waitForTimeout(350);};
   const state=()=>p.evaluate(([U,O])=>{const r=Object.values(data.dbmlRoutesV1?.files?.['f:test.dbml']||{});
    return {count:r.length,ends:r[0]?.ends,orders:data.dbmlLayoutV1.files['f:test.dbml'][O],users:data.dbmlLayoutV1.files['f:test.dbml'][U],notice:notices.at(-1),d:document.querySelector('.dbml-edge')?.getAttribute('d')};},[U,O]);
   await save(); const first=await state();
   assert.equal(first.count,1,zoom+' saved');
   assert.deepEqual(first.ends.map(e=>[e.x,e.y]),[[first.orders.x,first.orders.y],[first.users.x,first.users.y]],zoom+': ends equal the saved cards '+JSON.stringify(first));
   await p.reload(); await p.locator('.dbml-edge-hit').first().waitFor(); await p.waitForTimeout(200);
   const reopened=await state();
   assert.ok(!near(first.d,auto),zoom+': the shaped line differs from the automatic one');
   assert.ok(near(reopened.d,first.d),zoom+': the shaped line is drawn after reload '+reopened.d+' vs '+first.d);
   await save(); const second=await state();
   assert.equal(second.count,1,zoom+': second save keeps the shape (was 1 → 0) '+JSON.stringify(second));
   assert.equal(second.notice,'Table, label and line positions saved.');
   await p.reload(); await p.locator('.dbml-edge-hit').first().waitFor(); await p.waitForTimeout(200);
   assert.ok(near((await state()).d,first.d),zoom+': still drawn after the second reload');
   console.log('A',zoom,'route count 1 → 1 → 1, ends',JSON.stringify(first.ends.map(e=>[e.x,e.y])));
   await ctx.close();
  }

  // The intended zoom levels were reached: three distinct, none 100%, one of them 160% (the finding's zoom).
  assert.equal(new Set(zooms).size,3,'zooms '+zooms); assert.ok(!zooms.includes('100%'),'zooms '+zooms); assert.ok(zooms.includes('160%'),'zooms '+zooms);
  // ---- B
  const measure=p=>p.evaluate(()=>{
   const panel=document.querySelector('.dbl-inline-canvas > .dbl-inspector:not([hidden])'),shell=panel.offsetParent;
   const pr=panel.getBoundingClientRect(),sr=shell.getBoundingClientRect();
   const out={width:innerWidth,panel:[pr.left,pr.top,pr.right,pr.bottom].map(Math.round),shell:[sr.left,sr.top,sr.right,sr.bottom].map(Math.round)};
   for(const name of ['Back','Cancel','Save Changes']){
    const b=[...panel.querySelectorAll('button')].find(x=>x.textContent.trim()===name),r=b.getBoundingClientRect();
    out[name]={right:Math.round(r.right),bottom:Math.round(r.bottom),inside:r.left>=sr.left-0.5&&r.right<=sr.right+0.5&&r.right<=innerWidth,
     hit:[.2,.5,.8].every(f=>{const el=document.elementFromPoint(r.left+r.width*f,r.top+r.height/2);return el===b||b.contains(el);})};
   }
   return out;
  });
  for (const flow of ['column','type']) {
   const {ctx,p}=await fresh({width:1500,height:800});
   await p.goto(url); await button(p,'Edit Schema').click();
   if(flow==='column'){
    await button(p,'Add column to orders').click();
    await p.getByLabel('Column name',{exact:true}).fill('paid_at');
    await p.getByLabel('Data type (e.g. int or text)').fill('timestamp');
   } else {
    await p.getByRole('button',{name:'Change data type for orders.amount'}).click();
    await p.getByLabel('Data type (e.g. int or text)').fill('bigint');
   }
   await button(p,'Preview').click(); await button(p,'Save Changes').waitFor();
   for(const width of [1500,1050,900,720,520,390]){
    await p.setViewportSize({width,height:800}); await p.waitForTimeout(350);
    // Measure where the form actually is: no scrollIntoView first (it re-places the form and hid this bug on 972bfa6).
    const m=await measure(p);
    assert.ok(m.panel[2]<=m.shell[2]+0.5&&m.panel[0]>=m.shell[0]-0.5,flow+' '+width+': form inside the canvas '+JSON.stringify(m));
    for(const name of ['Back','Cancel','Save Changes']) assert.ok(m[name].inside&&m[name].hit,flow+' '+width+': '+name+' reachable '+JSON.stringify(m));
    console.log('B',flow,width,'form',m.panel.join(','),'canvas right',m.shell[2],'Save Changes right',m['Save Changes'].right,'hit ok');
   }
   // Keyboard at 390 px: focus starts on Back; Tab → Cancel → Save Changes; Enter saves.
   assert.equal(await p.evaluate(()=>document.activeElement?.textContent),'Back');
   await p.keyboard.press('Tab'); await p.keyboard.press('Tab');
   assert.equal(await p.evaluate(()=>document.activeElement?.textContent),'Save Changes');
   await p.keyboard.press('Enter');
   await p.waitForFunction(f=>typeof window.saved==='string'&&window.saved.includes(f==='column'?'paid_at timestamp':'amount bigint'),flow);
   console.log('B',flow,'390 px: Tab, Tab, Enter on Save Changes wrote the change');
   await ctx.close();
  }

  // ---- C
  const legacyText=JSON.stringify({[U]:{x:30001,y:24}});
  {
   const {ctx,p}=await fresh();
   await p.goto(url+'?routes');
   await p.evaluate(([U,O])=>localStorage.setItem('route-fixture',JSON.stringify({keep:{unrelated:true},dbmlLayoutV1:{version:1,files:{
    'f:second.dbml':{[U]:{x:30001,y:24}},'f:test.dbml':{[U]:{x:120,y:30},[O]:{x:400,y:60}}}}})),[U,O]);
   await p.reload(); await p.locator('.dbml-card').first().waitFor(); await p.waitForTimeout(200);
   assert.deepEqual(await p.evaluate(()=>notices),[],'no damaged notice for a legacy record in another file');
   await drag(p,p.locator('.dbml-card[data-table="orders"] .dbml-card-head'),40,10);
   await button(p,'Save Positions').click(); await p.waitForFunction(()=>window.layoutDataWrites===1);
   const after=await p.evaluate(()=>({notice:notices.at(-1),text:localStorage.getItem('route-fixture')}));
   assert.equal(after.notice,'Table, label and line positions saved.');
   const stored=JSON.parse(after.text);
   assert.equal(JSON.stringify(stored.dbmlLayoutV1.files['f:second.dbml']),legacyText,'legacy record kept as text');
   assert.deepEqual(stored.keep,{unrelated:true});
   console.log('C other-file legacy: Save Positions wrote once; legacy record text unchanged');
   await ctx.close();
  }
  {
   const {ctx,p}=await fresh();
   await p.goto(url+'?routes');
   const seed=JSON.stringify({dbmlLayoutV1:{version:1,files:{'f:test.dbml':{[U]:{x:30001,y:24},[O]:{x:400,y:60}}}}});
   await p.evaluate(s=>localStorage.setItem('route-fixture',s),seed);
   await p.reload(); await p.locator('.dbml-card').first().waitFor(); await p.waitForTimeout(200);
   const n=await p.evaluate(()=>notices);
   assert.equal(n.length,1); assert.match(n[0],/farther than 30,000 px from the canvas origin.*Save Positions is off.*left unchanged; see Troubleshooting/);
   assert.equal(await button(p,'Save Positions').count(),0,'no Save Positions for the legacy file');
   await drag(p,p.locator('.dbml-card[data-table="orders"] .dbml-card-head'),40,10);
   assert.equal(await p.evaluate(()=>window.layoutDataWrites||0),0);
   assert.equal(await p.evaluate(()=>localStorage.getItem('route-fixture')),seed,'stored text unchanged');
   console.log('C own legacy: explained in a notice, Save Positions absent, 0 writes, text unchanged');
   await ctx.close();
  }
  assert.deepEqual(errors,[]);
  console.log('PASS qa-fixes: route survives reopen+save at 3 zooms; confirm buttons reachable 1500→390 px; legacy data isolated and kept');
 } finally { await browser.close(); }
})().catch(e=>{console.error(e);process.exitCode=1});
