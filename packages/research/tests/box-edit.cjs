// Stream D: snap magnets, resize, fit to content, inline editing, copy, table and Kanban editing.
const OUT = require('./pw.cjs').out;
const { chromium, settle } = require('./pw.cjs');
const fs = require('fs');
(async () => {
  fs.writeFileSync(
    OUT + '/index.html',
    fs
      .readFileSync(require('path').join(__dirname, '..', 'app', 'index.html'), 'utf8')
      .replace('<script>', '<script src="mock.js"></script><script>'),
  );
  const b = await chromium.launch({ executablePath: process.env.CHROME || undefined });
  const p = await b.newPage({ viewport: { width: 1366, height: 1000 } });
  const errs = [];
  p.on('pageerror', (e) => errs.push(e.message));
  p.on('console', (m) => {
    if (m.type() === 'error') errs.push(m.text());
  });
  await p.goto('file://' + OUT + '/index.html#map');
  await p.evaluate(() => {
    const S = __store;
    S.layout = { t1_i1: { topic: 't1', item: 'i1', x: 400, y: 60 } };
    S.boardels = {
      n1: { topic: 't1', type: 'note', text: 'Anchor note', x: 60, y: 60, by: 'you' },
      n2: {
        topic: 't1',
        type: 'note',
        text: 'Second note with a few more words in it to wrap',
        x: 300,
        y: 300,
        by: 'you',
      },
    };
    S.containers = {
      k1: { topic: 't1', name: 'Docs table', kind: 'table', filter: { kind: 'document' } },
      k2: { topic: 't1', name: 'Plan', kind: 'kanban', filter: {} },
    };
    S.pages = { p1: { topic: 't1', name: 'Views', containers: ['k1', 'k2'], at: 1 } };
    S.plans = { pl1: { topic: 't1', action: 'Do the thing', stage: 'Backlog', pri: 'High' } };
    ['layout', 'boardels', 'containers', 'pages', 'plans'].forEach(__emit);
  });
  await settle(p);
  const box = async (id) => {
    await p.evaluate(
      (i) => document.querySelector('.drag[data-id="' + i + '"]').scrollIntoView({ block: 'center' }),
      id,
    );
    return (await p.$('.drag[data-id="' + id + '"]')).boundingBox();
  };
  const note = (id) =>
    p.evaluate((i) => {
      const n = __store.boardels[i];
      return [n.x, n.y, n.w || null, n.h || null, n.text];
    }, id);
  const drag = async (x, y, dx, dy, mods) => {
    for (const k of mods || []) await p.keyboard.down(k);
    await p.mouse.move(x, y);
    await p.mouse.down();
    await p.mouse.move(x + dx / 2, y + dy / 2, { steps: 4 });
    await p.mouse.move(x + dx, y + dy, { steps: 4 });
    await p.mouse.up();
    for (const k of mods || []) await p.keyboard.up(k);
    await settle(p);
  };
  // 1. move n2 so its left edge lands 4px from n1's left edge: it snaps
  let a = await box('n1'),
    c = await box('n2'),
    k = a.width / 190;
  await drag(c.x + 40, c.y + 20, a.x - c.x + 4 * k, -60);
  console.log('snap left', JSON.stringify(await note('n2')));
  // 2. the same with Ctrl held: no snap
  c = await box('n2');
  await drag(c.x + 40, c.y + 20, 30 * k, 0, ['ControlOrMeta']);
  let n2 = await note('n2');
  console.log('ctrl no snap', Math.abs(n2[0] - 90) <= 2);
  // 3. resize n1 by its right edge
  a = await box('n1');
  await drag(a.x + a.width - 1, a.y + a.height / 2, 80 * k, 0);
  console.log('resized', JSON.stringify(await note('n1')));
  // 4. double-click the right edge: fit to content
  a = await box('n1');
  await p.mouse.dblclick(a.x + a.width - 1, a.y + a.height / 2);
  await settle(p);
  const fit = await note('n1');
  console.log('fitted', fit[2] < 190, fit[3] > 0, await p.textContent('#toast'));
  // 5. inline edit: double-click the box, type, Ctrl+Enter; the size the user set comes back
  await p.evaluate(() => {
    __store.boardels.n1.w = 150;
    __store.boardels.n1.h = 60;
    __emit('boardels');
  });
  await settle(p);
  a = await box('n1');
  await p.mouse.dblclick(a.x + 30, a.y + 30);
  await settle(p);
  console.log(
    'editor open',
    !!(await p.$('.inl.rich[contenteditable]')),
    await p.evaluate(() => document.querySelector('dialog').open),
  );
  console.log('grew', await p.evaluate(() => +document.querySelector('g.editing rect').getAttribute('width')));
  await p.fill('.inl.rich', 'Edited inline, with enough words to need a bigger box while typing');
  await p.keyboard.press('Control+Enter');
  await settle(p);
  console.log(
    'after inline',
    JSON.stringify(await note('n1')),
    'dialog open',
    await p.evaluate(() => document.querySelector('dialog').open),
  );
  // 5b. keyboard: select (dialog opens), close it, arrow keys move the box
  a = await box('n1');
  await p.mouse.click(a.x + 30, a.y + 30);
  await settle(p);
  await p.keyboard.press('Escape');
  await settle(p);
  await p.keyboard.press('ArrowRight');
  await p.keyboard.press('Shift+ArrowDown');
  await settle(p);
  console.log('keyboard move', JSON.stringify((await note('n1')).slice(0, 2)));
  // two presses before the first is saved both count, and the way back leaves the box where it was
  const press = (keys) =>
    p.evaluate(
      (list) =>
        list.forEach((key) => document.body.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }))),
      keys,
    );
  await press(['ArrowRight', 'ArrowDown']);
  await p.waitForFunction(() => __store.boardels.n1.y === 69);
  await settle(p);
  console.log('two quick presses', JSON.stringify((await note('n1')).slice(0, 2)));
  await press(['ArrowLeft', 'ArrowUp']);
  await p.waitForFunction(() => __store.boardels.n1.y === 61);
  await settle(p);
  console.log('and back', JSON.stringify((await note('n1')).slice(0, 2)));
  // 6. Alt+Shift drag copies
  c = await box('n2');
  await drag(c.x + 40, c.y + 20, 0, 160 * k, ['Alt', 'Shift']);
  console.log(
    'copy',
    JSON.stringify(
      await p.evaluate(() =>
        Object.values(__store.boardels)
          .filter((e) => e.copyOf)
          .map((e) => [e.text, e.copyOf]),
      ),
    ),
    'link',
    await p.evaluate(() => Object.values(__store.boardels).some((e) => e.type === 'link' && e.label === 'copy of')),
  );
  // 7. item resize keeps its place when it is moved again
  let it = await box('i1');
  await drag(it.x + it.width - 7, it.y + it.height - 7, 40 * k, 30 * k, ['ControlOrMeta']);
  it = await box('i1');
  await drag(it.x + 30, it.y + 15, 50 * k, 0, ['ControlOrMeta']);
  console.log(
    'item layout',
    JSON.stringify(
      await p.evaluate(() => {
        const l = __store.layout.t1_i1;
        return [l.x, l.y, l.w, l.h];
      }),
    ),
  );
  // 8. table view: headers with no rows, add a row, hide it, undo
  await p.goto('file://' + OUT + '/index.html#pages');
  await settle(p);
  console.log(
    'headers',
    await p.$$eval('.tview th', (x) => x.map((y) => y.textContent).join('|')),
    'empty',
    await p.textContent('.tview td.empty'),
  );
  await p.click('button:text-is("Add row")');
  await p.fill('#f_name', 'Policy A');
  await p.click('dialog button[type=submit]');
  await settle(p);
  await p.click('button:text-is("Add row")');
  await p.fill('#f_name', 'Policy B');
  await p.click('dialog button[type=submit]');
  await settle(p);
  console.log('rows', await p.$$eval('.tview tbody tr', (x) => x.map((y) => y.children[1].textContent)));
  await p.click('.tview tbody tr:nth-child(2) button:text-is("\u2191")');
  await settle(p);
  console.log('reordered', await p.$$eval('.tview tbody tr', (x) => x.map((y) => y.children[1].textContent)));
  await p.click('.tview tbody tr:nth-child(1) button:text-is("Remove")');
  await settle(p);
  console.log(
    'taken off',
    await p.$$eval('.tview tbody tr', (x) => x.map((y) => y.children[1].textContent)),
    await p.textContent('#toast'),
  );
  await p.click('#toast button:text-is("Undo")');
  await settle(p);
  console.log('undone', await p.$$eval('.tview tbody tr', (x) => x.length));
  // 9. Alt-drag a row out of the table: it becomes a card on the Board, taken off the table
  const hd = await (await p.$('.tview tbody tr:nth-child(1) .rh')).boundingBox();
  await p.keyboard.down('Alt');
  await p.mouse.move(hd.x + 4, hd.y + 4);
  await p.mouse.down();
  await p.mouse.move(hd.x + 300, hd.y - 400, { steps: 6 });
  await p.mouse.up();
  await p.keyboard.up('Alt');
  await settle(p);
  console.log(
    'moved out',
    await p.$$eval('.tview tbody tr', (x) => x.length),
    await p.evaluate(() => Object.values(__store.layout).length),
    await p.textContent('#toast'),
  );
  // 10. Kanban: drag a card to the Doing column, in the Kanban view (Canvas shows the cards as free boxes)
  await p.evaluate(() => __kbc.setMode('p1', 'kanban'));
  await p.waitForSelector('.kcol[data-stage="Doing"]');
  await settle(p);
  const card = await (await p.$('.kcard[data-id="pl1"]')).boundingBox(),
    col = await (await p.$('.kcol[data-stage="Doing"]')).boundingBox();
  await p.mouse.move(card.x + 20, card.y + 10);
  await p.mouse.down();
  await p.mouse.move(col.x + 30, col.y + 30, { steps: 6 });
  await p.mouse.up();
  await settle(p);
  console.log('stage', await p.evaluate(() => __store.plans.pl1.stage));
  console.log(
    'items',
    await p.evaluate(() =>
      JSON.stringify(Object.values(__store.items).map((o) => [o.name, 'updatedAt' in o, '_home' in o])),
    ),
  );
  console.log(
    'saved _home',
    await p.evaluate(() =>
      Object.keys(__store).reduce(
        (n, c) => n + Object.values(__store[c]).filter((o) => o && typeof o === 'object' && '_home' in o).length,
        0,
      ),
    ),
  );
  console.log('errors', errs);
  await b.close();
})();
