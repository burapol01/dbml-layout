const {test} = require('node:test');
const assert = require('node:assert/strict');
const {buildSync}=require('esbuild');
const out=buildSync({stdin:{contents:"export {layoutModel,previewRoutes} from './unified.mjs'; export {parseDiagram} from './diagram-model.mjs';",resolveDir:require('node:path').join(__dirname,'..','src')},external:['obsidian'],platform:'node',bundle:true,write:false});
const api={exports:{}};
require('node:vm').runInNewContext(out.outputFiles[0].text,{module:api,require:n=>n==='obsidian'?{}:require(n)});
const {layoutModel,previewRoutes,parseDiagram}=api.exports;
test('layout includes compact tables, inline refs, old positions and saved overrides',()=>{
 const source='// @pos shop.a 12 56\nTable shop.a { id int [pk] }\nTable b { aid int [ref: > shop.a.id] }';
 const model=parseDiagram(source);
 assert.ok(model.ok);
 const diagram=layoutModel(source,model);
 assert.equal(diagram.refs.length,1);
 assert.equal(diagram.refs[0].toTable,'shop.a');
 assert.equal(diagram.tableByName.get('b').columns[0].fk,true);
 assert.equal(diagram.positions.get('shop.a').x,12);
 assert.equal(layoutModel(source,model,new Map([[model.tables[0].id,{x:41,y:32}]])).positions.get('shop.a').x,41);
});
test('group, UQ, NN, survey note and referential action reach the diagram',()=>{
 const source="Table a {\n id int [pk]\n Note: 'host/db/dbo.a'\n}\nTable b {\n aid int [unique, not null]\n}\nTableGroup Team {\n a\n b\n}\nRef fk: b.aid > a.id [delete: cascade]";
 const model=parseDiagram(source);
 assert.ok(model.ok);
 const d=layoutModel(source,model);
 assert.equal(d.groups[0].name,'Team');
 assert.equal(d.refs[0].deleteAction,'cascade');
 assert.equal(d.tables[0].note,'host/db/dbo.a');
 assert.ok(d.tables[1].columns[0].uq && d.tables[1].columns[0].notNull);
});
test('saved preview route fits only when both endpoint positions still match',()=>{
 const source='Table users { id int [pk] }\nTable orders { id int [pk]\n user_id int }\nRef: orders.user_id > users.id';
 const model=parseDiagram(source), diagram=layoutModel(source,model,new Map([
   ['["public","orders"]',{x:140,y:220}],['["public","users"]',{x:660,y:410}]
 ]));
 const ref=diagram.refs[0], key=JSON.stringify([ref.fromTable,ref.fromCols||[ref.fromCol],ref.toTable,ref.toCols||[ref.toCol],ref.name||'']);
 const route={points:[[140,220],[330,220],[330,410],[660,410]],sides:{from:'R',to:'L'},ends:[
   {table:ref.fromTable,x:140,y:220},{table:ref.toTable,x:660,y:410}
 ]};
 const fit=previewRoutes(diagram,new Map([[key,route]]));
 assert.equal(fit.ways.has('edge:0'),true);
 assert.equal(fit.ways.get('edge:0')[1].x,330);
 assert.equal(fit.ways.get('edge:0')[1].y,220);
 const stale=previewRoutes(diagram,new Map([[key,{...route,ends:[{...route.ends[0],x:141},route.ends[1]]}]]));
 assert.equal(stale.ways.has('edge:0'),false);
});
