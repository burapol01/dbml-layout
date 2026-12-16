const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const bundle = require('node:fs').readFileSync(require.resolve('../release/main.js'),'utf8');
const flush = () => new Promise(resolve => setImmediate(resolve));

class Element extends EventTarget {
  constructor(doc, tag) {
    super();
    Object.assign(this,{ownerDocument:doc,tag,children:[],style:{},dataset:{},value:'',className:'',
      clientWidth:320,clientHeight:500,offsetHeight:60,scrollLeft:0,scrollTop:0});
  }
  setAttribute(key,value) { this[key]=value; }
  append(...children) { this.children.push(...children); }
  replaceChildren(...children) { this.children=children; }
  emit(type,args={}) { this.dispatchEvent(Object.assign(new Event(type),args)); }
  focus() { this.ownerDocument.activeElement=this; }
  setPointerCapture() {}
  hasPointerCapture() { return false; }
  all() { return [this,...this.children.flatMap(c=>c.all())]; }
}
class TFolder { constructor(path){ this.path=path; this.children=[]; } }
class TFile {
  constructor(path,text){ Object.assign(this,{path,text,name:path.split('/').pop(),extension:'dbml'}); }
}

function host() {
  const win = Object.assign(new EventTarget(),{AbortController,setTimeout,clearTimeout});
  const doc = {defaultView:win,createElement:tag=>new Element(doc,tag),createElementNS:(_,tag)=>new Element(doc,tag)};
  win.document=doc;
  require('./inline-dom.cjs').install(Element,win);
  const root=new TFolder('/'), folder=new TFolder('Design');
  const files=new Map([['/',root],['Design',folder]]);
  const h={root,folder,files,commands:{},creates:0,writes:0,processes:0,moves:0,leaves:[]};
  function add(path,text) {
    const f=new TFile(path,text);
    files.set(path,f);
    f.parent=files.get(path.split('/').slice(0,-1).join('/')) ?? root;
    f.parent.children.push(f);
    return f;
  }
  const vault={
    getRoot:()=>root,getAllLoadedFiles:()=>[...files.values()],getAbstractFileByPath:p=>files.get(p),
    async create(path,text){ h.creates++; if(files.has(path)) throw Error(); return add(path,text); },
    async read(file){ return file.text; },
    async process(file,change){
      h.processes++;
      await flush();
      h.race?.(file);
      const next=change(file.text);
      assert.equal(typeof next,'string');
      file.text=next;
      h.writes++;
    }
  };
  class Plugin {
    registerView(_,factory){ h.factory=factory; }
    registerEvent() {}
    addSettingTab(tab){ h.tab=tab; }
    addCommand(c){ h.commands[c.id]=c.callback; }
    async loadData(){ return h.data; }
    async saveData(d){ h.data=d; h.moves++; }
  }
  class PluginSettingTab {
    constructor(){ this.containerEl=doc.createElement('div'); }
  }
  class ItemView {
    constructor(leaf){ this.app=leaf.app; this.contentEl=h.view=doc.createElement('div'); }
    async setState() {}
  }
  class Modal {
    constructor(app){ this.app=app; this.contentEl=doc.createElement('div'); }
    open(){ h.modal=this.contentEl; this.onOpen(); }
    close(){ h.modal=null; }
  }
  const module={exports:{}};
  const context=vm.createContext({module,require(id){
    assert.equal(id,'obsidian');
    return {Plugin,PluginSettingTab,ItemView,Modal,TFolder,TFile,FuzzySuggestModal:Modal,Notice:class {constructor(message){ h.notice=message; }}};
  }});
  vm.runInContext(bundle,context);
  h.seed=data=>{ h.data=vm.runInContext('JSON.parse',context)(JSON.stringify(data)); };
  const plugin=h.plugin=new module.exports.default();
  plugin.app={vault,workspace:{
    onLayoutReady:f=>f(),on(){},getLeavesOfType:()=>h.leaves,async revealLeaf(){},
    getLeaf(){
      const leaf={app:plugin.app,getViewState(){return this.state;},
        async setViewState(state){ this.state=state; await this.view.setState(state.state,{}); }};
      leaf.view=h.factory(leaf);
      h.leaves.push(leaf);
      return leaf;
    }
  }};
  h.workspace=plugin.app.workspace;
  plugin.onload();
  h.open=async text=>{const file=add('demo.dbml',text); await plugin.open(file); await flush(); return file;};
  h.settings=async()=>{ h.modal=h.tab.containerEl; await h.tab.display(); };
  h.find=key=>(h.modal??h.view).all().find(e=>e['aria-label']===key) ?? (h.modal??h.view).all().find(e=>[e['aria-label'],e.textContent,e.tag,e.className,e.role].includes(key));
  h.click=async key=>{
    const el=h.find(key);
    assert.ok(el && !el.disabled, 'expected enabled '+key);
    el.emit('click'); await flush(); await flush();
  };
  h.set=(key,value)=>{ const el=h.find(key); el.value=value; el.emit(el.tag==='select'?'change':'input'); };
  h.draft=async (action,name,type)=>{
    if (h.find('Edit Schema') && !h.find('Edit Schema').disabled) await h.click('Edit Schema');
    await h.click({table:'＋ Add Table',column:'dbml-add-column',type:'dbml-col-type dbml-change-type'}[action]);
    h.set(action==='table'?'Table name':action==='column'?'Column name':'Column',name);
    if(type) h.set('Data type (e.g. int or text)',type);
    await h.click('Preview');
  };
  return h;
}

