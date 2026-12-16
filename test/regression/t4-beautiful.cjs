const L=require('./lib.cjs'); const G=require('./geo.cjs'); const fs=require('fs');
const file=process.argv[2]||L.TRIP, tag=process.argv[3]||'club62';
(async()=>{
 const {b,p,errs,btn}=await L.open(fs.readFileSync(file,'utf8'));
 const before=await G.measure(p);
 await L.clickHead(p, (await p.evaluate(()=>{const c=document.querySelector('path.dbml-edge title');return c?c.textContent.split('→')[1].trim().split('.')[0]:null}))||'x').catch(()=>{});
 const t0=Date.now(); await btn('Beautiful').click(); await p.waitForFunction(()=>notices.some(m=>/Columns expanded|Could not arrange/.test(m)),null,{timeout:120000}); const dt=Date.now()-t0; await p.waitForTimeout(800);
 const after=await G.measure(p); const flowAfter=await L.state(p);
 await p.screenshot({path:`${L.RT}/t4-${tag}-beautiful.png`});
 await btn('Undo Layout').click(); await p.waitForTimeout(600);
 const undone=await G.measure(p);
 await p.screenshot({path:`${L.RT}/t4-${tag}-undo.png`});
 const out={file:tag,beautifulMs:dt,notices:await p.evaluate(()=>notices.slice(-3)),
  before:{overlaps:before.overlaps,through:before.edgesThroughCards,more:before.more},
  after:{overlaps:after.overlaps,overlapSample:after.overlapSample,through:after.edgesThroughCards,throughSample:after.throughSample,more:after.more,flowingAfter:flowAfter.flowing,dotsAfter:flowAfter.dots},
  undo:{posExact:undone.pos===before.pos,heightsSame:undone.heights===before.heights,overlaps:undone.overlaps,overlapSample:undone.overlapSample,through:undone.edgesThroughCards,more:undone.more},errs};
 if(undone.pos!==before.pos){const A=before.pos.split('|'),B=undone.pos.split('|');out.undo.diff=A.filter((x,i)=>x!==B[i]).slice(0,5).map((x,i)=>x+' vs '+B[A.indexOf(x)]);}
 console.log(JSON.stringify(out,null,1)); await b.close();
})().catch(e=>{console.error(e);process.exit(1)});
