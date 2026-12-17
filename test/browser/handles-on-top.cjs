// A selected line's drag handles stay on top where routes overlap: the point under every
// handle belongs to the selected line, never to a line drawn after it (1.2.3 handle fix).
const {chromium}=require('playwright-core'),assert=require('node:assert/strict');
(async()=>{
 const b=await chromium.launch({channel:'chrome',headless:true});
 try {
  const p=await b.newPage({viewport:{width:1400,height:900}});
  const errors=[];
  p.on('pageerror',e=>errors.push(e.message));
  await p.goto('file://'+process.cwd()+'/index.html?large');
  await p.locator('.dbml-edge').first().waitFor();
  const r=await p.evaluate(()=>{
   const svg=document.querySelector('.dbml-edges');
   const keys=[...new Set([...svg.querySelectorAll('.dbml-edge-hit')].map(e=>e.dataset.editKey))];
   const out=[];
   for (const key of keys) {
    const hit=svg.querySelector('.dbml-edge-hit[data-edit-key="'+CSS.escape(key)+'"]');
    hit.dispatchEvent(new PointerEvent('pointerdown',{bubbles:true,cancelable:true,button:0,pointerId:1,isPrimary:true}));
    const grips=[...svg.querySelectorAll('.dbml-edge-handle, .dbml-edge-corner, .dbml-edge-port')];
    const tail=[...svg.children].slice(-grips.length - 2);
    const ownTail=tail.every(e=>e.dataset.editKey===key);
    let covered=0;
    for (const g of grips) {
     const box=g.getBoundingClientRect(), x=box.left+box.width/2, y=box.top+box.height/2;
     if (x<0||y<0||x>innerWidth||y>innerHeight) continue;
     const top=document.elementFromPoint(x,y);
     // Cards may sit above the edge layer; only another line may not steal the grip.
     if (top?.closest?.('.dbml-edges') && top.dataset.editKey!==key) covered++;
    }
    out.push({key,grips:grips.length,ownTail,covered});
   }
   return out;
  });
  assert.ok(r.length>1,'fixture has several lines');
  for (const x of r) {
   assert.ok(x.grips>=2,x.key+' shows handles');
   assert.equal(x.ownTail,true,x.key+': selected line and its handles are drawn last');
   assert.equal(x.covered,0,x.key+': no other line covers its handles');
  }
  assert.deepEqual(errors,[]);
  console.log('handles-on-top: '+r.length+' lines, every selected line\'s handles stay on top');
 } finally { await b.close(); }
})().catch(e=>{console.error(e);process.exitCode=1});