test('bundled create command validates destination and opens empty file in existing leaf',async()=>{
  const h=host();
  await h.open('Table old { id int }');
  await h.commands['create-dbml']();
  for(const name of ['','../demo','a/b','A.md','CON','a\\b',' demo','DEMO.dbml']){
    h.set('File name',name);
    await h.click('Create');
    assert.ok(h.find('alert').textContent);
    assert.equal(h.creates,0);
  }
  await h.click('Design');
  h.set('File name','ลอง.dbml');
  await h.click('Create');
  const f=h.files.get('Design/ลอง.dbml');
  assert.equal(f.text,'');
  assert.equal(h.leaves.length,1);
  assert.equal(h.leaves[0].state.state.path,f.path);
  await h.draft('table','users');
  assert.match(h.find('pre').textContent,/id int/);
  await h.click('Cancel');
  assert.equal(h.processes,0);
  await h.draft('table','users');
  await h.click('Save Changes');
  assert.equal(f.text,'Table users {\n  id int [pk]\n}\n');
  await h.draft('column','email','varchar(50)');
  await h.click('Save Changes');
  await h.draft('type','email','text');
  await h.click('Save Changes');
  assert.equal(f.text,'Table users {\n  id int [pk]\n  email text\n}\n');
  assert.equal(h.writes,3);
  assert.equal(h.moves,0);
});

test('folder removed while modal is open and explicit cancel never create',async()=>{
  const h=host();
  await h.commands['create-dbml']();
  await h.click('Design'); h.set('File name','demo');
  h.files.delete('Design');
  await h.click('Create');
  assert.match(h.find('alert').textContent,/folder/i);
  await h.click('Cancel');
  assert.equal(h.creates,0);
});

test('only selected type span changes among comments, settings, indexes and CRLF',async()=>{
  const h=host();
  const text=["// label varchar(32)", "Table a {", "\tid int [pk]", "\tlabel  varchar(32) [note: 'label varchar(32) }'] // keep", "\tindexes { label }", "}", "Table b { id int }"].join('\r\n');
  const f=await h.open(text);
  await h.draft('type','label','text');
  await h.click('Save Changes');
  assert.equal(f.text,text.replace('  varchar(32)','  text'));
  await h.draft('column','amount','bigint');
  await h.click('Save Changes');
  assert.equal(f.text,text.replace('  varchar(32)','  text').replace('\r\n}', '\r\n\tamount bigint\r\n}'));
});

