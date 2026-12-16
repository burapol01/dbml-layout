const {test} = require('node:test');
const assert = require('node:assert/strict');
const {buildSync} = require('esbuild');
const {outputFiles} = buildSync({
  stdin:{contents:"export {linkFields,keyboardTargets} from './edits.mjs'; export {parseDiagram} from './diagram-model.mjs';",resolveDir:require('node:path').join(__dirname,'..','src')},
  nodePaths:[require('node:path').resolve('node_modules')],bundle:true,platform:'node',write:false
});
const api = {exports:{}};
require('node:vm').runInNewContext(outputFiles[0].text,{module:api,require});
const {parseDiagram,linkFields,keyboardTargets} = api.exports;
const src = 'Table users { id int [pk] }\nTable orders {\n id int [pk]\n user_id int\n title text\n}';
function link(source, start, end) {
  const model=parseDiagram(source);
  const get=([i,j])=>({table:model.tables[i],field:model.tables[i].fields[j]});
  return linkFields(source,model,get(start),get(end));
}
test('FK drag in either direction and header reuse generate identical Ref',()=>{
  const next=src+'\nRef: orders.user_id > users.id\n';
  assert.equal(link(src,[1,1],[0,0]),next);
  assert.equal(link(src,[0,0],[1,1]),next);
  assert.equal(link(src,[0,0],[1]),next);
  assert.throws(()=>link(next,[1,1],[0,0]),/already has a relationship/);
});
const unique = 'Table parents {\n  id int [pk]\n  slug varchar(20) [unique]\n  code text\n  region int\n  name text\n  indexes {\n    (code, region) [unique]\n    lower(name) [unique]\n  }\n}\nTable children {\n  id int [pk]\n  slug varchar(20)\n  code text\n  region int\n}\n';
test('model exposes single and composite unique keys; expression index ignored',()=>{
  const model=parseDiagram(unique);
  assert.equal(model.ok,true);
  assert.deepEqual(JSON.parse(JSON.stringify(model.tables[0].keys)),[
    {kind:'primary',fields:['id']},
    {kind:'unique',fields:['code','region']},
    {kind:'unique',fields:['slug']}
  ]);
  assert.deepEqual(JSON.parse(JSON.stringify(model.tables[0].fields[0])),{name:'id',type:'int',args:null,primary:true});
});
test('single-column unique target links in either direction and validates type and repeats',()=>{
  const ref='Ref: children.slug > parents.slug\n';
  assert.equal(link(unique,[1,1],[0,1]),unique+ref);
  assert.equal(link(unique,[0,1],[1,1]),unique+ref);
  assert.throws(()=>link(unique.replace('slug varchar(20)\n  code','slug int\n  code'),[1,1],[0,1]),/Data types do not match/);
  assert.throws(()=>link(unique+ref,[1,1],[0,1]),/already has a relationship/);
  const header=link(unique.replace('  slug varchar(20)\n  code text\n  region int\n',''),[0,1],[1]);
  assert.match(header,/children\.parents_slug > parents\.slug/);
  assert.match(header,/parents_slug varchar\(20\)/);
});
test('composite unique index links whole key with reuse, creation and validation',()=>{
  const ref='Ref: ops.shipments.(code, region) > ops.orders.(code, region)\n';
  const source='Table ops.orders {\n  id int [pk]\n  code text\n  region int\n  indexes {\n    (code, region) [unique]\n  }\n}\nTable ops.shipments {\n  id int [pk]\n  code text\n  region int\n}\n';
  assert.equal(link(source,[0,1],[1]),source+ref);
  const absent=source.replace('  code text\n  region int\n}\n','}\n');
  const made=link(absent,[0,1],[1]);
  assert.match(made,/orders_code text/);
  assert.match(made,/orders_region int/);
  assert.match(made,/Ref: ops\.shipments\.\(orders_code, orders_region\) > ops\.orders\.\(code, region\)/);
  assert.throws(()=>link(source.replace('  region int\n}\nTable ops.shipments','  region int\n}\nTable ops.shipments').replace('  region int\n}\n','  region varchar(8)\n}\n'),[0,1],[1]),/Data types do not match/);
  assert.throws(()=>link(source+ref,[0,1],[1]),/already exists/);
});
test('ambiguous key member refuses drag; keyboard picker offers and selects both keys',()=>{
  const source='Table parents {\n  code int\n  region int\n  indexes {\n    (code, region) [pk]\n    (code) [unique]\n  }\n}\nTable children {\n  id int [pk]\n}\n';
  const model=parseDiagram(source), start={table:model.tables[0],field:model.tables[0].fields[0]};
  const error='This column belongs to multiple keys. Press Enter on its circle to choose a key.';
  assert.throws(()=>link(source,[0,0],[1]),new RegExp(error.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')));
  const options=keyboardTargets(model,start);
  assert.deepEqual(JSON.parse(JSON.stringify(options.map(option=>option.hint))),[
    'Link the whole key (code, region)','Link unique key (code)'
  ]);
  const chosen=linkFields(source,model,start,{table:options[1].table},options[1].key);
  assert.match(chosen,/Ref: children\.parents_code > parents\.code/);
  assert.doesNotMatch(chosen,/parents_region/);
});
test('PK to header creates typed FK and preserves schema and comments',()=>{
  const source='Table shop.customer { id uuid [pk] }\nTable orders { id int [pk] } // saved';
  const next=link(source,[0,0],[1]);
  assert.match(next,/customer_id uuid/);
  assert.match(next,/\/\/ saved\nRef: orders.customer_id > shop.customer.id/);
});
test('invalid drops rejected without modifying source',()=>{
  assert.throws(()=>link(src,[0,0],[1,2]),/Data types do not match/);
  assert.throws(()=>link(src,[0,0],[1,0]),/primary key/);
  assert.throws(()=>link(src,[1,1],[1,2]),/primary key/);
  assert.throws(()=>link(src.replace('user_id int','user_id int [pk]'),[1,0],[1,2]),/link the whole key/);
});

const shop = 'Table ops.orders {\n  shop_id int\n  order_no int\n  placed_on date\n  indexes {\n    (shop_id, order_no) [pk]\n  }\n}\n'
  + 'Table ops.shipments {\n  shipment_id int [pk]\n  shop_id int\n  order_no int\n}\n';
test('composite key dropped on a header reuses same-name columns, from either key column',()=>{
  const ref='Ref: ops.shipments.(shop_id, order_no) > ops.orders.(shop_id, order_no)\n';
  assert.equal(link(shop,[0,0],[1]),shop+ref);
  assert.equal(link(shop,[0,1],[1]),shop+ref);
  assert.throws(()=>link(shop+ref,[0,0],[1]),/already exists/);
  const model=parseDiagram(shop+ref);
  assert.equal(JSON.stringify(model.links[0].endpoints.map(e=>e.fields)),'[["shop_id","order_no"],["shop_id","order_no"]]');
});
test('composite key creates missing typed columns and prefers <table>_<column>',()=>{
  const source=shop.replace('  shop_id int\n  order_no int\n}','  orders_order_no int\n}');
  const next=link(source,[0,0],[1]);
  assert.match(next,/orders_shop_id int/);
  assert.match(next,/Ref: ops\.shipments\.\(orders_shop_id, orders_order_no\) > ops\.orders\.\(shop_id, order_no\)\n$/);
  assert.equal(parseDiagram(next).tables[1].fields.length,3);
});
test('composite key: a child own single id is never reused; rejected drops keep the source',()=>{
  const ids='Table tenant_docs {\n  tenant_id int\n  id int\n  indexes {\n    (tenant_id, id) [pk]\n  }\n}\nTable notes {\n  id int [pk]\n  tenant_id int\n}\n';
  const next=link(ids,[0,1],[1]);
  assert.match(next,/Ref: notes\.\(tenant_id, tenant_docs_id\) > tenant_docs\.\(tenant_id, id\)/);
  assert.throws(()=>link(shop.replace('  order_no int\n}','  order_no text\n}'),[0,0],[1]),/Data types do not match · order_no text and order_no int/);
  assert.throws(()=>link(shop,[0,0],[0]),/link the whole key/);
  assert.throws(()=>link(shop,[0,0],[1,1]),/link the whole key/);
});
test('identifying relationship: child composite key columns may be reused',()=>{
  const lines=shop+'Table ops.lines {\n  shop_id int\n  order_no int\n  line int\n  indexes {\n    (shop_id, order_no, line) [pk]\n  }\n}\n';
  assert.match(link(lines,[0,0],[2]),/Ref: ops\.lines\.\(shop_id, order_no\) > ops\.orders\.\(shop_id, order_no\)\n$/);
});
