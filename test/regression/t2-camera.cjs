const L=require('./lib.cjs'); const fs=require('fs');
(async()=>{
 const {b,p,errs}=await L.open(fs.readFileSync(L.TRIP,'utf8'));
 const out={};
 await L.clickHead(p,'Users');
 const ops=[['zoomIn',()=>p.getByTitle('Zoom in').click()],['zoomOut',()=>p.getByTitle('Zoom out').click()],['resetZoom',()=>p.getByTitle('Reset zoom').click()],['fit',()=>p.getByTitle('Fit diagram to view').click()],
  ['ctrlWheel',async()=>{const v=await p.locator('.dbml-viewport').boundingBox();await p.mouse.move(v.x+700,v.y+400);await p.keyboard.down('Control');for(let i=0;i<10;i++){await p.mouse.wheel(0,-60);await p.waitForTimeout(16);}await p.keyboard.up('Control');}],
  ['wheelPan',async()=>{for(let i=0;i<10;i++){await p.mouse.wheel(120,80);await p.waitForTimeout(16);}}],
  ['showCode',()=>p.getByRole('button',{name:'Show DBML',exact:true}).click()],['hideCode',()=>p.getByRole('button',{name:'Hide DBML',exact:true}).click()]];
 for(const [k,f] of ops){await L.watch(p); let lt; lt=await L.layers(p,f); await p.waitForTimeout(300); const s=await L.state(p); out[k]={...(await L.watched(p)),dots:s.dots,flowing:s.flowing,running:s.runningAnims,layers:lt};}
 // FLOW_MAX: at 100% zoom, centred on each child of Users, does its edge carry dots?
 await p.getByTitle('Fit diagram to view').click(); await p.waitForTimeout(300);
 const kids=await p.evaluate(()=>[...document.querySelectorAll('path.dbml-edge.is-flowing')].map(e=>e.querySelector('title')?.textContent.split(' ')[0].split('.')[0]));
 const miss=[]; 
 for(const k of [...new Set(kids)]){
   // centre camera on child card at 100%
   await p.getByTitle('Reset zoom').click();
   const ok=await p.evaluate(k=>{const c=document.querySelector(`.dbml-card[data-table="${k}"]`); const r=c.getBoundingClientRect(); const v=document.querySelector('.dbml-viewport').getBoundingClientRect();
     const ev=new WheelEvent('wheel',{deltaX:(r.left+r.width/2)-(v.left+v.width/2),deltaY:(r.top+r.height/2)-(v.top+v.height/2),bubbles:true,cancelable:true}); document.querySelector('.dbml-viewport').dispatchEvent(ev); return true;},k);
   await p.waitForTimeout(120);
   const r=await p.evaluate(k=>{const e=[...document.querySelectorAll('path.dbml-edge.is-flowing')].filter(e=>e.querySelector('title')?.textContent.startsWith(k+'.'));
     const ds=new Set([...document.querySelectorAll('.dbml-flow-layer path')].map(d=>d.getAttribute('d'))); return {edges:e.length,withDots:e.filter(x=>ds.has(x.getAttribute('d'))).length,dotsTotal:ds.size};},k);
   if(r.withDots<r.edges) miss.push({child:k,...r});
 }
 out.flowMax={children:new Set(kids).size,childrenMissingDotsAt100pct:miss.length,sample:miss.slice(0,6)};
 await p.screenshot({path:L.RT+'/t2-100pct-last-child.png'});
 out.errs=errs; console.log(JSON.stringify(out,null,1)); await b.close();
})().catch(e=>{console.error(e);process.exit(1)});
