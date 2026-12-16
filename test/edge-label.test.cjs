const test=require('node:test'), assert=require('node:assert/strict');
const {createLayoutStore}=require('../src/layout-store.cjs');
const Module=require('node:module'), load=Module._load;
Module._load=function(id,...args) {
  return id==='obsidian'?{Notice:class{}}:load.call(this,id,...args);
};
const {nearestLabelOffset,edgeLabelKey}=require('../src/canvas.cjs');
Module._load=load;
const ref={fromTable:'orders',fromCol:'customer_id',toTable:'customers',toCol:'id'};
const id=edgeLabelKey(ref), other=edgeLabelKey({...ref,fromCol:'billing_id'});
const p='demo/Orders.dbml', q='second/Orders.dbml';
function memory(seed={}) {
  let state=seed, writes=0;
  const store=createLayoutStore({loadData:async()=>structuredClone(state),
    saveData:async v=>{state=structuredClone(v); writes++}});
  return {store,read:()=>state,writes:()=>writes};
}
test('label arc length follows elbows and clamps beyond visible endpoints',()=>{
  const points=[{x:0,y:0},{x:10,y:0},{x:10,y:10},{x:20,y:10}];
  assert.equal(nearestLabelOffset(points,{x:12,y:5},.5),.5);
  assert.equal(nearestLabelOffset(points,{x:-50,y:2},.5),0);
  assert.equal(nearestLabelOffset(points,{x:50,y:12},.5),1);
  assert.equal(nearestLabelOffset([{x:0,y:0},{x:0,y:0}],{x:4,y:4},.6),.6);
});
test('layout position and label fraction persisted together; per file and per edge',async()=>{
  const m=memory({otherPluginKey:'safe'}), s=m.store;
  await s.move(p,['orders'],[['orders',{x:3,y:5}]],[[id,.34]]);
  assert.equal(m.writes(),1);
  await s.move(p,['orders'],[],[[other,.7]]);
  await s.move(q,['orders'],[],[[id,.91]]);
  const r=await s.read(p,['orders'],true);
  assert.deepEqual([...r.labels],[[id,.34],[other,.7]]);
  assert.deepEqual(r.positions.get('orders'),{x:3,y:5});
  assert.equal((await s.read(q,[],true)).labels.get(id),.91);
  assert.equal(m.read().otherPluginKey,'safe');
  await s.move(p,['orders'],[],[[id,null]]);
  assert.deepEqual([...(await s.read(p,[],true)).labels],[[other,.7]]);
});
test('hand route round trips by stable relationship key with strict validation',async()=>{
  const m=memory(), route={points:[[10,20],[40,20],[40,60]],sides:{from:'R',to:'L'},ends:[{table:'orders',x:1,y:2},{table:'customers',x:3,y:4}]};
  await m.store.move(p,['orders'],[],[],[[id,route]]);
  assert.deepEqual((await m.store.read(p,[],true)).routes.get(id),route);
  await assert.rejects(m.store.move(p,['orders'],[],[],[[id,{points:[[0,0],[Infinity,2]],sides:{from:'L',to:'R'}}]]),/finite|Invalid/);
});
test('damaged route data blocks writes and reports this or another file',async()=>{
  for(const [badFile,expected] of [[p,'this'],[q,'other']]) {
    const seed={dbmlRoutesV1:{version:1,files:{['f:'+badFile]:{['r:'+id]:{points:[[0,0],[Infinity,2]],sides:{from:'L',to:'R'},ends:[{table:'orders',x:0,y:0},{table:'customers',x:1,y:1}]}}}}};
    const m=memory(seed), original=JSON.stringify(seed);
    assert.equal((await m.store.read(p,[],true)).damaged,expected);
    await assert.rejects(m.store.move(p,[],[],[],[[id,null]]),/route data; not overwritten/);
    assert.equal(JSON.stringify(m.read()),original);
  }
});
test('file rename moves positions, labels and hand route in one verified write',async()=>{
  const route={points:[[1,2],[3,4]],sides:{from:'L',to:'R'},ends:[{table:'orders',x:1,y:2},{table:'customers',x:3,y:4}]};
  const m=memory();
  await m.store.move(p,['orders'],[['orders',{x:9,y:8}]],[[id,.7]],[[id,route]]);
  const writes=m.writes();
  await m.store.rename(p,'moved/Orders.dbml');
  assert.equal(m.writes(),writes+1);
  const data=m.read();
  assert.deepEqual(data.dbmlLayoutV1.files['f:moved/Orders.dbml'],{'t:orders':{x:9,y:8}});
  assert.equal(data.dbmlEdgeLabelsV1['f:moved/Orders.dbml']['r:'+id],.7);
  assert.deepEqual(data.dbmlRoutesV1.files['f:moved/Orders.dbml']['r:'+id],route);
  assert.equal(data.dbmlLayoutV1.files['f:'+p],undefined);
});
test('folder rename moves every nested dbml record together',async()=>{
  const m=memory();
  for(const f of ['old/a.dbml','old/nested/b.dbml']) await m.store.move(f,['orders'],[['orders',{x:1,y:2}]],[[id,.5]]);
  const writes=m.writes();
  await m.store.rename('old','new',true);
  assert.equal(m.writes(),writes+1);
  for(const f of ['new/a.dbml','new/nested/b.dbml']) {
    assert.deepEqual(m.read().dbmlLayoutV1.files['f:'+f]['t:orders'],{x:1,y:2});
    assert.equal(m.read().dbmlEdgeLabelsV1['f:'+f]['r:'+id],.5);
  }
  assert.equal(m.read().dbmlLayoutV1.files['f:old/a.dbml'],undefined);
});
test('rename refuses all moves when any namespace has damaged data',async()=>{
  const seed={dbmlLayoutV1:{version:1,files:{['f:'+p]:{'t:orders':{x:1,y:2}}}},dbmlEdgeLabelsV1:{['f:'+p]:{['r:'+id]:2}}};
  const m=memory(seed);
  assert.equal((await m.store.rename(p,'next.dbml')).status,'damaged');
  assert.equal(m.writes(),0);
  assert.deepEqual(m.read(),seed);
});
test('rename collision preserves both old and existing new records',async()=>{
  const m=memory();
  await m.store.move(p,['orders'],[['orders',{x:1,y:2}]],[[id,.3]]);
  await m.store.move('next.dbml',['orders'],[['orders',{x:8,y:9}]],[[id,.9]]);
  const writes=m.writes();
  const result=await m.store.rename(p,'next.dbml');
  assert.deepEqual(result.skipped,[p]);
  assert.deepEqual(result.affected,[p]);
  assert.equal(m.writes(),writes);
  assert.deepEqual(m.read().dbmlLayoutV1.files['f:'+p]['t:orders'],{x:1,y:2});
  assert.deepEqual(m.read().dbmlLayoutV1.files['f:next.dbml']['t:orders'],{x:8,y:9});
  assert.equal(m.read().dbmlEdgeLabelsV1['f:next.dbml']['r:'+id],.9);
});
test('rename ignores extension changes and writes nothing when no records match',async()=>{
  const m=memory();
  await m.store.move(p,['orders'],[['orders',{x:1,y:2}]]);
  const writes=m.writes();
  assert.equal((await m.store.rename(p,'demo.txt')).status,'unchanged');
  assert.equal((await m.store.rename('absent.dbml','new.dbml')).status,'unchanged');
  assert.equal(m.writes(),writes);
  assert.ok(m.read().dbmlLayoutV1.files['f:'+p]);
});
test('damaged label preference defaults and blocks every write',async()=>{
  const m=memory({dbmlLayoutV1:{version:1,files:{}},dbmlEdgeLabelsV1:{['f:'+p]:{['r:'+id]:2}}});
  assert.equal((await m.store.read(p,[],true)).labels,null);
  await assert.rejects(m.store.move(p,[],[],[[id,.1]]),/not overwritten/);
  assert.equal(m.writes(),0);
  await assert.rejects(m.store.move(p,['orders'],[['orders',{x:3,y:5}]]),/not overwritten/);
  assert.equal(m.writes(),0);
});
test('damaged layout namespaces open with defaults and never write',async()=>{
  for (const layout of [
    {version:2,files:{}},
    {version:1,files:{'bad':{'t:orders':{x:1,y:2}}}},
    {version:1,files:{['f:'+p]:{'t:orders':{x:Infinity,y:2}}}},
    'not an object'
  ]) {
    const seed={keep:'byte-for-byte',dbmlLayoutV1:layout};
    const original=JSON.stringify(seed), m=memory(seed);
    const read=await m.store.read(p,['orders'],true);
    assert.equal(read.damaged,'this');
    assert.equal(read.positions.size,0);
    await assert.rejects(m.store.move(p,['orders'],[['orders',{x:3,y:5}]]),/not overwritten/);
    assert.equal(m.writes(),0);
    assert.equal(JSON.stringify(m.read()),original);
  }
});
test('one malformed file does not hide other saved layouts',async()=>{
  const seed={dbmlLayoutV1:{version:1,files:{
    ['f:'+p]:{'t:orders':{x:Infinity,y:2}},
    ['f:'+q]:{'t:orders':{x:30,y:40}}
  }}};
  const m=memory(seed), read=await m.store.read(q,['orders']);
  assert.equal(read.damaged,'other');
  assert.deepEqual(read.positions.get('orders'),{x:30,y:40});
  await assert.rejects(m.store.move(q,['orders'],[['orders',{x:4,y:5}]]),/not overwritten/);
  assert.equal(m.writes(),0);
});
test('other-file damage preserves this file positions and blocks writes',async()=>{
  const seed={dbmlLayoutV1:{version:1,files:{
    ['f:'+p]:{'t:orders':{x:30,y:40}},
    ['f:'+q]:{'t:orders':{x:Infinity,y:2}}
  }}};
  const m=memory(seed), read=await m.store.read(p,['orders']);
  assert.equal(read.damaged,'other');
  assert.deepEqual(read.positions.get('orders'),{x:30,y:40});
  await assert.rejects(m.store.move(p,['orders'],[['orders',{x:4,y:5}]]),/not overwritten/);
  assert.equal(m.writes(),0);
});
test('damaged labels default and refuse both label and table writes',async()=>{
  const seed={dbmlLayoutV1:{version:1,files:{}},dbmlEdgeLabelsV1:{['f:'+p]:{'bad':.4}}};
  const m=memory(seed), original=JSON.stringify(seed), read=await m.store.read(p,['orders'],true);
  assert.equal(read.damaged,'this');
  assert.equal(read.labels,null);
  await assert.rejects(m.store.move(p,['orders'],[['orders',{x:3,y:5}]]),/label data/);
  assert.equal(m.writes(),0);
  assert.equal(JSON.stringify(m.read()),original);
});
