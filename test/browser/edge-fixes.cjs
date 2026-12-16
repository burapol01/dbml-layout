// Pre-submission edge cases in Chromium: the Add Column popover stays clickable in a short
// view after it grows (Preview, errors), and an invalid draft names the missing Ref column.
const {chromium}=require('playwright-core'),assert=require('node:assert/strict');
(async()=>{
 const b=await chromium.launch({channel:'chrome',headless:true});
 const errors=[];
 // A short view, as at 1024x664 with Obsidian's tab header and status bar around it.
 const p=await b.newPage({viewport:{width:1024,height:440}});
 p.on('pageerror',e=>errors.push(e.message));
 const btn=n=>p.getByRole('button',{name:n,exact:true});
 await p.goto('file://'+process.cwd()+'/index.html');
 await btn('Edit Schema').click();
 await p.getByRole('button',{name:'Add column to orders'}).click();
 const panel=p.locator('.dbl-inline-canvas > .dbl-inspector:not([hidden])');
 await panel.waitFor();
 const reachable=async label=>{
  await p.waitForTimeout(250); // ResizeObserver re-placement
  const r=await p.evaluate(()=>{
   const panel=document.querySelector('.dbl-inline-canvas > .dbl-inspector:not([hidden])'), shell=panel.offsetParent;
   const add=[...panel.querySelectorAll('button')].find(b=>b.textContent.trim()==='Add Column');
   const pr=panel.getBoundingClientRect(), sr=shell.getBoundingClientRect(), br=add.getBoundingClientRect();
   const hits=[0.15,0.5,0.85].map(f=>{const el=document.elementFromPoint(br.left+br.width/2,br.top+br.height*f);return el===add||add.contains(el);});
   return {panelBottom:pr.bottom,shellBottom:sr.bottom,panelTop:pr.top,shellTop:sr.top,hits};
  });
  assert.ok(r.panelBottom<=r.shellBottom+0.5 && r.panelTop>=r.shellTop-0.5, label+': popover inside the view '+JSON.stringify(r));
  assert.deepEqual(r.hits,[true,true,true], label+': Add Column clickable top to bottom '+JSON.stringify(r));
 };
 await reachable('on open');
 await panel.getByRole('button',{name:'Preview',exact:true}).click();
 await reachable('after Preview');
 await p.getByLabel('Column name',{exact:true}).fill('9bad');
 await reachable('with a validation message');
 await p.keyboard.press('Escape');

 // Invalid draft: a Ref to a column that does not exist.
 await p.setViewportSize({width:1300,height:800});
 if(await btn('Show DBML').count()) await btn('Show DBML').click();
 const src=p.locator('textarea');
 const good=await src.inputValue();
 await src.fill(good+'\nRef: orders.no_such_column > users.id\n');
 const status=p.locator('.dbl-status').first();
 await p.waitForFunction(()=>/does not exist/.test(document.querySelector('.dbl-status')?.textContent||''));
 const line=good.split('\n').length+1;
 assert.match(await status.innerText(),new RegExp(`^Line ${line}: Column 'no_such_column' does not exist in Table 'public\\.orders'\\. Showing the last valid diagram\\.`));
 assert.equal(await p.locator('.dbml-card').count(),2,'last valid diagram is kept');
 assert.equal(await btn('Save DBML').isDisabled(),true,'an invalid draft cannot be saved');
 // Narrow pane: the editor copy shows the whole message; every copy carries it as a tooltip.
 await p.setViewportSize({width:340,height:664}); await p.waitForTimeout(300);
 const copies=await p.evaluate(()=>[...document.querySelectorAll('.dbl-status')].filter(e=>/does not exist/.test(e.textContent)).map(e=>{
  const r=e.getBoundingClientRect(), c=e.closest('.dbl-code'), q=c?.getBoundingClientRect();
  return {code:!!c,title:e.title,text:e.textContent,full:!!c&&e.offsetParent!==null&&e.scrollHeight<=e.clientHeight+1&&r.bottom<=q.bottom+1&&r.right<=q.right+1};}));
 assert.equal(copies.length,2,JSON.stringify(copies));
 assert.ok(copies.every(c=>c.title===c.text&&/no_such_column/.test(c.title)),'tooltip carries the full message '+JSON.stringify(copies));
 assert.ok(copies.some(c=>c.code&&c.full),'editor copy fully readable at 340 px '+JSON.stringify(copies));
 await p.setViewportSize({width:1300,height:800});
 // Back to valid text clears the message.
 await src.fill(good);
 await p.waitForFunction(()=>!/does not exist/.test(document.querySelector('.dbl-status')?.textContent||''));
 assert.deepEqual(errors,[]);
 await b.close();
 console.log('PASS popover stays inside a short view after growing; missing Ref column is named with its line');
})().catch(e=>{console.error(e);process.exit(1)});
