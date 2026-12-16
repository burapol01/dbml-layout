const {chromium}=require('playwright-core'),assert=require('node:assert/strict');
(async()=>{
const browser=await chromium.launch({channel:'chrome',headless:true});
try{
const p=await browser.newPage({viewport:{width:1250,height:720}});
p.setDefaultTimeout(2500);
const errors=[];
p.on('pageerror',e=>errors.push(e.message));
await p.goto('file://'+process.cwd()+'/index.html?linked');
const click=text=>p.getByRole('button',{name:text,exact:true}).click();
try{
for(const name of ['Revert Draft','Save DBML','Edit Schema']) {
  assert.equal(await p.getByRole('button',{name,exact:true}).count(),1);
}
assert.equal(await p.getByRole('button',{name:'Save DBML',exact:true}).isDisabled(),true);
assert.match(await p.locator('.dbml-toolbar').innerText(), /2 tables · 1 relationship/);
await click('Edit Schema');
await click('＋ Add Table');
assert.equal(await p.getByRole('heading',{name:'Add Table',exact:true}).count(),1);
await p.getByLabel('Table name',{exact:true}).fill('bad-name');
await click('Preview');
assert.match(await p.getByRole('alert').innerText(),/Use English letters/);
await click('Cancel');
await p.getByRole('button',{name:'Add column to orders',exact:true}).click();
assert.equal(await p.getByRole('heading',{name:'Add Column',exact:true}).count(),1);
await click('Cancel');
await click('Done Editing');
await p.waitForTimeout(200);
assert.equal(await p.locator('.dbml-card').count(),2);
assert.match(await p.locator('.dbml-meta').innerText(), /^2 tables · 1 relationship · /);
assert.doesNotMatch(await p.locator('.dbml-toolbar').innerText(), /[\u0E00-\u0E7F]/u);
for (const name of ['Fit','Select All','Beautiful','Reset Layout','Copy DBML','Save Positions']) {
  assert.equal(await p.getByRole('button',{name,exact:true}).count(),1);
}
await click('Beautiful');
await p.waitForTimeout(200);
await p.screenshot({path:'layout.png'});
assert.equal(await p.locator('.dbml-edge-hit').count(),1);
await p.locator('.dbml-card-head').first().click();
assert.equal(await p.locator('.dbml-edge.is-flowing').count(),1);
const at=await p.locator('.dbml-edge').evaluate(el=>{
 const a=el.getPointAtLength(el.getTotalLength()/2).matrixTransform(el.getScreenCTM());return [a.x,a.y]
});
await p.mouse.click(...at);
assert.equal(await p.locator('.dbml-edge-port').count(),2);
await click('Select All');
assert.equal(await p.locator('.dbml-card.is-selected').count(),2);
await click('Save Positions');
await p.waitForTimeout(120);
assert.ok(await p.evaluate(()=>data.dbmlLayoutV1));
assert.equal(await p.getByRole('button',{name:'Back to Editor',exact:true}).count(),0);
assert.equal(await p.locator('textarea').inputValue(),await p.evaluate(()=>src+'\nRef: orders.user_id > users.id'));
await p.evaluate(()=>{const el=host.createDiv();plug.md(src+'\nRef: orders.user_id > users.id',el,{addChild:c=>{window.child=c;c.onload()}})});
assert.equal(await p.locator('.dbml-card').count(),4);
await p.evaluate(()=>child.onunload());
}finally{ console.log(errors,await p.evaluate(()=>notices)); }
assert.deepEqual(errors,[]);
}finally{await browser.close()}
})()