test('bad or duplicate identifiers, unrecognized types and both ref ends refuse preview',async()=>{
  const h=host();
  await h.open('Table a {\n id int [pk]\n parent int [ref: > a.id]\n cost decimal(10,2)\n}');
  for(const args of [['table','A'],['table','bad name'],['column','ID','text'],['column','a}','int'],
    ['column','x','int [pk]'],['type','cost','text'],['type','parent','text'],['type','id','bigint']]){
    await h.draft(...args);
    assert.ok(h.find('alert').textContent);
    assert.equal(h.find('Save Changes'),undefined);
    await h.click('Cancel');
  }
  assert.equal(h.processes,0);
});

test('process rejects a changed source or replaced handle inside callback',async()=>{
  for(const replace of [false,true]){
    const h=host();
    const f=await h.open('Table a { id int }');
    await h.draft('column','name','text');
    h.race=file=>{ if(replace) h.files.set(file.path,new TFile(file.path,'')); else file.text+=' // external'; };
    await h.click('Save Changes');
    assert.match(h.find('alert').textContent,/The file has changed/);
    assert.equal(h.processes,1);
    assert.equal(h.writes,0);
    if(!replace) assert.match(f.text,/external$/);
  }
});

test('draft input, select keys, arrow move and pointer release keep source isolated',async()=>{
  const h=host();
  const f=await h.open('Table a { id int }');
  await h.click('Edit Schema');
  await h.click('＋ Add Table');
  h.set('Table name','b');
  for(const key of ['Table name','Preview']) h.find(key).emit('keydown',{key:'ArrowDown'});
  assert.equal(h.moves,0);
  await h.click('Cancel');
  const grip=h.find('dbml-card-head');
  grip.emit('keydown',{key:'ArrowRight'}); await flush();
  assert.equal(h.moves,0);
  await h.click('Save Positions');
  assert.equal(h.moves,1);
  assert.equal(h.processes,0);
  assert.equal(f.text,'Table a { id int }');
});

test('exact conflict and a concurrent create leave existing file intact',async()=>{
  const h=host();
  const f=await h.open('Table a { id int }');
  await h.commands['create-dbml']();
  h.set('File name','demo.dbml');
  await h.click('Create');
  assert.equal(h.creates,0);
  // Simulate a new file appearing after the modal's destination lookup.
  h.set('File name','other');
  const get=h.files.get.bind(h.files);
  h.files.get=path=>{
    const result=get(path);
    if(path==='other.dbml' && !result) h.files.set(path,new TFile(path,'concurrent'));
    return result;
  };
  await h.click('Create');
  assert.equal(h.creates,1);
  assert.equal(h.files.get('other.dbml').text,'concurrent');
  assert.equal(f.text,'Table a { id int }');
  assert.match(h.find('alert').textContent,/Could not create/);
});

test('standalone reference protects both tables and permits an unrelated field',async()=>{
  const h=host();
  const text='Table a { id int }\nTable b {\n  owner int\n  label text\n}\nRef: b.owner > a.id';
  const f=await h.open(text);
  await h.draft('type','id','text');
  assert.match(h.find('alert').textContent,/relationship/);
  await h.click('Cancel');
  await h.click('dbml-col-type dbml-change-type');
  h.set('Table','["public","b"]');
  h.set('Column','owner');
  h.set('Data type (e.g. int or text)','text');
  await h.click('Preview');
  assert.match(h.find('alert').textContent,/relationship/);
  h.set('Column','label');
  h.set('Data type (e.g. int or text)','varchar(20)');
  await h.click('Preview');
  await h.click('Save Changes');
  assert.equal(f.text,text.replace('label text','label varchar(20)'));
  assert.equal(h.writes,1);
});

test('invalid input has no editor, mixed endings refuse preview and size limit applies after edit',async()=>{
  const h=host();
  await h.open('Table broken {');
  assert.match((h.find('p')??h.find('dbml-title')).textContent,/Could not (?:read the DBML|open the diagram)|Read-only/);
  assert.equal(h.find('＋ Add Table'),undefined);
  for(const text of ['Table a {\r\n id int\n}', '//'+ 'x'.repeat(249995)]){
    const trial=host();
    await trial.open(text);
    if (text.includes('\r')) {
      assert.equal(trial.find('Edit Schema').disabled,true);
      assert.equal(trial.find('DBML').readOnly,true);
    } else {
      await trial.draft('table','extra');
      assert.ok(trial.find('alert').textContent);
    }
    assert.equal(trial.find('Save Changes'),undefined);
    assert.equal(trial.processes,0);
  }
});

