const {chromium}=require('playwright-core'),assert=require('node:assert/strict');
(async()=>{
 const b=await chromium.launch({channel:'chrome',headless:true});
 const p=await b.newPage({viewport:{width:1300,height:800}});
 const errors=[];p.on('pageerror',e=>errors.push(e.message));
 const btn=n=>p.getByRole('button',{name:n,exact:true});
 await p.goto('file://'+process.cwd()+'/index.html');
 await btn('Edit Schema').click();
 // Add Table with starting columns, Enter on last type adds a row, then save
 await btn('＋ Add Table').click();
 await p.getByLabel('Table name',{exact:true}).fill('customers');
 await btn('＋ Add column').click();
 await p.getByLabel('Column 1 name').fill('email');
 await p.getByLabel('Column 1 type').fill('varchar(100)');
 await p.getByLabel('Column 1 type').press('Enter');
 assert.equal(await p.getByLabel('Column 2 name').evaluate(e=>document.activeElement===e),true,'Enter adds next row');
 await btn('Save Table').click();
 await p.waitForFunction(()=>/Table customers \{\n  id int \[pk\]\n  email varchar\(100\)\n\}/.test(window.saved||''));
 await p.locator('.dbml-card[data-table="customers"] [data-col="email"]').waitFor();
 // Add Column via Enter
 await btn('Add column to orders').click();
 await p.getByLabel('Column name',{exact:true}).fill('paid_at');
 await btn('timestamp').click();
 assert.equal(await btn('Add Column').evaluate(e=>document.activeElement===e),true,'chip moves focus to primary');
 await p.keyboard.press('Enter');
 await p.waitForFunction(()=>/paid_at timestamp/.test(window.saved||''));
 await p.locator('.dbml-card[data-table="orders"] [data-col="paid_at"]').waitFor();
 // Bad type: stays open, alert shown, nothing saved
 const before=await p.evaluate(()=>window.saved);
 await btn('Add column to orders').click();
 await p.getByLabel('Column name',{exact:true}).fill('meta');
 await p.getByLabel('Data type (e.g. int or text)').fill('jsonb');
 await p.getByLabel('Data type (e.g. int or text)').press('Enter');
 assert.match(await p.getByRole('alert').innerText(),/Unsupported data type/);
 assert.equal(await p.evaluate(()=>window.saved),before);
 await p.keyboard.press('Escape');
 // R39: primary key prefilled from schema (id int here), editable, or omitted
 await btn('＋ Add Table').click();
 assert.equal(await p.getByLabel('Primary key name').inputValue(),'id');
 assert.equal(await p.getByLabel('Primary key type').inputValue(),'int');
 await p.getByLabel('Table name',{exact:true}).fill('routes');
 await p.getByLabel('Primary key name').fill('RouteCode');
 await p.getByLabel('Primary key type').fill('varchar(20)');
 await p.waitForFunction(()=>/RouteCode varchar\(20\) \[pk\]/.test(document.querySelector('dialog pre.dbl-live')?.textContent||''));
 await btn('Save Table').click();
 await p.waitForFunction(()=>/Table routes \{\n  RouteCode varchar\(20\) \[pk\]\n\}/.test(window.saved||''));
 await btn('＋ Add Table').click();
 await p.getByLabel('Table name',{exact:true}).fill('audit_log');
 await p.getByLabel('Primary key name').fill('');
 await btn('＋ Add column').click();
 await p.getByLabel('Column 1 name').fill('message');
 await p.getByLabel('Column 1 type').fill('text');
 await btn('Save Table').click();
 await p.waitForFunction(()=>/Table audit_log \{\n  message text\n\}/.test(window.saved||''));
 // Reload: persisted
 await p.evaluate(()=>view.setState({file:file.path}));
 await p.locator('.dbml-card[data-table="customers"]').waitFor();
 await p.locator('.dbml-card[data-table="orders"] [data-col="paid_at"]').waitFor();
 assert.deepEqual(errors,[]);
 console.log('PASS e2e: PK prefill/edit/omit, add table w/ columns, Enter adds row, add column via chip+Enter, invalid type keeps popover, reload persists');
 await b.close();
})().catch(e=>{console.error(e);process.exit(1)});
