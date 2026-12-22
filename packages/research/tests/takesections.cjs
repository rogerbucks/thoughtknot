// Document view, filtered canvases, sections and pages: taking off keeps things, and so does deleting a section or page.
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
        el = (o) => Object.assign({ topic: 't1', container: 'c0' }, o);
      S.items.i2 = { topic: 't1', kind: 'framework', ref: 'F2', name: 'ISO 27001', status: 'official' };
      S.containers = {
        c0: { topic: 't1', name: 'Ideas canvas', kind: 'board', filter: {} },
        c1: { topic: 't1', name: 'Frameworks canvas', kind: 'board', filter: { kind: 'framework' } },
        c2: { topic: 't1', name: 'Frameworks table', kind: 'table', filter: { kind: 'framework' } },
        c3: { topic: 't1', name: 'Sub canvas', kind: 'board', filter: {} },
      };
      S.boardels = {
        a: el({ type: 'note', text: 'First', x: 40, y: 200 }),
        d: el({ type: 'note', text: 'Second', x: 40, y: 380 }),
        k: el({ type: 'ink', pts: [1, 1, 20, 20], w: 3 }),
        l: el({ type: 'link', from: 'a', to: 'd', label: 'leads to' }),
      };
      S.layout = {
        t1_c1_i1: { topic: 't1', item: 'i1', container: 'c1', x: 40, y: 200 },
        t1_c1_i2: { topic: 't1', item: 'i2', container: 'c1', x: 440, y: 200 },
      };
      S.placements = {};
      S.pages = {
        p1: { topic: 't1', name: 'Ideas', containers: ['c0'], at: 1 },
        p2: { topic: 't1', name: 'Frameworks', containers: ['c1', 'c2'], at: 2 },
        p3: { topic: 't1', name: 'Inside', parent: 'p1', containers: ['c3'], at: 1 },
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
  const says = (p) => p.$eval('#toast span', (e) => e.textContent);
  const undo = async (p) => {
    await p.click('#toast button');
    await settle(p);
  };
  const page = async (p, id) => {
    await p.click('#tkSide [data-k="p:' + id + '"]');
    await p.waitForFunction((x) => location.hash.indexOf('-p' + x) > 0, id);
    await settle(p);
  };
  const list = (p, sel) =>
    p.$$eval(sel, (x) => x.map((e) => e.innerText.trim().replace(/\s*\n\s*/g, ', ')).join(' | '));
  const del = async (p, key) => {
    await p.click('#tkSide [data-k="more:' + key + '"]');
    await p.waitForSelector('#tkBrMenu:popover-open');
    const t = await list(p, '#tkBrMenu');
    await p.click('#tkBrMenu .tk-danger');
    return t;
  };

  // ---------- Document view ----------
  let { ctx, p } = await start({ width: 1280, height: 800 }, false);
  await p.click('#tkTop [data-mode="document"]');
  await p.waitForSelector('.tk-docel[data-id="a"]');
  await p.hover('.tk-docel[data-id="a"]');
  await p.click('.tk-docel[data-id="a"] [aria-label="Remove note First from this page"]');
  await p.waitForFunction(() => __store.boardels.a.container === 'main');
  await p.waitForSelector('.tk-docel[data-id="a"]', { state: 'detached' });
  console.log('Document:', await says(p));
  await undo(p);
  await p.waitForSelector('.tk-docel[data-id="a"]');
  console.log('undone', await p.evaluate(() => __store.boardels.a.container));

  // ---------- a canvas that shows items by a filter, and a table ----------
  await p.keyboard.press('b');
  await p.waitForSelector('#tkSide');
  console.log('sections', await list(p, '#tkSide [data-sec]'));
  await page(p, 'p2');
  await p.waitForSelector('#view .drag[data-id="i2"]');
  await p.click('#tkSide [data-el="i2"] .tk-broff');
  await p.waitForSelector('#view .drag[data-id="i2"]', { state: 'detached' });
  await settle(p);
  console.log(
    'off a filtered canvas',
    await p.evaluate(() => __store.containers.c1.hidden.join() + ' ' + !!__store.items.i2),
  );
  await p.click('#tkSide [data-el="i2"] [aria-label^="Add "]');
  await p.waitForSelector('#view .drag[data-id="i2"]');
  await settle(p);
  console.log(
    'back in its place',
    await p.evaluate(() => __store.containers.c1.hidden.length + ' ' + __store.layout.t1_c1_i2.x),
  );

  // ---------- sections ----------
  await p.click('#tkSide [data-sec="c2"] .tk-broff');
  await p.waitForFunction(() => __store.pages.p2.containers.join() === 'c1');
  await settle(p);
  console.log('the table is off the page', await list(p, '#tkSide [data-sec="c2"]'));
  await p.click('#tkSide [data-sec="c2"] [aria-label^="Add "]');
  await p.waitForFunction(() => __store.pages.p2.containers.join() === 'c1,c2');
  await settle(p);
  console.log('and back', await list(p, '#tkSide [data-sec="c2"]'));
  console.log('menu', await del(p, 'c2'));
  await p.waitForFunction(() => !__store.containers.c2);
  await settle(p);
  console.log(
    await says(p),
    await p.evaluate(() => __store.pages.p2.containers.join() + ' items ' + !!__store.items.i2),
  );
  await undo(p);
  await p.waitForFunction(() => !!__store.containers.c2 && __store.pages.p2.containers.length === 2);

  // ---------- pages ----------
  await page(p, 'p1');
  console.log('menu', await del(p, 'p1'));
  await p.waitForFunction(() => !__store.pages.p1);
  await settle(p);
  console.log(await says(p));
  console.log(
    'kept',
    await p.evaluate(() => {
      const E = __store.boardels;
      return ['a', 'd', 'l', 'k'].map((x) => x + ' ' + (E[x] ? E[x].container : 'gone')).join(', ');
    }),
    'its canvas',
    await p.evaluate(() => !!__store.containers.c0),
    'the sub-page moves up',
    await p.evaluate(() => JSON.stringify(__store.pages.p3.parent)),
  );
  console.log(
    'placements left',
    await p.evaluate(() => Object.values(__store.placements).filter((x) => x.page === 'p1').length),
  );
  await undo(p);
  await p.waitForFunction(() => !!__store.pages.p1 && __store.boardels.a.container === 'c0' && !!__store.boardels.k);
  console.log('undone', await p.evaluate(() => __store.pages.p3.parent + ' ' + !!__store.containers.c0));
  await ctx.close();

  // ---------- phone ----------
  ({ ctx, p } = await start({ width: 390, height: 844 }, true));
  await p.evaluate(() => (location.hash = '#pages-tt1-pp2'));
  await p.waitForSelector('#view .drag[data-id="i2"]');
  await p.click('#tkMenuBtn');
  await p.click('#tkMenuBrowse');
  await p.waitForSelector('#tkSide');
  await p.tap('#tkSide [data-sec="c2"] .tk-broff');
  await p.waitForFunction(() => __store.pages.p2.containers.join() === 'c1');
  await settle(p);
  console.log('phone', await list(p, '#tkSide [data-sec="c2"]'));
  await ctx.close();
  await b.close();
  console.log('errors', errs.length ? errs.join(' / ') : 'none');
})();