const searchLabel='Search folders by name or path';
test('large vault search ranks paths, caps buttons and Enter selects only a current match',async()=>{
  const h=host();
  for(let i=0;i<1266;i++){
    const path='Team '+i;
    h.files.set(path,new TFolder(path));
  }
  for(const path of ['Team 2/ข้อมูล','Team 21/ข้อมูล','Team 2/ข้อมูลเก่า','Team 2/ข้อมูล/Sub']){
    h.files.set(path,new TFolder(path));
  }
  await h.commands['create-dbml']();
  const rows=()=>h.find('dbl-folders').children.filter(e=>e.tag==='button').map(e=>e.textContent);
  const preview=()=>h.find('output').textContent;
  assert.equal(h.find('select'),undefined);
  assert.equal(rows().length,10);
  assert.equal(preview(),'/File name.dbml');
  h.set('File name','schema');
  h.set(searchLabel,'TEAM');
  assert.equal(rows().length,10);
  h.set(searchLabel,'ข้อมูล   tEaM  2');
  assert.deepEqual(rows().slice(0,2).sort(),['Team 2/ข้อมูล','Team 21/ข้อมูล']);
  h.find(searchLabel).emit('keydown',{key:'Enter',isComposing:true});
  assert.equal(preview(),'/schema.dbml');
  h.find(searchLabel).emit('keydown',{key:'Enter'});
  assert.equal(preview(),'/Team 2/ข้อมูล/schema.dbml');
  assert.equal(h.find('Team 2/ข้อมูล')['aria-pressed'],'true');
  await h.click('Team 21/ข้อมูล');
  assert.equal(preview(),'/Team 21/ข้อมูล/schema.dbml');
  h.set(searchLabel,'absent');
  assert.equal(rows().length,0);
  h.find(searchLabel).emit('keydown',{key:'Enter'});
  h.set('File name','ใหม่.DBML');
  assert.equal(preview(),'/Team 21/ข้อมูล/ใหม่.dbml');
  assert.equal(h.creates+h.writes+h.processes+h.moves,0);
  await h.click('Create');
  assert.equal(h.creates,1);
  assert.equal(h.files.get('Team 21/ข้อมูล/ใหม่.dbml').text,'');
});

test('current LayoutView takes priority over unrelated active file and stale state falls back to root',async()=>{
  const h=host();
  const stale=await h.open('');
  h.workspace.getActiveFile=()=>stale;
  await h.commands['create-dbml']();
  await h.click('Design');
  h.set('File name','current');
  await h.click('Create');
  h.workspace.activeLeaf=h.leaves[0];
  await h.commands['create-dbml']();
  h.set('File name','current');
  assert.equal(h.find('output').textContent,'/Design/current.dbml');
  await h.click('Create');
  assert.equal(h.creates,1);
  assert.match(h.find('alert').textContent,/already exists/);
  await h.click('Cancel');
  h.workspace.getActiveFile=()=>h.files.get('Design/current.dbml');
  h.workspace.activeLeaf.view.path='missing.dbml';
  await h.commands['create-dbml']();
  h.set('File name','first');
  assert.equal(h.find('output').textContent,'/first.dbml');
  await h.click('Create');
  assert.equal(h.files.get('first.dbml').parent,h.root);
});

test('renamed folder replaced at old path cannot redirect creation',async()=>{
  const h=host();
  await h.commands['create-dbml']();
  await h.click('Design');
  h.set('File name','draft');
  h.folder.path='Moved';
  h.files.set('Moved',h.folder);
  h.files.set('Design',new TFolder('Design'));
  await h.click('Create');
  assert.equal(h.creates,0);
  assert.match(h.find('alert').textContent,/folder/i);
});

