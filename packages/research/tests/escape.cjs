// Escape puts away one thing at a time and keeps typed words. Tooltips come quickly.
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
      S.containers = {
        c0: { topic: 't1', name: 'Ideas canvas', kind: 'board', filter: {} },
        c1: { topic: 't1', name: 'Frameworks', kind: 'table', filter: { kind: 'framework' } },
      };
      S.boardels = {
        a: note('First\n\nA **bold** claim, in full.\n\n- one\n- two', 40, 80),
        b: note('Second', 40, 300),
        c: note('In a group', 340, 240),
        d: note('Hidden by me', 340, 420),
        g: { topic: 't1', type: 'group', container: 'c0', label: 'Risks', members: ['c'] },
        m: {
          topic: 't1',
          type: 'image',
          container: 'c0',
          name: 'A red square',
          alt: 'Red',
          nw: 20,
          nh: 20,
          x: 640,
          y: 300,
          w: 120,
          svg: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 20 20"><rect width="20" height="20" fill="red"/></svg>',
        },
      };
      S.layout = { t1_c0_i1: { topic: 't1', item: 'i1', container: 'c0', x: 640, y: 80 } };
      S.placements = {};
      ['b', 'a', 'm', 'c', 'd'].forEach(
        (id, i) =>
          (S.placements['pl-p1-' + id] = { topic: 't1', page: 'p1', el: { c: 'boardels', id }, section: '', at: i }),
      );
      S.pages = {
        p1: { topic: 't1', name: 'Ideas', containers: ['c0'], at: 1 },
        p2: { topic: 't1', name: 'Details', parent: 'p1', containers: [], at: 2 },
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
  const { ctx, p } = await start({ width: 1280, height: 800 }, false);
  const esc = async () => {
    await p.keyboard.press('Escape');
    await settle(p);
  };
  const on = (sel) => p.$$eval(sel, (x) => x.length > 0);
  const mid = (sel) =>
    p.$eval(sel, (g) => {
      const r = g.getBoundingClientRect();
      return { x: r.left + 40, y: r.top + 12 };
    });
  const menu = async () => {
    const q = await mid('#view .drag[data-id="b"] rect');
    await p.mouse.click(q.x, q.y);
    await p.waitForSelector('#tkElMenu');
  };
  const picked = () => on('#view .drag.sel');

  await menu();
  await esc();
  console.log('first press: menu', await on('#tkElMenu'), 'picked', await picked());
  await esc();
  console.log('second press: picked', await picked());

  await menu();
  await p.click('#tkElMenu [aria-label="Edit"]');
  await p.waitForSelector('#view .drag.editing .inl.rich');
  await p.keyboard.type('Half a thought');
  await p.keyboard.press('Escape');
  await p.waitForFunction(() => __store.boardels.b.text === 'Half a thought');
  await settle(p);
  console.log('typed words are kept, and the editor is closed', !(await on('#view .drag.editing')));
  await esc();

  await p.keyboard.press('t');
  console.log('tools', await on('#tkStrip'));
  await esc();
  console.log('tools after Escape', await on('#tkStrip'));

  await p.keyboard.press('l');
  await settle(p);
  console.log('Connect', await p.getAttribute('#tkDockConnect', 'aria-pressed'));
  await esc();
  console.log('Connect after Escape', await p.getAttribute('#tkDockConnect', 'aria-pressed'));
  for (const m of ['Pan', 'Lasso']) {
    await p.keyboard.press('v');
    await p.click('#tkStrip [aria-label="' + m + '"]');
    await settle(p);
    const was = await p.getAttribute('#tkDockPointer', 'aria-label');
    await esc();
    console.log(was, '|', await p.getAttribute('#tkDockPointer', 'aria-label'));
  }
  await p.keyboard.press('p');
  await p.waitForSelector('#tkPen');
  const q = await mid('#view .drag[data-id="b"] rect');
  await p.mouse.move(q.x + 260, q.y + 60);
  await p.mouse.down();
  await p.mouse.move(q.x + 330, q.y + 120, { steps: 6 });
  await p.mouse.up();
  await p.waitForFunction(() => Object.values(__store.boardels).some((e) => e.type === 'ink'));
  await settle(p);
  await esc();
  console.log('Draw', await on('#tkPen'), '| asks', await p.evaluate(() => !!document.querySelector('dialog[open]')));
  console.log(
    'the stroke is kept',
    await p.evaluate(
      () => Object.values(__store.boardels).filter((e) => e.type === 'ink' || (e.body || []).length).length,
    ),
  );

  // ---------- tooltips ----------
  await p.hover('#tkDockDraw');
  await p.waitForSelector('#tkTip');
  console.log(
    'tooltip',
    await p.textContent('#tkTip'),
    '| name',
    await p.getAttribute('#tkDockDraw', 'aria-label'),
    '| second one from the browser',
    await p.$eval('#tkDockDraw', (e) => e.hasAttribute('title')),
  );
  await p.keyboard.press('Shift');
  console.log('a key hides it', !(await on('#tkTip')), await p.getAttribute('#tkDockDraw', 'title'));
  await p.keyboard.press('Tab');
  await p.waitForSelector('#tkTip');
  console.log('it shows on keyboard focus');
  await ctx.close();
  console.log('errors', errs.length ? errs.join(' | ') : 'none');
  await b.close();
})();
