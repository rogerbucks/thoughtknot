// A highlighter over a note's words becomes part of the words at once (spec/14). It stays with them when the note opens
// as a page (spec/54). A drawing on the note goes along too.
const { chromium, out: OUT, settle } = require('./pw.cjs');
const fs = require('fs');
const path = require('path');

const PLAN = 'Tea shop plan\n\nOpen near the station.\n\nSell loose leaf tea.';
async function start(b, viewport, touch) {
  const ctx = await b.newContext({ viewport, hasTouch: touch, isMobile: touch });
  const p = await ctx.newPage();
  p.setDefaultTimeout(12000);
  p.errs = [];
  p.on('pageerror', (e) => p.errs.push(e.message));
  p.on('console', (m) => m.type() === 'error' && p.errs.push(m.text()));
  await p.addInitScript(() => localStorage.setItem('rb.guide', '1'));
  await p.goto('file://' + OUT + '/index.html#overview');
  await p.waitForFunction(() => /^#overview-t/.test(location.hash) && !!document.querySelector('#tkTop'));
  await p.evaluate((text) => {
    const S = __store;
    S.containers = { c0: { topic: 't1', name: 'Ideas', kind: 'board', filter: {} } };
    S.boardels = { a: { topic: 't1', type: 'note', container: 'c0', text, x: 40, y: 100, w: 240, by: 'you' } };
    S.items = S.layout = {};
    S.pages = { p1: { topic: 't1', name: 'Ideas', containers: ['c0'], at: 1 } };
    ['items', 'layout', 'containers', 'boardels', 'pages'].forEach(__emit);
  }, PLAN);
  await p.waitForFunction(
    () => {
      if (document.querySelector('#view svg.board[data-cid="c0"] .drag[data-id="a"]')) return true;
      location.hash = location.hash.replace(/^#overview(-t\w+?)(-p.*)?$/, '#pages$1-pp1');
      return false;
    },
    null,
    { polling: 500 },
  );
  await settle(p);
  const cdp = touch ? await ctx.newCDPSession(p) : null,
    finger = (type, x, y) =>
      cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y }] });
  p.line = async (...pts) => {
    if (touch) {
      await finger('touchStart', ...pts[0]);
      for (const q of pts.slice(1)) await finger('touchMove', ...q);
      await finger('touchEnd');
    } else {
      await p.mouse.move(...pts[0]);
      await p.mouse.down();
      for (const q of pts.slice(1)) await p.mouse.move(...q, { steps: 3 });
      await p.mouse.up();
    }
  };
  /* where words are on the screen */
  p.words = (t, sel) =>
    p.evaluate(
      ([t, sel]) => {
        const walk = document.createTreeWalker(document.querySelector(sel || '#view'), 4),
          r = document.createRange();
        let n;
        while ((n = walk.nextNode())) {
          const i = n.data.indexOf(t);
          if (i < 0) continue;
          r.setStart(n, i);
          r.setEnd(n, i + t.length);
          const b = r.getBoundingClientRect();
          return { x: b.x, y: b.y + b.height / 2, w: b.width };
        }
      },
      [t, sel],
    );
  p.over = async (t) => {
    const w = await p.words(t);
    await p.line([w.x + 2, w.y], [w.x + w.w / 2, w.y + 1], [w.x + w.w - 2, w.y]);
  };
  p.tool = async (id) => {
    if ((await p.getAttribute(id, 'aria-pressed')) !== 'true') await p.click(id);
  };
  /* the note's words, the colours of its marks, and how much ink is left */
  p.says = () =>
    p.evaluate(() => {
      const n = __store.boardels.a,
        ink = Object.values(__store.boardels).filter((e) => e.type === 'ink').length;
      return [
        n.text.split('\n\n').join(' / '),
        [...new Set([...document.querySelectorAll('#view .note rect.mark')].map((r) => r.style.fill))].length +
          ' colours',
        ink + ' strokes',
      ].join(' | ');
    });
  p.until = (f, a) => p.waitForFunction(f, a).then(() => settle(p));
  p.text = (t) => p.until((t) => __store.boardels.a.text.includes(t), t);
  return p;
}

