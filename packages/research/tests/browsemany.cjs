// The Pages and notes panel, several at once: pick rows, then drag, add or take them off together.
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
      S.boardels = { a: note('c0', 'A bold idea', 40, 80), b: note('c1', 'Elsewhere', 400, 200) };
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
  const picked = (p) => p.$$eval('#tkSide .tk-brpicked .tk-brt', (x) => x.map((e) => e.textContent).join(', '));
  const bar = (p) => p.$$eval('#tkSide .tk-brbar > *', (x) => x.map((e) => e.textContent).join(' | '));
  const lays = (p) => p.evaluate(() => Object.keys(__store.layout).sort().join(' '));
  const wait = (p, n) => p.waitForFunction((k) => Object.keys(__store.layout).length === k, n);
  const row = (id) => '#tkSide [data-k="e:' + id + '"]';

  // ---------- computer ----------
  let { ctx, p } = await start({ width: 1280, height: 1000 }, false);
  await p.keyboard.press('b');
  await p.waitForSelector(row('i2'));
  await p.click(row('i2'), { modifiers: ['ControlOrMeta'] });
  console.log('Ctrl and a press picks', await picked(p), '/', await bar(p));
  await p.click(row('i4'));
  await p.click(row('i6'), { modifiers: ['Shift'] });
  console.log('Shift picks a run', await picked(p), '/', await bar(p));
  await p.click(row('i5'));
  console.log('a second press drops one', await picked(p));
  await p.click('.tk-brbar .primary');
  await wait(p, 4);
  await settle(p);
  console.log('added', await lays(p), '/', await p.textContent('#toast'));
  const places = await p.evaluate(() =>
    ['t1_c0_i2', 't1_c0_i4', 't1_c0_i6'].map((k) => __store.layout[k].x + ' ' + __store.layout[k].y),
  );
  console.log('none on another', new Set(places).size === 3);
  console.log('picking is over', (await p.$$('.tk-brpicked')).length, await p.isHidden('.tk-brbar'));
  await p.click('#toast button');
  await wait(p, 1);
  console.log('one Undo takes them all back', await lays(p));
  await settle(p);

  // ---------- the drag ----------
  await p.click(row('i7'), { modifiers: ['ControlOrMeta'] });
  await p.click(row('i8'));
  await p.click(row('b'));
  await p.hover(row('i8'));
  await p.mouse.down();
  await p.mouse.move(700, 400, { steps: 4 });
  await p.mouse.move(900, 500);
  console.log('dragging', await p.textContent('#tkBrGhost'));
  await p.mouse.up();
  await wait(p, 4);
  await settle(p);
  console.log('dropped', await lays(p));
  const first = await p.$eval('#view .drag[data-id="i7"] rect', (g) => {
    const r = g.getBoundingClientRect();
    return Math.abs(r.left + r.width / 2 - 900) < 4 && Math.abs(r.top + r.height / 2 - 500) < 4;
  });
  console.log('the first one is where the pointer was', first);
  /* Escape must end a drag also after the panel has been closed and opened again */
  await p.click('#tkSide [aria-label="Close"]');
  await p.waitForFunction(() => !document.querySelector('#tkSide'));
  await p.click('#tkRail [data-browse]');
  await p.click(row('i9'), { modifiers: ['ControlOrMeta'] });
  await p.hover(row('i10'));
  await p.mouse.down();
  await p.mouse.move(700, 400, { steps: 4 });
  console.log('a row that is not picked goes alone', await p.textContent('#tkBrGhost'));
  await p.keyboard.press('Escape');
  await p.mouse.move(720, 420, { steps: 3 });
  await p.mouse.up();
  await settle(p);
  console.log('still picked', await picked(p));

  // ---------- taking off ----------
  await p.click(row('i7'));
  await p.click(row('b'));
  console.log('both can be done', await bar(p));
  await p.click('.tk-brbar button:text("Remove")');
  await wait(p, 2);
  console.log('taken off together', await lays(p), '/', await p.textContent('#toast'));
  console.log('the note is kept', await p.evaluate(() => __store.boardels.b.text));
  await settle(p);

  // ---------- Escape and the keyboard ----------
  await p.click('#tkBrPick');
  console.log('Select', await p.getAttribute('#tkBrPick', 'aria-pressed'), '/', await p.textContent('.tk-brhint'));
  await p.focus(row('i3'));
  await p.keyboard.press('Enter');
  console.log('Enter picks', await picked(p), await p.getAttribute(row('i3'), 'aria-pressed'));
  await p.keyboard.press('Escape');
  await p.waitForFunction(() => !document.querySelector('.tk-brpicked'));
  console.log('Escape ends picking', await p.isVisible('#tkSide'));
  await p.keyboard.press('Escape');
  await p.waitForFunction(() => !document.querySelector('#tkSide'));
  console.log('and then closes the panel', true);
  await ctx.close();

  // ---------- phone ----------
  ({ ctx, p } = await start({ width: 390, height: 844 }, true));
  await p.click('#tkMenuBtn');
  await p.click('#tkMenuBrowse');
  await p.tap('#tkBrPick');
  await p.tap(row('i2'));
  await p.tap(row('i3'));
  console.log('phone', await bar(p));
  console.log(
    'big enough',
    await p.$$eval('.tk-brbar button,#tkBrPick', (x) => x.every((e) => e.offsetHeight >= 44)),
    'no sideways scroll',
    await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
  );
  await p.tap('.tk-brbar .primary');
  await wait(p, 3);
  console.log('added', await lays(p));
  await ctx.close();
  console.log('errors', errs.length ? errs.join(' | ') : 'none');
  await b.close();
})().catch((e) => {
  console.log('CRASH', e.message);
  process.exit(1);
});
