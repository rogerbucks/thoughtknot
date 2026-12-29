// Interface zoom: the bars, panels, menus and windows change size, by keys, in Settings and in the phone's menu. The
// canvas and the graph keep their own zoom, and what is dragged on them still lands under the pointer.
const { chromium, out: OUT, loaded, settle, closeDialogs } = require('./pw.cjs');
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
  const open = async (width, height, more) => {
    const ctx = await b.newContext({ viewport: { width, height }, ...more });
    const p = await ctx.newPage();
    p.on('pageerror', (e) => errs.push(e.message));
    p.on('console', (m) => {
      if (m.type() === 'error') errs.push(m.text());
    });
    await p.addInitScript(() => localStorage.setItem('rb.guide', '1'));
    await p.goto('file://' + OUT + '/index.html#overview');
    await loaded(p);
    return p;
  };
  const page = async (p) => {
    await p.evaluate(() => {
      const S = __store,
        note = (text, x, y) => ({ topic: 't1', type: 'note', container: 'c0', text, x, y, w: 190, h: 60 });
      S.containers = { c0: { topic: 't1', name: 'Ideas', kind: 'board', filter: {} } };
      S.boardels = { a: note('First', 340, 200), b: note('Second', 640, 200), far: note('Away', 340, 440) };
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
  };
  const size = (p, q) =>
    p.evaluate((s) => {
      const r = document.querySelector(s).getBoundingClientRect();
      return Math.round(r.width) + 'x' + Math.round(r.height);
    }, q);
  const box = (p, q) =>
    p.evaluate((s) => {
      const r = document.querySelector(s).getBoundingClientRect();
      return { x: r.left, y: r.top, w: r.width, h: r.height };
    }, q);
  // true when all of it is on the screen
  const whole = (p, q) =>
    p.evaluate((s) => {
      const r = document.querySelector(s).getBoundingClientRect();
      return r.width > 0 && r.left >= 0 && r.top >= 0 && r.right <= innerWidth + 1 && r.bottom <= innerHeight + 1;
    }, q);
  const said = (p) => p.textContent('#toast');
  const NOTE = '#view .drag[data-id="a"] rect';

  const p = await open(1440, 900);
  await page(p);
  const look = async (what) =>
    console.log(
      what + ': rail',
      await size(p, '#tkRail'),
      'top bar',
      await size(p, '#tkTop'),
      'note',
      await size(p, NOTE),
    );
  await look('100%');
  await p.keyboard.press('Alt+Equal');
  await p.keyboard.press('Alt+Equal');
  await settle(p);
  console.log('Alt with + twice:', await said(p));
  await look('125%');
  const canvas = await box(p, '#view .boardwrap');
  console.log(
    'the canvas starts under the bar and ends at the bottom',
    canvas.y === 70 && canvas.y + canvas.h === 900,
    'nothing scrolls the page',
    await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
  );

  await p.evaluate(() => document.body.classList.add('ts-larger'));
  const big = await box(p, '#view .boardwrap');
  console.log('with larger text too', Math.abs(big.y - 87.5) < 1, Math.abs(big.y + big.h - 900) < 1);
  await p.evaluate(() => document.body.classList.remove('ts-larger'));

  // a drag on the canvas goes exactly as far as the pointer
  const from = await box(p, NOTE);
  await p.keyboard.down('ControlOrMeta');
  await p.mouse.move(from.x + 40, from.y + 30);
  await p.mouse.down();
  await p.mouse.move(from.x + 90, from.y + 60, { steps: 4 });
  await p.mouse.move(from.x + 137, from.y + 121, { steps: 4 });
  await p.mouse.up();
  await p.keyboard.up('ControlOrMeta');
  await settle(p);
  const to = await box(p, NOTE);
  console.log('a note dragged by 97, 91 moved', Math.round(to.x - from.x) + ',', Math.round(to.y - from.y));

  // what opens beside something opens there, whole
  await p.mouse.click(to.x + 40, to.y + 30);
  await p.waitForSelector('#tkElMenu');
  await settle(p);
  const m = await box(p, '#tkElMenu'),
    mid = Math.abs(m.x + m.w / 2 - (to.x + to.w / 2));
  console.log('the note menu is over its note', mid < 12, 'whole', await whole(p, '#tkElMenu'));
  await p.click('#tkView');
  await p.waitForSelector('#tkViews:popover-open');
  await settle(p);
  const v = await box(p, '#tkViews'),
    at = await box(p, '#tkView');
  console.log(
    'the view gallery opens under its button',
    v.y >= at.y && v.x <= at.x && v.x + v.w >= at.x + at.w,
    'whole',
    await whole(p, '#tkViews'),
  );
  await p.keyboard.press('Escape');
  await settle(p);
  await p.keyboard.press('Control+k');
  await p.waitForSelector('#tkPal[open]');
  await p.fill('#tkPalQ', 'interface zoom');
  await settle(p);
  console.log('the command list is whole', await whole(p, '#tkPal'));
  console.log(
    'its commands:',
    await p.$$eval('#tkPalList .tk-palitem:not(.tk-palask)', (l) =>
      l.map((e) => e.innerText.replace(/\s+/g, ' ')).join(' | '),
    ),
  );
  await closeDialogs(p);

  // the canvas keys still zoom the canvas, and only the canvas
  await p.evaluate(() => document.activeElement.blur());
  await p.keyboard.press('Equal');
  await settle(p);
  await look('+ without Alt');
  await p.keyboard.press('0');
  await settle(p);

  // up to the largest that fits, then no further
  for (let i = 0; i < 5; i++) await p.keyboard.press('Alt+Equal');
  await settle(p);
  console.log('five more:', await said(p));
  await p.setViewportSize({ width: 900, height: 900 });
  await settle(p);
  console.log('in a 900 px window:', await size(p, '#tkRail'));
  await p.setViewportSize({ width: 1440, height: 900 });
  await settle(p);
  console.log('wide again:', await size(p, '#tkRail'));

  // Settings shows it, and it lasts
  await p.goto('file://' + OUT + '/index.html#settings');
  await p.waitForSelector('#tkSettings .tk-uzbox');
  const now = () => p.textContent('#tkSettings .tk-zoomval');
  console.log('Settings says', await now());
  await p.click('#tkSettings [aria-label="Zoom the interface out"]');
  console.log('one step out', await now(), await size(p, '#tkRail'));
  // Chrome can empty a file page's storage at a reload, so what was kept is handed to the next load
  const kept = await p.evaluate(() => localStorage.getItem('rb.uiZoom'));
  await p.addInitScript((z) => {
    localStorage.setItem('rb.uiZoom', z);
  }, kept);
  await p.reload();
  await p.waitForSelector('#tkSettings .tk-uzbox');
  console.log('after a reload', await now(), await size(p, '#tkRail'));
  await p.keyboard.press('Alt+0');
  await settle(p);
  console.log(
    'Alt with 0',
    await now(),
    await size(p, '#tkRail'),
    await p.evaluate(() => localStorage.getItem('rb.uiZoom')),
  );
  for (let i = 0; i < 3; i++) await p.keyboard.press('Alt+Minus');
  await settle(p);
  console.log('three out:', await said(p), await size(p, '#tkRail'));
  await p.keyboard.press('Alt+0');

  // a phone: in the menu, up to what fits
  const q = await open(390, 844, { hasTouch: true });
  await page(q);
  const note = await size(q, NOTE);
  await q.click('#tkMenuBtn');
  await q.waitForSelector('#tkSheet[open] .tk-uzbox');
  await q.click('#tkSheet [aria-label="Zoom the interface in"]');
  await q.click('#tkSheet [aria-label="Zoom the interface in"]');
  await settle(q);
  console.log(
    'phone menu:',
    await q.textContent('#tkSheet .tk-zoomval'),
    'and no larger',
    await q.getAttribute('#tkSheet [aria-label="Zoom the interface in"]', 'aria-disabled'),
    'whole',
    await whole(q, '#tkSheet'),
  );
  await closeDialogs(q);
  console.log(
    'phone bars:',
    await size(q, '#tkTop'),
    await size(q, '#tkBottom'),
    'note as before',
    note === (await size(q, NOTE)),
    'nothing scrolls sideways',
    await q.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
  );

  console.log('errors', errs.length ? errs.join(' | ') : 'none');
  await b.close();
})();
