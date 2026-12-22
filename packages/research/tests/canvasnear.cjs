// Canvas, picking by a click: the closest thing is picked, a second click goes beneath, and a link has a bar of its own.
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
      note = (text, x, y) => ({ topic: 't1', type: 'note', container: 'c0', text, x, y, w: 190, h: 60 });
    S.containers = { c0: { topic: 't1', name: 'Ideas', kind: 'board', filter: {} } };
    S.boardels = {
      a: note('First', 140, 200),
      b: note('Second', 640, 200),
      under: note('Under', 340, 440),
      over: note('Over', 400, 460),
      l1: { topic: 't1', type: 'link', container: 'c0', from: 'a', to: 'b', label: '' },
      g1: { topic: 't1', type: 'group', container: 'c0', label: 'Pair', members: ['under', 'over'] },
    };
    S.pages = { p1: { topic: 't1', name: 'Ideas', containers: ['c0'], at: 1 } };
    ['containers', 'boardels', 'pages'].forEach(__emit);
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

  // read in one step, so a redraw between finding a box and measuring it cannot give a wrong place
  const at = (id, dx, dy) =>
    p.evaluate(
      ([i, x, y]) => {
        const r = document.querySelector(`#view .drag[data-id="${i}"] rect`).getBoundingClientRect();
        return { x: r.left + (x < 0 ? r.width - x : x), y: r.top + (y < 0 ? r.height - y : y) };
      },
      [id, dx, dy],
    );
  const picked = () =>
    p.evaluate(() => {
      const g = document.querySelector('#view .drag.sel'),
        l = document.querySelector('#view .bedge .edge.sel');
      return g ? g.getAttribute('data-id') : l ? l.parentNode.getAttribute('data-id') : 'nothing';
    });
  const near = () => p.$$eval('#view .tk-near', (l) => l.map((g) => g.getAttribute('data-id')).join() || 'nothing');
  const bar = () => p.$$eval('#tkElMenu button', (l) => l.map((e) => e.getAttribute('aria-label')).join(', '));
  const away = async () => {
    await p.keyboard.press('Escape');
    await p.mouse.click(1150, 560);
    await settle(p);
  };
  const click = async (q) => {
    await p.mouse.click(q.x, q.y);
    // a click waits a moment, in case it is the first of two
    await p.waitForFunction(() => !!document.querySelector('#tkElMenu'));
    await settle(p);
  };
  // the bar and what it is for never overlap
  const clear = (sel) =>
    p.evaluate((q) => {
      const a = document.querySelector('#tkElMenu').getBoundingClientRect(),
        b = document.querySelector(q).getBoundingClientRect();
      return !(a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom);
    }, sel);

  // ---------- near a box ----------
  let q = await at('a', 40, -7);
  await p.mouse.move(q.x, q.y);
  await settle(p);
  console.log('an outline shows what a click near a note would pick', await near());
  await click(q);
  console.log('the click picks it and opens its bar, clear of it', await picked(), await clear('#view .drag.sel rect'));
  await away();
  console.log('a click far from everything picks nothing', await picked(), await near());

  // ---------- near a link ----------
  const a = await at('a', -0.01, 30);
  const b2 = await at('b', 0, 30);
  q = { x: (a.x + b2.x) / 2, y: a.y + 6 };
  await p.mouse.move(q.x, q.y);
  await settle(p);
  console.log('near a thin link, the link is shown', await near());
  await click(q);
  console.log('and picked:', await picked());
  console.log('its bar:', await bar());
  const heads = () =>
    p.$eval('#view .bedge[data-id="l:l1"] path', (e) =>
      [e.hasAttribute('marker-start') && 'start', e.hasAttribute('marker-end') && 'end'].filter(Boolean).join(' and '),
    );
  const saved = () =>
    p.evaluate(() => [__store.boardels.l1.from, __store.boardels.l1.arrow || '-', __store.boardels.l1.to].join(' '));
  const on = () => p.$eval('#tkElMenu [aria-checked="true"]', (e) => e.getAttribute('aria-label'));
  console.log('a new link has an arrow at', await heads(), '·', await on());
  if (process.env.SHOT) await p.screenshot({ path: process.env.SHOT + '-link.png' });
  for (const [name, want] of [
    ['No arrow', 'a none b'],
    ['Arrows on both ends', 'a both b'],
    ['Arrow on the left', 'b to a'],
    ['Arrow on the right', 'a to b'],
  ]) {
    await p.click(`#tkElMenu [aria-label="${name}"]`);
    await p.waitForFunction(
      (w) => {
        const l = __store.boardels.l1,
          e = document.querySelector('#tkElMenu [aria-checked="true"]');
        return [l.from, l.arrow, l.to].join(' ') === w[1] && e && e.getAttribute('aria-label') === w[0];
      },
      [name, want],
    );
    await settle(p);
    console.log(name + ':', await saved(), '· drawn at', (await heads()) || 'neither end');
  }
  await p.keyboard.press('Control+z');
  await p.waitForFunction(() => __store.boardels.l1.from === 'b');
  console.log('Undo takes one change back:', await saved());
  await away();
  await click(q);
  await p.keyboard.press('Delete');
  await p.waitForFunction(() => !__store.boardels.l1);
  console.log('Delete removes a picked link', await p.$eval('#toast', (e) => e.textContent));
  await settle(p);

  // ---------- a stack, and a group frame ----------
  q = await at('over', 40, 20);
  await click(q);
  console.log('in a stack the top one is picked first:', await picked());
  await click(q);
  console.log('a second click on the same place goes beneath:', await picked());
  await click(q);
  console.log('and round again:', await picked());
  await p.keyboard.press('Escape');
  await click(q);
  console.log('after Escape it starts from the top:', await picked());
  await away();
  q = await at('under', 40, -6);
  await click(q);
  console.log('inside a group, a note near the click comes before the frame:', await picked());

  console.log('errors', errs.length ? errs.join(' | ') : 'none');
  await b.close();
})();
