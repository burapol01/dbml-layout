// Composite FK: drag a column of a multi-column primary key onto another table's header.
const {chromium} = require('playwright-core');
const assert = require('node:assert/strict');
const SHOP = 'Table ops.orders {\n  shop_id int\n  order_no int\n  placed_on date\n  code text\n  region int\n  indexes {\n    (shop_id, order_no) [pk]\n    (code, region) [unique]\n  }\n}\n\nTable ops.shipments {\n  shipment_id int [pk]\n  shop_id int\n  order_no int\n  code text\n  region int\n}\n';
const REF = 'Ref: ops.shipments.(shop_id, order_no) > ops.orders.(shop_id, order_no)';
const UNIQUE_REF = 'Ref: ops.shipments.(code, region) > ops.orders.(code, region)';
(async()=>{
 const browser=await chromium.launch({channel:'chrome',headless:true});
 try {
  const p=await browser.newPage({viewport:{width:1240,height:800}});
  p.setDefaultTimeout(4000);
  const errors=[]; p.on('pageerror',e=>errors.push(e.message));
  const b=name=>p.getByRole('button',{name,exact:true});
  const card=name=>p.locator('.dbml-card[data-table="'+name+'"]');
  const input=()=>p.locator('textarea').inputValue();
  const url='file://'+process.cwd()+'/index.html';
  await p.goto(url);
  await p.evaluate(s=>{localStorage.clear();localStorage.setItem('fixture-disk-dbml',s);},SHOP);
  await p.goto(url);
  await b('Edit Schema').click();
  assert.equal(await p.locator('.dbml-card').count(),2);
  const drag=async (a,c)=>{
    const x=await a.boundingBox(), y=await c.boundingBox();
    await p.mouse.move(x.x+x.width/2,x.y+x.height/2); await p.mouse.down();
    await p.mouse.move(y.x+y.width/2,y.y+y.height/2,{steps:10}); await p.mouse.up();
  };
  const keyPort=card('ops.orders').locator('[data-col="order_no"] .dbl-port');
  // Row to row is ambiguous for a two-column key: refused with guidance, draft unchanged.
  await drag(keyPort,card('ops.shipments').locator('[data-col="order_no"]'));
  assert.match(await p.locator('[data-tone="error"]').first().innerText(),/link the whole key/);
  assert.equal(await input(),SHOP);
  // Keyboard picker offers only other tables' headers, labelled as the whole key.
  await keyPort.focus(); await p.keyboard.press('Enter');
  const options=await p.getByLabel('Foreign key endpoint').locator('option').allInnerTexts();
  assert.deepEqual(options.slice(1),['ops.shipments · Link the whole key (shop_id, order_no)']);
  await b('Cancel').click();
  // Drop on the header: one tuple Ref, existing columns reused, nothing written before Save.
  await drag(keyPort,card('ops.shipments').locator('.dbml-card-head'));
  assert.equal(await input(),SHOP+REF+'\n');
  assert.equal(await p.evaluate(()=>window.saved===localStorage.getItem('fixture-disk-dbml')),true);
  await b('Save DBML').click();
  await p.waitForFunction(r=>window.saved?.includes(r),REF);
  await p.locator('.dbml-edge-hit').waitFor();
  assert.equal(await p.locator('.dbml-edge-hit').count(),1);
  const uniquePort=card('ops.orders').locator('[data-col="code"] .dbl-port');
  await uniquePort.focus(); await p.keyboard.press('Enter');
  const uniqueOptions=await p.getByLabel('Foreign key endpoint').locator('option').allInnerTexts();
  assert.deepEqual(uniqueOptions.slice(1),['ops.shipments · Link unique key (code, region)']);
  await b('Cancel').click();
  const uniqueSaveBase=await p.evaluate(()=>window.saved);
  await drag(uniquePort,card('ops.shipments').locator('.dbml-card-head'));
  assert.equal(await input(),SHOP+REF+'\n'+UNIQUE_REF+'\n');
  assert.equal(await p.evaluate(()=>window.saved),uniqueSaveBase);
  await b('Save DBML').click();
  await p.waitForFunction(r=>window.saved?.includes(r),UNIQUE_REF);
  await p.waitForFunction(()=>document.querySelectorAll('.dbml-edge-hit').length===2);
  assert.equal(await p.locator('.dbml-edge-hit').count(),2);
  assert.deepEqual(errors,[]);
  await p.evaluate(()=>localStorage.clear());
  console.log('composite-fk: PASS');
 } finally { await browser.close(); }
})().catch(e=>{console.error(e);process.exit(1);});
