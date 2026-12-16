// R49: the DBML pane must contain its header, find row and code at narrow widths (no overflow onto the canvas).
const L=require('./lib.cjs'); const fs=require('fs');
const fails=[]; const check=(id,ok,info)=>{console.log(`${ok?'PASS':'FAIL'} ${id} ${JSON.stringify(info)}`); if(!ok) fails.push(id);};
(async()=>{
  const src=fs.readFileSync(L.TRIP,'utf8');
  for (const w of [900,1000,1100,1500]) {
    const {b,p,errs}=await L.open(src,{hide:false,w,h:800});
    if(await p.getByRole('button',{name:'Show DBML',exact:true}).count()) await p.getByRole('button',{name:'Show DBML',exact:true}).click();
    await L.clickHead(p,'AuditEvents'); await p.waitForTimeout(200);
    const r=await p.evaluate(()=>{const pane=document.querySelector('.dbl-code'), P=pane.getBoundingClientRect();
      const parts=[...pane.querySelectorAll('.dbl-code-head button, .dbl-code-head strong, .dbl-code-find > *, textarea')].filter(e=>e.offsetParent);
      const over=parts.map(e=>[e.tagName+(e.textContent?':'+e.textContent.trim().slice(0,14):''),Math.round(e.getBoundingClientRect().right-P.right)]).filter(([,d])=>d>1);
      const ta=pane.querySelector('textarea').getBoundingClientRect();
      const probe=document.elementFromPoint(Math.min(innerWidth-2,P.right+12), ta.top+60);
      return {pane:[Math.round(P.left),Math.round(P.right)], over, leak:!!probe?.closest('.dbl-code'), headH:Math.round(pane.querySelector('.dbl-code-head').getBoundingClientRect().height)};});
    check('pane contained @'+w, !r.over.length && !r.leak, r);
    if(errs.length) check('errors @'+w,false,errs.slice(0,2));
    await b.close();
  }
  if(fails.length){console.error('FAILED',fails);process.exit(1);} console.log('check-r49 ok');
})().catch(e=>{console.error(e);process.exit(1)});
