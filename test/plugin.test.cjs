const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');
const path = require('node:path');
const source = fs.readFileSync(path.resolve(__dirname,'../release/main.js'),'utf8');
class File {
  constructor(path) {
    this.path=path;
    this.extension=path.split('.').at(-1);
  }
}
function mock() {
  const module={exports:{}};
  const setup={
    reveal:0, leaves:[], files:new Map(), unrelatedWrites:0, tabRequests:0,
    existingUnrelated:{ type:'markdown', detached:false }
  };
  const leaf = () => {
    let state;
    return {
      getViewState(){ return state; },
      async setViewState(s){ state=s; },
      detach(){ this.detached = true; }
    };
  };
  class Modal {}
  class Plugin { addSettingTab() {}
    registerView(t,f){ this.kind=t; this.makeView=f; }
    addCommand(c){ (this.commands ??= []).push(c); }
    registerEvent(e){ this.menu=e; }
    async loadData(){ return {}; }
    async saveData(){ setup.unrelatedWrites++; }
  }
  vm.runInNewContext(source,{module,require(n){
    assert.equal(n,'obsidian');
    return {Plugin,PluginSettingTab:class {},Modal,TFile:File,ItemView:class {},FuzzySuggestModal:Modal,Notice:class {}};
  }},{timeout:4000});
  const plugin=new (module.exports.default ?? module.exports)();
  plugin.app={
    vault:{getAbstractFileByPath(p){ return setup.files.get(p); }},
    workspace:{
      onLayoutReady(f){f();},
      on(event,f){return [event,f];},
      getLeavesOfType(t){assert.equal(t,'dbml-layout-view');return setup.leaves;},
      getLeaf(kind){assert.equal(kind,'tab'); const l=leaf(); setup.leaves.push(l); setup.tabRequests++; return l;},
      async revealLeaf() { setup.reveal++; }
    }
  };
  plugin.onload();
  return {plugin,setup};
}
test('command and contextual menu are registered with a separate view, no host persistence on load',()=>{
  const {plugin,setup}=mock();
  assert.equal(plugin.kind,'dbml-layout-view');
  assert.ok(plugin.commands.some(c=>c.id==='open-dbml'));
  assert.ok(plugin.commands.some(c=>c.id==='import-schema'));
  assert.equal(plugin.commands.find(c=>c.id==='import-schema').hotkeys,undefined);
  assert.equal(plugin.menu[0],'file-menu');
  assert.equal(setup.unrelatedWrites,0);
});
test('opening A then B reuses only the DBML leaf; choosing B again is idempotent',async()=>{
  const {plugin,setup}=mock();
  const a=new File('A.dbml'), b=new File('B.DBML');
  setup.files.set(a.path,a);setup.files.set(b.path,b);
  await plugin.open(a);
  assert.equal(setup.leaves[0].getViewState().state.path,'A.dbml');
  await plugin.open(b);
  assert.equal(setup.leaves[0].getViewState().state.path,'B.DBML');
  await plugin.open(b);
  assert.equal(setup.tabRequests,1);
  assert.equal(setup.reveal,3);
  assert.equal(setup.unrelatedWrites,0);
});
test('files outside .dbml and replaced file handles are not opened',async()=>{
  const {plugin,setup}=mock();
  const old=new File('B.dbml'), replacement=new File('B.dbml'), note=new File('A.md');
  setup.files.set(replacement.path,replacement);setup.files.set(note.path,note);
  await plugin.open(old);
  await plugin.open(note);
  assert.equal(setup.tabRequests,0);
});
test('unload keeps DBML leaves for Obsidian to restore (no detach) and disallows later opens',async()=>{
  const {plugin,setup}=mock();
  const a=new File('A.dbml'); setup.files.set(a.path,a); await plugin.open(a);
  plugin.onunload();
  assert.equal(setup.leaves[0].detached,undefined,'Obsidian guideline: don\'t detach leaves in onunload');
  assert.equal(setup.leaves[0].getViewState().state.path,'A.dbml');
  assert.equal(setup.existingUnrelated.detached,false);
  await plugin.open(a);
  assert.equal(setup.reveal,1);
});
