// Usage: node metrics.cjs <harness dir> <dbml file> <out png>
const {chromium}=require('playwright-core'); const fs=require('fs');
const [,,dir,dbml,png]=process.argv;
(async()=>{
 const b=await chromium.launch({channel:'chrome',headless:true});
 const p=await b.newPage({viewport:{width:1600,height:1000}});
 const url='file://'+dir+'/index.html';
 await p.goto(url);
 await p.evaluate(s=>localStorage.setItem('fixture-disk-dbml',s),fs.readFileSync(dbml,'utf8'));
 await p.goto(url);
 await p.getByRole('button',{name:'Edit Schema',exact:true}).waitFor();
 if (await p.getByRole('button',{name:'Hide DBML',exact:true}).count()) await p.getByRole('button',{name:'Hide DBML',exact:true}).click();
 await p.getByRole('button',{name:'Beautiful',exact:true}).click();
 await p.waitForFunction(()=>notices.some(m=>/Columns expanded|Could not arrange/.test(m)),null,{timeout:60000});
 await p.waitForTimeout(500);
 const m=await p.evaluate(()=>{
  const cards=[...document.querySelectorAll('.dbml-card')].map(e=>({n:e.dataset.table,x:parseFloat(e.style.left),y:parseFloat(e.style.top),w:e.offsetWidth,h:e.offsetHeight}));
  const edges=[...document.querySelectorAll('path.dbml-edge')].map(e=>{
    const nums=(e.getAttribute('d').match(/-?\d+(\.\d+)?/g)||[]).map(Number); const pts=[];
    for(let i=0;i<nums.length;i+=2)pts.push({x:nums[i],y:nums[i+1]}); return pts;});
  const tipKey=pts=>{const t=pts[pts.length-1];return Math.round(t.x/4)+':'+Math.round(t.y/4)};const segs=[];edges.forEach((pts,ei)=>{const tk=tipKey(pts);for(let i=0;i<pts.length-1;i++)segs.push({ei,tk,a:pts[i],b:pts[i+1]});});
  const len=s=>Math.hypot(s.b.x-s.a.x,s.b.y-s.a.y);
  const hor=s=>Math.abs(s.a.y-s.b.y)<.5, ver=s=>Math.abs(s.a.x-s.b.x)<.5;
  let cross=0,overlap=0;
  for(let i=0;i<segs.length;i++)for(let j=i+1;j<segs.length;j++){const s=segs[i],t=segs[j];if(s.ei===t.ei||len(s)<2||len(t)<2)continue;const same=s.tk===t.tk;
    if(hor(s)&&ver(t)||ver(s)&&hor(t)){const h=hor(s)?s:t,v=hor(s)?t:s;const x=v.a.x,y=h.a.y;
      if(x>Math.min(h.a.x,h.b.x)+1&&x<Math.max(h.a.x,h.b.x)-1&&y>Math.min(v.a.y,v.b.y)+1&&y<Math.max(v.a.y,v.b.y)-1)cross++;}
    else if(hor(s)&&hor(t)&&Math.abs(s.a.y-t.a.y)<3){const o=Math.min(Math.max(s.a.x,s.b.x),Math.max(t.a.x,t.b.x))-Math.max(Math.min(s.a.x,s.b.x),Math.min(t.a.x,t.b.x));if(o>8&&!same)overlap+=o;}
    else if(ver(s)&&ver(t)&&Math.abs(s.a.x-t.a.x)<3){const o=Math.min(Math.max(s.a.y,s.b.y),Math.max(t.a.y,t.b.y))-Math.max(Math.min(s.a.y,s.b.y),Math.min(t.a.y,t.b.y));if(o>8&&!same)overlap+=o;}}
  let through=0;
  for(const s of segs){for(const c of cards){const x0=c.x+4,x1=c.x+c.w-4,y0=c.y+4,y1=c.y+c.h-4;
    if(hor(s)){const y=s.a.y;if(y>y0&&y<y1&&Math.min(s.a.x,s.b.x)<x0&&Math.max(s.a.x,s.b.x)>x1)through++;}
    else if(ver(s)){const x=s.a.x;if(x>x0&&x<x1&&Math.min(s.a.y,s.b.y)<y0&&Math.max(s.a.y,s.b.y)>y1)through++;}}}
  let cardOverlap=0;for(let i=0;i<cards.length;i++)for(let j=i+1;j<cards.length;j++){const a=cards[i],c=cards[j];if(a.x<c.x+c.w&&c.x<a.x+a.w&&a.y<c.y+c.h&&c.y<a.y+a.h)cardOverlap++;}
  const total=segs.reduce((t,s)=>t+len(s),0);
  const W=Math.max(...cards.map(c=>c.x+c.w))-Math.min(...cards.map(c=>c.x)),H=Math.max(...cards.map(c=>c.y+c.h))-Math.min(...cards.map(c=>c.y));
  return {cards:cards.length,edges:edges.length,crossings:cross,overlapPx:Math.round(overlap),edgeThroughCard:through,cardOverlap,edgeLength:Math.round(total),bbox:Math.round(W)+'x'+Math.round(H)};
 });
 console.log(JSON.stringify(m));
 if(png){await p.getByRole('button',{name:'Fit',exact:true}).click();await p.waitForTimeout(300);await p.screenshot({path:png});}
 await b.close();
})().catch(e=>{console.error(e);process.exit(1)});
