const {test}=require('node:test');
const assert=require('node:assert/strict');
const input=n=>Array.from({length:n},(_,i)=>({id:'T'+i,height:(i*173)%230+75,width:[250,507,560,318][i%4]}));
function expectNoOverlap(cards,pos) {
 const rs=cards.map(c=>({...c,...pos.get(c.id)}));
 for(const [i,a] of rs.entries())for(const b of rs.slice(i+1)){
  assert.ok(a.x+a.width<=b.x||b.x+b.width<=a.x||a.y+a.height<=b.y||b.y+b.height<=a.y,`${a.id} intersects ${b.id}`);
 }
}
test('mixed widths and heights stay disjoint in small and balanced big layouts for desktop and narrow panes',async()=>{
 const {packCards}=await import('../src/workspace-layout.mjs');
 for(const n of [3,12,16,62]){
  const cards=input(n);
  for(const viewport of [[650,520],[1250,720],[1600,910]]){
   const pack=packCards(cards,...viewport,250);
   assert.equal(pack.size,n);
   expectNoOverlap(cards,pack);
   assert.deepEqual(packCards(cards,...viewport,250),pack);
  }
 }
});
