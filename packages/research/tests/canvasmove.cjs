// Canvas, move and select: a dropped box never jumps back, picked boxes move, copy and delete together, links follow.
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
        note = (text, x, y) => ({ topic: 't1', type: 'note', container: 'c0', text, x, y });
      S.containers = { c0: { topic: 't1', name: 'Ideas', kind: 'board', filter: {} } };
      S.boardels = {
        a: note('First', 40, 80),
        b: note('Second', 40, 240),
        c: note('Third', 340, 240),
        d: note('Alone', 340, 420),
        l1: { topic: 't1', type: 'link', container: 'c0', from: 'a', to: 'b', label: 'because' },
        l2: { topic: 't1', type: 'link', container: 'c0', from: 'b', to: 'c', label: '' },
      };
      S.layout = { t1_c0_i1: { topic: 't1', item: 'i1', container: 'c0', x: 640, y: 80 } };
      S.pages = { p1: { topic: 't1', name: 'Ideas', containers: ['c0'], at: 1 } };
      ['containers', 'boardels', 'layout', 'pages'].forEach(__emit);
    });
    await p.waitForFunction(
      () => {
        if (document.querySelector('#view svg.board .drag[data-id="d"]')) return true;
        location.hash = '#pages-tt1-pp1';
        return false;
      },
      null,
      { polling: 500 },
    );
    await settle(p);
    return { ctx, p };
  };
  // where a box is drawn, in canvas units
  const drawn = (p, id) =>
    p.$eval(`#view .drag[data-id="${id}"]`, (g) =>
      /translate\(([-\d.]+) ([-\d.]+)\)/.exec(g.getAttribute('transform')).slice(1).map(Number).join(),
    );
  const line = (p, id) => p.$eval(`#view .bedge[data-id="l:${id}"] path`, (e) => e.getAttribute('d'));
  const kept = (p, id) =>
    // the place the page holds: its own layout, or the board's place (spec/36)
    p.evaluate((i) => (__store.boardels[i] ? __cpl.place(i).join() : 'gone'), id);
  const at = (p, id) =>
    p.$eval(`#view .drag[data-id="${id}"]`, (g) => {
      const r = g.getBoundingClientRect();
      return { x: r.left + 50, y: r.top + 12 };
    });
  const count = (p) => p.evaluate(() => Object.values(__store.boardels).filter((e) => e.type === 'note').length);
  const toast = (p) => p.$eval('#toast', (e) => e.textContent);

  // ---------- computer ----------
  let { ctx, p } = await start({ width: 1280, height: 800 }, false);
  const gate = () => p.evaluate(() => void (window.__gate = new Promise((ok) => (window.__open = ok))));
  const open = () =>
    p.evaluate(() => {
      window.__gate = null;
      window.__open();
    });
  const drag = async (id, dx, dy, keys = []) => {
    const f = await at(p, id);
    await p.mouse.move(f.x, f.y);
    await p.mouse.down();
    await p.mouse.move(f.x + dx / 2, f.y + dy / 2);
    for (const k of keys) await p.keyboard.down(k);
    await p.mouse.move(f.x + dx, f.y + dy);
  };
  const drop = async (keys = []) => {
    await p.mouse.up();
    for (const k of keys) await p.keyboard.up(k);
  };
  // Control places exactly, so the numbers below do not depend on snapping
  const l1 = await line(p, 'l1');
  await drag('a', 100, 40, ['Control']);
  console.log('a link follows the box while it is dragged', (await line(p, 'l1')) !== l1);
  await gate();
  await drop(['Control']);
  await p.evaluate(() => new Promise((ok) => requestAnimationFrame(() => requestAnimationFrame(ok))));
  console.log('dropped, not saved yet: drawn', await drawn(p, 'a'), 'saved', await kept(p, 'a'));
  await drag('a', 0, 20, ['Control']);
  await drop(['Control']);
  await open();
  await p.waitForFunction(() => __cpl.place('a')[1] === 140);
  await settle(p, 4000);
  console.log('a second drag before the first save lands: drawn', await drawn(p, 'a'), 'saved', await kept(p, 'a'));
  // a save that fails puts the box back and says so
  await p.evaluate(() => (window.__failWrites = ['data/users/u1/rb/layouts/lo-p1-canvas-d']));
  await drag('d', 50, 0, ['Control']);
  await drop(['Control']);
  await settle(p, 4000);
  console.log('a failed save puts the box back', await drawn(p, 'd'), !!(await toast(p)));
  await p.evaluate(() => (window.__failWrites = []));

  // pick three and drag one
  for (const id of ['a', 'b', 'c']) {
    const q = await at(p, id);
    await p.keyboard.down('Shift');
    await p.mouse.click(q.x, q.y);
    await p.keyboard.up('Shift');
    await settle(p);
  }
  await p.waitForSelector('#tkMany');
  console.log(
    'the sign',
    await p.$$eval('#tkMany span[role], #tkMany button', (x) => x.map((e) => e.ariaLabel || e.textContent).join(' | ')),
  );
  // the invisible resize strips lie over the border, so they must have no fill of their own
  console.log(
    'the outline of a picked box shows',
    await p.$$eval('#view .msel .rsz:not(.rb)', (x) => x.every((e) => getComputedStyle(e).fill === 'rgba(0, 0, 0, 0)')),
  );
  await drag('b', 60, 30, ['Control']);
  console.log('all three move while dragging', await drawn(p, 'a'), await drawn(p, 'b'), await drawn(p, 'c'));
  await drop(['Control']);
  await p.waitForFunction(() => __cpl.place('c')[0] === 400);
  await settle(p);
  console.log('and are saved', await kept(p, 'a'), await kept(p, 'b'), await kept(p, 'c'), '|', await toast(p));
  await p.click('#toast button');
  await p.waitForFunction(() => __cpl.place('c')[0] === 340);
  await settle(p);
  console.log('one Undo puts all three back', await drawn(p, 'a'), await drawn(p, 'b'), await drawn(p, 'c'));
  await drag('b', -400, 0, ['Control']);
  await drop(['Control']);
  await p.waitForFunction(() => __cpl.place('b')[0] === -360);
  await settle(p);
  console.log(
    'past the first corner they keep their arrangement',
    await drawn(p, 'a'),
    await drawn(p, 'b'),
    await drawn(p, 'c'),
  );

  // arrow keys: presses add up into one save
  await p.keyboard.press('ArrowRight');
  await p.keyboard.press('ArrowRight');
  await p.keyboard.press('Shift+ArrowDown');
  await p.waitForFunction(() => __cpl.place('b')[0] === -344);
  await settle(p);
  console.log('arrow keys move all three', await drawn(p, 'a'), await drawn(p, 'b'), await drawn(p, 'c'));

  // copy, then delete
  const n0 = await count(p);
  await p.keyboard.press('Control+d');
  await p.waitForFunction((n) => Object.values(__store.boardels).filter((e) => e.type === 'note').length === n + 3, n0);
  await settle(p);
  const copies = await p.evaluate(() => {
    const E = Object.entries(__store.boardels),
      ids = E.filter(([, e]) => e.copyOf).map(([id]) => id);
    return {
      links: E.filter(([, e]) => e.type === 'link' && ids.includes(e.from) && ids.includes(e.to)).length,
      picked: ids.every((id) => document.querySelector(`#view .msel[data-id="${id}"]`)),
    };
  });
  console.log('Ctrl+D copies the notes and their links', copies.links, 'the copies are picked', copies.picked);
  await p.keyboard.press('Delete');
  const here = () =>
    p.evaluate(() => Object.values(__store.boardels).filter((e) => e.type === 'note' && e.container !== 'main').length);
  await p.waitForFunction(
    (n) => Object.values(__store.boardels).filter((e) => e.type === 'note' && e.container !== 'main').length === n,
    n0,
  );
  await settle(p);
  console.log(
    'Delete takes all the picked notes off the page',
    (await here()) === n0,
    'and keeps them',
    (await count(p)) === n0 + 3,
    '|',
    await toast(p),
  );
  await p.keyboard.press('Control+a');
  await p.waitForSelector('#tkMany');
  await p.keyboard.press('Delete');
  await p.waitForFunction(
    () => !Object.values(__store.boardels).some((e) => e.type === 'note' && e.container !== 'main'),
  );
  await settle(p);
  console.log(
    'Select all and Delete',
    await toast(p),
    '| the item is still in the workspace',
    await p.evaluate(() => !!__store.items.i1),
  );
  await p.click('#toast button');
  await p.waitForFunction(() => __store.boardels.a.container !== 'main' && !!__store.layout.t1_c0_i1);
  console.log('Undo brings back every box', await here(), 'links kept', await p.evaluate(() => !!__store.boardels.l1));
  await ctx.close();

  // ---------- phone ----------
  ({ ctx, p } = await start({ width: 390, height: 844 }, true));
  const cdp = await ctx.newCDPSession(p);
  const swipe = async (pts) => {
    const send = (type, q) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: q ? [q] : [] });
    await send('touchStart', pts[0]);
    for (const q of pts.slice(1)) await send('touchMove', q);
    await send('touchEnd');
    await settle(p);
  };
  await p.click('#tkToolsBtn');
  await p.waitForSelector('#tkStrip[data-key="tools"]');
  await p.click('#tkStrip [aria-label="Lasso"]');
  await settle(p);
  const box = (id) => p.$eval(`#view .drag[data-id="${id}"]`, (g) => g.getBoundingClientRect().toJSON());
  const A = await box('a'),
    B = await box('b');
  await swipe([
    { x: 4, y: A.top - 20 },
    { x: A.right + 12, y: A.top - 20 },
    { x: B.right + 12, y: B.bottom + 20 },
    { x: 4, y: B.bottom + 20 },
    { x: 4, y: A.top - 18 },
  ]);
  console.log(
    'phone sign',
    await p.$$eval('#tkSign span, #tkSign button', (x) => x.map((e) => e.textContent).join(' | ')),
  );
  console.log(
    'the sign fits the screen',
    await p.$eval('#tkSign', (e) => e.getBoundingClientRect().left >= 0 && e.scrollWidth <= e.clientWidth),
  );
  const was = await kept(p, 'a');
  await swipe([
    { x: A.left + 40, y: A.top + 10 },
    { x: A.left + 50, y: A.top + 60 },
    { x: A.left + 60, y: A.top + 120 },
  ]);
  const now = [await kept(p, 'a'), await kept(p, 'b'), await kept(p, 'c')].map((s) => s.split(',').map(Number));
  const w = was.split(',').map(Number);
  console.log(
    'one finger moves both picked notes the same way',
    now[0][1] > w[1] && now[0][0] - w[0] === now[1][0] - 40 && now[0][1] - w[1] === now[1][1] - 240,
    'and leaves the third',
    now[2].join() === '340,240',
  );
  console.log('errors', errs.length ? errs.join(' | ') : 'none');
  await b.close();
})().catch((e) => {
  console.log('CRASH ' + e.message);
  process.exit(1);
});
