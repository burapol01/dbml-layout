const { test } = require('node:test');
const assert = require('node:assert/strict');

class Element extends EventTarget {
  constructor(doc){ super(); this.ownerDocument=doc; this.children=[]; this.style={};
    this.dataset={}; this.clientWidth=800; this.clientHeight=600; this.offsetHeight=80;
    this.scrollTop=this.scrollLeft=0; this.capture=new Set();
  }
  append(...el){ this.children.push(...el); }
  replaceChildren(...el){ this.children=el; }
  setAttribute() {}
  hasPointerCapture(id){ return this.capture.has(id); }
  setPointerCapture(id){ this.capture.add(id); }
  releasePointerCapture(id){ this.capture.delete(id); }
}
const shoot = (node,type,args = {}) => node.dispatchEvent(Object.assign(new Event(type,{cancelable:true}),args));
const model = {tables:[{id:"places",schema:"public",name:"places",fields:[]}], links:[]};
async function mount(saved=new Map(), save) {
  const {render}=await import('../src/view.mjs');
  const win=new EventTarget();
  win.AbortController=AbortController;
  const doc={defaultView:win,createElement(){return new Element(doc);},createElementNS(){return new Element(doc);}};
  const host=new Element(doc);
  const receipts=[];
  const dispose=render(host,'demo.dbml',model,saved,save??(async (id,pos)=>{
    receipts.push([id,pos]);return {status:'host-confirmed'};
  }));
  const [toolbar,port]=host.children[0].children;
  const [card]=port.children[0].children.slice(1);
  return {win,grip:card.children[0],card,receipts,status:toolbar.children[2],dispose};
}
const start=({grip})=>shoot(grip,'pointerdown',{button:0,pointerId:1,pointerType:'mouse',clientX:50,clientY:70});
const move=({grip})=>shoot(grip,'pointermove',{buttons:1,pointerId:1,clientX:140,clientY:110});
const flush=()=>new Promise(resolve=>setImmediate(resolve));
test('mouseup outside the grip commits once, even if pointerup arrives again',async()=>{
  const qa=await mount();start(qa);move(qa);
  shoot(qa.win,'mouseup',{button:0});
  shoot(qa.grip,'pointerup',{pointerId:1});await flush();
  assert.deepEqual(qa.receipts,[['places',{x:114,y:64}]]);
  assert.match(qa.status.textContent,/Positions saved/);
});
test('buttons=0 movement recovers a missed release; unrelated pointer cannot commit',async()=>{
  const qa=await mount();start(qa);move(qa);
  shoot(qa.win,'pointerup',{pointerId:2});
  assert.deepEqual(qa.receipts,[]);
  shoot(qa.grip,'pointermove',{buttons:0,pointerId:1,clientX:150,clientY:125});
  await flush();assert.equal(qa.receipts.length,1);
});
test('Escape cancels preview; stale releases after disposal never save',async()=>{
  const qa=await mount();start(qa);move(qa);shoot(qa.win,'keydown',{key:'Escape'});
  assert.equal(qa.card.style.left,'24px');start(qa);move(qa);qa.dispose();
  shoot(qa.win,'mouseup',{button:0});await flush();
  assert.deepEqual(qa.receipts,[]);
});
test('keyboard moves only the selected table; a rejected save shows error and restores it',async()=>{
  const qa=await mount(new Map([['places',{x:170,y:91}]]),async()=>{throw new Error('refused');});
  shoot(qa.grip,'keydown',{key:'ArrowDown',shiftKey:true});
  await flush();
  assert.equal(qa.card.style.top,'91px');
  assert.match(qa.status.textContent,/Could not confirm/);
});
