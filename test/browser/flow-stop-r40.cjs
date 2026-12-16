const {chromium}=require('playwright-core'); const fs=require('fs');
const [,,dir,dbml]=process.argv;
(async()=>{
 const b=await chromium.launch({channel:'chrome',headless:true});
 const p=await b.newPage({viewport:{width:1600,height:1000}});
 const url='file://'+dir+'/index.html';
 await p.goto(url); await p.evaluate(s=>localStorage.setItem('fixture-disk-dbml',s),fs.readFileSync(dbml,'utf8')); await p.goto(url);
 const btn=n=>p.getByRole('button',{name:n,exact:true});
 await btn('Edit Schema').waitFor(); if (await btn('Hide DBML').count()) await btn('Hide DBML').click();
 await btn('Fit').click();
 const head=p.locator('.dbml-card[data-table="Votes"] .dbml-card-head'); await head.click({force:true});
 const anims=()=>p.evaluate(()=>document.getAnimations().filter(a=>a.playState==='running').length);
 const a0=await anims(); await p.waitForTimeout(3000); const a1=await anims();
 const style=await p.evaluate(()=>{const e=document.querySelector('path.dbml-edge.is-flowing');const s=getComputedStyle(e);return {dash:s.strokeDasharray,stroke:s.stroke};});
 console.log(JSON.stringify({runningAtClick:a0,runningAfter3s:a1,flowing:await p.locator('path.dbml-edge.is-flowing').count(),style}));
 await b.close();
})().catch(e=>{console.error(e);process.exit(1)});