const resetLabel='Use Auto';
const rootLabel='/ (Vault root)';
const createDialog=h=>h.commands['create-dbml']();
async function activeDesign(h) {
  await createDialog(h);
  await h.click('Design');
  h.set('File name','active');
  await h.click('Create');
  h.workspace.activeLeaf=h.leaves[0];
}

test('settings draft is local, fixed folder reloads and Create override lasts one file',async()=>{
  const first=host();
  await first.settings();
  assert.match(first.find('strong').textContent,/Auto/);
  first.set(searchLabel,'des');
  await first.click('Design');
  assert.equal(first.moves+first.creates,0);
  assert.match(first.find('strong').textContent,/Auto/);
  await first.click('Save');
  assert.equal(first.moves,1);
  first.plugin.onunload();
  const h=host();
  h.seed(first.data);
  await h.settings();
  assert.match(h.find('strong').textContent,/Design/);
  await createDialog(h);
  assert.equal(h.find('Design')['aria-pressed'],'true');
  await h.click(rootLabel);
  h.set('File name','once');
  assert.equal(h.find('output').textContent,'/once.dbml');
  assert.equal(h.creates,0);
  await h.click('Create');
  assert.ok(h.files.has('once.dbml'));
  await createDialog(h);
  assert.equal(h.find('output').textContent,'/Design/File name.dbml');
  assert.equal(h.moves,0);
});

test('fixed root beats active Layout, reset takes effect only after Save',async()=>{
  const h=host();
  await activeDesign(h);
  await h.settings();
  await h.click(rootLabel);
  await h.click('Save');
  assert.equal(h.data.dbmlLayoutSettingsV1.folder,'/');
  await createDialog(h);
  assert.equal(h.find('output').textContent,'/File name.dbml');
  await h.settings();
  await h.click(resetLabel);
  assert.equal(h.moves,1);
  await h.click('Save');
  assert.equal(h.data.dbmlLayoutSettingsV1.folder,null);
  await createDialog(h);
  assert.equal(h.find('output').textContent,'/Design/File name.dbml');
});

test('missing folder stays visible and falls back without repair',async()=>{
  const h=host();
  await activeDesign(h);
  h.seed({dbmlLayoutSettingsV1:{folder:'Old/Team'}});
  await h.settings();
  assert.match(h.find('strong').textContent,/Old\/Team/);
  assert.match(h.find('alert').textContent,/Auto/);
  assert.ok(h.find('Save').disabled);
  await createDialog(h);
  assert.match(h.find('small').textContent,/Old\/Team/);
  assert.equal(h.find('output').textContent,'/Design/File name.dbml');
  assert.equal(h.moves,0);
  assert.equal(h.data.dbmlLayoutSettingsV1.folder,'Old/Team');
});

test('whole settings and layout operations serialize in either order through read-back',async()=>{
  for(const settingsFirst of [true,false]){
    const h=host();
    h.seed({other:[{nested:true}],dbmlLayoutSettingsV1:{folder:null,extra:7}});
    const file=await h.open('');
    const token=h.plugin.layouts.attach(file);
    await h.settings();
    await h.click('Design');
    let release;
    const gate=new Promise(resolve=>{release=resolve;});
    const log=[];
    h.plugin.loadData=async()=>{log.push('read'); return h.data;};
    h.plugin.saveData=async data=>{log.push('write'); await gate; h.data=data;};
    const save=()=>h.find('Save').emit('click');
    if(settingsFirst) save();
    const moved=token.move(['a'],[['a',{x:1,y:2}]]);
    if(!settingsFirst) save();
    const read=token.read(['a']);
    await flush();
    assert.deepEqual(log,['read','write']);
    release();
    assert.equal((await moved).status,'host-confirmed');
    assert.equal((await read).positions.get('a').x,1);
    assert.deepEqual(log,['read','write','read','read','write','read','read']);
    assert.equal(h.data.other[0].nested,true);
    assert.equal(h.data.dbmlLayoutSettingsV1.extra,7);
    assert.equal(h.data.dbmlLayoutSettingsV1.folder,'Design');
    assert.equal(h.data.dbmlLayoutV1.files['f:demo.dbml']['t:a'].y,2);
  }
});

