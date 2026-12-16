const L=require('./lib.cjs'); const fs=require('fs'); const FX=L.FX+'/';
const out={};
(async()=>{
 // a/b composite + self-ref row highlighting
 for(const [f,tables] of [['composite',['orders','shops','lines']],['selfref',['node']]]){
  const {b,p,errs}=await L.open(fs.readFileSync(FX+f+'.dbml','utf8'));
  for(const t of tables){await L.clickHead(p,t); const s=await L.state(p); out[f+':'+t]={flowing:s.flowing,dots:s.dots,flowKey:s.flowKey};}
  out[f+':errs']=errs; await b.close();}
 // c reduced motion
 { const {b,p,errs}=await L.open(fs.readFileSync(L.TRIP,'utf8'),{reduced:true}); await L.clickHead(p,'Users'); const s=await L.state(p); delete s.flowKey;
   s.anims=await p.evaluate(()=>document.getAnimations().map(a=>a.animationName||a.constructor.name)); s.flowingDash=await p.evaluate(()=>getComputedStyle(document.querySelector('path.dbml-edge.is-flowing')).strokeDasharray);
   await p.screenshot({path:L.RT+'/t7-reduced-motion.png'}); out.reducedMotion=s; await b.close(); }
 // d small schemas
 for(const f of ['empty','one','norefs','selfref']){
  const {b,p,errs,btn}=await L.open(fs.readFileSync(FX+f+'.dbml','utf8'),{hide:false}); const r={};
  r.cards=await p.locator('.dbml-card').count(); r.emptyMsg=await p.locator('.dbl-empty').count();
  for(const n of ['Fit diagram to view','Zoom in','Reset zoom']){try{await p.getByTitle(n).click({timeout:2000});}catch(e){r[n]='ERR'}}
  try{await btn('Beautiful').click({timeout:2000}); await p.waitForTimeout(600); r.beautifulNotice=await p.evaluate(()=>notices.slice(-1)[0]); r.undoVisible=await btn('Undo Layout').isVisible().catch(()=>false);}catch(e){r.beautiful='ERR '+e.message.split('\n')[0]}
  r.transform=await p.evaluate(()=>document.querySelector('.dbml-canvas')?.style.transform);
  r.errs=errs; await p.screenshot({path:`${L.RT}/t7-${f}.png`}); out['small:'+f]=r; await b.close();}
 // e stale highlight after source edit / undo / drag / add column
 { const {b,p,errs,btn}=await L.open(fs.readFileSync(L.TRIP,'utf8'),{hide:false});
   await L.clickHead(p,'Users'); const s0=await L.state(p);
   await p.getByLabel('DBML',{exact:true}).focus(); await p.keyboard.press('Control+End'); await p.keyboard.type('\n// x'); await p.waitForTimeout(1200);
   const s1=await L.state(p); out.afterSourceEdit={before:{flowing:s0.flowing,dots:s0.dots,keys:s0.flowKey.length},after:{flowing:s1.flowing,dots:s1.dots,keys:s1.flowKey.length,display:s1.flowDisplay}};
   await b.close(); }
 { const {b,p,errs,btn}=await L.open(fs.readFileSync(L.TRIP,'utf8'));
   await btn('Beautiful').click(); await p.waitForFunction(()=>notices.some(m=>/Columns expanded/.test(m))); await p.waitForTimeout(600);
   await L.clickHead(p,'Users'); const s0=await L.state(p);
   await btn('Undo Layout').click(); await p.waitForTimeout(500); const s1=await L.state(p);
   const align=await p.evaluate(()=>{const ds=[...document.querySelectorAll('.dbml-flow-layer path')].map(d=>d.getAttribute('d')); const es=new Set([...document.querySelectorAll('path.dbml-edge.is-flowing')].map(e=>e.getAttribute('d'))); return {dots:ds.length,orphanDots:ds.filter(d=>!es.has(d)).length};});
   out.afterUndoLayout={before:{flowing:s0.flowing,dots:s0.dots},after:{flowing:s1.flowing,dots:s1.dots,keys:s1.flowKey.length},align};
   await p.screenshot({path:L.RT+'/t7-after-undo-highlight.png'});
   // drag Users while highlighted
   const h=await p.locator('.dbml-card[data-table="Users"] .dbml-card-head').boundingBox();
   await L.watch(p); await p.mouse.move(h.x+20,h.y+10); await p.mouse.down(); for(let i=0;i<10;i++){await p.mouse.move(h.x+20+i*8,h.y+10+i*5);await p.waitForTimeout(16);} await p.mouse.up(); await p.waitForTimeout(300);
   const s2=await L.state(p); out.dragHighlighted={...(await L.watched(p)),flowing:s2.flowing,dots:s2.dots};
   out.miscErrs=errs; await b.close(); }
 // h keyboard
 { const {b,p,errs}=await L.open(fs.readFileSync(L.TRIP,'utf8'));
   await p.locator('.dbml-card[data-table="Users"] .dbml-card-head').focus(); await p.keyboard.press('Enter'); await p.keyboard.press('Space'); await p.waitForTimeout(200);
   const k=await L.state(p); out.keyboard={focused:await p.evaluate(()=>document.activeElement?.className+' '+document.activeElement?.textContent?.slice(0,20)),flowingAfterEnterSpace:k.flowing,dots:k.dots,
     headRole:await p.evaluate(()=>{const h=document.querySelector('.dbml-card[data-table="Users"] .dbml-card-head');return {role:h.getAttribute('role'),label:h.getAttribute('aria-label'),desc:h.getAttribute('aria-description'),pressed:h.getAttribute('aria-pressed')}})};
   await L.clickHead(p,'Users'); await p.locator('.dbml-viewport').focus().catch(()=>{}); await p.keyboard.press('Escape'); await p.waitForTimeout(200); out.keyboard.flowingAfterEscape=(await L.state(p)).flowing;
   await b.close(); }
 console.log(JSON.stringify(out,null,1));
})().catch(e=>{console.error(e);process.exit(1)});
