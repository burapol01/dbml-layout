// R44 regression: with a parent table highlighted, zooming (pinch / ctrl+wheel and the zoom
// buttons) must not rebuild the edge SVG, and the flow dots must not be recreated (restart = flicker).
const {chromium}=require('playwright-core'); const fs=require('fs'); const path=require('path'); const assert=require('assert');
const dbml=process.argv[2];
(async()=>{
 const b=await chromium.launch({channel:'chrome',headless:true});
 const p=await b.newPage({viewport:{width:1500,height:900}});
 const errs=[]; p.on('pageerror',e=>errs.push(e.message));
 const url='file://'+path.join(__dirname,'index.html')+(dbml?'':'?large');
 await p.goto(url); if(dbml){await p.evaluate(s=>localStorage.setItem('fixture-disk-dbml',s),fs.readFileSync(dbml,'utf8')); await p.goto(url);}
 const btn=n=>p.getByRole('button',{name:n,exact:true});
 await btn('Edit Schema').waitFor(); if (await btn('Hide DBML').count()) await btn('Hide DBML').click();
 await p.waitForTimeout(500);
 // pick the parent table with the most children that is on screen
 const name=await p.evaluate(()=>{const c=[...document.querySelectorAll('.dbml-card')];return c[0].dataset.table;});
 let target=null;
 for(const c of await p.evaluate(()=>[...document.querySelectorAll('.dbml-card')].map(c=>c.dataset.table))){
   await p.locator(`.dbml-card[data-table="${c}"] .dbml-card-head`).click({force:true}); await p.waitForTimeout(80);
   // A parent whose lines all carry dots (at most FLOW_MAX = 16). With more children the dots are
   // re-picked for the lines on screen (RT-01, covered by check-r46), which is not this test.
   const dots=await p.locator('.dbml-flow-layer path').count(), lines=await p.locator('path.dbml-edge.is-flowing').count();
   if(dots>=1&&dots===lines){target=c;break;}
 }
 assert.ok(target,'no parent table found');
 await p.evaluate(()=>{
   window.__edgeMut=0; window.__flowAdds=0; window.__hidden=0;
   new MutationObserver(m=>window.__edgeMut+=m.length).observe(document.querySelector('svg.dbml-edges'),{subtree:true,childList:true,attributes:true});
   const f=document.querySelector('.dbml-flow-layer');
   new MutationObserver(ms=>{for(const m of ms){window.__flowAdds+=m.addedNodes.length; if(m.attributeName==='style'&&f.style.display==='none')window.__hidden++;}}).observe(f,{childList:true,attributes:true});
 });
 const v=await p.locator('.dbml-viewport').boundingBox();
 await p.mouse.move(v.x+v.width/2,v.y+v.height/2);
 await p.keyboard.down('Control');
 for(let i=0;i<12;i++){await p.mouse.wheel(0,-40);await p.waitForTimeout(16);}   // zoom in
 for(let i=0;i<6;i++){await p.mouse.wheel(0,40);await p.waitForTimeout(16);}    // zoom back a bit
 await p.keyboard.up('Control');
 await p.getByTitle('Zoom in').click(); await p.getByTitle('Zoom in').click();
 await p.waitForTimeout(300);
 const r=await p.evaluate(()=>({edgeMut:window.__edgeMut,flowAdds:window.__flowAdds,hidden:window.__hidden,paths:document.querySelectorAll('.dbml-flow-layer path').length}));
 assert.equal(r.edgeMut,0,'edge SVG rebuilt during zoom '+JSON.stringify(r));
 assert.ok(r.flowAdds<=r.paths,'flow dots recreated during zoom '+JSON.stringify(r));
 assert.equal(r.hidden,0,'flow layer blinked hidden during zoom');
 assert.deepEqual(errs,[]);
 console.log('zoom-flow-r44 ok',target,JSON.stringify(r));
 await b.close();
})().catch(e=>{console.error(e);process.exit(1)});
