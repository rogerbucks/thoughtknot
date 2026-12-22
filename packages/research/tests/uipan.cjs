// Interface pan and zoom on a phone: two fingers pan and pinch from Fit, the Pan tool drags, and a redraw keeps the place.
const { chromium, out: OUT, settle } = require('./pw.cjs');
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
  const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  const p = await ctx.newPage();
  p.on('pageerror', (e) => errs.push(e.message));
  p.on('console', (m) => {
    if (m.type() === 'error') errs.push(m.text());
  });
  await p.addInitScript(() => {
    localStorage.setItem('rb.ui', '2');
    localStorage.setItem('rb.guide', '1');
  });
  await p.goto('file://' + OUT + '/index.html#overview');
  await p.waitForFunction(() => /^#overview-t/.test(location.hash) && !!document.querySelector('#tkTop'));
  // a board wider and taller than the phone
  await p.evaluate(() => {
    const S = __store;
    S.containers = { c0: { topic: 't1', name: 'Wide board', kind: 'board', filter: {} } };
    S.boardels = {};
    for (let i = 0; i < 8; i++)
      S.boardels['n' + i] = {
        topic: 't1',
        type: 'note',
        container: 'c0',
        text: 'Note ' + i,
        x: 40 + i * 200,
        y: 100 + i * 150,
      };
    S.pages = { p1: { topic: 't1', name: 'Wide', containers: ['c0'], at: 1 } };
    ['containers', 'boardels', 'pages'].forEach(__emit);
  });
  await p.waitForFunction(
    () => {
      if (document.querySelector('#view svg.board .drag[data-id="n7"]')) return true;
      location.hash = '#pages-tt1-pp1';
      return false;
    },
    null,
    { polling: 500 },
  );
  await settle(p);
  const view = () =>
    p.evaluate(() => {
      const w = document.querySelector('#view .boardwrap'),
        n = document.querySelector('#view .drag[data-id="n3"]').getBoundingClientRect();
      return { fit: w.classList.contains('fit'), x: n.left, y: n.top, w: n.width, l: w.scrollLeft, t: w.scrollTop };
    });
  const cdp = await ctx.newCDPSession(p);
  const touch = (type, pts) =>
    cdp.send('Input.dispatchTouchEvent', { type, touchPoints: pts.map((q, i) => ({ x: q[0], y: q[1], id: i })) });
  // two fingers from a to b, step by step
  const fingers = async (a, z) => {
    await touch('touchStart', a);
    for (let k = 1; k <= 10; k++)
      await touch(
        'touchMove',
        a.map((q, i) => [q[0] + ((z[i][0] - q[0]) * k) / 10, q[1] + ((z[i][1] - q[1]) * k) / 10]),
      );
    await touch('touchEnd', []);
    await settle(p);
  };
  const v0 = await view();
  console.log('a phone opens the board fitted to the screen', v0.fit);
  await fingers(
    [
      [150, 450],
      [250, 450],
    ],
    [
      [50, 450],
      [150, 450],
    ],
  );
  const v1 = await view();
  console.log('two fingers slide the board, from Fit too', !v1.fit && v1.x < v0.x - 50);
  // a pinch that starts on a note is neither a tap on it nor a drag of it
  const seen = () =>
    p.$$eval('#view .drag', (x) => {
      const e = x.find((n) => {
        const r = n.getBoundingClientRect();
        return r.left > 20 && r.right < innerWidth - 20 && r.top > 120 && r.bottom < innerHeight - 280;
      });
      const r = e.getBoundingClientRect();
      return [r.left + r.width * 0.2, r.top + r.height / 2, r.right - r.width * 0.2, e.dataset.id];
    });
  const onNote = async (both, move) => {
    const n = await seen();
    const one = [n[0], n[1]],
      two = both ? [n[2], n[1]] : [n[0], n[1] + 120];
    await touch('touchStart', [one]);
    await touch('touchStart', [one, two]);
    for (let k = 1; move && k <= 5; k++)
      await touch('touchMove', [
        [one[0] - 3 * k, one[1] - 2 * k],
        [two[0] + 3 * k, two[1] + 6 * k],
      ]);
    if (!move) await settle(p);
    await p.evaluate(() => (window.__held = !!document.querySelector('#tkRing,#ctxmenu')));
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [{ x: two[0], y: two[1], id: 1 }] });
    await touch('touchEnd', []);
    await settle(p);
    return p.evaluate(() => ({
      held: window.__held,
      menu: !!document.querySelector('#tkElMenu,#tkRing'),
      picked: document.querySelectorAll('#view .drag.sel').length,
    }));
  };
  const places = () =>
    p.evaluate(() => JSON.stringify(Object.values(__store.boardels).map((e) => [e.x, e.y, e.w, e.h, e.text])));
  const at0 = await places();
  console.log('a pinch from a note opens nothing', JSON.stringify(await onNote(false, true)));
  console.log('a pinch across a note opens nothing', JSON.stringify(await onNote(true, true)));
  console.log('two still fingers on a note open nothing', JSON.stringify(await onNote(true, false)));
  // the first finger has begun to drag the note when the second lands
  const [nx, ny] = await seen();
  await touch('touchStart', [[nx, ny]]);
  await touch('touchMove', [[nx + 30, ny + 30]]);
  await fingers(
    [
      [nx + 30, ny + 30],
      [nx + 30, ny + 130],
    ],
    [
      [nx + 20, ny + 20],
      [nx + 40, ny + 150],
    ],
  );
  // the second finger lands off the canvas
  const [mx, my] = await seen();
  await touch('touchStart', [[mx, my]]);
  await touch('touchStart', [
    [mx, my],
    [20, 20],
  ]);
  await touch('touchEnd', []);
  await settle(p);
  console.log('nor with a finger off the canvas', !(await p.$('#tkElMenu')));
  console.log('no note moved', (await places()) === at0);
  await p.tap(`#view .drag[data-id="${(await seen())[3]}"]`);
  await p.waitForSelector('#tkElMenu');
  console.log('a tap still opens the menu', true);
  await p.keyboard.press('Escape');
  await settle(p);
  const v1b = await view();
  await fingers(
    [
      [170, 450],
      [220, 450],
    ],
    [
      [70, 450],
      [320, 450],
    ],
  );
  const v2 = await view();
  console.log('spreading two fingers zooms in', v2.w > v1b.w * 1.5);
  // someone else's edit redraws the board; it stays where it was
  await p.evaluate(() => {
    __store.boardels.n7.text = 'Edited elsewhere';
    __emit('boardels');
  });
  await p.waitForFunction(() => /Edited elsewhere/.test(document.querySelector('#view svg.board').textContent));
  await settle(p);
  const v3 = await view();
  console.log('a redraw keeps the board where it was', v3.l === v2.l && v3.t === v2.t && v2.l + v2.t > 0);
  // the Pan tool drags with one finger, from Fit too
  await p.click('#tkToolsBtn');
  await p.waitForSelector('#tkStrip[data-key="tools"]');
  await p.click('#tkStrip [aria-label="Fit"]');
  await p.waitForFunction(() => document.querySelector('#view .boardwrap').classList.contains('fit'));
  await p.click('#tkToolsBtn');
  await p.waitForSelector('#tkStrip[data-key="tools"]');
  await p.click('#tkStrip [aria-label="Pan"]');
  await settle(p);
  const v4 = await view();
  await touch('touchStart', [[200, 600]]);
  for (let k = 1; k <= 10; k++) await touch('touchMove', [[200 - k * 10, 600]]);
  await touch('touchEnd', []);
  await settle(p);
  const v5 = await view();
  console.log('the Pan tool drags the board with one finger', !v5.fit && v5.x < v4.x - 50);
  console.log('errors', errs.length ? errs.join(' | ') : 'none');
  await b.close();
})().catch((e) => {
  console.log('CRASH ' + e.message);
  process.exit(1);
});
