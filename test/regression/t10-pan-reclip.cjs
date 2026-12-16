const L=require('./lib.cjs'); const fs=require('fs');
const vis=p=>p.evaluate(()=>{ // flowing edges that cross the visible viewport, and whether they have dots
  const v=document.querySelector('.dbml-viewport').getBoundingClientRect(); const ds=new Set([...document.querySelectorAll('.dbml-flow-layer path')].map(d=>d.getAttribute('d')));
  let onScreen=0,withDots=0; for(const e of document.querySelectorAll('path.dbml-edge.is-flowing')){const L=e.getTotalLength(); let on=false; for(let s=0;s<=L;s+=10){const q=e.getPointAtLength(s).matrixTransform(e.getScreenCTM()); if(q.x>v.left&&q.x<v.right&&q.y>v.top&&q.y<v.bottom){on=true;break;}} if(on){onScreen++; if(ds.has(e.getAttribute('d')))withDots++;}}
  return {onScreen,withDots,dotsTotal:ds.size,transform:document.querySelector('.dbml-canvas').style.transform};});
(async()=>{
 const out={};
 for(const [file,t] of [[L.TRIP,'Users'],[L.FX+'/syn300.dbml','T000']]){
 const {b,p,errs}=await L.open(fs.readFileSync(file,'utf8'));
 await L.clickHead(p,t); const r={fit:await vis(p)};
 await p.getByTitle('Reset zoom').click(); await p.waitForTimeout(200); r.at100=await vis(p);
 const v=await p.locator('.dbml-viewport').boundingBox(); await p.mouse.move(v.x+v.width/2,v.y+v.height/2);
 const samples=[]; for(let k=0;k<8;k++){ for(let i=0;i<5;i++){await p.mouse.wheel(250,180);await p.waitForTimeout(16);} await p.waitForTimeout(150); samples.push(await vis(p)); }
 r.panSamples=samples; r.worstMissingOnScreen=Math.max(...samples.map(s=>s.onScreen-s.withDots));
 await p.screenshot({path:`${L.RT}/t10-${t}-pan.png`});
 r.errs=errs; out[t]=r; await b.close(); }
 console.log(JSON.stringify(out,null,1));
})().catch(e=>{console.error(e);process.exit(1)});
