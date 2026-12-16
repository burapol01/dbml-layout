const {test} = require('node:test');
const assert = require('node:assert/strict');
const {buildSync} = require('esbuild');
const path = require('node:path');
const {outputFiles} = buildSync({
  stdin:{contents:"export {unlinkRef} from './edits.mjs'; export {parseDiagram} from './diagram-model.mjs';",resolveDir:path.join(__dirname,'..','src')},
  nodePaths:[path.resolve('node_modules')],bundle:true,platform:'node',write:false
});
const api = {exports:{}};
require('node:vm').runInNewContext(outputFiles[0].text,{module:api,require});
const {unlinkRef,parseDiagram} = api.exports;
const R = (fromTable,fromCols,toTable,toCols)=>({fromTable,fromCols,toTable,toCols});
const base = 'Table users { id int [pk] }\nTable orders {\n  id int [pk]\n  user_id int\n  x int\n}\n';

test('removes a top-level Ref line, keeps everything else byte for byte',()=>{
  const src = base + 'Ref: orders.user_id > users.id\nRef: orders.x > users.id // keep\n';
  assert.equal(unlinkRef(src, R('orders',['user_id'],'users',['id'])), base + 'Ref: orders.x > users.id // keep\n');
  assert.equal(unlinkRef(src, R('users',['id'],'orders',['x'])), base + 'Ref: orders.user_id > users.id\n');
});
test('removes a composite tuple Ref and a named Ref block; columns stay',()=>{
  const shop = 'Table ops.orders {\n  shop_id int\n  order_no int\n  indexes {\n    (shop_id, order_no) [pk]\n  }\n}\nTable ops.shipments {\n  id int [pk]\n  shop_id int\n  order_no int\n}\n';
  const tuple = 'Ref: ops.shipments.(shop_id, order_no) > ops.orders.(shop_id, order_no)\n';
  assert.equal(unlinkRef(shop + tuple, R('ops.shipments',['shop_id','order_no'],'ops.orders',['shop_id','order_no'])), shop);
  const block = base + 'Ref fk_user {\n  orders.user_id > users.id [delete: cascade]\n}\n';
  assert.equal(unlinkRef(block, R('orders',['user_id'],'users',['id'])), base);
});
test('removes an inline [ref: …] setting and tidies the brackets',()=>{
  const one = 'Table users { id int [pk] }\nTable orders {\n  id int [pk]\n  user_id int [ref: > users.id]\n}\n';
  assert.equal(unlinkRef(one, R('orders',['user_id'],'users',['id'])), 'Table users { id int [pk] }\nTable orders {\n  id int [pk]\n  user_id int\n}\n');
  const more = one.replace('[ref: > users.id]', '[not null, ref: > users.id, note: \'who\']');
  assert.equal(unlinkRef(more, R('orders',['user_id'],'users',['id'])), one.replace('[ref: > users.id]', "[not null, note: 'who']"));
});
test('refuses when the relationship is not found once; source untouched',()=>{
  const src = base + 'Ref: orders.user_id > users.id\n';
  assert.throws(()=>unlinkRef(src, R('orders',['x'],'users',['id'])), /in the DBML text/);
  const dup = src + 'Ref: orders.user_id > users.id\n';
  assert.throws(()=>unlinkRef(dup, R('orders',['user_id'],'users',['id'])));
});
