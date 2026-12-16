// R52: "Show fewer columns" appears only on cards that collapsing would shorten.
const L=require('./lib.cjs'), fs=require('fs');
const dbml=fs.readFileSync(L.TRIP,'utf8');
(async()=>{
 const {b,p,errs}=await L.open(dbml);
 try{
  await p.getByRole('button',{name:'Beautiful',exact:true}).click();
  await p.waitForFunction(()=>notices.some(m=>/Columns expanded|Could not arrange/.test(m)),null,{timeout:120000});
  await p.waitForTimeout(300);
  const r=await p.evaluate(()=>[...document.querySelectorAll('.dbml-card')].map(c=>({t:c.dataset.table,rows:c.querySelectorAll('.dbml-card-body .dbml-col-name').length,fewer:[...c.querySelectorAll('.dbml-more')].some(x=>/fewer/i.test(x.textContent))})));
  const short=r.filter(c=>c.rows<=10), long=r.filter(c=>c.rows>10);
  const wrong=short.filter(c=>c.fewer), missing=long.filter(c=>!c.fewer);
  // Collapsing a long card must still work.
  let collapsed=null;
  if(long.length){const t=long[0].t;await p.locator(`.dbml-card[data-table="${t}"] .dbml-more`).click();await p.waitForTimeout(150);
   collapsed=await p.evaluate(t=>{const c=document.querySelector(`.dbml-card[data-table="${t}"]`);return{rows:c.querySelectorAll('.dbml-card-body .dbml-col-name').length,more:c.querySelector('.dbml-more')?.textContent||''};},t);}
  const ok=r.length>0&&short.length>0&&long.length>0&&!wrong.length&&!missing.length&&collapsed&&collapsed.rows<long[0].rows&&/more columns/.test(collapsed.more)&&!errs.length;
  console.log(`${ok?'PASS':'FAIL'} R52 ${JSON.stringify({cards:r.length,short:short.length,long:long.length,wrong:wrong.map(c=>c.t),missing:missing.map(c=>c.t),collapsed,pageErrors:errs.length})}`);
  if(!ok)process.exit(1);
 }finally{await b.close();}
})().catch(e=>{console.error(e);process.exit(1)});
