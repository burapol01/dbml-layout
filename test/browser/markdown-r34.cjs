const {chromium}=require('playwright-core');
const assert=require('node:assert/strict');
const {pathToFileURL}=require('node:url');
const {join}=require('node:path');

(async()=>{
 const browser=await chromium.launch({channel:'chrome',headless:true});
 try {
  const page=await browser.newPage({viewport:{width:1120,height:800}});
  const errors=[];
  const pass=[];
  page.on('pageerror',e=>errors.push(e.message));
  await page.goto(pathToFileURL(join(__dirname,'index.html')).href);
  await page.getByRole('button',{name:'Edit Schema'}).waitFor();
  const sample=`Table qa_authors {
  id int [pk]
  name text
  Note: 'lab/schema/dbo.qa_authors'
}
Table qa_books {
  id int [pk]
  author_id int
}
Ref: qa_books.author_id > qa_authors.id
`;
  await page.evaluate(async()=>{
    await view.onClose();
    const s=document.createElement('div');
    s.id='md-scroll'; s.style='overflow:auto;height:760px;';
    const trailing=document.createElement('div');
    trailing.id='md-end'; trailing.textContent='Paragraphs after the ERD'; trailing.style='height:1200px';
    s.append(trailing); host.replaceChildren(s);
    Object.assign(window,{
      lookups:[], reads:[], unexpected:[], opens:[], fixtures:new Map(),
      callbacks:new Map(),children:new Map(), delays:new Map(),
    });
    const vault=plug.app.vault;
    vault.getAbstractFileByPath=(path)=>{lookups.push(path);return fixtures.get(path)?.file??null};
    vault.cachedRead=async(file)=>{
      reads.push(file.path);
      const delay=delays.get(file.path);
      const source=fixtures.get(file.path).source;
      if(delay) await delay;
      return source;
    };
    // Any legacy CSV/direct adapter access or preview write is a failure.
    vault.read=(file)=>{unexpected.push(['vault.read',file.path]);throw new Error('Direct read');};
    vault.process=(...a)=>{unexpected.push('vault.process');throw new Error('Write');};
    vault.adapter=new Proxy({}, {get:(_t,key)=>{unexpected.push('adapter.'+key);throw new Error('Adapter');}});
    vault.on=(event,cb)=>{
      if(!callbacks.has(event)) callbacks.set(event,new Set());
      callbacks.get(event).add(cb);
      return ()=>callbacks.get(event).delete(cb);
    };
    plug.openSafely=(file)=>opens.push(file.path);
    window.addFixture=(path,source,opts={})=>{
      const file=opts.folder ? {} : new TFile();
      Object.assign(file,{path:opts.differentPath??path,name:path.split('/').pop(),
        extension:opts.extension??'dbml',stat:{size:opts.size??source.length}});
      fixtures.set(path,{file,source});
    };
    window.emit=(name,file,old)=>{ for(const cb of callbacks.get(name)??[]) cb(file,old); };
    window.removeEmbed=(id)=>{
      const child=children.get(id);
      child?.onunload();
      child?.events.forEach(dispose=>dispose());
      children.delete(id);
      document.getElementById(id)?.remove();
    };
    window.embed=(source,id='md')=>{
      if(children.has(id)) removeEmbed(id);
      const el=document.createElement('section');
      el.id=id; document.querySelector('#md-scroll').insertBefore(el,document.querySelector('#md-end'));
      let loaded;
      plug.md(source,el,{sourcePath:'Notes/demo.md',addChild(c){
        c.events=[]; c.registerEvent=dispose=>c.events.push(dispose);
        children.set(id,c); loaded=c.onload();
      }});
      return loaded;
    };
  });

  const note=page.locator('#md-scroll');
  const primary=page.locator('#md');
  const v=primary.locator('.dbml-viewport');
  const btn=(scope,name)=>scope.getByRole('button',{name,exact:true});
  const pan=btn(primary,'Pan with wheel');
  const world=()=>primary.locator('.dbml-canvas').evaluate(e=>getComputedStyle(e).transform);
  const scrolled=()=>note.evaluate(e=>e.scrollTop);

  await page.evaluate(src=>embed(src),sample);
  assert.equal(await primary.locator('.dbml-card').count(),2);
  await primary.locator('.dbml-edge').waitFor({state:'attached'});
  assert.equal(await primary.locator('.dbml-edge').count(),1);
  assert.match(await primary.locator('.dbml-meta').innerText(),/2 tables · 1 relationship · Read-only preview/);
  for (const name of ['Fit','Beautiful','Select All','Reset Layout','Copy DBML'])
    assert.equal(await btn(primary,name).count(),1);
  for (const name of ['Save Positions','Save DBML','Edit Schema','＋ Add Table','Open source'])
    assert.equal(await btn(primary,name).count(),0);
  await btn(primary,'Beautiful').click();
  await page.waitForFunction(()=>notices.some(m=>m.startsWith('Columns expanded')));
  assert.deepEqual(await page.evaluate(()=>[lookups,reads,unexpected,Object.keys(data)]),[[],[],[],[]]);
  pass.push('valid inline preview: 2 tables, 1 edge, read-only controls and no survey IO');

  assert.equal(await pan.getAttribute('aria-pressed'),'false');
  await page.evaluate(()=>new Promise(r=>setTimeout(r,120)));
  await v.hover({position:{x:220,y:170}});
  let prior=await world();
  await page.mouse.wheel(0,153);
  await page.waitForFunction(()=>document.querySelector('#md-scroll').scrollTop>0);
  assert.equal(await world(),prior,'plain wheel scrolls the note, not the camera');
  await note.evaluate(e=>e.scrollTop=0);
  await pan.click();
  assert.equal(await pan.getAttribute('aria-pressed'),'true');
  await v.hover({position:{x:220,y:170}});
  await page.mouse.wheel(0,153);
  await page.waitForFunction(t=>getComputedStyle(document.querySelector('#md .dbml-canvas')).transform!==t,prior);
  assert.equal(await scrolled(),0,'explicit pan moves the canvas, not the note');
  await pan.click();
  prior=await world();
  await v.hover({position:{x:220,y:170}});
  assert.equal(await v.evaluate(e=>e.dispatchEvent(new WheelEvent('wheel',{cancelable:true,ctrlKey:true,deltaY:150,clientX:220,clientY:230}))),false);
  assert.notEqual(await world(),prior);
  assert.equal(await scrolled(),0);
  pass.push('real mouse wheel scrolls the note, explicit opt-in pans, Ctrl+wheel zooms while opt-out');

  const bad=sample.replace('qa_authors.id','qa_authors.secret_missing');
  await page.evaluate(src=>embed(src,'bad'),bad);
  const broken=page.locator('#bad');
  assert.equal(await broken.locator('.dbml-card,.dbml-edge,.dbml-viewport').count(),0);
  const diagnostic=await broken.getByRole('status').innerText();
  assert.match(diagnostic,/DBML preview unavailable.*Near DBML line 10.*referenced table and column.*Edit the dbml block in the note/s);
  assert.doesNotMatch(diagnostic,/secret_missing/);
  // Source is unchanged from the host's copy; no rendered replacement graph for invalid input.
  assert.equal(await page.evaluate(()=>children.get('bad').source),bad);
  pass.push('invalid Ref fails closed with a visible line/hint and no diagnostic token leakage');

  await page.evaluate(()=>embed('Table gigantic { id int }\n'+' '.repeat(250001),'huge'));
  assert.match(await page.locator('#huge').innerText(),/up to 250,000 characters/);
  assert.equal(await page.locator('#huge .dbml-viewport').count(),0);
  await page.evaluate(()=>embed(Array.from({length:501},(_,i)=>'Table t'+i+' { id int }').join('\n'),'many'));
  assert.match(await page.locator('#many').innerText(),/up to 500 tables/);
  assert.equal(await page.locator('#many .dbml-viewport').count(),0);
  await page.evaluate(()=>embed("Project Empty {\n  database_type: 'PostgreSQL'\n}",'empty'));
  assert.match(await page.locator('#empty').innerText(),/No Table blocks/);
  pass.push('source limit, table limit and empty schema never draw a partial canvas');

  const savedLink='Schemas/Saved layout.dbml';
  const edgeKey='["qa_books",["author_id"],"qa_authors",["id"],""]';
  const seedLayout=(author,book,route)=>({
    dbmlLayoutV1:{version:1,files:{['f:'+savedLink]:{
      't:["public","qa_authors"]':author,'t:["public","qa_books"]':book
    }}},
    dbmlEdgeLabelsV1:{['f:'+savedLink]:{['r:'+edgeKey]:.72}},
    dbmlRoutesV1:{version:1,files:{['f:'+savedLink]:{['r:'+edgeKey]:route}}}
  });
  const makeRoute=(author,book,points)=>({points,sides:{from:'R',to:'L'},ends:[
    {table:'qa_books',x:book.x,y:book.y},{table:'qa_authors',x:author.x,y:author.y}
  ]});
  const authorPos={x:680,y:380}, bookPos={x:120,y:150};
  const routePoints=[[120,150],[360,150],[360,380],[680,380]];
  await page.evaluate(({savedLink,sample,authorPos,bookPos,routePoints,edgeKey})=>{
    addFixture(savedLink,sample);
    const route={points:routePoints,sides:{from:'R',to:'L'},ends:[
      {table:'qa_books',x:bookPos.x,y:bookPos.y},{table:'qa_authors',x:authorPos.x,y:authorPos.y}
    ]};
    Object.assign(data,{
      dbmlLayoutV1:{version:1,files:{['f:'+savedLink]:{
        't:["public","qa_authors"]':authorPos,'t:["public","qa_books"]':bookPos
      }}},
      dbmlEdgeLabelsV1:{['f:'+savedLink]:{['r:'+edgeKey]:.72}},
      dbmlRoutesV1:{version:1,files:{['f:'+savedLink]:{['r:'+edgeKey]:route}}}
    });
    plug.displayPrefs={...plug.displayPrefs,markdownScroll:'canvas'};
  },{savedLink,sample,authorPos,bookPos,routePoints,edgeKey});
  const readsBeforeSavedPreview=await page.evaluate(()=>window.layoutDataReads??0);
  const writesBeforeSavedPreview=await page.evaluate(()=>window.layoutDataWrites??0);
  await page.evaluate(path=>embed('file: '+path,'saved'),savedLink);
  const savedPreview=page.locator('#saved');
  const authorCard=savedPreview.locator('.dbml-card[data-table=qa_authors]');
  const bookCard=savedPreview.locator('.dbml-card[data-table=qa_books]');
  await authorCard.waitFor({state:'attached'});
  assert.deepEqual(await page.evaluate(()=>[
    document.querySelector('#saved .dbml-card[data-table=qa_authors]').style.left,
    document.querySelector('#saved .dbml-card[data-table=qa_authors]').style.top,
    document.querySelector('#saved .dbml-card[data-table=qa_books]').style.left,
    document.querySelector('#saved .dbml-card[data-table=qa_books]').style.top
  ]),['680px','380px','120px','150px']);
  const savedPath=await savedPreview.locator('.dbml-edge').first().getAttribute('d');
  assert.ok(savedPath.includes(' Q '),'fitting saved route renders with rounded hand-shaped bends');
  assert.equal(await savedPreview.getByRole('slider',{name:/FK label position:/}).getAttribute('aria-valuenow'),'72');
  assert.equal(await page.evaluate(before=>window.layoutDataReads-before,readsBeforeSavedPreview),1,'linked preview reads saved data once');
  assert.equal(await page.evaluate(()=>window.layoutDataWrites??0),writesBeforeSavedPreview,'preview never writes data');
  assert.equal(await btn(savedPreview,'Save Positions').count(),0);
  assert.match(await savedPreview.locator('.dbml-meta').innerText(),/Layout changes here are not saved/);
  await btn(savedPreview,'Beautiful').click();
  assert.equal(await page.evaluate(()=>window.layoutDataWrites??0),writesBeforeSavedPreview,'Beautiful stays read-only');
  pass.push('linked preview uses saved positions, labels and fitting route; read-only controls write nothing');

  const refreshedAuthor={x:910,y:520}, refreshedBook={x:130,y:260};
  const refreshedPoints=[[130,260],[430,260],[430,520],[910,520]];
  await page.evaluate(({savedLink,author,book,route,edgeKey})=>{
    data.dbmlLayoutV1.files['f:'+savedLink]={
      't:["public","qa_authors"]':author,'t:["public","qa_books"]':book
    };
    data.dbmlRoutesV1.files['f:'+savedLink]={[ 'r:'+edgeKey]:route};
    emitWorkspace('dbml-layout:layout-saved',savedLink);
  },{savedLink,author:refreshedAuthor,book:refreshedBook,route:makeRoute(refreshedAuthor,refreshedBook,refreshedPoints),edgeKey});
  await page.waitForFunction(()=>document.querySelector('#saved .dbml-card[data-table=qa_authors]')?.style.left==='910px');
  const refreshedPath=await savedPreview.locator('.dbml-edge').first().getAttribute('d');
  assert.notEqual(refreshedPath,savedPath,'Save Positions refresh draws updated saved route');
  assert.equal(await page.evaluate(()=>window.layoutDataWrites??0),writesBeforeSavedPreview);

  await page.evaluate(({savedLink,author,book,edgeKey})=>{
    data.dbmlRoutesV1.files['f:'+savedLink]['r:'+edgeKey].ends[0].x--;
    emitWorkspace('dbml-layout:layout-saved',savedLink);
  },{savedLink,author:refreshedAuthor,book:refreshedBook,edgeKey});
  await page.waitForFunction(path=>document.querySelector('#saved .dbml-edge')?.getAttribute('d')!==path,refreshedPath);
  const stalePath=await savedPreview.locator('.dbml-edge').first().getAttribute('d');
  assert.notEqual(stalePath,refreshedPath,'endpoint mismatch must reject stale hand route');
  assert.notEqual(stalePath,savedPath,'the saved route differs from automatic route after invalidation');

  await page.evaluate(({savedLink,author,book})=>{
    data.dbmlLayoutV1={version:1,files:{['f:'+savedLink]:{
      't:["public","qa_authors"]':author,'t:["public","qa_books"]':book
    },'f:other.dbml':{'t:bad':{x:null,y:2}}}};
    emitWorkspace('dbml-layout:layout-saved',savedLink);
  },{savedLink,author:refreshedAuthor,book:refreshedBook});
  await savedPreview.getByText(/saved layout data for another file is damaged/).waitFor();
  assert.equal(await authorCard.evaluate(el=>el.style.left),'910px','other-file damage keeps own saved layout');
  await page.evaluate(savedLink=>{
    data.dbmlLayoutV1={version:9,files:{}};
    emitWorkspace('dbml-layout:layout-saved',savedLink);
  },savedLink);
  await savedPreview.getByText(/Saved layout data couldn’t be read/).waitFor();
  assert.notEqual(await authorCard.evaluate(el=>el.style.left),'910px','own damage falls back to automatic layout');
  pass.push('stale routes are rejected; other-file damage keeps saved layout; own damage uses default');

  const readsBeforeInline=await page.evaluate(()=>window.layoutDataReads);
  await page.evaluate(src=>embed(src,'inline-saved-check'),sample);
  const inlineCheck=page.locator('#inline-saved-check');
  await inlineCheck.locator('.dbml-card[data-table=qa_authors]').waitFor({state:'attached'});
  assert.notEqual(await inlineCheck.locator('.dbml-card[data-table=qa_authors]').evaluate(el=>el.style.left),'910px');
  assert.equal(await page.evaluate(()=>window.layoutDataReads),readsBeforeInline,'inline preview never reads saved layout');
  assert.equal(await page.evaluate(()=>window.layoutDataWrites??0),writesBeforeSavedPreview,'all preview actions stay read-only');
  await page.evaluate(()=>{
    removeEmbed('saved'); removeEmbed('inline-saved-check');
    for (const key of Object.keys(data)) delete data[key];
  });
  await page.evaluate(()=>{reads.length=0});

  const linked='Schemas/ทีม QA.dbml';
  await page.evaluate(({sample,linked})=>{
    addFixture(linked,sample.replaceAll('qa_','linked_'));
    plug.displayPrefs={...plug.displayPrefs,markdownScroll:'canvas'};
    return embed('file: '+linked,'linked');
  },{sample,linked});
  const other=page.locator('#linked');
  await other.locator('.dbml-edge').waitFor({state:'attached'});
  assert.equal(await other.locator('.dbml-card[data-table=linked_authors]').count(),1);
  assert.equal(await primary.locator('.dbml-card[data-table=qa_authors]').count(),1);
  assert.equal(await pan.getAttribute('aria-pressed'),'false');
  assert.equal(await btn(other,'Pan with wheel').getAttribute('aria-pressed'),'true');
  await btn(other,'Open source').click();
  await btn(other,'Beautiful').click();
  assert.deepEqual(await page.evaluate(()=>reads.slice()),[linked]);
  assert.deepEqual(await page.evaluate(()=>opens.slice()),[linked]);
  assert.deepEqual(await page.evaluate(()=>[unexpected,Object.keys(data),window.saved]),[[],[],undefined]);
  pass.push('exact vault-linked file renders independently, only reads own path and Open source opens it');

  const unsafe=[
    '../Secrets.dbml','/Volumes/Outside.dbml','https://example.com/sample.dbml',
    'file:///outside.dbml','Schemas/../../Secrets.dbml','Schemas\\outside.dbml',
    'Schemas/%2e%2e/evil.dbml','Schemas/a.csv','Schemas/a.dbml\nTable extra { id int }',
  ];
  const lookupsBefore=await page.evaluate(()=>lookups.length);
  for(const path of unsafe){
    await page.evaluate(p=>embed('file: '+p,'check'),path);
    assert.match(await page.locator('#check').innerText(),/Invalid DBML file link/);
    assert.equal(await page.locator('#check .dbml-card').count(),0);
  }
  const delayedDirective='Table a { id int }\n// file: https://example.com/file.dbml';
  await page.evaluate(s=>embed(s,'check'),delayedDirective);
  assert.equal(await page.locator('#check .dbml-card').count(),1);
  assert.equal(await page.evaluate(()=>lookups.length),lookupsBefore);
  pass.push('9 unsafe paths and non-leading file-like comment never reach the vault resolver');

  await page.evaluate(()=>{
    addFixture('fake.dbml','',{folder:true});
    addFixture('wrongcase.dbml','',{differentPath:'Wrongcase.dbml'});
    addFixture('wrongtype.dbml','',{extension:'txt'});
    addFixture('large.dbml','',{size:1_000_001});
  });
  for(const path of ['fake.dbml','wrongcase.dbml','wrongtype.dbml','missing.dbml']){
    await page.evaluate(p=>embed('file: '+p,'check'),path);
    assert.match(await page.locator('#check').innerText(),/Linked DBML file not found/);
  }
  await page.evaluate(()=>embed('file: large.dbml','check'));
  assert.match(await page.locator('#check').innerText(),/size limit/);
  assert.deepEqual(await page.evaluate(()=>reads.slice()),[linked]);
  pass.push('missing file / TFolder / mismatched path / mismatched extension / large file cannot be read');

  await page.evaluate(({bad,linked})=>{
    const rec=fixtures.get(linked);rec.source=bad;emit('modify',rec.file);
  },{bad,linked});
  await other.getByText('DBML preview unavailable',{exact:true}).waitFor();
  assert.equal(await other.locator('.dbml-card,.dbml-edge').count(),0);
  await btn(other,'Open source').click();
  assert.equal(await page.evaluate(()=>opens.at(-1)),linked);
  await page.evaluate(({sample,linked})=>{
    const rec=fixtures.get(linked);rec.source=sample.replaceAll('qa_','final_');emit('modify',rec.file);
  },{sample,linked});
  await other.locator('.dbml-card[data-table=final_authors]').waitFor({state:'attached'});
  await page.evaluate(linked=>{
    const rec=fixtures.get(linked);fixtures.delete(linked);emit('delete',rec.file);
  },linked);
  assert.match(await other.innerText(),/Linked DBML file not found/);
  assert.equal(await other.locator('.dbml-card,.dbml-edge').count(),0);
  pass.push('source edits refresh strict diagnostics and removal clears stale results');

  await page.evaluate(src=>{
    addFixture('blocked.dbml',src);
    delays.set('blocked.dbml',new Promise(r=>window.releaseRead=r));
    void embed('file: blocked.dbml','pending');
  },sample);
  await page.locator('#pending').getByText('Loading DBML preview…').waitFor();
  await page.evaluate(()=>{
    window.removedBlock=document.getElementById('pending');
    removeEmbed('pending'); releaseRead();
  });
  await page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));
  assert.equal(await page.evaluate(()=>removedBlock.querySelectorAll('.dbml-card').length),0);
  await page.evaluate(()=>{removeEmbed('linked');removeEmbed('check');});
  assert.equal(await page.evaluate(()=>[...callbacks.values()].reduce((n,s)=>n+s.size,0)),0);
  assert.deepEqual(await page.evaluate(()=>unexpected),[]);
  assert.deepEqual(errors,[]);
  pass.push('late reads after unload do not render; all vault listeners release; no IO outside linked read');
  console.log(JSON.stringify({passed:pass.length,checks:pass,pageErrors:errors},null,2));
 } finally {await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
