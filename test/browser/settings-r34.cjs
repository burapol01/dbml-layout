const { chromium } = require('playwright-core');
const assert = require('node:assert/strict');
const { build } = require('esbuild');
const { pathToFileURL } = require('node:url');
const path = require('node:path');

(async()=>{
  await build({entryPoints:[path.resolve(__dirname,'../../src/canvas.cjs')],outfile:path.join(__dirname,'settings-canvas-r34.js'),
    bundle:true,format:'iife',globalName:'CanvasR34',target:'es2022',external:['obsidian']});
  const browser=await chromium.launch({channel:'chrome',headless:true});
  try {
    const page=await browser.newPage({viewport:{width:1170,height:800}});
    page.setDefaultTimeout(5000);
    const errors=[];
    page.on('pageerror',e=>errors.push(e.message));
    await page.goto(pathToFileURL(path.join(__dirname,'settings-r34.html')).href);
    const button=name=>page.getByRole('button',{name,exact:true});
    await page.getByRole('alert').filter({hasText:'The saved default folder value is invalid'}).waitFor();
    await button('Reset default folder to Auto').click();
    await page.getByText('Saved folder: Auto',{exact:true}).waitFor();
    assert.deepEqual(await page.evaluate(()=>data.dbmlLayoutV1.files['f:demo.dbml']['t:table']),{x:20,y:60});
    assert.deepEqual(await page.evaluate(()=>data.other.preserved),[1,2,3]);
    await page.evaluate(()=>{readFails=true; return settingsTab.display();});
    await button('Retry').waitFor();
    assert.equal(await button('Reset default folder to Auto').count(),0);
    await page.evaluate(()=>{readFails=false;});
    await button('Retry').click();
    await page.getByText('Saved folder: Auto',{exact:true}).waitFor();
    const search=page.getByRole('textbox',{name:'Search folders by name or path'});
    await search.fill('des');
    await search.press('Enter');
    await page.getByText('Selected folder: /Design',{exact:true}).waitFor();
    assert.equal(await button('Design').getAttribute('aria-pressed'),'true');
    await page.evaluate(()=>showDiagram());
    const zoom=page.locator('#diagram button[title="Reset zoom"]');
    await zoom.waitFor();
    await page.waitForFunction(()=>document.querySelector('#diagram button[title="Reset zoom"]')?.textContent !== '85%');
    assert.notEqual(await zoom.textContent(),'100%');
    await page.getByRole('combobox',{name:'Initial canvas view'}).selectOption('actual');
    await page.getByRole('combobox',{name:'Markdown scrolling'}).selectOption('canvas');
    assert.equal(await page.evaluate(()=>plug.displayPrefs.markdownScroll),'page');
    await button('Save').click();
    await page.getByText('Saved folder: /Design',{exact:true}).waitFor();
    assert.deepEqual(await page.evaluate(()=>data.dbmlLayoutSettingsV1),
      {folder:'Design',initialView:'actual',markdownScroll:'canvas'});
    await page.evaluate(()=>showDiagram());
    await page.waitForFunction(()=>document.querySelector('#diagram button[title="Reset zoom"]')?.textContent === '100%');
    const viewport=await page.locator('.dbml-viewport').boundingBox();
    const table=await page.locator('[data-table="account"]').boundingBox();
    assert.ok(table.x>=viewport.x&&table.y>=viewport.y&&table.x+table.width<=viewport.x+viewport.width);
    await page.waitForTimeout(150);
    assert.equal(await zoom.textContent(),'100%','no resize refit overrides saved actual-size preference');
    assert.deepEqual(errors,[]);
    console.log('PASS Chromium: repair preserves layout and other data; Retry; keyboard folder selection; display Save; Fit vs 100% with readable table; no console errors.');
  } finally {await browser.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
