const {chromium}=require('playwright-core'); const fs=require('fs'); const path=require('path');
const HARNESS=process.env.RT_HARNESS||('file://'+path.join(__dirname,'..','browser','index.html'));
// Synthetic schemas only. RT_TRIP may point at another synthetic file.
exports.TRIP=process.env.RT_TRIP||path.join(__dirname,'..','fixtures','club62.dbml');
// Screenshots and logs go to RT_OUT, never into the repository.
exports.RT=process.env.RT_OUT||require('fs').mkdtempSync(path.join(require('os').tmpdir(),'dbml-regression-'));
exports.FX=path.join(__dirname,'..','fixtures');
exports.open=async function(dbml,{w=1500,h=900,reduced=false,hide=true,colorScheme}={}){
  const b=await chromium.launch({channel:'chrome',headless:true});
  const ctx=await b.newContext({viewport:{width:w,height:h},reducedMotion:reduced?'reduce':'no-preference',colorScheme});
  const p=await ctx.newPage();
  const errs=[]; p.on('pageerror',e=>errs.push('pageerror: '+e.message)); p.on('console',m=>{if(m.type()==='error'||m.type()==='warning')errs.push(m.type()+': '+m.text())});
  await p.goto(HARNESS);
  await p.evaluate(s=>{localStorage.clear(); if(s!=null) localStorage.setItem('fixture-disk-dbml',s)}, dbml);
  await p.goto(HARNESS);
  const btn=n=>p.getByRole('button',{name:n,exact:true});
  await btn('Edit Schema').waitFor({timeout:15000});
  if(hide && await btn('Hide DBML').count()) await btn('Hide DBML').click();
  await p.waitForTimeout(500);
  return {b,p,errs,btn};
};
exports.state=p=>p.evaluate(()=>{const f=document.querySelector('.dbml-flow-layer');return{
  flowing:document.querySelectorAll('path.dbml-edge.is-flowing').length,
  dots:f?f.querySelectorAll('path').length:-1, flowDisplay:f?getComputedStyle(f).display:null,
  flowKey:[...document.querySelectorAll('.dbml-row.is-flow-key')].map(r=>r.closest('.dbml-card').dataset.table+'.'+r.dataset.col),
  runningAnims:document.getAnimations().filter(a=>a.playState==='running').length,
  edges:document.querySelectorAll('path.dbml-edge').length,
  scale:document.querySelector('.dbml-canvas').style.transform}});
exports.clickHead=async(p,t)=>{await p.locator(`.dbml-card[data-table="${t}"] .dbml-card-head`).click({force:true}); await p.waitForTimeout(150);};
exports.layers=async(p,fn)=>{const c=await p.context().newCDPSession(p); await c.send('LayerTree.enable'); let layers=[]; let maxSideEver=0, maxAreaEver=0;
  c.on('LayerTree.layerTreeDidChange',e=>{if(e.layers){layers=e.layers; const d=e.layers.filter(l=>l.drawsContent); maxSideEver=Math.max(maxSideEver,...d.map(l=>Math.max(l.width,l.height))); maxAreaEver=Math.max(maxAreaEver,d.reduce((s,l)=>s+l.width*l.height,0));}});
  await fn(); await p.waitForTimeout(300);
  const d=layers.filter(l=>l.drawsContent); await c.send('LayerTree.disable').catch(()=>{});
  return {layers:layers.length,draw:d.length,maxSide:Math.round(Math.max(0,...d.map(l=>Math.max(l.width,l.height)))),maxSideEver:Math.round(maxSideEver),areaScreensEver:+(maxAreaEver/(1500*900)).toFixed(2)};};
exports.watch=p=>p.evaluate(()=>{(window.__obs||[]).forEach(o=>o.disconnect()); window.__obs=[]; window.__w={edgeMut:0,flowAdds:0,flowRemoves:0,hidden:0};
  const o1=new MutationObserver(m=>window.__w.edgeMut+=m.length); window.__obs.push(o1); o1.observe(document.querySelector('svg.dbml-edges'),{subtree:true,childList:true,attributes:true});
  const f=document.querySelector('.dbml-flow-layer');
  const o2=new MutationObserver(ms=>{for(const m of ms){window.__w.flowAdds+=m.addedNodes.length;window.__w.flowRemoves+=m.removedNodes.length; if(m.attributeName==='style'&&getComputedStyle(f).display==='none')window.__w.hidden++;}}); window.__obs.push(o2); o2.observe(f,{childList:true,attributes:true});});
exports.watched=p=>p.evaluate(()=>({...window.__w}));
