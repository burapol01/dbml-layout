// Undo/Redo, step by step, on synthetic files in the browser harness (release/main.js, mock vault).
// Covers: first drag back to the exact coordinates; layout and schema steps mixed, back to the base
// and forward again; deleting and restoring a table and a relationship (schema, lines, positions);
// a new edit after Undo drops Redo; the code panel and other files keep their own history; Undo and
// Redo after Save Positions; a file changed outside is never overwritten; zoom/find add no steps;
// macOS and Windows keys only while the canvas has focus.
const {chromium} = require('playwright-core');
const assert = require('node:assert/strict');
const BASE = 'Table users {\n  id int [pk]\n  name text\n}\n\nTable orders {\n  id int [pk]\n  user_id int\n  amount int\n}\n\nTable items {\n  id int [pk]\n  order_id int\n}\n\nRef: orders.user_id > users.id\nRef: items.order_id > orders.id\n';
const WITHOUT_ITEMS = 'Table users {\n  id int [pk]\n  name text\n}\n\nTable orders {\n  id int [pk]\n  user_id int\n  amount int\n}\n\nRef: orders.user_id > users.id\n';
const url = 'file://' + process.cwd() + '/index.html';
const results = [];
const pass = (name, detail = '') => { results.push(name); console.log('PASS ' + name + (detail ? ' · ' + detail : '')); };

