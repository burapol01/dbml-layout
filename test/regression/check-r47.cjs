// R47 regression: RT-07 (empty table message), RT-08 (new column visible), RT-09 (keyboard highlight + Escape).
// Usage: node check-r47.cjs   (RT_HARNESS=file:///…/index.html to point at another build)
const L=require('./lib.cjs'); const fs=require('fs');
const small=`Table users {\n  id int [pk]\n  name text [not null]\n}\n\nTable orders {\n  id int [pk]\n  user_id int\n  amount int\n}\nRef: orders.user_id > users.id\n`;
const fails=[], allErrs=[]; const check=(id,ok,info)=>{console.log(`${ok?'PASS':'FAIL'} ${id} ${JSON.stringify(info)}`); if(!ok) fails.push(id);};
const sel=p=>p.evaluate(()=>({flowing:document.querySelectorAll('path.dbml-edge.is-flowing').length, selected:[...document.querySelectorAll('.dbml-card.is-selected')].map(c=>c.dataset.table)}));
(async()=>{
  { // RT-07
    const {b,p,errs,btn}=await L.open(small,{hide:false});
    await btn('Edit Schema').click(); await btn('＋ Add Table').click();
    await p.getByLabel('Table name',{exact:true}).fill('nopk');
    await p.getByLabel('Primary key name').fill('');
    await btn('Save Table').click(); await p.waitForTimeout(600);
    const alert=(await p.locator('[role=alert]').allInnerTexts()).filter(Boolean).join(' | ');
    const saved=await p.evaluate(()=>window.saved);
    check('RT-07', /primary key or at least one column/i.test(alert) && !(saved||'').includes('nopk'), {alert});
    allErrs.push(...errs); await b.close();
  }
  { // RT-08
    const src=fs.readFileSync(L.TRIP,'utf8');
    const {b,p,errs,btn}=await L.open(src,{hide:false});
    await btn('Edit Schema').click(); await btn('Add column to Users').click();
    await p.getByLabel('Column name',{exact:true}).fill('Nickname');
    await p.getByLabel('Data type (e.g. int or text)').fill('text');
    await btn('Add Column').click(); await p.waitForTimeout(1200);
    const r=await p.evaluate(()=>{const c=document.querySelector('.dbml-card[data-table="Users"]'); const row=c?.querySelector('.dbml-row[data-col="Nickname"]');
      const v=document.querySelector('.dbml-viewport').getBoundingClientRect(); const a=row?.getBoundingClientRect();
      return {row:!!row, inView:!!a&&a.top>=v.top&&a.bottom<=v.bottom&&a.left<v.right&&a.right>v.left, isNew:!!row?.classList.contains('is-new'),
        status:[...document.querySelectorAll('.dbl-status')].map(s=>s.textContent).filter(Boolean).join('|')};});
    check('RT-08', r.row && r.inView && /Added Nickname to Users/.test(r.status), r);
    allErrs.push(...errs); await b.close();
  }
  { // RT-09
    const src=fs.readFileSync(L.TRIP,'utf8');
    const {b,p,errs}=await L.open(src);
    const head=p.locator('.dbml-card[data-table="Users"] .dbml-card-head');
    await head.focus(); await p.keyboard.press('Enter'); await p.waitForTimeout(200); const on=await sel(p);
    await p.keyboard.press('Enter'); await p.waitForTimeout(200); const off=await sel(p);
    await head.focus(); await p.keyboard.press(' '); await p.waitForTimeout(200); const space=await sel(p);
    await p.keyboard.press('Escape'); await p.waitForTimeout(200); const esc=await sel(p);
    await L.clickHead(p,'Users'); const click=await sel(p);
    await p.keyboard.press('Escape'); await p.waitForTimeout(200); const escClick=await sel(p);
    check('RT-09', on.flowing>0 && on.selected.join()==='Users' && off.flowing===0 && !off.selected.length && space.flowing>0
      && esc.flowing===0 && !esc.selected.length && click.flowing>0 && escClick.flowing===0, {on,off,space,esc,click,escClick});
    allErrs.push(...errs); await b.close();
  }
  check('no page/console errors', allErrs.length===0, {count:allErrs.length,first:allErrs.slice(0,3)});
  if(fails.length){console.error('FAILED',fails);process.exit(1);} console.log('check-r47 ok');
})().catch(e=>{console.error(e);process.exit(1)});
