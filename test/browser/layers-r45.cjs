// R45 regression: with a parent highlighted and zoomed out, no layer may be world-sized and
// the total composited area must stay near the screen size (GPU memory = window flicker in Electron).
const {chromium}=require('playwright-core'); const fs=require('fs'); const path=require('path'); const assert=require('assert');
const dbml=process.argv[2];
(async()=>{
 const b=await chromium.launch({channel:'chrome',headless:true});
 const p=await b.newPage({viewport:{width:1500,height:900}});
 const url='file://'+path.join(__dirname,'index.html')+(dbml?'':'?large');
 await p.goto(url); if(dbml){await p.evaluate(s=>localStorage.setItem('fixture-disk-dbml',s),fs.readFileSync(dbml,'utf8')); await p.goto(url);}
 const btn=n=>p.getByRole('button',{name:n,exact:true});
 await btn('Edit Schema').waitFor(); if (await btn('Hide DBML').count()) await btn('Hide DBML').click(); await p.waitForTimeout(400);
 for(const c of await p.evaluate(()=>[...document.querySelectorAll('.dbml-card')].map(c=>c.dataset.table))){
   await p.locator(`.dbml-card[data-table="${c}"] .dbml-card-head`).click({force:true}); await p.waitForTimeout(60);
   if(await p.locator('.dbml-flow-layer path').count()) break; }
 assert.ok(await p.locator('.dbml-flow-layer path').count(),'no flow overlay');
 const c=await p.context().newCDPSession(p); await c.send('LayerTree.enable');
 let layers=[]; c.on('LayerTree.layerTreeDidChange',e=>{if(e.layers)layers=e.layers});
 const v=await p.locator('.dbml-viewport').boundingBox(); await p.mouse.move(v.x+v.width/2,v.y+v.height/2);
 await p.keyboard.down('Control'); for(let i=0;i<8;i++){await p.mouse.wheel(0,60);await p.waitForTimeout(30);} await p.keyboard.up('Control');
 await p.waitForTimeout(400);
 const draw=layers.filter(l=>l.drawsContent);
 const maxSide=Math.max(...draw.map(l=>Math.max(l.width,l.height)));
 const area=draw.reduce((s,l)=>s+l.width*l.height,0);
 const r={layers:layers.length,draw:draw.length,maxSide:Math.round(maxSide),areaScreens:+(area/(1500*900)).toFixed(2)};
 assert.ok(maxSide<=3000,'world-sized composited layer '+JSON.stringify(r));
 assert.ok(r.areaScreens<=3,'composited area too large '+JSON.stringify(r));
 console.log('layers-r45 ok',JSON.stringify(r));
 await b.close();
})().catch(e=>{console.error(e);process.exit(1)});
