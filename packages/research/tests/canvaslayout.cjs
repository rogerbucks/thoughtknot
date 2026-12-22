// Page model step 1: each page keeps its own Canvas arrangement. The same board on two pages, moved on one.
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
  const ctx = await b.newContext({ viewport: { width: 1280, height: 800 } });
  const p = await ctx.newPage();
  p.on('pageerror', (e) => errs.push(e.message));
  p.on('console', (m) => {
    if (m.type() === 'error') errs.push(m.text());
  });
  await p.addInitScript(() => localStorage.setItem('rb.guide', '1'));
  await p.goto('file://' + OUT + '/index.html#overview');
  await loaded(p);
  await p.evaluate(() => {
    const S = __store,
      note = (text, x, y) => ({ topic: 't1', type: 'note', container: 'c0', text, x, y });
    S.containers = { c0: { topic: 't1', name: 'Ideas', kind: 'board', filter: {} } };
    S.items = { i1: { topic: 't1', kind: 'framework', name: 'Plan', status: 'not checked' } };
    S.boardels = { a: note('First', 40, 80), b: note('Second', 340, 240) };
    S.layout = { t1_c0_i1: { topic: 't1', item: 'i1', container: 'c0', x: 640, y: 80 } };
    S.pages = {
      p1: { topic: 't1', name: 'Ideas', containers: ['c0'], at: 1 },
      p2: { topic: 't1', name: 'Same board', containers: ['c0'], at: 2 },
    };
    ['containers', 'items', 'boardels', 'layout', 'pages'].forEach(__emit);
  });
  const open = (pid) =>
    p.waitForFunction(
      (h) => {
        if (location.hash === h && document.querySelector('#view svg.board .drag[data-id="b"]')) return true;
        location.hash = h;
        return false;
      },
      '#pages-tt1-p' + pid,
      { polling: 500 },
    );
  await open('p1');
  await settle(p);
  const drawn = (id) =>
    p.$eval(`#view .drag[data-id="${id}"]`, (g) =>
      /translate\(([-\d.]+) ([-\d.]+)\)/.exec(g.getAttribute('transform')).slice(1).map(Number).join(),
    );
  const all = async () => [await drawn('a'), await drawn('b'), await drawn('i1')].join(' | ');
  const board = () =>
    p.evaluate(() => {
      const B = __store.boardels,
        L = __store.layout.t1_c0_i1;
      return [B.a.x, B.a.y, B.b.x, B.b.y, B.b.w || '-', L.x, L.y].join();
    });
  const lay = (id) =>
    p.evaluate((i) => {
      const r = (__store.layouts || {})['lo-p1-canvas-' + i];
      return r ? [r.page, r.view, r.el.c, r.el.id, r.x, r.y, r.by].join() : 'none';
    }, id);
  const at = (id, dx, dy) =>
    p.$eval(
      `#view .drag[data-id="${id}"] rect`,
      (g, d) => {
        const r = g.getBoundingClientRect();
        return { x: r.left + (d[0] < 0 ? r.width + d[0] : d[0]), y: r.top + d[1] };
      },
      [dx, dy],
    );
  const drag = async (q, dx, dy) => {
    await p.keyboard.down('Control');
    await p.mouse.move(q.x, q.y);
    await p.mouse.down();
    await p.mouse.move(q.x + dx / 2, q.y + dy / 2, { steps: 3 });
    await p.mouse.move(q.x + dx, q.y + dy, { steps: 3 });
    await p.mouse.up();
    await p.keyboard.up('Control');
  };
  const k = await p.$eval('#view svg.board', (s) => s.getScreenCTM().a);

  console.log('nothing moves at the start', await all());
  // a move on this page's Canvas goes to the page's layout, and the board keeps its place
  await drag(await at('a', 50, 12), 100 * k, 40 * k);
  await p.waitForFunction(() => __cpl.place('a').join() === '140,120');
  await drag(await at('i1', 50, 12), 60 * k, 0);
  await p.waitForFunction(() => __cpl.place('i1').join() === '700,80');
  await settle(p);
  console.log('moved on the first page', await all());
  console.log('its layouts', await lay('a'), '/', await lay('i1'));
  console.log('the board keeps', await board());
  // a resize: the place is the page's, the size is the note's
  await drag(await at('b', -1, 20), 80 * k, 0);
  await p.waitForFunction(() => !!__store.boardels.b.w);
  await settle(p);
  console.log('resized', await lay('b'), '/', await board());
  await p.keyboard.press('Escape');
  await p.keyboard.press('Control+z');
  await p.waitForFunction(() => !__store.boardels.b.w);
  await settle(p);
  console.log('undone', await lay('b'), '/', await board());

  // the same board on another page keeps the board's places
  await open('p2');
  await settle(p);
  console.log('on the second page', await all());
  await open('p1');
  await settle(p);
  console.log('back on the first', await all());

  // the way back: reading the board's places again needs no change to the data
  await p.evaluate(() => {
    __cpl.cfg.on = false;
    __cpl.redraw();
  });
  await settle(p);
  console.log('switched off', await all());
  await p.evaluate(() => {
    __cpl.cfg.on = true;
    __cpl.redraw();
  });
  await settle(p);
  console.log('switched on', await all());
  console.log(errs.length ? 'errors: ' + errs.join(' | ') : 'no page errors');
  await b.close();
})();
