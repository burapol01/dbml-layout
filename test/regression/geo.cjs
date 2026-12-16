exports.measure=p=>p.evaluate(()=>{
 const cards=[...document.querySelectorAll('.dbml-card')].map(c=>({t:c.dataset.table,x:parseFloat(c.style.left),y:parseFloat(c.style.top),w:c.offsetWidth,h:c.offsetHeight}));
 const overl=[]; for(let i=0;i<cards.length;i++)for(let j=i+1;j<cards.length;j++){const a=cards[i],b=cards[j]; const ox=Math.min(a.x+a.w,b.x+b.w)-Math.max(a.x,b.x), oy=Math.min(a.y+a.h,b.y+b.h)-Math.max(a.y,b.y); if(ox>0&&oy>0)overl.push(a.t+'×'+b.t+` (${Math.round(ox)}x${Math.round(oy)})`);}
 const through=[]; const m=3;
 for(const e of document.querySelectorAll('path.dbml-edge')){const L=e.getTotalLength(); const hits=new Set(); const ttl=e.querySelector('title')?.textContent||'';
   for(let s=0;s<=L;s+=4){const q=e.getPointAtLength(s); for(const c of cards){if(q.x>c.x+m&&q.x<c.x+c.w-m&&q.y>c.y+m&&q.y<c.y+c.h-m)hits.add(c.t);}}
   if(hits.size)through.push(ttl.split(' · ')[0]+' ⟶ through '+[...hits].join(','));}
 return {cards:cards.length,overlaps:overl.length,overlapSample:overl.slice(0,5),edgesThroughCards:through.length,throughSample:through.slice(0,6),
   pos:cards.map(c=>c.t+'@'+c.x+','+c.y).sort().join('|'), heights:cards.map(c=>c.t+':'+c.h).sort().join('|'), more:document.querySelectorAll('.dbml-more').length};});
