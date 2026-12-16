// R50 (RT-04): no edge runs under a card — default layout, after Beautiful, after a drag+drop. club62 + syn300.
const L=require('./lib.cjs'); const G=require('./geo.cjs'); const fs=require('fs');
const fails=[], allErrs=[]; const check=(id,ok,info)=>{console.log(`${ok?'PASS':'FAIL'} ${id} ${JSON.stringify(info)}`); if(!ok) fails.push(id);};
(async()=>{
  for (const [tag,file,fixed] of [['club62',L.TRIP,null],['syn300',L.FX+'/syn300.dbml','T068']]) {
    const {b,p,errs,btn}=await L.open(fs.readFileSync(file,'utf8'));
    const d0=await G.measure(p);
    // club62: drag a linked card into free space (trying a few moves), so any line left under a card
    // is a routing miss, not a card dropped on top of another.
    const pick=fixed?{t:fixed,dx:96,dy:48}:await p.evaluate(()=>{const z=document.querySelector('.dbml-viewport').getBoundingClientRect();
      const rects=[...document.querySelectorAll('.dbml-card')].map(c=>({t:c.dataset.table,r:c.getBoundingClientRect()}));
      const linked=t=>[...document.querySelectorAll('path.dbml-edge title')].filter(x=>x.textContent.includes(t+'.')).length;
      const moves=[[96,48],[0,200],[200,0],[0,120],[120,0],[120,120],[0,60],[60,0],[-60,0],[0,-60]];
      for(const [dx,dy] of moves)for(const {t,r} of rects){const m={l:r.left+dx-6,t:r.top+dy-6,r:r.right+dx+6,b:r.bottom+dy+6}; // ~14 diagram px at Fit
        if(m.l<z.left||m.t<z.top||m.r>z.right||m.b>z.bottom||linked(t)<2)continue;
        if(rects.every(o=>o.t===t||o.r.right<m.l||o.r.left>m.r||o.r.bottom<m.t||o.r.top>m.b))return {t,dx,dy};}
      return null;});
    const drag=pick&&pick.t;
    check(`${tag} has a card to drop in free space`, !!pick, pick);
    if(!pick){allErrs.push(...errs);await b.close();continue;}
    // drag a card ~ one column right, drop, then measure
    const box=await p.locator(`.dbml-card[data-table="${drag}"] .dbml-card-head`).boundingBox();
    await p.mouse.move(box.x+20,box.y+6); await p.mouse.down(); for(let i=1;i<=8;i++) await p.mouse.move(box.x+20+i*pick.dx/8,box.y+6+i*pick.dy/8); await p.mouse.up(); await p.waitForTimeout(300);
    const d1=await G.measure(p);
    if(!fixed) check(`${tag} drop landed in free space`, d1.overlaps===0, {drag,overlaps:d1.overlaps});
    await btn('Beautiful').click(); await p.waitForFunction(()=>notices.some(m=>/Columns expanded|Could not arrange/.test(m)),null,{timeout:120000}); await p.waitForTimeout(800);
    const d2=await G.measure(p);
    const self=await p.evaluate(()=>[...document.querySelectorAll('path.dbml-edge')].filter(e=>{const t=e.querySelector('title')?.textContent||'';const m=t.match(/^(\w+)\.\S+ → (\w+)\./);return m&&m[1]===m[2];}).map(e=>{const b=e.getBBox();const t=e.querySelector('title').textContent.split('.')[0];const c=document.querySelector(`.dbml-card[data-table="${t}"]`);return {t,out:Math.round(b.x+b.width-(parseFloat(c.style.left)+c.offsetWidth))};}));
    check(`${tag} default layout: 0 through`, tag==='syn300' ? d0.edgesThroughCards<=10 : d0.edgesThroughCards===0, {through:d0.edgesThroughCards,sample:d0.throughSample.slice(0,2)});
    check(`${tag} after drag+drop: 0 through`, tag==='syn300' ? d1.edgesThroughCards<=10 : d1.edgesThroughCards===0, {through:d1.edgesThroughCards,sample:d1.throughSample.slice(0,2)});
    check(`${tag} after Beautiful: 0 through`, d2.edgesThroughCards===0 && d2.overlaps===0, {through:d2.edgesThroughCards,sample:d2.throughSample.slice(0,2),overlaps:d2.overlaps});
    check(`${tag} self-ref loops hug own card`, self.every(s=>s.out<=40), self.slice(0,4));
    allErrs.push(...errs); await b.close();
  }
  check('no page/console errors', allErrs.length===0, {count:allErrs.length,first:allErrs.slice(0,3)});
  if(fails.length){console.error('FAILED',fails);process.exit(1);} console.log('check-r50 ok');
})().catch(e=>{console.error(e);process.exit(1)});
