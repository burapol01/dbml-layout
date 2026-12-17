const {chromium}=require('playwright-core'), assert=require('node:assert/strict'), {pathToFileURL}=require('node:url'),path=require('node:path');

(async()=>{
  const browser=await chromium.launch({channel:'chrome',headless:true});
  try {
    const p=await browser.newPage({viewport:{width:1400,height:820}});
    p.setDefaultTimeout(6000);
    const failures=[];
    p.on('pageerror', e=>failures.push(e.message));
    const b=n=>p.getByRole('button',{name:n,exact:true});
    const outputs=()=>p.evaluate(()=>window.transferOutputs());
    const setFormat=k=>p.getByLabel('File format').selectOption(k);
    const setName=n=>p.getByLabel('Output file name',{exact:true}).fill(n);
    const selectFile=(name,text)=>p.locator('dialog input[type=file]').setInputFiles({name,mimeType:'text/plain',buffer:Buffer.from(text)});
    const open=()=>b('Import / Export').click();
    const mode=x=>p.getByLabel('Transfer direction').selectOption(x);
    const preview=()=>b('Preview').click();
    const save=()=>b('Save new file').click();
    const closes=()=>p.locator('dialog.dbl-transfer, dialog:has(.dbl-transfer)').waitFor({state:'hidden'});
    const out=()=>p.locator('dialog pre.dbl-transfer-preview');
    await p.goto(pathToFileURL(path.join(__dirname,'index.html')).href+'?linked');
    await b('Edit Schema').waitFor();
    for (const width of [740,1400]) {
      await p.setViewportSize({width,height:820});
      const transfer=await b('Import / Export').boundingBox();
      const copy=await b('Copy DBML').boundingBox();
      assert.ok(transfer && copy && transfer.x + transfer.width <= copy.x + 0.1,'Transfer button does not overlap Copy DBML at '+width);
    }
    await p.evaluate(()=>window.transferSeed('Protected.dbml','sentinel'));
    await open();
    assert.equal(await b('Save new file').isDisabled(),true);
    await mode('import');
    await selectFile('plan.dbml','Table team { id int [pk] }');
    await preview();
    await out().waitFor({state:'visible'});
    assert.match(await out().innerText(),/Table team/);
    assert.equal((await outputs()).length,1,'preview created no file');
    await setName('protected');
    await save();
    await p.getByRole('alert').filter({hasText:'already exists'}).waitFor();
    assert.deepEqual(await outputs(),[{path:'Protected.dbml',text:'sentinel',bytes:undefined}]);
    await b('Cancel').click();
    await closes();
    assert.equal((await outputs()).length,1,'cancel created no file');

    const sql='CREATE TABLE [dbo].[Test] ([id] INT NOT NULL PRIMARY KEY, [note] NVARCHAR(30) NULL);';
    await open(); await mode('import'); await setFormat('sql');
    await selectFile('rows.sql','INSERT INTO t VALUES (1);');
    await preview();
    await p.locator('dialog [role=alert]').filter({hasText:/\S/}).waitFor();
    assert.ok(await b('Save new file').isDisabled());
    await selectFile('fixture.sql',sql);
    await preview();
    await out().waitFor({state:'visible'});
    assert.match(await out().innerText(),/Test|test/);
    assert.equal((await outputs()).length,1);
    await save(); await closes();
    assert.match((await outputs()).find(x=>x.path==='fixture-import.dbml').text,/30/);

    await open(); await setFormat('dbml'); await setName('Exported');
    await preview(); await out().waitFor({state:'visible'}); await save(); await closes();
    assert.match((await outputs()).find(x=>x.path==='Exported.dbml').text,/Ref:/);
    await open(); await setFormat('svg'); await setName('Diagram');
    await preview(); await p.waitForFunction(()=>document.querySelector('dialog .dbl-transfer-image')?.naturalWidth > 0); await save(); await closes();
    const svg=Buffer.from((await outputs()).find(x=>x.path==='Diagram.svg').bytes).toString();
    assert.match(svg,/<svg/); assert.match(svg,/users/); assert.doesNotMatch(svg,/<script|foreignObject/);
    await open(); await setFormat('png'); await setName('Diagram');
    await preview(); await p.waitForFunction(()=>document.querySelector('dialog .dbl-transfer-image')?.naturalWidth > 0); await save(); await closes();
    const png=(await outputs()).find(x=>x.path==='Diagram.png').bytes;
    assert.deepEqual(png.slice(0,8),[137,80,78,71,13,10,26,10]);
    assert.equal(await p.evaluate(()=>window.saved),undefined,'original schema never written');
    const imported=(await outputs()).find(x=>x.path==='fixture-import.dbml').text;
    await p.evaluate(text=>localStorage.setItem('fixture-disk-dbml',text),imported);
    await p.reload();
    await open(); await setFormat('sql'); await setName('Round trip');
    await preview(); await out().waitFor({state:'visible'});
    assert.match(await out().innerText(),/CREATE TABLE/i);
    await save(); await closes();
    const roundTrip=(await outputs()).find(x=>x.path==='Round trip.sql').text;
    assert.match(roundTrip,/NVARCHAR\(30\)|nvarchar\(30\)/);
    assert.doesNotMatch(roundTrip,/INSERT INTO/i);
    assert.equal(await p.evaluate(()=>window.saved),imported,'SQL export left source alone');
    assert.deepEqual(failures,[]);
    console.log('Transfer UI: preview, cancellation, case collision, rejected SQL, DBML and image exports verified.');
  } finally {await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1});
