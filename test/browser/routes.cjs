'use strict';
const {chromium}=require('playwright-core'),assert=require('node:assert/strict');
(async()=>{
 const browser=await chromium.launch({channel:'chrome',headless:true});
 try {
  const page=await browser.newPage({viewport:{width:1250,height:780}}),errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  const go=()=>page.goto('file://'+require('node:path').join(__dirname,'index.html')+'?routes');
  await go(); await page.locator('.dbml-edge-hit').waitFor();
  const edge=page.locator('.dbml-edge-hit').first();
  await edge.evaluate(el=>el.dispatchEvent(new PointerEvent('pointerdown',{bubbles:true,pointerId:1,button:0,buttons:1,clientX:1,clientY:1})));
  const handles=page.locator('.dbml-edge-handle'); await handles.first().waitFor();
  const handle=handles.first(), before=await page.locator('.dbml-edge').first().getAttribute('d');
  const box=await handle.boundingBox(); assert.ok(box);
  await page.mouse.move(box.x+box.width/2,box.y+box.height/2); await page.mouse.down();
  await page.mouse.move(box.x+box.width/2+36,box.y+box.height/2+22,{steps:8}); await page.mouse.up();
  const shaped=await page.locator('.dbml-edge').first().getAttribute('d'); assert.notEqual(shaped,before);
  await page.getByRole('button',{name:'Save Positions',exact:true}).click();
  await page.waitForFunction(()=>Object.keys(data.dbmlRoutesV1?.files?.['f:test.dbml']||{}).length===1);
  const persisted=await page.evaluate(()=>structuredClone(data.dbmlRoutesV1.files['f:test.dbml']));
  assert.equal(Object.values(persisted)[0].points.length>=3,true);
  await page.evaluate(()=>view.setState({file:file.path})); await page.locator('.dbml-edge-hit').waitFor();
  assert.notEqual(await page.locator('.dbml-edge').first().getAttribute('d'),before,'route survives reload');
  await page.getByRole('button',{name:'Reset Layout',exact:true}).click();
  await page.getByRole('button',{name:'Save Positions',exact:true}).click();
  await page.waitForFunction(()=>Object.keys(data.dbmlRoutesV1?.files?.['f:test.dbml']||{}).length===0);
  await page.evaluate(route=>{
    const row=data.dbmlLayoutV1.files['f:test.dbml'];
    route.ends=[{table:'orders',x:row['t:["public","orders"]'].x,y:row['t:["public","orders"]'].y},{table:'users',x:row['t:["public","users"]'].x,y:row['t:["public","users"]'].y}];
    data.dbmlRoutesV1={version:1,files:{'f:test.dbml':{'r:["orders",["user_id"],"users",["id"],""]':route}}};
    row['t:["public","orders"]'].x+=160;
  },Object.values(persisted)[0]);
  await page.evaluate(()=>view.setState({file:file.path})); await page.locator('.dbml-edge-hit').waitFor();
  await page.getByRole('button',{name:'Save Positions',exact:true}).click();
  await page.waitForFunction(()=>Object.keys(data.dbmlRoutesV1?.files?.['f:test.dbml']||{}).length===0);
  assert.deepEqual(errors,[]);
  console.log('PASS: hand route reshaped, saved, restored after reopen, and cleared by Reset Layout');
 } finally { await browser.close(); }
})().catch(e=>{console.error(e);process.exitCode=1});