(async () => {
  const browser = await chromium.launch({channel:'chrome', headless:true});
  try {
    const open = async ({platform} = {}) => {
      const p = await browser.newPage({viewport:{width:1400, height:860}});
      p.setDefaultTimeout(5000);
      p.errors = [];
      p.on('pageerror', e => p.errors.push(e.message));
      if (platform) await p.addInitScript(v => Object.defineProperty(Navigator.prototype, 'platform', {get: () => v}), platform);
      await p.goto(url);
      await p.evaluate(s => { localStorage.clear(); localStorage.setItem('fixture-disk-dbml', s); }, BASE);
      await p.goto(url);
      await p.addScriptTag({content: "window.leaked=[];document.addEventListener('keydown',e=>{if((e.metaKey||e.ctrlKey)&&/^[zy]$/i.test(e.key))window.leaked.push(e.key)})"});
      await p.getByRole('button', {name:'Edit Schema', exact:true}).waitFor();
      if (await p.getByRole('button', {name:'Hide DBML', exact:true}).count()) await p.getByRole('button', {name:'Hide DBML', exact:true}).click();
      await p.getByRole('button', {name:'Fit', exact:true}).click();
      return p;
    };
    const tools = p => {
      const b = name => p.getByRole('button', {name, exact:true});
      const card = name => p.locator('.dbml-card[data-table="' + name + '"]');
      const pos = name => card(name).evaluate(e => e.style.left + ',' + e.style.top);
      const all = () => p.locator('.dbml-card').evaluateAll(es => es.map(e => e.dataset.table + '@' + e.style.left + ',' + e.style.top).sort().join(' '));
      const disk = () => p.evaluate(() => window.saved);
      const edges = async (n) => { if (n !== undefined) await p.waitForFunction(n => document.querySelectorAll('.dbml-edge-hit').length === n, n).catch(() => {}); return p.locator('.dbml-edge-hit').count(); };
      const quiet = () => p.evaluate(() => document.querySelectorAll('.dbl-status').forEach(e => { e.textContent = ''; }));
      const told = text => p.waitForFunction(t => [...document.querySelectorAll('.dbl-status')].some(e => e.textContent.includes(t)), text);
      const focusCanvas = () => p.locator('.dbml-shell').first().focus();
      const drag = async (name, dx, dy) => {
        const box = await card(name).locator('.dbml-card-head').boundingBox();
        await p.mouse.move(box.x + 12, box.y + box.height / 2); await p.mouse.down();
        await p.mouse.move(box.x + 12 + dx, box.y + box.height / 2 + dy, {steps:6}); await p.mouse.up();
      };
      const undo = async (label, how = 'key') => {
        await quiet();
        if (how === 'key') { await focusCanvas(); await p.keyboard.press('ControlOrMeta+z'); } else await b('Undo').click();
        await told('Undid ' + label);
      };
      const redo = async (label, how = 'key') => {
        await quiet();
        if (how === 'key') { await focusCanvas(); await p.keyboard.press('ControlOrMeta+Shift+z'); } else await b('Redo').click();
        await told('Redid ' + label);
      };
      // Select a line (Edit Schema shows Remove Relationship) without depending on where it is drawn.
      const selectLine = async text => {
        await p.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))));
        await p.locator('path.dbml-edge').filter({has:p.locator('title', {hasText:text})}).first()
          .evaluate(el => el.dispatchEvent(new PointerEvent('pointerdown', {bubbles:true, pointerId:7, button:0, buttons:1, clientX:1, clientY:1})));
        await p.getByRole('button', {name:'Remove Relationship', exact:true}).waitFor({state:'visible'});
      };
      return {b, card, pos, all, disk, edges, quiet, told, focusCanvas, drag, undo, redo, selectLine};
    };

    // 1. First drag, then Undo: the exact coordinates; buttons off when there is no history.
    {
      const p = await open(), t = tools(p);
      assert.equal(await t.b('Undo').isDisabled(), true);
      assert.equal(await t.b('Redo').isDisabled(), true);
      const p0 = await t.pos('users');
      // Like a newly opened native Obsidian pane, focus starts outside the canvas.
      await p.evaluate(() => {
        const upstream = document.createElement('button');
        upstream.textContent = 'Outside diagram';
        document.body.append(upstream);
        upstream.focus({preventScroll: true});
      });
      await t.drag('users', 137, 59);
      const p1 = await t.pos('users');
      assert.notEqual(p1, p0);
      assert.equal(await t.b('Undo').isEnabled(), true);
      // No manual focus or extra click between dragging and the real shortcut.
      await p.keyboard.press('ControlOrMeta+z');
      await t.told('Undid Move users');
      assert.equal(await t.pos('users'), p0, 'first drag undone to the exact coordinates');
      assert.equal(await t.b('Undo').isDisabled(), true);
      await p.keyboard.press('ControlOrMeta+Shift+z');
      await t.told('Redid Move users');
      assert.equal(await t.pos('users'), p1);
      assert.equal(await p.evaluate(() => window.layoutDataWrites ?? 0), 0, 'undo/redo of a move writes nothing');
      assert.deepEqual(await p.evaluate(() => window.leaked), [], 'handled keys do not reach Obsidian');
      assert.deepEqual(p.errors, []);
      pass('first drag → Undo restores exact coordinates; Redo; no writes; keys not passed on', p0 + ' → ' + p1 + ' → ' + p0);
      await p.close();
    }

    // 2. Layout and schema steps mixed: Undo to the base, Redo to the end.
    {
      const p = await open(), t = tools(p);
      const base = await t.all();
      await t.drag('users', 90, 40);
      await t.b('Edit Schema').click();
      await t.b('Add column to orders').click();
      await p.getByRole('textbox', {name:'Column name'}).fill('note');
      await t.b('text').click();
      await t.b('Add Column').click();
      await p.waitForFunction(() => window.saved?.includes('note text'));
      await t.card('orders').locator('[data-col="note"]').waitFor();
      await t.drag('items', -70, 120);
      await t.b('Change data type for orders.amount').click();
      await t.b('bigint').click();
      await t.b('Change Type').click();
      await p.waitForFunction(() => window.saved?.includes('amount bigint'));
      await t.card('orders').waitFor();
      await t.b('Beautiful').click();
      await p.waitForFunction(() => notices.some(m => m.startsWith('Columns expanded')));
      const finalFile = await t.disk(), finalLayout = await t.all();
      const labels = ['Beautiful', 'Change type of orders.amount', 'Move items', 'Add column orders.note', 'Move users'];
      for (const label of labels) await t.undo(label);
      assert.equal(await t.disk(), BASE, 'file back to the base');
      assert.equal(await t.all(), base, 'every table back where it started');
      assert.equal(await t.b('Undo').isDisabled(), true);
      for (const label of labels.slice().reverse()) await t.redo(label);
      assert.equal(await t.disk(), finalFile);
      assert.equal(await t.all(), finalLayout);
      assert.equal(await t.b('Redo').isDisabled(), true);
      assert.deepEqual(p.errors, []);
      pass('5 steps (move, Add Column, move, Change Type, Beautiful) undone to the base and redone', labels.length + ' steps');
      await p.close();
    }

    // 3. Delete a table (code panel + Save DBML) and a relationship (Remove Relationship), then restore.
    {
      const p = await open(), t = tools(p);
      await t.drag('items', 160, 80);
      await t.drag('orders', -40, 140);
      const before = await t.all();
      assert.equal(await t.edges(2), 2);
      await t.b('Show DBML').click();
      await p.getByRole('textbox', {name:'DBML', exact:true}).fill(WITHOUT_ITEMS);
      await p.waitForFunction(() => !document.querySelector('.dbl-source-actions .mod-cta').disabled);
      await t.b('Save DBML').click();
      await p.waitForFunction(s => window.saved === s, WITHOUT_ITEMS);
      await p.waitForFunction(() => !document.querySelector('.dbml-card[data-table="items"]'));
      assert.equal(await t.edges(1), 1);
      await t.undo('Save DBML');
      assert.equal(await t.disk(), BASE, 'table and its relationship back in the file');
      assert.equal(await t.all(), before, 'restored table back at its position; others unchanged');
      assert.equal(await t.edges(2), 2, 'its line is back');
      await t.redo('Save DBML');
      assert.equal(await t.disk(), WITHOUT_ITEMS);
      await t.undo('Save DBML');
      assert.equal(await t.all(), before);
      // Relationship: remove from the draft, save, undo.
      await t.b('Edit Schema').click();
      await t.selectLine('users');
      await t.b('Remove Relationship').click();
      assert.equal(await t.edges(1), 1);
      await t.undo('Remove relationship');
      assert.equal(await t.edges(2), 2, 'draft relationship back');
      await t.redo('Remove relationship');
      await t.b('Save DBML').click();
      await p.waitForFunction(() => !window.saved.includes('Ref: orders.user_id'));
      await t.undo('Remove relationship');
      assert.equal(await t.disk(), BASE, 'saved relationship back in the file');
      assert.equal(await t.edges(2), 2);
      assert.equal(await t.all(), before);
      assert.deepEqual(p.errors, []);
      pass('delete table and FK, then Undo: schema, lines and positions match', 'tables 3/3, lines 2/2');
      await p.close();
    }

    // 4. A new edit after Undo drops Redo. 5. Zoom, Fit and Find add no step.
    {
      const p = await open(), t = tools(p);
      await t.b('Zoom in').click(); await t.b('Fit').click();
      await p.getByRole('searchbox', {name:'Find a table'}).fill('orders');
      await p.getByRole('searchbox', {name:'Find a table'}).press('Enter');
      assert.equal(await t.b('Undo').isDisabled(), true, 'zoom, fit and find add no step');
      await t.drag('users', 60, 30);
      await t.undo('Move users');
      assert.equal(await t.b('Redo').isEnabled(), true);
      await t.drag('orders', 40, 70);
      assert.equal(await t.b('Redo').isDisabled(), true, 'new edit after Undo clears Redo');
      assert.match(await t.b('Undo').getAttribute('title'), /^Undo Move orders/);
      pass('new edit after Undo clears Redo; zoom/fit/find add no history');
      await p.close();
    }

    // 6. The code panel keeps its own Undo; another file has its own history.
    {
      const p = await open(), t = tools(p);
      await t.drag('users', 50, 50);
      const moved = await t.pos('users');
      await t.b('Show DBML').click();
      const code = p.getByRole('textbox', {name:'DBML', exact:true});
      await code.click(); await p.keyboard.press('End'); await p.keyboard.type('// typed');
      await p.keyboard.press('ControlOrMeta+z');
      await p.waitForTimeout(300);
      assert.equal(await t.pos('users'), moved, 'Undo in the code panel left the canvas alone');
      assert.match(await t.b('Undo').getAttribute('title'), /^Undo Move users/);
      const after = await code.inputValue();
      assert.ok(!after.endsWith('// typed'), 'the code panel undid its own typing: ' + JSON.stringify(after.slice(-12)));
      assert.equal(await p.evaluate(() => window.leaked.length), 1, 'in the code panel the key is left to the editor and Obsidian');
      pass('Undo in the code panel is separate from diagram history');
      await p.close();
    }
    {
      const p = await open(), t = tools(p);
      const firstBefore = await t.pos('users');
      await t.drag('users', 50, 50);
      const moved = await t.pos('users');
      await p.evaluate(() => view.setState({file:'second.dbml'}));
      await p.locator('.dbml-card[data-table="second"]').waitFor();
      assert.equal(await t.b('Undo').isDisabled(), true, 'second file starts with no history');
      const secondBefore = await t.pos('second');
      await t.drag('second', 30, 30);
      const secondAfter = await t.pos('second');
      await p.evaluate(() => view.setState({file:'test.dbml'}));
      await t.card('users').waitFor();
      assert.equal(await t.pos('users'), moved, 'first file retains the unsaved move after switching');
      assert.match(await t.b('Undo').getAttribute('title'), /^Undo Move users/);
      await t.undo('Move users','button');
      assert.equal(await t.pos('users'), firstBefore);
      await p.evaluate(() => view.setState({file:'second.dbml'}));
      await t.card('second').waitFor();
      assert.equal(await t.pos('second'), secondAfter);
      await t.undo('Move second');
      assert.equal(await t.pos('second'), secondBefore);
      await p.evaluate(() => view.setState({file:'test.dbml'}));
      await t.card('users').waitFor();
      await t.redo('Move users');
      assert.equal(await t.pos('users'), moved);
      pass('text Undo remains separate; independent Undo and Redo survive switching between two files');
      await p.close();
    }

    {
      const p = await open(), t = tools(p);
      await t.drag('users', 50, 50);
      await p.evaluate(() => view.setState({file:'second.dbml'}));
      await t.card('second').waitFor();
      const outside = await p.evaluate(() => { window.saved += '\n// changed while away\n'; return window.saved; });
      await p.evaluate(() => view.setState({file:'test.dbml'}));
      await t.card('users').waitFor();
      assert.equal(await t.b('Undo').isDisabled(), true);
      assert.equal(await t.disk(), outside);
      assert.ok(await p.evaluate(() => notices.some(m => m.includes('while this diagram was away'))));
      pass('return to an externally edited file resets stale history without changing its source');
      await p.close();
    }

    {
      const p = await open(), t = tools(p);
      await t.drag('users', 50, 50);
      await p.evaluate(() => view.setState({file:'second.dbml'}));
      await t.card('second').waitFor();
      await p.evaluate(() => plug.saveData({dbmlLayoutV1:{version:1,files:{
        'f:test.dbml':{'t:["public","users"]':{x:600,y:204}},
      }}}));
      await p.evaluate(() => view.setState({file:'test.dbml'}));
      await t.card('users').waitFor();
      assert.equal(await t.b('Undo').isDisabled(), true);
      assert.equal(await t.pos('users'), '600px,204px');
      pass('return to a layout saved by a peer keeps that layout and refuses stale history');
      await p.close();
    }

    // 7. Undo/Redo around Save Positions.
    {
      const p = await open(), t = tools(p);
      const p0 = await t.pos('users');
      await t.drag('users', 120, 20);
      const p1 = await t.pos('users');
      await t.b('Save Positions').click();
      await p.waitForFunction(() => document.querySelector('.dbml-save-btn')?.dataset.state !== 'saving');
      const stored = await p.evaluate(() => JSON.stringify(data.dbmlLayoutV1));
      await t.undo('Move users');
      assert.equal(await t.pos('users'), p0);
      assert.equal(await p.locator('.dbml-save-btn').getAttribute('data-state'), 'dirty', 'undone move is unsaved');
      assert.equal(await p.evaluate(() => JSON.stringify(data.dbmlLayoutV1)), stored, 'saved data untouched by Undo');
      await t.redo('Move users');
      assert.equal(await t.pos('users'), p1);
      assert.equal(await p.locator('.dbml-save-btn').getAttribute('data-state'), 'idle', 'back to what was saved');
      await t.undo('Move users');
      await t.b('Save Positions').click();
      await p.waitForFunction(s => JSON.stringify(data.dbmlLayoutV1) !== s, stored);
      const users = await p.evaluate(() => data.dbmlLayoutV1.files['f:test.dbml']['t:["public","users"]']);
      assert.equal(users.x + 'px,' + users.y + 'px', p0, 'saving after Undo stores the undone position');
      pass('Undo/Redo after Save Positions: saved data kept until the next save', p1 + ' saved, ' + p0 + ' after undo+save');
      await p.close();
    }

    // 8. A change made outside: Undo refuses, keeps it, and starts a new history.
    {
      const p = await open(), t = tools(p);
      await t.b('Edit Schema').click();
      await t.b('Add column to users').click();
      await p.getByRole('textbox', {name:'Column name'}).fill('email');
      await t.b('text').click();
      await t.b('Add Column').click();
      await p.waitForFunction(() => window.saved?.includes('email text'));
      await t.card('users').locator('[data-col="email"]').waitFor();
      await t.drag('orders', 30, 30);
      const outside = await p.evaluate(() => { window.saved += '\n// changed outside\n'; return window.saved; });
      await t.quiet(); await t.focusCanvas(); await p.keyboard.press('ControlOrMeta+z');
      await t.told('changed outside this diagram');
      assert.equal(await t.disk(), outside, 'outside change kept');
      assert.equal(await t.b('Undo').isDisabled(), true, 'history cleared');
      assert.equal(await t.b('Redo').isDisabled(), true);
      assert.ok(await p.evaluate(() => notices.some(m => m.includes('changed outside'))));
      pass('outside change: Undo refused, file kept, history cleared with a notice');
      await p.close();
    }

    // 9. Windows keys: Ctrl+Z, Ctrl+Y, Ctrl+Shift+Z; Meta does nothing there.
    {
      const p = await open({platform:'Win32'}), t = tools(p);
      const p0 = await t.pos('users');
      await t.drag('users', 70, 35);
      const p1 = await t.pos('users');
      await t.focusCanvas();
      await p.keyboard.press('Meta+z'); await p.waitForTimeout(200);
      assert.equal(await t.pos('users'), p1, 'Meta+Z ignored on Windows');
      await t.quiet(); await p.keyboard.press('Control+z'); await t.told('Undid Move users');
      assert.equal(await t.pos('users'), p0);
      await t.quiet(); await p.keyboard.press('Control+y'); await t.told('Redid Move users');
      assert.equal(await t.pos('users'), p1);
      await t.quiet(); await p.keyboard.press('Control+z'); await t.told('Undid');
      await t.quiet(); await p.keyboard.press('Control+Shift+z'); await t.told('Redid');
      assert.equal(await t.pos('users'), p1);
      assert.match(await t.b('Undo').getAttribute('title'), /Ctrl\+Z/);
      pass('Windows keys Ctrl+Z / Ctrl+Y / Ctrl+Shift+Z');
      await p.close();
    }
    // 10. Several tables at once, a relationship label and Reset Layout are steps; Undo is not Reset.
    {
      const p = await open(), t = tools(p);
      const base = await t.all();
      await t.b('Select All').click();
      await t.drag('users', 80, 60);
      const movedAll = await t.all();
      assert.notEqual(movedAll, base);
      const label = p.locator('.dbml-edge-label-control').first();
      const value = () => label.getAttribute('aria-valuenow');
      const v0 = await value();
      await label.focus(); await p.keyboard.press('ArrowRight'); await p.keyboard.press('ArrowRight');
      const v1 = await value();
      assert.notEqual(v1, v0);
      await t.b('Reset Layout').click();
      assert.equal(await t.b('Undo').getAttribute('title').then(x => x.startsWith('Undo Reset Layout')), true);
      await t.undo('Reset Layout');
      assert.equal(await t.all(), movedAll, 'Undo after Reset Layout returns the moved layout, not the default');
      assert.equal(await value(), v1, 'label position back');
      await t.undo('Move relationship label');
      assert.equal(await value(), v0, 'two arrow presses on a label were one step');
      await t.undo('Move 3 tables');
      assert.equal(await t.all(), base);
      assert.deepEqual(p.errors, []);
      pass('multi-table move, label move and Reset Layout are separate undo steps', 'label ' + v0 + '→' + v1);
      await p.close();
    }

    // 11. Untracked typing in the code panel: Undo of a draft step refuses instead of losing it.
    {
      const p = await open(), t = tools(p);
      await t.b('Edit Schema').click();
      await t.selectLine('users');
      await t.b('Remove Relationship').click();
      await t.b('Show DBML').click();
      const code = p.getByRole('textbox', {name:'DBML', exact:true});
      const typed = (await code.inputValue()) + '// keep me\n';
      await code.fill(typed);
      await p.waitForTimeout(400);
      await t.quiet(); await t.focusCanvas(); await p.keyboard.press('ControlOrMeta+z');
      await t.told('typing that Undo doesn');
      assert.equal(await code.inputValue(), typed, 'typed draft kept');
      assert.equal(await t.disk(), BASE, 'file untouched');
      pass('Undo refuses rather than discard untracked typing in the code panel');
      await p.close();
    }
    // 12. Line reshape and Connect FK (drag between columns, then Save DBML) are steps.
    {
      const p = await open(), t = tools(p);
      // Camera recomputation can move a screen-derived anchor by less than 0.001 px.
      // Keep an exact comparison of path commands and all visible geometry.
      // Follow the line by its key: a selected line is drawn last, above the others.
      const lineKey = await p.locator('.dbml-edge').first().getAttribute('data-edit-key');
      const shape = async () => (await p.locator(`.dbml-edge[data-edit-key="${lineKey}"]`).getAttribute('d'))
        .replace(/-?\d+\.\d+/g, n => Number(n).toFixed(3));
      const d0 = await shape();
      await p.locator('.dbml-edge-hit').first().evaluate(el => el.dispatchEvent(new PointerEvent('pointerdown', {bubbles:true, pointerId:1, button:0, buttons:1, clientX:1, clientY:1})));
      const handle = p.locator('.dbml-edge-handle').first(); await handle.waitFor();
      const box = await handle.boundingBox();
      await p.mouse.move(box.x + box.width / 2, box.y + box.height / 2); await p.mouse.down();
      await p.mouse.move(box.x + box.width / 2 + 36, box.y + box.height / 2 + 22, {steps:8}); await p.mouse.up();
      const d1 = await shape();
      assert.notEqual(d1, d0);
      await t.undo('Reshape line');
      assert.equal(await shape(), d0, 'line shape back');
      await t.redo('Reshape line');
      assert.equal(await shape(), d1);
      // Connect FK: orders.amount → users.id is new (synthetic); drag port to port.
      await t.b('Edit Schema').click();
      const from = t.card('orders').locator('[data-col="amount"] .dbl-port'), to = t.card('users').locator('[data-col="id"] .dbl-port');
      const x = await from.boundingBox(), y = await to.boundingBox();
      await p.mouse.move(x.x + x.width / 2, x.y + x.height / 2); await p.mouse.down();
      await p.mouse.move(y.x + y.width / 2, y.y + y.height / 2, {steps:10}); await p.mouse.up();
      assert.equal(await t.edges(3), 3);
      await t.b('Save DBML').click();
      await p.waitForFunction(() => /Ref: orders\.amount > users\.id/.test(window.saved ?? ''));
      await t.undo('Connect foreign key');
      assert.equal(await t.disk(), BASE, 'FK removed from the file');
      assert.equal(await t.edges(2), 2);
      await t.redo('Connect foreign key');
      assert.match(await t.disk(), /Ref: orders\.amount > users\.id/);
      assert.deepEqual(p.errors, []);
      pass('line reshape and Connect FK (saved) undone and redone');
      await p.close();
    }
    console.log('undo-redo: all ' + results.length + ' passed');
  } finally { await browser.close(); }
})().catch(e => { console.error(e); process.exit(1); });
