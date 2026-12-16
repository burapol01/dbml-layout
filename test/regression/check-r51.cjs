// R51: automatic route produced by Beautiful must be rechecked when unrelated cards move.
const L=require('./lib.cjs'), G=require('./geo.cjs'), fs=require('fs'), path=require('path');
const dbml=fs.readFileSync(L.TRIP,'utf8');
const fails=[];
(async()=>{
 for(let run=1;run<=3;run++){
  const {b,p,errs}=await L.open(dbml);
  try{
   await p.getByRole('button',{name:'Beautiful',exact:true}).click();
   await p.waitForFunction(()=>notices.some(m=>/Columns expanded|Could not arrange/.test(m)),null,{timeout:120000});
   await p.waitForTimeout(500);
   const before=await G.measure(p);
   const candidate=await p.evaluate(()=>{
    const cv=document.querySelector('.dbml-canvas'),m=cv.style.transform.match(/translate\(([-\d.]+)px,\s*([-\d.]+)px\) scale\(([-\d.]+)\)/);
    const tx=+m[1],ty=+m[2],scale=+m[3],vp=document.querySelector('.dbml-viewport').getBoundingClientRect();
    const cards=[...document.querySelectorAll('.dbml-card')].map(c=>({n:c.dataset.table,x:+parseFloat(c.style.left),y:+parseFloat(c.style.top),w:c.offsetWidth,h:c.offsetHeight}));
    for(const edge of document.querySelectorAll('path.dbml-edge')){
     const title=edge.querySelector('title')?.textContent||'',ends=title.match(/^(.*?)\.\S+ → (.*?)\.\S+/);if(!ends)continue;
     const len=edge.getTotalLength();
     for(let z=200;z<len-200;z+=8){const q=edge.getPointAtLength(z);if(cards.some(c=>q.x>c.x+3&&q.x<c.x+c.w-3&&q.y>c.y+3&&q.y<c.y+c.h-3))continue;
      for(const c of cards){if(c.n===ends[1]||c.n===ends[2])continue;const x=q.x-c.w/2,y=q.y-c.h/2;
       if(cards.some(o=>o.n!==c.n&&x<o.x+o.w&&x+c.w>o.x&&y<o.y+o.h&&y+c.h>o.y))continue;
       const sx=tx+(x+c.w/2)*scale,sy=ty+(y+c.h/2)*scale;if(sx<vp.left+20||sx>vp.right-20||sy<vp.top+20||sy>vp.bottom-20)continue;
       return {edge:title,table:c.n,dx:x-c.x,dy:y-c.y,scale,sample:{x:q.x,y:q.y}};
      }
     }
    }
    return null;
   });
   if(!candidate)throw Error('No unobstructed path segment found for probe');
   const head=p.locator(`.dbml-card[data-table="${candidate.table}"] .dbml-card-head`),bb=await head.boundingBox();
   await p.mouse.move(bb.x+18,bb.y+8);await p.mouse.down();await p.mouse.move(bb.x+18+candidate.dx*candidate.scale,bb.y+8+candidate.dy*candidate.scale,{steps:16});await p.mouse.up();await p.waitForTimeout(250);
   const after=await G.measure(p);
   if(process.env.RT_SAVE_EVIDENCE==='1'&&run===1){await p.screenshot({path:path.join(__dirname,'../../evidence/r51-01-after.png')});}
   const ok=before.edgesThroughCards===0&&before.overlaps===0&&after.edgesThroughCards===0&&after.overlaps===0&&errs.length===0;
   console.log(`${ok?'PASS':'FAIL'} R51-01 run ${run} ${JSON.stringify({candidate,before:{through:before.edgesThroughCards,overlaps:before.overlaps},after:{through:after.edgesThroughCards,sample:after.throughSample.slice(0,3),overlaps:after.overlaps},pageErrors:errs.length})}`);
   if(!ok)fails.push({run,through:after.edgesThroughCards,overlaps:after.overlaps,errors:errs.length});
  }finally{await b.close();}
 }
 if(fails.length){console.error('FAILED',JSON.stringify(fails));process.exit(1);}console.log('check-r51 PASS ×3');
})().catch(e=>{console.error(e);process.exit(1)});
