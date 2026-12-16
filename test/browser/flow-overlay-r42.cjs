const {chromium}=require('playwright-core'); const fs=require('fs');
const [,,dir,dbml,table,png]=process.argv;
(async()=>{
 const b=await chromium.launch({channel:'chrome',headless:true});
 const p=await b.newPage({viewport:{width:1600,height:1000}});
 const errors=[];p.on('pageerror',e=>errors.push(e.message));
 const url='file://'+dir+'/index.html';
 await p.goto(url); await p.evaluate(s=>localStorage.setItem('fixture-disk-dbml',s),fs.readFileSync(dbml,'utf8')); await p.goto(url);
 const btn=n=>p.getByRole('button',{name:n,exact:true});
 await btn('Edit Schema').waitFor(); if (await btn('Hide DBML').count()) await btn('Hide DBML').click();
 await btn('Beautiful').click(); await p.waitForFunction(()=>notices.some(m=>/Columns expanded/.test(m))); await p.waitForTimeout(500);
 const card=p.locator(`.dbml-card[data-table="${table}"]`);
 // bring table to center at readable zoom via search
 await p.getByPlaceholder('Find a table').fill(table); await p.getByPlaceholder('Find a table').press('Enter'); await p.waitForTimeout(300);
 await card.locator('.dbml-card-head').click({force:true}); await p.waitForTimeout(400);
 const r=await p.evaluate(()=>{const f=document.querySelector('.dbml-flow-layer');const e=document.querySelector('svg.dbml-edges');
  return {anims:document.getAnimations().filter(a=>a.playState==='running').map(a=>a.animationName).reduce((m,k)=>(m[k]=(m[k]||0)+1,m),{}),
   flowPaths:f.querySelectorAll('path').length, flowSize:[+f.getAttribute('width')|0,+f.getAttribute('height')|0], edgesSize:[+e.getAttribute('width')|0,+e.getAttribute('height')|0],
   flowingEdges:document.querySelectorAll('path.dbml-edge.is-flowing').length, linkedRows:document.querySelectorAll('.dbml-row.is-flow-key').length,fkRows:document.querySelectorAll('.dbml-row.is-linked').length}});
 await p.evaluate(()=>{window.__n=0;new MutationObserver(m=>window.__n+=m.length).observe(document.body,{subtree:true,childList:true,attributes:true})});
 await p.waitForTimeout(2000);
 r.idleMutations2s=await p.evaluate(()=>window.__n);
 // pan: flow layer follows
 const v=await p.locator('.dbml-viewport').boundingBox();
 await p.mouse.move(v.x+v.width/2,v.y+v.height/2); await p.mouse.wheel(300,0); await p.waitForTimeout(200);
 r.afterPan=await p.evaluate(()=>{const f=document.querySelector('.dbml-flow-layer');return {paths:f.querySelectorAll('path').length,display:f.style.display}});
 await p.mouse.wheel(-300,0); await p.waitForTimeout(200);
 r.errors=errors;
 console.log(JSON.stringify(r));
 if(png) await p.screenshot({path:png});
 await b.close();
})().catch(e=>{console.error(e);process.exit(1)});
