const {chromium}=require('playwright-core'), assert=require('node:assert/strict');
(async()=>{
const browser=await chromium.launch({channel:'chrome',headless:true});
try{
const p=await browser.newPage({viewport:{width:1240,height:560}});
p.setDefaultTimeout(2500);
p.on('pageerror',e=>console.log(e.message));
await p.goto('file://'+process.cwd()+'/index.html');
const port=n=>p.locator('.dbl-port').nth(n);
await p.getByRole('button',{name:'Edit Schema',exact:true}).click();
const source=()=>p.locator('textarea').inputValue();
const original=await source();
const drag=async (from,to,cancel=false)=>{
 const a=await from.boundingBox(),b=await to.boundingBox();
 await p.mouse.move(a.x+a.width/2,a.y+a.height/2);
 await p.mouse.down();
 await p.mouse.move(b.x+b.width/2,b.y+b.height/2,{steps:10});
 if(cancel) await p.keyboard.press('Escape');
 await p.mouse.up();
};
await drag(port(4),port(0),true);
assert.equal(await source(),original);
await drag(port(1),port(3));
assert.equal(await source(),original);
await p.locator('button[title="Zoom in"]').click();
await drag(port(4),port(0));
assert.match(await source(),/Ref: orders.user_id > users.id/);
assert.equal(await p.evaluate(()=>window.saved),undefined);
await p.screenshot({path:'preview.png'});
const one=await source();
await drag(port(4),port(0));
assert.equal(await source(),one);
await drag(port(3),p.locator('.dbml-card-head').first());
assert.match(await source(),/orders_id int/);
assert.match(await source(),/Ref: users.orders_id > orders.id/);
await p.getByText('Save DBML',{exact:true}).click();
assert.equal(await p.evaluate(()=>window.saved),await source());
console.log('Chrome drag, zoom, Escape, invalid, duplicate, header creation, save passed');
}finally{await browser.close()}
})()
