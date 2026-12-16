const L=require('./lib.cjs'); const fs=require('fs');
(async()=>{
 const {b,p,errs}=await L.open(fs.readFileSync(L.TRIP,'utf8'),{hide:false});
 const c=await p.context().newCDPSession(p); await c.send('Performance.enable');
 const winListeners=async()=>{const {result}=await c.send('Runtime.evaluate',{expression:'window'}); const r=await c.send('DOMDebugger.getEventListeners',{objectId:result.objectId}); const d=await c.send('Runtime.evaluate',{expression:'document'}); const r2=await c.send('DOMDebugger.getEventListeners',{objectId:d.result.objectId}); return {window:r.listeners.length,document:r2.listeners.length};};
 const snap=async()=>{await c.send('HeapProfiler.collectGarbage'); await p.waitForTimeout(300); await c.send('HeapProfiler.collectGarbage'); const m=Object.fromEntries((await c.send('Performance.getMetrics')).metrics.map(x=>[x.name,x.value])); return {listeners:m.JSEventListeners,nodes:m.Nodes,heapMB:+(m.JSHeapUsedSize/1048576).toFixed(1),...(await winListeners())};};
 if(await p.getByRole('button',{name:'Show DBML',exact:true}).count()) await p.getByRole('button',{name:'Show DBML',exact:true}).click(); await p.waitForTimeout(400); await L.clickHead(p,'Users'); let rerenders=0;
 const rows=[]; rows.push({n:0,...(await snap())});
 const ta=p.getByLabel('DBML',{exact:true});
 for(let i=1;i<=40;i++){ await ta.focus(); await p.keyboard.press('Control+End'); await p.keyboard.type(i%2?' ':''); if(i%2===0) await p.keyboard.press('Backspace'); await p.waitForTimeout(400); rerenders+=await p.evaluate(()=>{const c=document.querySelector('.dbml-card'); const r=c.__m?0:1; c.__m=1; return r;}); if(i%10===0) rows.push({n:i,...(await snap())}); }
 // also pane toggles + beautiful/undo cycles
 
 for(let i=0;i<10;i++){await p.getByRole('button',{name:'Hide DBML',exact:true}).click(); await p.getByRole('button',{name:'Show DBML',exact:true}).click();}
 rows.push({n:'after10toggles',...(await snap())});
 const rafs=await p.evaluate(()=>new Promise(r=>{let n=0;const o=window.requestAnimationFrame;window.requestAnimationFrame=f=>{n++;return o(f)};setTimeout(()=>{window.requestAnimationFrame=o;r(n)},2000)}));
 console.log(JSON.stringify({rerenders,flowAfter:await L.state(p).then(s=>({flowing:s.flowing,dots:s.dots})),rows,idleRafCallsIn2s:rafs,errs},null,1)); await b.close();
})().catch(e=>{console.error(e);process.exit(1)});
