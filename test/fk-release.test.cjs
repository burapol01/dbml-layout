const { test } = require('node:test');
const assert = require('node:assert/strict');

function shoot(node, type, data = {}) {
  node.dispatchEvent(Object.assign(new Event(type, { cancelable: true }), data));
}
class Element extends EventTarget {
  constructor() {
    super(); this.children=[]; this.capture=new Set();
    this.classes=new Set();
    this.classList={add:k=>this.classes.add(k), remove:k=>this.classes.delete(k)};
  }
  append(el) {this.children.push(el);}
  setAttribute() {}
  remove() {this.removed=true;}
  closest() {return this;}
  getBoundingClientRect() {return {left:0,top:0,width:20,height:20};}
  hasPointerCapture(id) {return this.capture.has(id);}
  setPointerCapture(id) {this.capture.add(id);}
  releasePointerCapture(id) {this.capture.delete(id);}
}
async function mount(pointerType='mouse') {
  const {connectors}=await import('../src/connect.mjs');
  const win = new EventTarget();
  const stage = new Element(), svg = new Element(), src = new Element(), dst = new Element();
  const signal = new AbortController(), commits=[];
  stage.ownerDocument={
    defaultView:win, createElement:()=>new Element(),createElementNS:()=>new Element(),
    elementFromPoint:x=>x===45?dst:(x===10?src:null)
  };
  const status={textContent:'idle',dataset:{}};
  const ports=connectors(stage,svg,status,{canLink:()=>true,zoom:1,connect:(a,b)=>commits.push([a.field,b.field])},signal.signal);
  const from={name:'id',primary:true}, to={name:'order_id'};
  ports.add(src,{name:'orders'},from);
  ports.add(dst,{name:'items'},to);
  const [port]=src.children;
  shoot(port,'pointerdown',{pointerId:7,pointerType,button:0,buttons:1,clientX:10,clientY:10});
  shoot(port,'pointermove',{pointerId:7,pointerType,buttons:1,clientX:45,clientY:10});
  assert.equal(stage.classes.has('dbl-linking'),true);
  return {win,stage,port,dst,signal,commits,from,to,status};
}
const pointer=(id=7,x=45)=>({pointerId:id,button:0,clientX:x,clientY:10});
const mouse=(x=45,button=0)=>({button,clientX:x,clientY:10});
test('owner-window release that misses the captured port previews exactly once',async()=>{
  const q=await mount();
  shoot(q.win,'pointerup',pointer(8));
  assert.deepEqual(q.commits,[]);
  shoot(q.win,'pointerup',pointer());
  assert.deepEqual(q.commits,[[q.from,q.to]]);
  shoot(q.port,'pointerup',pointer()); shoot(q.win,'mouseup',mouse());
  assert.deepEqual(q.commits,[[q.from,q.to]]);
  assert.equal(q.stage.classes.has('dbl-linking'),false);
  assert.equal(q.status.textContent,'idle');
});
test('primary mouse fallback uses release coordinates, not stale hovered target',async()=>{
  const q=await mount();
  shoot(q.win,'mouseup',mouse(45,2));
  assert.deepEqual(q.commits,[]);
  shoot(q.win,'mouseup',mouse(120));
  assert.deepEqual(q.commits,[]);
  assert.equal(q.stage.classes.has('dbl-linking'),false);
  const k=await mount();
  shoot(k.win,'mouseup',mouse());
  assert.deepEqual(k.commits,[[k.from,k.to]]);
});
test('touch rejects mouse compatibility release, accepts its own pointer release',async()=>{
  const q=await mount('touch');
  shoot(q.win,'mouseup',mouse());
  assert.deepEqual(q.commits,[]);
  shoot(q.win,'pointerup',pointer());
  assert.deepEqual(q.commits,[[q.from,q.to]]);
});
test('Escape, pointercancel and teardown cannot commit an old drop',async()=>{
  for(const cancel of ['escape','pointercancel','abort']){
    const q=await mount();
    if(cancel==='escape')shoot(q.win,'keydown',{key:'Escape'});
    if(cancel==='pointercancel')shoot(q.win,'pointercancel',pointer());
    if(cancel==='abort')q.signal.abort();
    shoot(q.win,'pointerup',pointer());shoot(q.win,'mouseup',mouse());
    assert.deepEqual(q.commits,[]);
    assert.equal(q.stage.classes.has('dbl-linking'),false);
  }
});