test('unsupported data or unavailable reads block Create and settings writes',async()=>{
  for(const data of [[],{dbmlLayoutSettingsV1:{folder:'../x'}},false]){
    const h=host();
    if(data) h.seed(data);
    else h.plugin.loadData=async()=>{throw Error();};
    await createDialog(h);
    assert.match(h.notice,/Could not read/);
    assert.ok(!h.modal);
    await h.settings();
    assert.equal(h.find('Save'),undefined);
    assert.equal(h.moves+h.creates,0);
  }
});

test('stale selection and host mutation cannot report a confirmed settings save',async()=>{
  const h=host();
  h.seed({other:42});
  await h.settings();
  await h.click('Design');
  h.files.delete('Design');
  await h.click('Save');
  assert.equal(h.moves,0);
  assert.match(h.notice,/Could not confirm/);
  h.notice='';
  h.plugin.saveData=async data=>{delete data.other; h.data=data;};
  await h.click(rootLabel);
  await h.click('Save');
  assert.match(h.notice,/Could not confirm/);
});

test('queued operations retain R05 file identity and disposal guards',async()=>{
  const h=host();
  const file=await h.open('');
  const token=h.plugin.layouts.attach(file);
  const move=token.move(['a'],[['a',{x:1,y:2}]]);
  h.files.set(file.path,new TFile(file.path,''));
  await assert.rejects(move,/replaced/);
  h.files.set(file.path,file);
  await h.settings();
  await h.click('Design');
  h.find('Save').emit('click');
  const read=token.read(['a']);
  h.leaves[0].detach=()=>{};
  h.plugin.onunload();
  await assert.rejects(read,/unloaded/);
  await flush();
  assert.equal(h.moves,0);
});

test('card shortcuts target the selected table and field and preserve draft on back',async()=>{
  const h=host();
  const original='Table a { id int }\nTable b {\n id int\n label text\n}';
  const f=await h.open(original);
  await h.click('Edit Schema');
  await h.click('Add column to b');
  assert.equal(h.find('Table').value,'["public","b"]');
  h.set('Column name','created');
  await h.click('date');
  await h.click('Preview');
  assert.match(h.find('pre').textContent,/public.b\n.*created date/);
  await h.click('Back');
  assert.equal(h.find('Column name').value,'created');
  await h.click('Cancel');
  assert.equal(h.processes,0);
  await h.click('Change data type for b.label');
  await h.click('uuid');
  await h.click('Preview');
  await h.click('Save Changes');
  assert.equal(f.text,original.replace('label text','label uuid'));
});

test('code draft renders live, blocks invalid writes, and preserves CRLF',async()=>{
  const h=host();
  const f=await h.open('Table a { id int }\r\n');
  const wait=()=>new Promise(done=>setTimeout(done,320));
  await h.click('Edit Schema');
  await h.click('＋ Add Table');
  assert.equal(h.find('DBML').readOnly,true);
  await h.click('Cancel');
  assert.equal(h.find('DBML').readOnly,false);
  h.set('DBML','Table b { id int }\n');
  await wait();
  assert.equal(h.find('dbml-card-head').textContent,'b');
  assert.equal(h.find('Save Positions'),undefined);
  h.set('DBML','Table b {');
  await wait();
  assert.equal(h.find('dbml-card-head').textContent,'b');
  assert.equal(h.find('Save DBML').disabled,true);
  await h.click('Revert Draft');
  assert.equal(h.find('dbml-card-head').textContent,'a');
  assert.equal(h.writes,0);
  h.set('DBML','Table c { id int }\n');
  await wait();
  await h.click('Save DBML');
  assert.equal(f.text,'Table c { id int }\r\n');
  assert.equal(h.writes,1);
});

