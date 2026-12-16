'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const { mkdtempSync, readFileSync, readdirSync, writeFileSync, rmSync } = require('node:fs');
const { createHash } = require('node:crypto');
const { tmpdir } = require('node:os');
const path = require('node:path');
const vm = require('node:vm');

const fileName = 'First Diagram.dbml';
const expected = 'Table customers {\n  id int [pk]\n  name text\n}\n';
const hash = str => createHash('sha256').update(str).digest('hex');
const wait = () => new Promise(resolve => setImmediate(resolve));

function makeHost(dir) {
  const v = {};
  const prefs = path.join(dir, 'PluginData.json');
  const root = { path: '/', children: [] };
  const files = new Map();
  const register = filePath => {
    const f = new TFile(filePath);
    files.set(filePath, f);
    root.children.push(f);
    return f;
  };
  class TFile {
    constructor(name) { Object.assign(this,{name,path:name,extension:'dbml',parent:root}); }
  }
  class TFolder {}
  for (const file of readdirSync(dir).filter(n => n.endsWith('.dbml'))) register(file);
  const win = Object.assign(new EventTarget(), { AbortController });
  const doc = { defaultView:win, createElement:tag=>new El(tag), createElementNS:(_,tag)=>new El(tag) };
  class El extends EventTarget {
    constructor(tag){
      super(); Object.assign(this,{tag,children:[],ownerDocument:doc,style:{},dataset:{},value:'',
        clientWidth:400,clientHeight:600,offsetHeight:64,scrollLeft:0,scrollTop:0});
    }
    append(...children){this.children.push(...children);}
    replaceChildren(...children){this.children=children;}
    setAttribute(k,val){this[k]=val;}
    all(){return [this,...this.children.flatMap(c=>c.all())];}
    emit(name,props={}){this.dispatchEvent(Object.assign(new Event(name,{cancelable:true}),props));}
    focus(){}
  }
  win.document=doc;
  win.setTimeout=setTimeout; win.clearTimeout=clearTimeout;
  require('./inline-dom.cjs').install(El,win);
  const commands = new Map();
  let leaf;
  class Plugin {
    registerView(_,factory){v.factory=factory;}
    registerEvent(){}
    addSettingTab(){}
    addCommand(c){commands.set(c.id,c.callback);}
    async loadData(){
      try {return parse(readFileSync(prefs,'utf8'));}
      catch(e){if(e.code==='ENOENT')return undefined;throw e;}
    }
    async saveData(data){writeFileSync(prefs,JSON.stringify(data));}
  }
  class Modal {
    constructor(app){this.app=app;this.contentEl=new El('div');}
    open(){v.modal=this;this.onOpen?.();}
    close(){v.modal=null;}
  }
  class FuzzySuggestModal extends Modal {
    setPlaceholder(text){this.placeholder=text;}
  }
  class ItemView {
    constructor(l){this.app=l.app;this.contentEl=new El('div');}
    async setState(){}
  }
  const module = {exports:{}};
  const ctx = vm.createContext({module,require(id){
    assert.equal(id,'obsidian');
    return {Plugin,Modal,FuzzySuggestModal,ItemView,TFile,TFolder,PluginSettingTab:class{},Notice:class{}};
  }});
  const parse = vm.runInContext('JSON.parse',ctx);
  vm.runInContext(readFileSync(path.resolve(__dirname,'../release/main.js'),'utf8'),ctx);
  const plugin = new module.exports.default();
  plugin.app = { vault:{
    getRoot:()=>root,getFiles:()=>[...files.values()],getAllLoadedFiles:()=>[root,...files.values()],
    getAbstractFileByPath:n=>files.get(n),
    async create(name,text){ assert.equal(path.basename(name),name);writeFileSync(path.join(dir,name),text,{flag:'wx'});return register(name);},
    async read(file){return readFileSync(path.join(dir,file.path),'utf8');},
    async process(file,change){
      const f=path.join(dir,file.path);
      const current=readFileSync(f,'utf8');writeFileSync(f,change(current));return readFileSync(f,'utf8');
    }
  },workspace:{
    onLayoutReady:f=>f(),on(){},getActiveViewOfType:()=>leaf?.view??null,
    getLeavesOfType:()=>leaf?[leaf]:[],async revealLeaf(){},
    getLeaf(){
      leaf={app:plugin.app,getViewState(){return this.state;},
        async setViewState(state){this.state=state;await this.view.setState(state.state,{});},
        detach(){void this.view.onClose();leaf=undefined;}
      };
      leaf.view=v.factory(leaf);
      return leaf;
    }
  }};
  plugin.onload();
  async function cmd(id){await commands.get(id)();await wait();await wait();}
  const elements=()=> (v.modal?.contentEl??leaf?.view.contentEl)?.all()??[];
  function find(key) {
    const el=elements().find(n=>n['aria-label']===key) ?? elements().find(n=>[n.textContent,n['aria-label'],n.className,n.tag].includes(key));
    assert.ok(el,'missing '+key);return el;
  }
  async function click(k){const e=find(k);assert.ok(!e.disabled);e.emit('click');await wait();await wait();}
  function set(k,val){const e=find(k);e.value=val;e.emit(e.tag==='select'?'change':'input');}
  async function openExisting(){
    await cmd('open-dbml');
    const opts=v.modal.getItems();
    assert.deepEqual(Array.from(opts,f=>v.modal.getItemText(f)),[fileName]);
    const chooser=v.modal; chooser.close();chooser.onChooseItem(opts[0]);await wait();await wait();
    assert.equal(leaf.getViewState().state.path,fileName);
  }
  return {cmd,find,click,set,openExisting,close(){leaf.detach();},elements};
}
async function child(mode,dir) {
  const h=makeHost(dir);
  const source=path.join(dir,fileName);
  if(mode==='create') {
    assert.equal(readdirSync(dir).length,0);
    await h.cmd('create-dbml');
    h.find('Save to Vault root (/)');
    h.set('File name','First Diagram');
    h.find('/First Diagram.dbml');
    await h.click('Create');
    assert.equal(readFileSync(source,'utf8'),'');
    await h.click('Edit Schema');
    await h.click('＋ Add Table');h.set('Table name','customers');
    await h.click('Preview');
    assert.equal(readFileSync(source,'utf8'),'');
    await h.click('Save Changes');
    h.close();
    await h.openExisting();
    await h.click('Edit Schema');
    await h.click('Add column to customers');h.set('Column name','name');h.set('Data type (e.g. int or text)','text');
    await h.click('Preview');await h.click('Save Changes');
    const before=readFileSync(source,'utf8');assert.equal(before,expected);
    h.find('dbml-card-head').emit('keydown',{key:'ArrowRight',shiftKey:false}); await wait(); await wait();
    assert.equal(readFileSync(source,'utf8'),before);
    await h.click('Save Positions'); h.close();
    console.log(JSON.stringify({stage:'create-edit-and-move',filename:fileName,schemaSHA:hash(before)}));
  } else {
    await h.openExisting();
    const before=readFileSync(source,'utf8'); assert.equal(before,expected);
    if(mode==='schema-only'){
      assert.equal(h.find('dbml-card').style.left,'24px');
      assert.equal(readdirSync(dir).includes('PluginData.json'),false);
      console.log(JSON.stringify({stage:'schema-only',schemaSHA:hash(before),x:24}));
      return;
    }
    assert.equal(h.find('dbml-card').style.left,'36px');
    const data=JSON.parse(readFileSync(path.join(dir,'PluginData.json'),'utf8'));
    assert.equal(Object.keys(data.dbmlLayoutV1.files).length,1);
    console.log(JSON.stringify({stage:'fresh-process-reopen',filename:fileName,schemaSHA:hash(before),x:36}));
  }
}
if(['create','reopen','schema-only'].includes(process.argv[2])){
  child(process.argv[2],process.argv[3]).catch(e=>{console.error(e);process.exitCode=1;});
} else {
  test('DBML bundle: first-file round trip across two fresh simulated hosts with real disk',t=>{
    const dir=mkdtempSync(path.join(tmpdir(),'dbml-first-use-disk-'));
    t.after(()=>rmSync(dir,{recursive:true,force:true}));
    const results=['create','reopen'].map(action=>{
      const p=spawnSync(process.execPath,[__filename,action,dir],{encoding:'utf8',timeout:15000});
      assert.equal(p.status,0,p.stderr);
      return JSON.parse(p.stdout);
    });
    assert.equal(results[0].schemaSHA,results[1].schemaSHA);
    assert.equal(results[1].x,36);
    const schemaCopy=mkdtempSync(path.join(tmpdir(),'dbml-schema-only-'));
    t.after(()=>rmSync(schemaCopy,{recursive:true,force:true}));
    writeFileSync(path.join(schemaCopy,fileName),readFileSync(path.join(dir,fileName)),{flag:'wx'});
    const copy=spawnSync(process.execPath,[__filename,'schema-only',schemaCopy],{encoding:'utf8',timeout:15000});
    assert.equal(copy.status,0,copy.stderr);
    const observed=JSON.parse(copy.stdout);
    assert.equal(observed.schemaSHA,results[0].schemaSHA);
    assert.equal(observed.x,24);
  });
}