(async () => {
  fs.writeFileSync(
    OUT + '/index.html',
    fs
      .readFileSync(path.join(__dirname, '..', 'app', 'index.html'), 'utf8')
      .replace('<script>', '<script src="mock.js"></script><script>'),
  );
  const b = await chromium.launch({ executablePath: process.env.CHROME || undefined });
  for (const [name, vp, touch] of [
    ['computer', { width: 1280, height: 800 }, false],
    ['phone', { width: 390, height: 844 }, true],
  ]) {
    const p = await start(b, vp, touch);
    const say = async (what) => console.log(name, what + ':', await p.says());
    if (touch) {
      await p.tap('#tkBottom [aria-label="Tools"]');
      await p.waitForSelector('#tkStrip');
      await p.tap('#tkStrip button:has-text("Draw")');
    } else await p.click('#tkDockDraw');
    await p.waitForSelector('#tkDrawDone');
    await settle(p);

    // ---------- it joins the words ----------
    await p.tool('#tkHl');
    await p.over('near the');
    await p.text('==near the==');
    await say('highlighted');
    await p.click('#tkUndoStroke');
    await p.until(() => !__store.boardels.a.text.includes('=='));
    await say('Undo in the draw bar');

    /* two quick ones while the network is slow: both count, and both stay in sight */
    await p.evaluate(() => {
      window.__gate = new Promise((ok) => {
        window.__open = () => {
          window.__gate = null;
          ok();
        };
      });
    });
    await p.over('near the');
    await p.click('#tkHl');
    await p.click('#tkColours [aria-label="Quick colours"] .tk-swatch >> nth=1');
    if (await p.$('#tkColours:popover-open')) await p.keyboard.press('Escape');
    await settle(p);
    await p.over('loose leaf');
    console.log(name, 'not saved yet, in sight:', await p.locator('#view path.ink').count());
    /* and nothing is drawn while they are saved, as when a third stroke is under way */
    await p.evaluate(() => {
      window.__draw(false);
      window.__open();
    });
    await p.text('==loose leaf==');
    await p.evaluate(() => window.__draw(true));
    await say('two quick ones, each its own colour');

    // ---------- the eraser ----------
    const w = await p.words('leaf');
    await p.tool('#tkEraser');
    await p.line([w.x + 4, w.y], [w.x + 10, w.y]);
    await p.text('==loose== leaf');
    await say('one word rubbed out');
    await p.click('#tkUndoStroke');
    await p.text('==loose leaf==');
    await say('Undo');

    // ---------- what stays ink ----------
    await p.tool('#tkHl');
    const s = await p.words('station');
    await p.line([s.x + 2, s.y], [s.x + 8, s.y]);
    await p.until(() => Object.values(__store.boardels).some((e) => e.type === 'ink'));
    await say('less than half a word stays ink');
    await p.click('#tkUndoStroke');
    await p.until(() => !Object.values(__store.boardels).some((e) => e.type === 'ink'));
    await p.evaluate(() => {
      window.__failWrites = ['data/users/u1/rb/boardels/a'];
    });
    await p.over('Sell');
    await p.until(() => Object.values(__store.boardels).some((e) => e.type === 'ink'));
    await say('a highlight that can not be written stays ink');
    await p.evaluate(() => {
      window.__failWrites = [];
    });

    // ---------- opening as a page ----------
    /* a ring round a word, and that loose highlight */
    await p.tool('#tkPen');
    const r = await p.words('station');
    await p.line(
      ...[...Array(13).keys()].map((i) => [
        r.x + r.w / 2 + (r.w / 2 + 5) * Math.cos(i / 2),
        r.y + 12 * Math.sin(i / 2),
      ]),
    );
    await p.until(() => Object.values(__store.boardels).filter((e) => e.type === 'ink').length === 2);
    await p.click('#tkDrawDone');
    await settle(p);
    /* how far the middle of the ring is from the middle of its word */
    const ring = async () => {
      const w = await p.words('station'),
        o = await p.locator('#view .inklayer:not(.inkhl) path.ink').first().boundingBox();
      return [o.x + o.width / 2 - w.x - w.w / 2, o.y + o.height / 2 - w.y];
    };
    const before = await ring();
    const all = () =>
      p.evaluate(() =>
        Object.keys(__store.boardels)
          .sort()
          .map((k) => JSON.stringify(Object.entries(Object.assign({}, __store.boardels[k], { rev: 0 })).sort()))
          .join(),
      );
    const was = await all();
    const card = await p.locator('#view .drag[data-id="a"]').boundingBox();
    if (touch) await p.touchscreen.tap(card.x + 30, card.y + 8);
    else await p.mouse.click(card.x + 30, card.y + 8);
    await settle(p);
    await p.click('#tkElMenu [aria-label="Open as page"]');
    await p.until(() => (document.querySelector('#tkTop b') || {}).textContent === 'Tea shop plan');
    console.log(
      name,
      'opened as a page:',
      await p.evaluate(() =>
        Object.values(__store.boardels)
          .filter((e) => e.type === 'note')
          .map((e) => e.text)
          .join(' / ')
          .replace(/\n+/g, ' / '),
      ),
    );
    /* the parts glide to their places, so this looks again until they are there */
    let then = await ring();
    for (let i = 0; i < 100 && Math.hypot(then[0] - before[0], then[1] - before[1]) >= 3; i++) {
      await settle(p);
      then = await ring();
    }
    console.log(
      name,
      'the ring is still round its word:',
      Math.hypot(then[0] - before[0], then[1] - before[1]) < 3,
      '| ink left behind',
      await p.evaluate(
        () => Object.values(__store.boardels).filter((e) => e.type === 'ink' && e.container === 'c0').length,
      ),
      '| mark colours',
      await p.$$eval('#view .note rect.mark', (l) => new Set(l.map((x) => x.style.fill)).size),
    );
    await p.click('#toast button');
    await p.until(() => Object.keys(__store.pages).length === 1);
    console.log(name, 'one Undo:', (await all()) === was);
    console.log(name, 'errors', p.errs.length ? p.errs.join(' | ') : 'none');
  }

  // ---------- another view ----------
  const p = await start(b, { width: 1280, height: 800 }, false);
  await p.evaluate(() =>
    [...document.querySelectorAll('.pmodes button')].find((x) => x.textContent === 'Document').click(),
  );
  await p.until(() => !document.querySelector('#view svg.board'));
  await settle(p);
  await p.click('#tkDockDraw');
  await p.waitForSelector('#tkDrawDone');
  await p.tool('#tkHl');
  await p.over('near the');
  await p.text('==near the==');
  console.log('Document:', await p.says());
  await p.tool('#tkEraser');
  const w = await p.words('near');
  await p.line([w.x + 4, w.y], [w.x + 10, w.y]);
  await p.text('near ==the==');
  console.log('one word rubbed out:', await p.says());
  console.log('errors', p.errs.length ? p.errs.join(' | ') : 'none');
  await b.close();
})();
