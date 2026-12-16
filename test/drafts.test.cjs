const test=require('node:test');
const assert=require('node:assert/strict');
const app=()=>{
 const s=new Map();
 return {values:s,loadLocalStorage:k=>structuredClone(s.get(k)??null),saveLocalStorage:(k,v)=>v===null?s.delete(k):s.set(k,structuredClone(v))};
};
const ready=import('../src/drafts.mjs');
const a='Table A { id int [pk] }\n', b=a+'Table B { id int [pk] }\n', c=b+'// newer\n';
test('file and vault isolation, explicit removal and successful save',async()=>{
 const {openDraft}=await ready,x=app(),y=app();
 assert.equal(openDraft(x,'one.dbml',a,100).persist(b),'saved');
 assert.equal(openDraft(y,'one.dbml',a,100).found,null);
 assert.equal(openDraft(x,'two.dbml',a,100).found,null);
 const recovered=openDraft(x,'one.dbml',a,100);
 assert.equal(recovered.found.text,b);
 assert.equal(recovered.found.matches,true);
 assert.equal(recovered.afterCommit(b),'saved');
 assert.equal(openDraft(x,'one.dbml',b,100).found,null);
 assert.equal(x.values.size,0);
});
test('external edits/replaced handle cannot look like a matching base',async()=>{
 const {openDraft}=await ready,x=app();
 openDraft(x,'one.dbml',a,100).persist(b);
 assert.equal(openDraft(x,'one.dbml',c,100).found.matches,false);
 assert.equal(openDraft(x,'one.dbml',a,101).found.matches,false);
 assert.equal(openDraft(x,'one.dbml',a,100).found.matches,true);
 assert.equal(openDraft(x,'one.dbml',a,100).discard(),'saved');
 assert.deepEqual([...x.values.values()],[]);
});
test('another pane or window cannot silently be replaced or discarded',async()=>{
 const {openDraft}=await ready,x=app();
 const first=openDraft(x,'one.dbml',a,100), second=openDraft(x,'one.dbml',a,100);
 assert.equal(first.persist(b),'saved');
 assert.equal(second.persist(c),'newer');
 assert.equal(second.discard(),'newer');
 assert.equal(openDraft(x,'one.dbml',a,100).found.text,b);
});
test('raw CRLF base and normalized draft preserve commit identity',async()=>{
 const {openDraft}=await ready,x=app();
 const crlf=a.replaceAll('\n','\r\n');
 const z=openDraft(x,'one.dbml',crlf,100);
 assert.equal(z.persist(b),'saved');
 assert.equal(openDraft(x,'one.dbml',crlf,100).found.matches,true);
 assert.equal(openDraft(x,'one.dbml',a,100).found.matches,false);
 assert.equal(z.afterCommit(b.replaceAll('\n','\r\n')),'saved');
 assert.equal(x.values.size,0);
});
test('storage failure, oversize and damaged entries are explicit and not erased',async()=>{
 const {openDraft}=await ready,x=app();
 assert.equal(openDraft({},'one.dbml',a).persist(b),'unavailable');
 assert.equal(openDraft(x,'one.dbml',a).persist('x'.repeat(250001)),'oversize');
 const key='dbml-layout:draft:v1:one.dbml';
 x.values.set(key,{v:7,unknown:true});
 assert.equal(openDraft(x,'one.dbml',a).persist(b),'unavailable');
 assert.deepEqual(x.values.get(key),{v:7,unknown:true});
});
test('after an interrupted cleanup, a draft already in the file is not offered again',async()=>{
 const {openDraft}=await ready,x=app();
 openDraft(x,'one.dbml',a,100).persist(b);
 assert.equal(openDraft(x,'one.dbml',b,100).found,null);
 assert.equal(x.values.size,0);
});