test('field types show their arguments once on the canvas and in the picker',async()=>{
  const h=host();
  await h.open('Table users { email varchar(100) }');
  assert.equal(h.find('dbml-col-type dbml-change-type').textContent,'varchar(100)');
  await h.click('Edit Schema');
  await h.click('Change data type for users.email');
  assert.equal(h.find('Column').children[0].textContent,'email · varchar(100)');
});


test('retry recovers transient reads without writing settings or layout data',async()=>{
  const h=host();
  const read=h.plugin.loadData.bind(h.plugin);
  h.plugin.loadData=async()=>{throw Error('temporary');};
  await h.settings();
  assert.ok(h.find('Retry'));
  assert.equal(h.find('Reset default folder to Auto'),undefined);
  assert.equal(h.creates+h.moves,0);
  h.plugin.loadData=read;
  await h.click('Retry');
  assert.equal(h.find('strong').textContent,'Saved folder: Auto');
  assert.ok(h.find('Save').disabled);
  assert.equal(h.creates+h.moves,0);
});

test('malformed folder reset is explicit and only changes folder',async()=>{
  const h=host();
  const original={
    dbmlLayoutSettingsV1:{folder:{stale:'bad'},initialView:'actual',markdownScroll:'canvas',unknown:[true,3]},
    dbmlLayoutV1:{version:1,files:{'f:demo.dbml':{'t:a':{x:3,y:5}}}},
    dbmlEdgeLabelsV1:{'f:demo.dbml':{'r:[]':0.4}},
    opaque:{other:['keep']}
  };
  h.seed(original);
  await h.settings();
  assert.match(h.find('alert').textContent,/saved default folder value is invalid/i);
  assert.equal(h.find('Save'),undefined);
  assert.equal(h.moves,0);
  await h.click('Reset default folder to Auto');
  original.dbmlLayoutSettingsV1.folder=null;
  assert.deepEqual(JSON.parse(JSON.stringify(h.data)),original);
  assert.equal(h.find('strong').textContent,'Saved folder: Auto');
  assert.equal(h.moves,1);
  assert.equal(h.plugin.displayPrefs.initialView,'actual');
  assert.equal(h.plugin.displayPrefs.markdownScroll,'canvas');
});

test('state changes and future configs cannot be overwritten by old repair',async()=>{
  for (const value of [
    {folder:'Design'},
    {folder:{changed:true}},
    {folder:'../x',version:2},
    {folder:'../x',markdownScroll:'new-format'},
  ]) {
    const h=host();
    h.seed({dbmlLayoutSettingsV1:{folder:'../x'}});
    await h.settings();
    h.seed({dbmlLayoutSettingsV1:value});
    await h.click('Reset default folder to Auto');
    assert.equal(h.moves,0);
    assert.deepEqual(JSON.parse(JSON.stringify(h.data.dbmlLayoutSettingsV1)),value);
    if (value.version || value.markdownScroll) {
      assert.equal(h.find('Reset default folder to Auto'),undefined);
      assert.ok(h.find('Retry'));
    }
  }
});

test('display options persist only after read-back and reload with compatible defaults',async()=>{
  const h=host();
  h.seed({dbmlLayoutSettingsV1:{folder:'Missing'},legacy:{n:8}});
  await h.settings();
  assert.equal(h.plugin.displayPrefs.initialView,'fit');
  assert.equal(h.plugin.displayPrefs.markdownScroll,'page');
  h.set('Initial canvas view','actual');
  h.set('Markdown scrolling','canvas');
  assert.equal(h.moves,0);
  assert.equal(h.plugin.displayPrefs.initialView,'fit');
  await h.click('Save');
  assert.equal(h.moves,1);
  assert.equal(h.data.dbmlLayoutSettingsV1.folder,'Missing');
  assert.equal(h.data.legacy.n,8);
  assert.equal(h.plugin.displayPrefs.initialView,'actual');
  assert.equal(h.plugin.displayPrefs.markdownScroll,'canvas');
  const reopened=host();
  reopened.seed(h.data);
  await reopened.plugin.displayPrefsReady;
  assert.equal(reopened.plugin.displayPrefs.initialView,'actual');
  assert.equal(reopened.plugin.displayPrefs.markdownScroll,'canvas');
  await reopened.settings();
  reopened.set('Markdown scrolling','page');
  reopened.plugin.saveData=async()=>{};
  await reopened.click('Save');
  assert.match(reopened.notice,/Could not confirm/);
  assert.equal(reopened.plugin.displayPrefs.markdownScroll,'canvas');
});

