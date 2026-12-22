// The Pages and elements panel: finding what exists, and putting it on this canvas.
const { chromium, out: OUT, loaded, settle } = require('./pw.cjs');
const fs = require('fs');
(async () => {
  fs.writeFileSync(
    OUT + '/index.html',
    fs
      .readFileSync(require('path').join(__dirname, '..', 'app', 'index.html'), 'utf8')
      .replace('<script>', '<script src="mock.js"></script><script>'),
  );
  const b = await chromium.launch({ executablePath: process.env.CHROME || undefined });
  const errs = [];
  const start = async (viewport, touch) => {
    const ctx = await b.newContext({ viewport, hasTouch: touch, isMobile: touch });
    const p = await ctx.newPage();
    p.on('pageerror', (e) => errs.push(e.message));
    p.on('console', (m) => {
      if (m.type() === 'error') errs.push(m.text());
    });
    await p.addInitScript(() => localStorage.setItem('rb.guide', '1'));
    await p.goto('file://' + OUT + '/index.html#overview');
    if (touch) await p.waitForFunction(() => /^#overview-t/.test(location.hash) && !!document.querySelector('#tkTop'));
    else await loaded(p);
    await p.evaluate(() => {
      const S = __store,
        note = (container, text, x, y) => ({ topic: 't1', type: 'note', container, text, x, y });
      S.containers = {
        c0: { topic: 't1', name: 'Ideas canvas', kind: 'board', filter: {} },
        c1: { topic: 't1', name: 'Details canvas', kind: 'board', filter: {} },
      };
      S.boardels = { a: note('c0', 'A **bold** idea\nwith more', 40, 80), b: note('c1', 'Elsewhere', 1400, 1200) };
      S.items.i2 = { topic: 't1', kind: 'framework', ref: 'F2', name: 'ISO 27001', status: 'official' };
      for (let i = 3; i < 15; i++)
        S.items['i' + i] = { topic: 't1', kind: 'term', ref: 'T' + i, name: 'Term ' + i, status: 'not checked' };
      S.layout = { t1_c0_i1: { topic: 't1', item: 'i1', container: 'c0', x: 340, y: 80 } };
      S.placements = {};
      S.pages = {
        p1: { topic: 't1', name: 'Ideas', containers: ['c0'], at: 1 },
        p2: { topic: 't1', name: 'Details', parent: 'p1', containers: ['c1'], at: 2 },
      };
      ['items', 'containers', 'boardels', 'layout', 'placements', 'pages'].forEach(__emit);
    });
    await p.waitForFunction(
      () => {
        if (document.querySelector('#view svg.board .drag[data-id="a"]')) return true;
        location.hash = '#pages-tt1-pp1';
        return false;
      },
      null,
      { polling: 500 },
    );
    await settle(p);
    return { ctx, p };
  };
  // Found and read in one step: $$eval finds first and reads after, so a redraw in between left it
  // reading removed rows, whose innerText has no space before the count ("Terms5").
  const rows = (p) =>
    p.evaluate(() =>
      [...document.querySelectorAll('#tkSide .tk-brlist :is(.tk-brhead h3,.tk-brrow)')]
        .map((e) => {
          const t = e.querySelector('.tk-brt'),
            s = e.querySelector('.tk-brsub'),
            end = e.querySelector('.tk-bradd[data-k^="add:"]')
              ? ' [+]'
              : e.querySelector('.tk-brhere, .tk-broff')
                ? ' [here]'
                : '';
          return (t ? t.textContent + ' (' + s.textContent + ')' : e.innerText.trim().replace(/\s+/g, ' ')) + end;
        })
        .join(' | '),
    );
  const isOpen = (p) => p.evaluate(() => !!document.querySelector('#tkSide'));
  const layouts = (p) => p.evaluate(() => Object.keys(__store.layout).sort().join(', '));
  const inView = (p, id) =>
    p.$eval('#view .drag[data-id="' + id + '"] rect', (g) => {
      const r = g.getBoundingClientRect(),
        side = document.querySelector('#tkSide'),
        floor = side && innerWidth < 768 ? side.getBoundingClientRect().top : innerHeight;
      return r.left >= 0 && r.right <= innerWidth && r.top >= 0 && r.bottom <= floor;
    });

  // ---------- computer ----------
  let { ctx, p } = await start({ width: 1280, height: 800 }, false);
  console.log('closed at first', !(await isOpen(p)));
  await p.click('#tkRail [data-browse]');
  await settle(p);
  console.log(
    'the rail opens it',
    await isOpen(p),
    'typing goes to',
    await p.evaluate(() => document.activeElement.id),
  );
  console.log(await rows(p));
  console.log(
    'the canvas makes room',
    await p.evaluate(
      () =>
        document.querySelector('#view .boardwrap').getBoundingClientRect().left >=
        document.querySelector('#tkSide').getBoundingClientRect().right,
    ),
  );

  // ---------- adding ----------
  const before = await p.evaluate(() => JSON.stringify(__store.items.i2));
  await p.click('#tkSide [aria-label="Add ISO 27001 to this canvas"]');
  await p.waitForSelector('#view .drag[data-id="i2"]');
  await settle(p);
  console.log('added', await layouts(p), 'in view', await inView(p, 'i2'));
  console.log('says', await p.$eval('#toast span', (e) => e.textContent));
  console.log('focus stays on its row', await p.evaluate(() => document.activeElement.getAttribute('data-k')));
  console.log('the item is unchanged', (await p.evaluate(() => JSON.stringify(__store.items.i2))) === before);
  await p.click('#toast button');
  await p.waitForFunction(() => !__store.layout.t1_c0_i2 && !document.querySelector('#view .drag[data-id="i2"]'));
  console.log('undone', await layouts(p));

  // ---------- dragging ----------
  const drag = async (drop) => {
    const r = await p.locator('#tkSide [data-drag="i2"]').boundingBox();
    await p.mouse.move(r.x + 30, r.y + 12);
    await p.mouse.down();
    await p.mouse.move(700, 400, { steps: 4 });
    await p.mouse.move(900, 500);
    await drop();
    await settle(p);
  };
  await drag(async () => {
    console.log(
      'dragging',
      await p.$eval('#tkBrGhost', (e) => e.textContent + (e.classList.contains('on') ? ', over the canvas' : '')),
    );
    await p.keyboard.press('Escape');
    await p.mouse.up();
  });
  console.log('Escape drops nothing', await layouts(p), 'panel still open', await isOpen(p));
  await drag(() => p.mouse.up());
  await p.waitForSelector('#view .drag[data-id="i2"]');
  await settle(p);
  const mid = await p.$eval('#view .drag[data-id="i2"] rect', (g) => {
    const r = g.getBoundingClientRect();
    return Math.abs(r.left + r.width / 2 - 900) < 4 && Math.abs(r.top + r.height / 2 - 500) < 4;
  });
  console.log('dropped where the pointer was', mid, await layouts(p));

  // ---------- sub-elements ----------
  await p.evaluate(() => {
    Object.assign(__store.items.i4, { parent: 'i3', at: 2 });
    Object.assign(__store.items.i5, { parent: 'i3', at: 1 });
    __emit('items');
  });
  await p.waitForSelector('#tkSide [data-k="a:i3"]');
  console.log('parts wait inside', await p.$$eval('#tkSide [data-el="i4"],#tkSide [data-el="i5"]', (x) => x.length));
  await p.click('#tkSide [data-k="a:i3"]');
  console.log(
    'Term 3 holds',
    await p.$$eval('#tkSide li ul [data-el] .tk-brt', (x) => x.map((e) => e.textContent).join(', ')),
  );

  // ---------- going there ----------
  await p.click('#tkSide [data-k="e:b"]');
  await p.waitForSelector('#view .drag[data-id="b"]');
  await settle(p);
  console.log('went to', await p.evaluate(() => location.hash), 'in view', await inView(p, 'b'));
  /* 150 terms: the rest is drawn by itself as the panel scrolls, and no button is needed */
  await p.evaluate(() => {
    for (let i = 20; i < 156; i++) __store.items['x' + i] = { topic: 't1', kind: 'term', name: 'Word ' + i };
    __emit('items');
  });
  const terms = () => p.$$eval('#tkSide [data-el^="i"],#tkSide [data-el^="x"]', (x) => x.length);
  await p.waitForFunction(() => document.querySelector('#tkSide .growend'));
  const drawn = await terms();
  await p.waitForFunction(() => {
    const e = document.querySelector('#tkSide .growend');
    if (e) e.scrollIntoView();
    return !e;
  });
  console.log('a long group grows by itself', drawn < (await terms()), await terms(), 'items listed');
  await p.evaluate(() => {
    for (let i = 20; i < 156; i++) delete __store.items['x' + i];
    __emit('items');
  });

  // ---------- finding ----------
  await p.fill('#tkSideQ', 'term 1');
  console.log('find "term 1":', await rows(p));
  await p.fill('#tkSideQ', 'zzz');
  console.log(await p.$eval('.tk-brhint', (e) => e.textContent));
  await p.press('#tkSideQ', 'Escape');
  console.log('Escape empties the search', (await p.inputValue('#tkSideQ')) === '', 'open', await isOpen(p));
  await p.press('#tkSideQ', 'Escape');
  await settle(p);
  console.log('Escape again closes it', !(await isOpen(p)));
  console.log('focus goes back to', await p.evaluate(() => document.activeElement.getAttribute('aria-label')));

  // ---------- pages ----------
  await p.keyboard.press('b');
  await settle(p);
  await p.click('#tkSide [data-id="p1"] .tk-brarrow');
  console.log('closed page', await p.$$eval('#tkSide [data-ctx="navpage"]', (x) => x.length), 'page listed');
  await p.click('#tkSide [data-id="p1"] .tk-brarrow');
  await p.click('#tkSide [aria-label="Add a page inside Ideas"]');
  await p.fill('#dlg input', 'Costs');
  await p.click('#dlg .btn.primary');
  await p.waitForFunction(() => Object.values(__store.pages).some((x) => x.name === 'Costs' && x.parent === 'p1'));
  await p.waitForFunction(
    () => (document.querySelector('#tkSide [aria-current="page"]') || {}).textContent === 'Costs',
  );
  await settle(p);
  console.log('new page inside Ideas', await p.$eval('#tkSide [aria-current="page"]', (e) => e.textContent));
  await p.click('#tkSide [data-id="p2"] .tk-brname', { button: 'right' });
  /* only the rows this panel needs, so a row another feature adds changes nothing here */
  const menu = await p.$$eval('#ctxmenu [role="menuitem"]', (x) => x.map((e) => e.textContent).join(', '));
  console.log(
    'page menu has',
    ['Open', 'Rename', 'New subpage', 'Copy to', 'Move to', 'Move up'].filter((t) => menu.includes(t)).join(', '),
  );
  await p.keyboard.press('Escape');
  console.log('remembered on a computer', await p.evaluate(() => localStorage.getItem('rb.browse')));
  await ctx.close();

  // ---------- phone ----------
  ({ ctx, p } = await start({ width: 390, height: 844 }, true));
  await p.tap('#tkMenuBtn');
  await p.tap('#tkMenuBrowse');
  await settle(p);
  console.log('phone menu opens it', await isOpen(p));
  await p.tap('#tkSide [aria-label="Add ISO 27001 to this canvas"]');
  await p.waitForSelector('#view .drag[data-id="i2"]');
  await settle(p);
  console.log('phone added', await layouts(p), 'seen above the panel', await inView(p, 'i2'), 'open', await isOpen(p));
  console.log(
    'small targets',
    await p.$$eval('#tkSide button', (x) => x.filter((e) => e.getBoundingClientRect().height < 36).length),
    'sideways',
    await p.evaluate(() => document.documentElement.scrollWidth > innerWidth),
  );
  await p.tap('#tkSide [data-k="e:b"]');
  await p.waitForSelector('#view .drag[data-id="b"]');
  await settle(p);
  console.log(
    'phone went to',
    await p.evaluate(() => location.hash),
    'in view',
    await inView(p, 'b'),
    'closed',
    !(await isOpen(p)),
  );
  await p.tap('#tkToolsBtn');
  await p.tap('#tkStrip [aria-label="Add existing"]');
  await settle(p);
  console.log('Tools opens it', await isOpen(p));
  await b.close();
  console.log('errors', errs.length ? errs.join(' / ') : 'none');
})();
