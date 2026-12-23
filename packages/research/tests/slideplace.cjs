// Moving things on a slide: a whole thing or one part, by mouse, keys, buttons and finger, with Undo.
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
    await p.addInitScript(() => {
      localStorage.setItem('rb.guide', '1');
      if (!localStorage.getItem('rb.user')) localStorage.setItem('rb.user', JSON.stringify({}));
    });
    await p.goto('file://' + OUT + '/index.html#overview');
    if (touch) await p.waitForFunction(() => /^#overview-t/.test(location.hash) && !!document.querySelector('#tkTop'));
    else await loaded(p);
    await p.evaluate(() => {
      const S = __store,
        note = (text, x, y) => ({ topic: 't1', type: 'note', container: 'c0', text, x, y });
      const long = (n) =>
        Array.from({ length: n }, (_, i) => 'Sentence ' + (i + 1) + ' says one plain thing.').join(' ');
      S.containers = {
        c0: { topic: 't1', name: 'Review canvas', kind: 'board', filter: {} },
        c1: { topic: 't1', name: 'Scores', kind: 'table', filter: { kind: 'control' } },
      };
      S.boardels = {
        a: note('Three contracts end next year, so one decision covers all of them.', 40, 80),
        m: {
          topic: 't1',
          type: 'image',
          container: 'c0',
          name: 'A sea view',
          alt: 'The sea',
          nw: 40,
          nh: 20,
          x: 640,
          y: 80,
          w: 240,
          svg: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 40 20"><rect width="40" height="20" fill="#8fb3ea"/><rect y="12" width="40" height="8" fill="teal"/></svg>',
        },
        b: note('## What we need\n\n- Data stays in the country\n- A yearly audit\n- One bill for all teams', 40, 300),
        c: note('Local support desk', 340, 240),
        d: note('Exit terms agreed', 340, 420),
        g: { topic: 't1', type: 'group', container: 'c0', label: 'Nice to have', members: ['c', 'd'] },
        e: note(long(70), 40, 620),
        h: { topic: 't1', type: 'group', container: 'c0', label: 'Background', members: ['e'] },
      };
      S.layout = {};
      S.placements = {};
      ['a', 'm', 'b', 'c', 'd', 'e'].forEach(
        (id, i) =>
          (S.placements['pl-p1-' + id] = { topic: 't1', page: 'p1', el: { c: 'boardels', id }, section: '', at: i }),
      );
      for (let i = 1; i <= 24; i++)
        S.items['k' + i] = { topic: 't1', kind: 'control', name: 'Score ' + i, status: 'not checked' };
      __emit('items');
      S.pages = {
        p1: { topic: 't1', name: 'Provider review', containers: ['c0', 'c1'], at: 1 },
        p2: { topic: 't1', name: 'Next steps', parent: 'p1', containers: [], at: 2 },
      };
      ['containers', 'boardels', 'layout', 'placements', 'pages'].forEach(__emit);
    });
    await p.waitForFunction(
      () => {
        if (document.querySelector('#view svg.board .drag[data-id="b"]')) return true;
        location.hash = '#pages-tt1-pp1';
        return false;
      },
      null,
      { polling: 500 },
    );
    await settle(p);
    return { ctx, p };
  };
  const big = '.slides .big .slide',
    btn = (name) => '.slides button:text-is("' + name + '")',
    at = (id, more = '') => big + ' .sld-text [data-id="' + id + '"]' + more,
    point = at('b', ' li:not(.sld-gap):has-text("yearly")');
  /* where something is, in the slide's own units */
  const where = (p, sel) =>
    p.$eval(sel, (e) => {
      const f = e.closest('.slide').getBoundingClientRect(),
        r = e.getBoundingClientRect(),
        s = f.width / e.closest('.slide').offsetWidth;
      return [(r.left - f.left) / s, (r.top - f.top) / s, r.width / s, r.height / s].map(Math.round);
    });
  const spots = (p, id) =>
    p.evaluate((x) => {
      const r = __store.layouts && __store.layouts['lo-p1-slides-' + x];
      return ((r && r.spots) || []).map((q) => (q.h ? 'part ' + q.i + ' of ' + q.c : q.on) + ' ' + q.s);
    }, id);
  const near = (a, b, by = 3) => a.every((v, i) => Math.abs(v - b[i]) <= by);
  /* does something, then waits until the store has another version of the element's places */
  const saved = async (p, id, act) => {
    const get = (x) => JSON.stringify(((__store.layouts && __store.layouts['lo-p1-slides-' + x]) || {}).spots || []),
      was = await p.evaluate(get, id);
    await act();
    await p.waitForFunction(
      ([x, w]) => JSON.stringify(((__store.layouts && __store.layouts['lo-p1-slides-' + x]) || {}).spots || []) !== w,
      [id, was],
    );
    await settle(p);
  };
  /* where something is on the screen. A redraw can replace it between finding it and reading it: then it has no
     size, and it is looked for again. */
  const box = async (p, sel) => {
    await p.waitForSelector(sel);
    for (;;) {
      const r = await p
        .locator(sel)
        .first()
        .evaluate((e) => {
          const q = e.getBoundingClientRect();
          return { x: q.x, y: q.y, width: q.width, height: q.height };
        });
      if (r.width) return r;
      await settle(p);
    }
  };
  const drag = async (p, sel, dx, dy, keys) => {
    const r = await box(p, sel);
    const x = r.x + Math.min(20, r.width / 2),
      y = r.y + Math.min(10, r.height / 2);
    await p.mouse.move(x, y);
    await p.mouse.down();
    if (keys) await p.keyboard.down(keys);
    await p.mouse.move(x + dx / 2, y + dy / 2);
    await p.mouse.move(x + dx, y + dy);
    if (keys) await p.keyboard.up(keys);
    await p.mouse.up();
  };
  const undo = (p) => p.click('#toast button:text-is("Undo")');
  const words = (p) =>
    p.$$eval('.sld-thumb', (x) => x.map((t) => t.querySelector('button').getAttribute('aria-label')));

  // ---------- computer ----------
  let { ctx, p } = await start({ width: 1280, height: 900 }, false);
  await p.click('#tkTop [data-mode="slides"]');
  await p.waitForSelector(big);
  await settle(p);
  const cuts = JSON.stringify(await words(p)),
    page = await p.evaluate(() => JSON.stringify([__store.boardels, __store.placements])),
    a0 = await where(p, at('a')),
    b0 = await where(p, at('b')),
    c0 = await where(p, at('c'));
  const scale = await p.$eval(big, (e) => e.getBoundingClientRect().width / e.offsetWidth);
  await saved(p, 'a', () => drag(p, at('a'), 120 * scale, 200 * scale, 'Alt'));
  const a1 = await where(p, at('a'));
  console.log('a drag moves a whole note', near(a1, [a0[0] + 120, a0[1] + 200, a0[2], a0[3]]), await spots(p, 'a'));
  console.log(
    'nothing else moved',
    near(b0, await where(p, at('b'))) && near(c0, await where(p, at('c'))),
    '| the cuts stayed',
    cuts === JSON.stringify(await words(p)),
    '| the page did not change',
    page === (await p.evaluate(() => JSON.stringify([__store.boardels, __store.placements]))),
  );
  console.log(
    'the small slide shows it too',
    near(a1, await where(p, '.sld-thumb.on .sld-text [data-id="a"]'), 12),
    '| its words are read once',
    await p.$eval(big, (e) => (e.innerText.match(/Three contracts/g) || []).length),
  );
  await saved(p, 'a', () => undo(p));
  console.log('Undo puts it back', near(a0, await where(p, at('a'))));

  // ---------- one part ----------
  await p.click(point);
  await p.waitForSelector(btn('One part'));
  const li0 = await where(p, point),
    first = at('b', ' li:not(.sld-gap):has-text("country")'),
    f0 = await where(p, first);
  await p.click(point);
  await p.waitForSelector(big + ' .sld-part.on');
  await saved(p, 'b', () => drag(p, point, 300 * scale, 150 * scale, 'Alt'));
  console.log(
    'one list point moves alone',
    near(await where(p, point), [li0[0] + 300, li0[1] + 150, li0[2], li0[3]]),
    near(f0, await where(p, first)),
    await spots(p, 'b'),
  );
  const li1 = await where(p, point);
  await p.evaluate(() => {
    __store.boardels.b.text =
      '## What we need\n\n- One more point\n- Data stays in the country\n- A yearly audit\n- One bill';
    __emit('boardels');
  });
  await p.waitForSelector(at('b', ' li:has-text("One more point")'));
  await settle(p);
  console.log('it stays with its words when a point is added', near(li1, await where(p, point)));
  await p.click(btn('Whole'));
  await p.waitForSelector(btn('Whole') + '[aria-pressed=true]');
  await saved(p, 'b', () => drag(p, first, 60 * scale, 40 * scale, 'Alt'));
  console.log(
    'moving the whole takes the part along',
    near(await where(p, point), [li1[0] + 60, li1[1] + 40, li1[2], li1[3]]),
    await spots(p, 'b'),
  );
  await saved(p, 'b', () => p.click(btn('Back in place')));
  console.log('back in place', await spots(p, 'b'));

  // ---------- buttons, keys and the handle ----------
  await p.click(at('c'));
  await p.click(btn('Place'));
  await saved(p, 'c', () => p.click('.sld-spots [aria-label="Move to the bottom right"]'));
  const c1 = await where(p, at('c'));
  console.log('a button places it bottom right', Math.abs(c1[0] + c1[2] - 1216) < 4, Math.abs(c1[1] + c1[3] - 676) < 4);
  await saved(p, 'c', () => p.click(btn('Larger')));
  console.log('larger letters', await p.$eval(at('c'), (e) => parseFloat(getComputedStyle(e).fontSize).toFixed(1)));
  await saved(p, 'c', () => p.click(btn('Narrower')));
  console.log('narrower by 40', c1[2] - (await where(p, at('c')))[2]);
  await p.focus(at('c'));
  const c2 = await where(p, at('c'));
  await saved(p, 'c', async () => {
    for (const k of ['ArrowLeft', 'ArrowLeft', 'Shift+ArrowUp']) await p.keyboard.press(k);
  });
  const c3 = await where(p, at('c'));
  console.log(
    'the arrow keys move it',
    c3[0] - c2[0],
    c3[1] - c2[1],
    '| still slide',
    await p.getAttribute(big, 'aria-label'),
  );
  await saved(p, 'c', () => undo(p));
  console.log('keys pressed together are one Undo', near(c2, await where(p, at('c'))));
  const w0 = (await where(p, at('c')))[2],
    g = await box(p, '.sld-grip');
  await p.evaluate(() => {
    window.__log = [];
    const name = (e) => e && e.tagName + '.' + ((e.getAttribute && e.getAttribute('class')) || '');
    for (const t of ['pointerdown', 'pointermove', 'pointerup', 'keydown', 'scroll'])
      document.addEventListener(
        t,
        (e) => window.__log.push([t, name(e.target), e.clientX, e.clientY, e.altKey, Math.round(performance.now())]),
        true,
      );
    new MutationObserver(() => {
      const f = document.querySelector('.slides .big .slide');
      if (f === window.__f) return;
      window.__f = f;
      window.__log.push(['drawn', Math.round(performance.now())]);
    }).observe(document.body, { childList: true, subtree: true });
  });
  await saved(p, 'c', async () => {
    await p.mouse.move(g.x + g.width / 2, g.y + g.height / 2);
    await p.mouse.down();
    await p.keyboard.down('Alt');
    await p.mouse.move(g.x + g.width / 2 - 100 * scale, g.y + g.height / 2, { steps: 3 });
    await p.keyboard.up('Alt');
    await p.mouse.up();
  });
  const w9 = await where(p, at('c'));
  if (Math.abs(w0 - 100 - w9[2]) > 3)
    throw new Error(
      'handle ' +
        JSON.stringify([
          w0,
          w9,
          g,
          scale,
          await p.evaluate(() => [__store.layouts['lo-p1-slides-c'].spots, window.__log]),
        ]),
    );
  console.log('the handle changes the width', true);
  /* the slide can be drawn again between the press and the first move, such as when a change syncs */
  const redrawn = async (sel, dx, dy) => {
    const r = await box(p, sel),
      x = r.x + r.width / 2,
      y = r.y + Math.min(12, r.height / 2);
    await p.mouse.move(x, y);
    await p.mouse.down();
    await p.evaluate((q) => {
      window.__face = document.querySelector(q);
      __store.items.k1 = { ...__store.items.k1, name: 'Changed on another device' };
      __emit('items');
    }, big);
    await p.waitForFunction((q) => window.__face !== document.querySelector(q), big);
    await p.keyboard.down('Alt');
    await p.mouse.move(x + dx, y + dy, { steps: 3 });
    await p.keyboard.up('Alt');
    await p.mouse.up();
  };
  const w1 = (await where(p, at('c')))[2];
  await saved(p, 'c', () => redrawn('.sld-grip', 60 * scale, 0));
  console.log('a redraw does not disturb the handle', Math.abs(w1 + 60 - (await where(p, at('c')))[2]) <= 3);
  await saved(p, 'a', () => drag(p, big + '>h3', 200 * scale, 30 * scale, 'Alt'));
  console.log('the title moves', await spots(p, 'a'));
  await saved(p, 'm', () => drag(p, big + ' .sld-pics [data-id="m"]', -80 * scale, 60 * scale, 'Alt'));
  console.log('a picture moves', await spots(p, 'm'));
  /* a line shows while it is level with something, and Escape drops the drag */
  const d = await box(p, at('d')),
    d0 = await where(p, at('d'));
  await p.mouse.move(d.x + 20, d.y + 8);
  await p.mouse.down();
  await p.mouse.move(d.x + 40, d.y + 60);
  await p.mouse.move(d.x + 23, d.y + 60);
  console.log('a line shows it is level', await p.$$eval('.sld-gl.up', (x) => x.length));
  await p.keyboard.press('Escape');
  await p.mouse.up();
  await settle(p);
  console.log('Escape drops the drag', near(d0, await where(p, at('d'))), await spots(p, 'd'));
  await p.focus(big);
  await p.keyboard.press('Escape');
  await p.keyboard.press('Escape');
  await saved(p, 'c', () => p.click(btn('Back to the layout')));
  console.log(
    'back to the layout clears the slide',
    JSON.stringify(await Promise.all(['a', 'b', 'c', 'm'].map((x) => spots(p, x)))),
  );
  console.log(
    'a bad place is refused',
    await p.evaluate(() =>
      __gw.gw
        .patch('layouts', 'lo-p1-slides-c', {
          spots: [{ s: 'wide', on: 'el', n: 0, j: 0, x: 1e9, y: 0, w: 100, k: 1 }],
        })
        .then(
          () => 'saved',
          (e) => e.message,
        ),
    ),
  );
  await ctx.close();

  // ---------- phone ----------
  ({ ctx, p } = await start({ width: 390, height: 844 }, true));
  await p.click('#tkMenuBtn');
  await p.click('#tkSheet [data-mode="slides"]');
  await p.waitForSelector(big);
  await settle(p);
  await p.tap(at('a'));
  await p.waitForSelector(btn('Larger'));
  await saved(p, 'a', () => p.tap(btn('Larger')));
  console.log(
    'a phone places phone slides only',
    await spots(p, 'a'),
    '| big enough',
    await p.$$eval('.sld-place .btn', (x) => x.every((e) => e.getBoundingClientRect().height >= 44)),
    '| no sideways scroll',
    await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
  );
  await ctx.close();
  console.log('errors', errs.length ? errs.join(' | ') : 'none');
  await b.close();
})();