test('discarding a Settings draft and opening a background DBML pane do not change defaults',async()=>{
  const h=host();
  await activeDesign(h);
  h.workspace.activeLeaf={view:{}};
  h.workspace.getActiveFile=()=>h.files.get('Design/active.dbml');
  await h.settings();
  assert.ok(h.find('small').textContent.includes('active .dbml canvas pane'));
  h.set('Initial canvas view','actual');
  h.set(searchLabel,'DES');
  h.find(searchLabel).emit('keydown',{key:'Enter'});
  assert.equal(h.find('output').textContent,'Selected folder: /Design');
  assert.equal(h.moves,0);
  h.tab.hide();
  h.modal=null;
  await createDialog(h);
  assert.equal(h.find('output').textContent,'/File name.dbml');
  assert.equal(h.plugin.displayPrefs.initialView,'fit');
});

// Lifecycle (mock host only; Obsidian's own restore/close order is checked natively, see QA notes).
test('unload: leaves stay, views are released in place, drafts kept; close after unload and re-enable are safe',async()=>{
  const h=host();
  const store={};
  h.plugin.app.loadLocalStorage=k=>Object.hasOwn(store,k)?JSON.parse(store[k]):null;
  h.plugin.app.saveLocalStorage=(k,v)=>{ if(v===null) delete store[k]; else store[k]=JSON.stringify(v); };
  const original='Table a { id int }';
  const file=await h.open(original);
  const leaf=h.leaves[0], view=leaf.view;
  let detached=0; leaf.detach=()=>{detached++;};
  // An unsaved draft (local recovery) and a queued read that resolves after unload.
  const input=h.view.all().find(e=>e.tag==='textarea');
  input.value=original+'\nTable b { id int }'; input.emit('input');
  assert.equal(Object.keys(store).length,1,'draft checkpoint stored');
  const token=h.plugin.layouts.attach(file);
  const read=token.read(['a']);
  const revBefore=view.rev;
  h.plugin.onunload();
  assert.equal(detached,0,'no leaf.detach() in onunload');
  assert.ok(view.rev>revBefore,'pending loads of this view are now stale');
  assert.equal(view.token,null); assert.equal(view.disposeView,null);
  const shown=()=>h.view.all().map(e=>e.textContent||'').join('\n');
  assert.match(shown(),/DBML Layout is turned off/);
  assert.equal(JSON.stringify(view.getState()),JSON.stringify({path:'demo.dbml',file:'demo.dbml'}),'host can still save the path for restore');
  await assert.rejects(read,/unloaded/);
  await flush();
  assert.equal(h.moves,0); assert.equal(h.processes,0); assert.equal(file.text,original,'DBML not written');
  assert.equal(Object.keys(store).length,1,'draft kept for recovery');
  // Host closes the view later (e.g. replaces it after the type is unregistered): idempotent.
  await view.onClose(); await view.onClose();
  view.release();
  // A load scheduled before unload that resumes now does nothing.
  await view.load('demo.dbml',view.rev);
  assert.match(shown(),/turned off|Opening/);
  // Re-enable: a new plugin instance, Obsidian recreates the view in the same leaf from its state.
  h.plugin.onload();
  leaf.view=h.factory(leaf);
  await leaf.setViewState({type:'dbml-layout-view',state:view.getState()});
  await flush(); await flush();
  assert.ok(h.find('Restore Draft'),'the kept draft is offered again');
  assert.ok(h.find('Save Positions')||h.find('Edit Schema'),'functional view');
  // The old view stays inert after re-enable.
  assert.equal(view.token,null);
  await view.load('demo.dbml',view.rev-1);
  assert.equal(h.moves,0); assert.equal(file.text,original);
});
