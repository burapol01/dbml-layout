const {chromium}=require('playwright-core'),assert=require('node:assert/strict');
(async()=>{
const browser=await chromium.launch({channel:'chrome',headless:true});
try {
const page=await browser.newPage({viewport:{width:1250,height:780}});
const errors=[]; page.on('pageerror',e=>errors.push(e.message));
await page.goto('file://'+process.cwd()+'/index.html?linked');
const click=text=>page.getByRole('button',{name:text,exact:true}).click();
const label=page.getByRole('slider',{name:/FK label position:/});
const path=page.locator('.dbml-edge').first();
const val=async()=>Number(await label.getAttribute('aria-valuenow'));
const src=await page.locator('textarea').inputValue();
await page.locator('.dbml-edge-label-control').waitFor();
await page.waitForTimeout(200);
assert.equal(await val(),50);
const lineBefore=await path.getAttribute('d');
const drag=async (to,{cancel=false,offset=true}={})=>{
 const box=await label.locator('rect').boundingBox();
 const hop=await path.evaluate((el,[from,to])=>{
   const fn=t=>el.getPointAtLength(el.getTotalLength()*t).matrixTransform(el.getScreenCTM());
   const a=fn(from),b=fn(to);
   return [b.x-a.x,b.y-a.y];
 },[(await val())/100,to]);
 const x=box.x+box.width/2,y=box.y+box.height/2;
 await page.mouse.move(x,y); await page.mouse.down();
 await page.mouse.move(x+hop[0],y+hop[1]+(offset?2:0),{steps:10});
 if(cancel) await page.keyboard.press('Escape');
 await page.mouse.up();
};
await drag(.78);
assert.ok((await val())>=72 && (await val())<=85,'expected drag to 78%, was '+await val());
assert.equal(await path.getAttribute('d'),lineBefore);
let previous=await val();
await drag(.25,{cancel:true});
assert.equal(await val(),previous,'Escape restores location');
await label.press('ArrowLeft');
assert.equal(await val(),previous-3);
await page.locator('.dbml-tools button[title="Zoom in"]').click();
await drag(.60,{offset:false});
assert.ok(Math.abs(await val()-60)<=3,'scaled drag');
previous=await val();
await click('Save Positions');
await page.waitForFunction(()=>Object.keys(data.dbmlEdgeLabelsV1??{}).length===1);
assert.equal(await page.evaluate(()=>window.saved),undefined);
assert.equal(await page.locator('textarea').inputValue(),src);
await page.evaluate(()=>view.setState({file:file.path}));
assert.equal(await val(),previous,'reopen restores position');
await label.press('0');
assert.equal(await val(),50);
await click('Save Positions');
await page.waitForFunction(()=>Object.keys(data.dbmlEdgeLabelsV1??{}).length===0);
assert.equal(await page.evaluate(()=>window.saved),undefined);
assert.deepEqual(errors,[]);
console.log('PASS: drag follows line; fixed path and DBML; Escape; keyboard; zoom; save/reopen; reset.');
} finally {await browser.close()}
})().catch(error=>{console.error(error);process.exitCode=1;});
