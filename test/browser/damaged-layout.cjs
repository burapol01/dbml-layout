const {chromium}=require('playwright-core'),assert=require('node:assert/strict');
(async()=>{
  const browser=await chromium.launch({channel:'chrome',headless:true});
  try {
    for (const scenario of [
      {query:'damaged',message:'Saved layout data couldn’t be read, so this diagram uses the default layout. The data was left unchanged.'},
      {query:'other',message:'Positions can’t be saved right now because saved layout data for another file is damaged. That data was left unchanged.',position:[650,240]}
    ]) {
      const p=await browser.newPage({viewport:{width:1100,height:700}}), errors=[];
      p.on('pageerror',e=>errors.push(e.message));
      await p.goto('file://'+process.cwd()+'/index.html?'+scenario.query);
      await p.waitForFunction(()=>document.querySelectorAll('.dbml-card').length===2);
      assert.equal(await p.locator('.dbml-message').count(),0);
      assert.ok(await p.evaluate(message=>notices.includes(message),scenario.message));
      assert.equal(await p.getByRole('button',{name:'Save Positions',exact:true}).count(),0);
      if (scenario.position) {
        const actual=await p.locator('.dbml-card[data-table="users"]').evaluate(el=>[parseFloat(el.style.left),parseFloat(el.style.top)]);
        assert.deepEqual(actual,scenario.position);
      }
      const previewMessage=await p.evaluate(async()=>{
        const host=document.createElement('div');document.body.append(host);let child;
        plug.md('file: test.dbml',host,{addChild:value=>{child=value;},sourcePath:'note.md'});
        await child.onload();
        return host.textContent;
      });
      assert.ok(previewMessage.includes(scenario.message));
      const before=await p.evaluate(()=>JSON.stringify(data));
      assert.equal(await p.evaluate(()=>JSON.stringify(data)),before);
      assert.deepEqual(errors,[]);
      await p.close();
    }
  } finally { await browser.close(); }
})().catch(e=>{console.error(e);process.exitCode=1});
