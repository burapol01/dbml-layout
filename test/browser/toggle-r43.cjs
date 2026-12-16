// R43 regression: Show/Hide code must not rebuild the edge SVG or promote a world-sized layer;
// Beautiful must be undoable; the flow overlay must survive a pane toggle.
const {chromium}=require('playwright-core'); const fs=require('fs'); const path=require('path'); const assert=require('assert');
const dbml=process.argv[2];
(async()=>{
 const b=await chromium.launch({channel:'chrome',headless:true});
 const p=await b.newPage({viewport:{width:1500,height:900}});
 const errs=[]; p.on('pageerror',e=>errs.push(e.message));
 const url='file://'+path.join(__dirname,'index.html')+(dbml?'':'?large');
 await p.goto(url); if(dbml){await p.evaluate(s=>localStorage.setItem('fixture-disk-dbml',s),fs.readFileSync(dbml,'utf8')); await p.goto(url);}
 const btn=n=>p.getByRole('button',{name:n,exact:true});
 await btn('Edit Schema').waitFor(); await p.waitForTimeout(600);
 const toggle=async()=>{const n=await btn('Hide DBML').count()?'Hide DBML':'Show DBML'; await btn(n).click(); await p.waitForTimeout(250);};
 assert.equal(await p.evaluate(()=>getComputedStyle(document.querySelector('svg.dbml-edges')).transform),'none','edge SVG must not be GPU-promoted');
 await p.evaluate(()=>{document.querySelector('svg.dbml-edges path.dbml-edge').__mark=1; window.__mut=0; new MutationObserver(m=>window.__mut+=m.length).observe(document.querySelector('svg.dbml-edges'),{subtree:true,childList:true,attributes:true});});
 for(let i=0;i<4;i++) await toggle();
 const t=await p.evaluate(()=>({kept:document.querySelector('svg.dbml-edges path.dbml-edge')?.__mark===1,mut:window.__mut}));
 assert.ok(t.kept && t.mut===0, 'edges rebuilt on pane toggle: '+JSON.stringify(t));
 const pos=()=>p.evaluate(()=>[...document.querySelectorAll('.dbml-card')].map(c=>c.dataset.table+'@'+c.style.left+','+c.style.top).sort().join('|'));
 const before=await pos();
 await btn('Beautiful').click(); await p.waitForFunction(()=>notices.some(m=>/Columns expanded/.test(m)));
 assert.notEqual(await pos(),before,'Beautiful moved nothing');
 await btn('Undo Layout').click(); await p.waitForTimeout(300);
 assert.equal(await pos(),before,'Undo after Beautiful did not restore positions');
 const first=await p.evaluate(()=>{const parents=[...document.querySelectorAll('.dbml-card')].map(c=>c.dataset.table);return parents;});
 let flowed=false;
 for(const name of first){ await p.locator(`.dbml-card[data-table="${name}"] .dbml-card-head`).click({force:true}); await p.waitForTimeout(120);
   if(await p.locator('.dbml-flow-layer path').count()){flowed=true;break;} }
 assert.ok(flowed,'no parent table produced a flow overlay');
 await toggle();
 assert.ok(await p.locator('.dbml-flow-layer path').count()>0,'flow overlay lost after pane toggle');
 assert.deepEqual(errs,[]);
 console.log('toggle-r43 ok', JSON.stringify(t));
 await b.close();
})().catch(e=>{console.error(e);process.exit(1)});
