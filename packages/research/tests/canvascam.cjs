// Canvas, getting around: the wheel and the keys zoom and pan, the canvas has no edge, and the view stays put.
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
    S.boardels = { a: note('First', 340, 240), b: note('Second', 640, 240), far: note('Left', -400, -300) };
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
  // where a note is on the screen: left, top and width, in whole pixels
  const seen = (id) =>
    p.$eval(`#view .drag[data-id="${id}"] rect`, (g) => {
      const r = g.getBoundingClientRect();
      return { x: Math.round(r.left), y: Math.round(r.top), w: Math.round(r.width) };
    });
  const near = (v, w) => Math.abs(v - w) <= 2;
  const moved = (from, to, dx, dy) => near(to.x - from.x, dx) && near(to.y - from.y, dy);
  const inView = (r) => r.x >= 0 && r.y >= 0 && r.x + r.w <= 1280 && r.y < 800;
  // the place the page holds: its own layout, or the board's place (spec/36)
  const kept = (id) => p.evaluate((i) => __cpl.place(i), id);
  const zoom = () => p.$eval('#view svg.board', (s) => Math.round(s.getScreenCTM().a * 100));
  const wheelDone = async () => {
    await p.waitForFunction(() => !document.querySelector('#view svg.board').style.transform);
    await settle(p);
  };

  // ---------- the canvas has no edge ----------
  console.log('opens at the first note', inView(await seen('far')));

  // ---------- the wheel ----------
  let f = await seen('far');
  await p.mouse.move(f.x + 100, f.y + 12);
  await p.keyboard.down('Control');
  await p.mouse.wheel(0, -100);
  await p.waitForFunction(() => document.querySelector('#view svg.board').getScreenCTM().a > 1.1);
  await p.keyboard.up('Control');
  await wheelDone();
  let g = await seen('far');
  console.log('Ctrl+wheel zooms at the pointer', await zoom(), near(g.x + 120, f.x + 100) && near(g.y + 14, f.y + 12));
  await p.mouse.wheel(60, 40);
  await p.waitForFunction(
    (x) => document.querySelector('#view .drag[data-id="far"] rect').getBoundingClientRect().left < x - 70,
    f.x,
  );
  await settle(p);
  f = await seen('far');
  console.log('wheel moves the canvas', moved(g, f, -60, -40));
  await p.keyboard.press('0');
  await settle(p);
  console.log('0 is actual size', await zoom());
  await p.keyboard.press('Shift+Digit1');
  await settle(p);
  console.log('Shift+1 shows every note', inView(await seen('far')) && inView(await seen('b')));
  f = await seen('a');
  await p.mouse.wheel(0, 50);
  await p.waitForSelector('#view .boardwrap:not(.fit)');
  await wheelDone();
  console.log('wheel moves out of Fit, same size', moved(f, await seen('a'), 0, -50), f.w === (await seen('a')).w);
  await p.keyboard.press('0');
  await settle(p);

  // ---------- Space and the middle button ----------
  const pull = async (button, dx, dy) => {
    const r = await seen('a');
    await p.mouse.move(r.x + 40, r.y + 20);
    await p.mouse.down({ button });
    await p.mouse.move(r.x + 40 + dx, r.y + 20 + dy, { steps: 4 });
    await p.mouse.up({ button });
    await settle(p);
    return moved(r, await seen('a'), dx, dy);
  };
  await p.keyboard.press('Shift+Digit2');
  await settle(p);
  await p.keyboard.press('0');
  await settle(p);
  await p.keyboard.down('Space');
  console.log('Space and a drag moves the canvas, over a note too', await pull('left', -90, -260));
  await p.keyboard.up('Space');
  console.log('middle button does too', await pull('middle', 70, -50));
  console.log('the note itself did not move', (await kept('a')).join());

  // ---------- the view stays put ----------
  f = await seen('a');
  await p.evaluate(() => {
    __store.boardels.more = { topic: 't1', type: 'note', container: 'c0', text: 'Further', x: -900, y: -700 };
    __emit('boardels');
  });
  await p.waitForSelector('#view .drag[data-id="more"]', { state: 'attached' });
  await settle(p);
  console.log('a new note further left moves nothing on screen', moved(f, await seen('a'), 0, 0));
  await p.keyboard.press('+');
  await settle(p);
  const mid = await p.$eval('#view .boardwrap', (w) => {
    const r = w.getBoundingClientRect();
    return { x: r.left + w.clientWidth / 2, y: r.top + w.clientHeight / 2 };
  });
  g = await seen('a');
  console.log(
    'plus zooms around the middle',
    await zoom(),
    near(g.x, mid.x + (f.x - mid.x) * 1.25) && near(g.y, mid.y + (f.y - mid.y) * 1.25),
  );

  // ---------- a drag past the old corner ----------
  await p.keyboard.press('0');
  await settle(p);
  f = await seen('a');
  await p.mouse.move(f.x + 40, f.y + 12);
  await p.mouse.down();
  await p.mouse.move(f.x + 40 - 400, f.y + 12 - 40, { steps: 6 });
  await p.mouse.up();
  await settle(p);
  // a drop near other notes lines up with them, so ask the store where it went
  const to = await kept('a');
  console.log('a note goes past 0', to[0] < 0);
  console.log('and nothing else moves', moved(f, await seen('a'), to[0] - 340, to[1] - 240));

  // ---------- picked, and the minimap ----------
  await p.keyboard.press('Shift+Digit2');
  await settle(p);
  console.log('Shift+2 shows what is picked', inView(await seen('a')), await zoom());
  await p.keyboard.press('Shift+Digit1');
  await settle(p);
  await p.keyboard.press('0');
  await settle(p);
  const map = await p.$eval('#view .mm', (m) => {
    const r = m.getBoundingClientRect(),
      bs = [...m.querySelectorAll('.mmb')].map((x) => x.getBoundingClientRect()),
      last = bs.sort((x, y) => y.right - x.right)[0],
      dock = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
    return {
      boxes: bs.length,
      inside: bs.every((x) => x.left >= r.left && x.right <= r.right && x.top >= r.top && x.bottom <= r.bottom),
      clear: m.contains(dock),
      x: last.left + last.width / 2,
      y: last.top + last.height / 2,
    };
  });
  console.log('minimap', map.boxes, 'boxes, all inside', map.inside, 'nothing over it', map.clear);
  await p.mouse.click(map.x, map.y);
  await settle(p);
  console.log('a press on the minimap goes there', inView(await seen('b')));
  if (process.env.SHOT) await p.screenshot({ path: process.env.SHOT });
  console.log('errors', errs.length ? errs.join(' | ') : 'none');
  await b.close();
})();
