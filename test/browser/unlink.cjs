// Remove Relationship: select a line in Edit Schema, remove it from the draft, save.
const {chromium} = require('playwright-core');
const assert = require('node:assert/strict');
const BASE = 'Table ops.orders {\n  shop_id int\n  order_no int\n  indexes {\n    (shop_id, order_no) [pk]\n  }\n}\n\nTable ops.shipments {\n  shipment_id int [pk]\n  shop_id int\n  order_no int\n  carrier_id int\n}\n\nTable carriers {\n  id int [pk]\n}\n';
const TUPLE = 'Ref: ops.shipments.(shop_id, order_no) > ops.orders.(shop_id, order_no)\n';
const SIMPLE = 'Ref: ops.shipments.carrier_id > carriers.id\n';
(async()=>{
 const browser=await chromium.launch({channel:'chrome',headless:true});
 try {
  const p=await browser.newPage({viewport:{width:1240,height:800}});
  p.setDefaultTimeout(4000);
  const errors=[]; p.on('pageerror',e=>errors.push(e.message));
  const b=name=>p.getByRole('button',{name,exact:true});
  const input=()=>p.locator('textarea').inputValue();
  const remove=b('Remove Relationship');
  const url='file://'+process.cwd()+'/index.html';
  await p.goto(url);
  await p.evaluate(s=>{localStorage.clear();localStorage.setItem('fixture-disk-dbml',s);},BASE+TUPLE+SIMPLE);
  await p.goto(url);
  await b('Fit').click();
  const clickEdge=async title=>{
    const at=await p.locator('path.dbml-edge').filter({has:p.locator('title',{hasText:title})}).first().evaluate(el=>{
      const a=el.getPointAtLength(el.getTotalLength()/2).matrixTransform(el.getScreenCTM());return [a.x,a.y];});
    await p.mouse.click(...at);
  };
  // Not offered outside Edit Schema, even with a line selected.
  await clickEdge('carriers');
  assert.equal(await remove.isVisible(),false);
  await b('Edit Schema').click();
  await clickEdge('carriers');
  assert.equal(await remove.isVisible(),true);
  await remove.click();
  assert.equal(await input(),BASE+TUPLE);
  assert.equal(await remove.isVisible(),false);
  // Delete key on the composite line; nothing on disk until Save DBML.
  await clickEdge('ops.orders');
  await p.keyboard.press('Delete');
  assert.equal(await input(),BASE);
  assert.equal(await p.evaluate(()=>window.saved),await p.evaluate(()=>localStorage.getItem('fixture-disk-dbml')));
  // Revert Draft brings both back; then remove one and save.
  await b('Revert Draft').click();
  assert.equal(await input(),BASE+TUPLE+SIMPLE);
  await clickEdge('carriers'); await remove.click();
  await b('Save DBML').click();
  await p.waitForFunction(s=>window.saved===s,BASE+TUPLE);
  await p.locator('.dbml-edge-hit').first().waitFor();
  assert.equal(await p.locator('.dbml-edge-hit').count(),1);
  assert.deepEqual(errors,[]);
  await p.evaluate(()=>localStorage.clear());
  console.log('unlink: PASS');
 } finally { await browser.close(); }
})().catch(e=>{console.error(e);process.exit(1);});
