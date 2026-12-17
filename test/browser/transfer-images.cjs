'use strict';
const assert = require('node:assert/strict');
const path = require('node:path');
const {pathToFileURL} = require('node:url');
const {buildSync} = require('esbuild');
const {chromium} = require('playwright-core');

(async () => {
  const script = buildSync({
    entryPoints: [path.join(__dirname, '../../src/transfer-images.mjs')],
    write: false, format: 'iife', bundle: true, globalName: 'DBMLImage', platform: 'browser',
  }).outputFiles[0].text;
  const browser = await chromium.launch({channel: 'chrome', headless: true});
  try {
    const p = await browser.newPage({viewport:{width:1000,height:720}});
    const unexpected = [], errors = [];
    p.on('request', r => { if (/^https?:/i.test(r.url())) unexpected.push(r.url()); });
    p.on('pageerror', e => errors.push(e.message));
    await p.goto(pathToFileURL(path.join(__dirname,'index.html')).href + '?export-fixture=1');
    await p.locator('.dbml-card').first().waitFor();
    await p.locator('.dbml-edge').first().waitFor();
    await p.addScriptTag({content:script});
    const result = await p.evaluate(async () => {
      const host = document.getElementById('host'), c = host.querySelector('.dbml-canvas');
      const exportAs = format => DBMLImage.renderDiagramImage(host,format);
      const s = await exportAs('svg'), svg = await s.text();
      const dom = new DOMParser().parseFromString(svg, 'image/svg+xml');
      const cPath = c.querySelector('.dbml-edge').getAttribute('d');
      const edgeLabel = c.querySelector('.dbml-edge-label');
      const label = [...dom.querySelectorAll('text')].find(e => e.textContent === edgeLabel.textContent);
      const [x,y,w,h] = dom.documentElement.getAttribute('viewBox').split(' ').map(Number);
      const cards = [...c.querySelectorAll('.dbml-card')].map(e => [parseFloat(e.style.left),parseFloat(e.style.top),e.offsetWidth,e.offsetHeight]);
      const fits = cards.every(([cx,cy,cw,ch]) => cx>=x && cy>=y && cx+cw<=x+w && cy+ch<=y+h);
      c.style.transform = 'translate(8124px, -6510px) scale(.15)';
      const panned = await (await exportAs('svg')).text();
      const png = await exportAs('png');
      const ib = await createImageBitmap(png);
      const raster = document.createElement('canvas');
      raster.width = ib.width; raster.height = ib.height;
      const ctx = raster.getContext('2d');
      ctx.drawImage(ib, 0, 0);
      const pixels = ctx.getImageData(0,0,ib.width,ib.height).data;
      let dark = 0;
      for (let i=0;i<pixels.length;i+=4) if (pixels[i]<160 && pixels[i+1]<160 && pixels[i+2]<160) dark++;
      ib.close();
      const capturedLabel = Boolean(label && Math.abs(+label.getAttribute('x') - +edgeLabel.getAttribute('x')) <= .001);
      const originalType = png.type;
      const name = c.querySelector('.dbml-col-name');
      name.textContent = '<script>alert(1)</script><image href="https://example.invalid/a"/> & 🚀';
      const safe = await (await exportAs('svg')).text();
      const safeDoc = new DOMParser().parseFromString(safe,'image/svg+xml');
      const first = c.querySelector('.dbml-card');
      first.style.left = '-7800px';
      const big = await createImageBitmap(await exportAs('png'));
      const pngBounded = big.width <= 4096 && big.height <= 4096 && big.width * big.height <= 12e6;
      big.close();
      first.style.left = '-90000px';
      let tooLarge = false, formatError = false, emptyError = false;
      try { await exportAs('svg'); } catch(e) { tooLarge = /too large/.test(e.message); }
      try { await exportAs('jpeg'); } catch(e) { formatError = /SVG or PNG/.test(e.message); }
      try { await DBMLImage.renderDiagramImage(document.createElement('div'),'svg'); }
      catch(e) { emptyError = /diagram/.test(e.message); }

      return { svgType:s.type, pngType:originalType, dark, fits, pannedExact:panned===svg, capturedLabel,
        copiedPath:[...dom.querySelectorAll('path')].some(e=>e.getAttribute('d')===cPath),
        dataSafe:!safeDoc.querySelector('script,image,foreignObject,parsererror') &&
          safeDoc.documentElement.textContent.includes('https://example.invalid/a') &&
          !safe.includes('href="https://example.invalid/a"') && safe.includes('🚀'),
        interfaceGone:!dom.querySelector('button') && !dom.documentElement.textContent.includes('Save DBML'),
        pngBounded, tooLarge, formatError, emptyError,
        writes:window.layoutDataWrites??0 };
    });
    assert.equal(result.svgType,'image/svg+xml');
    assert.equal(result.pngType,'image/png');
    assert.ok(result.dark > 100, 'PNG contains actual ink, not a blank canvas');
    assert.equal(result.writes,0);
    for (const key of ['fits','pannedExact','capturedLabel','copiedPath','dataSafe','interfaceGone','pngBounded','tooLarge','formatError','emptyError'])
      assert.equal(result[key],true,key);
    assert.deepEqual(unexpected,[]);
    assert.deepEqual(errors,[]);
    console.log('transfer-images: rendered cards and FK verified, exact camera independence, PNG has ink and stays bounded, hostile text escaped, no network or writes');
  } finally { await browser.close(); }
})().catch(e => { console.error(e); process.exitCode = 1; });
