// Interface board: tap for a note, the element menu, Delete with Undo, rings, the context strip, Tools and Reorder.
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
  const seed = (p) =>
    p.evaluate(() => {
      const S = __store;
      S.containers = { c0: { topic: 't1', name: 'Security board', kind: 'board', filter: {} } };
      S.boardels = {
        n1: { topic: 't1', type: 'note', container: 'c0', text: 'Start here', x: 40, y: 200 },
        n2: { topic: 't1', type: 'note', container: 'c0', text: 'Second idea', x: 40, y: 420 },
        l1: { topic: 't1', type: 'link', container: 'c0', from: 'n1', to: 'n2', label: '' },
      };
      S.pages = { p1: { topic: 't1', name: 'Security', containers: ['c0'], at: 1 } };
      ['containers', 'boardels', 'pages'].forEach(__emit);
    });
  const start = async (viewport, touch) => {
    const ctx = await b.newContext({ viewport, hasTouch: touch, isMobile: touch });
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
    if (touch) await p.waitForFunction(() => /^#overview-t/.test(location.hash) && !!document.querySelector('#tkTop'));
    else await loaded(p);
    await seed(p);
    await p.waitForFunction(
      () => {
        if (document.querySelector('#view svg.board .drag[data-id="n2"]')) return true;
        location.hash = '#pages-tt1-pp1';
        return false;
      },
      null,
      { polling: 500 },
    );
    return { ctx, p };
  };
  const notes = (p) => p.evaluate(() => Object.values(__store.boardels).filter((e) => e.type === 'note').length);
  const links = (p) => p.evaluate(() => Object.values(__store.boardels).filter((e) => e.type === 'link').length);
  // the box of an element once it is drawn and still, brought into view clear of the fixed bars
  const at = async (p, sel) => {
    const h = await p.waitForFunction(
      (s) => {
        const e = document.querySelector(s);
        if (!e || !e.isConnected) return false;
        const r = e.getBoundingClientRect();
        if (!r.width) return false;
        const k = [r.left, r.top, r.width].map(Math.round).join();
        if (window.__at !== k) {
          window.__at = k;
          return false;
        }
        return {
          x: r.left + r.width / 2,
          y: r.top + r.height / 2,
          top: r.top,
          bottom: r.bottom,
          left: r.left,
          right: r.right,
        };
      },
      sel,
      { polling: 100 },
    );
    return h.jsonValue();
  };
  const board = (p) => at(p, '#view .boardwrap');
  const labels = (p, sel) => p.$$eval(sel, (x) => x.map((e) => e.getAttribute('aria-label')).join(', '));
  const overlap = (a, c) => !(a.bottom <= c.top || c.bottom <= a.top || a.right <= c.left || c.right <= a.left);

  // ---------- phone ----------
  let { ctx, p } = await start({ width: 390, height: 844 }, true);
  const cdp = await ctx.newCDPSession(p);
  const touch = async (pts, hold) => {
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: pts[0].x, y: pts[0].y }] });
    for (const q of pts.slice(1)) {
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: q.x, y: q.y }] });
    }
    if (hold) await settle(p); // the long-press timer fires
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  };
  console.log(
    'phone: the old board toolbars are gone',
    await p.$$eval('#view .bbar, #view .pcadd', (x) => x.every((e) => !e.offsetHeight)),
  );
  let bd = await board(p);
  const n0 = await notes(p);
  await p.tap('#tkToolsBtn');
  await p.tap('#tkStrip [aria-label="Note"]');
  await p.waitForSelector('#tkNote.tk-npfresh');
  console.log('Note in Tools adds a note', await p.$$eval('#tkNote.tk-npfresh', (x) => x.length));
  await p.waitForSelector('#tkNote.tk-npfresh [contenteditable="true"]:focus');
  console.log('ready to type', true);
  await p.keyboard.type('An idea');
  await p.keyboard.press('Control+Enter');
  await p.waitForFunction(() => Object.values(__store.boardels).some((e) => e.text === 'An idea'));
  console.log('message', await p.$eval('#toast', (e) => e.textContent));
  await p.click('#toast button');
  await p.waitForFunction((n) => Object.values(__store.boardels).filter((e) => e.type === 'note').length === n, n0);
  console.log('Undo removes it', (await notes(p)) === n0);
  // tap a note: its menu
  let n2 = await at(p, '#view .drag[data-id="n2"]');
  await p.touchscreen.tap(n2.left + 30, n2.top + 20);
  await p.waitForSelector('#tkElMenu');
  console.log('tap a note opens its menu', await labels(p, '#tkElMenu button'));
  await p.click('#tkElMenu [aria-label="Note colour"]');
  await p.waitForFunction(() => __store.boardels.n2.hl === true);
  await p.waitForSelector('#view .drag.tk-hl[data-id="n2"]');
  console.log('Note colour fills the note', true);
  await p.keyboard.press('Escape');
  await p.waitForFunction(() => !document.querySelector('#tkColours:popover-open'));
  n2 = await at(p, '#view .drag[data-id="n2"]');
  await p.touchscreen.tap(n2.left + 30, n2.top + 20);
  await p.waitForSelector('#tkElMenu');
  await p.click('#tkElMenu [aria-label="More actions"]');
  await p.waitForSelector('#tkStrip[data-key="actions"]');
  console.log('More actions opens the action strip', await labels(p, '#tkStrip .tk-chip'));
  await p.click('#tkStrip [aria-label="Remove from this page"]');
  await p.waitForFunction(() => __store.boardels.n2.container === 'main');
  await settle(p);
  console.log('Remove never asks', await p.evaluate(() => !document.querySelector('dialog[open]')));
  console.log(
    'its link is kept',
    await p.evaluate(() => !!__store.boardels.l1),
    'drawn',
    await p.$$eval('#view .bedge', (x) => x.length),
  );
  console.log('message', await p.$eval('#toast', (e) => e.textContent));
  await p.click('#toast button');
  await p.waitForFunction(() => __store.boardels.n2.container !== 'main');
  await settle(p);
  console.log('Undo brings back the note and its link', (await links(p)) === 1);
  // long-press: the tool ring on empty space, the note ring on a note
  bd = await board(p);
  await touch([{ x: bd.left + 280, y: bd.top + 300 }], 800);
  await p.waitForSelector('#tkRing');
  console.log('long-press on empty space: tool ring', await labels(p, '#tkRing .tk-slice'));
  const ring = await p.$$eval('#tkRing .tk-slice', (x) =>
    x.every((e) => {
      const r = e.getBoundingClientRect();
      return r.left >= 0 && r.right <= innerWidth && r.top >= 0 && r.bottom <= innerHeight;
    }),
  );
  console.log('the ring stays on screen', ring);
  await p.click('#tkRing [aria-label="Note"]');
  await p.waitForSelector('#tkNote.tk-npfresh');
  console.log('Note from the ring adds a note where pressed', true);
  await p.keyboard.press('Escape');
  n2 = await at(p, '#view .drag[data-id="n1"]');
  await touch([{ x: n2.left + 30, y: n2.top + 20 }], 800);
  await p.waitForSelector('#tkRing');
  console.log('long-press on a note: note ring', await labels(p, '#tkRing .tk-slice'));
  await p.keyboard.press('Escape');
  // Tools: the strip fills from the Tools button, bottom row first, two rows at most, then sideways
  await p.click('#tkToolsBtn');
  await p.waitForSelector('#tkStrip[data-key="tools"]');
  console.log('Tools is expanded', await p.$eval('#tkToolsBtn', (e) => e.getAttribute('aria-expanded')));
  const st = await p.evaluate(() => {
    const rows = [...document.querySelectorAll('#tkStrip .tk-rows .tk-row')];
    const bottom = rows[rows.length - 1].querySelectorAll('.tk-chip');
    const tools = document.querySelector('#tkToolsBtn').getBoundingClientRect();
    const first = bottom[0].getBoundingClientRect();
    return {
      rows: rows.length,
      first: bottom[0].getAttribute('aria-label'),
      nearTools: Math.abs(first.right - tools.right) < 24,
      chips: [...document.querySelectorAll('#tkStrip .tk-chip')].every(
        (c) => c.offsetWidth >= 44 && c.offsetHeight >= 44,
      ),
    };
  });
  console.log('strip', JSON.stringify(st));
  await p.evaluate(() => localStorage.setItem('rb.labels', '1'));
  await p.click('#tkToolsBtn');
  await p.evaluate(() => {
    document.body.classList.add('tk-labels');
  });
  await p.click('#tkToolsBtn');
  await p.waitForSelector('#tkStrip[data-key="tools"]');
  console.log(
    'with labels, the rest scrolls sideways',
    await p.evaluate(() => {
      const o = document.querySelector('#tkStrip .tk-over');
      return document.querySelectorAll('#tkStrip .tk-rows .tk-row').length <= 2 && !!o && o.children.length > 0;
    }),
  );
  // a message while the strip is open: Pan says how it works
  await p.click('#tkStrip [aria-label="Pan"]');
  await p.waitForFunction(() => /Pan/.test(document.querySelector('#toast').textContent));
  await p.click('#tkToolsBtn');
  await p.waitForSelector('#tkStrip[data-key="tools"]');
  await p.click('#tkStrip [aria-label="Pan"]');
  await p.click('#tkToolsBtn');
  await p.waitForSelector('#tkStrip[data-key="tools"]');
  const toastBox = await at(p, '#toast');
  const strip = await at(p, '#tkStrip');
  const bar = await at(p, '#tkBottom');
  console.log('messages never cover the strip or the bottom bar', !overlap(toastBox, strip) && !overlap(toastBox, bar));
  await p.click('#tkStrip [aria-label="Reorder"]');
  await p.waitForSelector('#tkStrip[data-key="reorder"]');
  await p.click('#tkStrip [data-tool="table"]');
  await p.click('#tkMoveLeft');
  await p.click('#tkReorderDone');
  console.log(
    'Reorder saves the order on this device',
    await p.evaluate(() =>
      JSON.parse(localStorage.getItem('rb.toolorder.u1') || localStorage.getItem('rb.toolorder.me'))
        .slice(0, 3)
        .join(' '),
    ),
  );
  // swipe down from the board's top edge: search
  bd = await board(p);
  await touch([
    { x: bd.left + 200, y: bd.top + 8 },
    { x: bd.left + 200, y: bd.top + 40 },
    { x: bd.left + 200, y: bd.top + 120 },
  ]);
  await p.waitForSelector('#tkPal[open]');
  console.log('swipe down from the top opens search', true);
  await p.keyboard.press('Escape');
  // Lasso, from Tools: a drag draws around the notes
  await p.click('#tkToolsBtn');
  await p.click('#tkStrip [aria-label="Lasso"]');
  await settle(p);
  n2 = await at(p, '#view .drag[data-id="n1"]');
  await touch([
    { x: n2.left - 20, y: n2.top - 20 },
    { x: n2.right + 20, y: n2.top - 20 },
    { x: n2.right + 20, y: n2.bottom + 20 },
    { x: n2.left - 20, y: n2.bottom + 20 },
    { x: n2.left - 22, y: n2.top - 18 },
  ]);
  await p.waitForSelector('#view .drag.msel');
  console.log(
    'drag around a note lassoes it',
    await p.$$eval('#view .drag.msel', (x) => x.map((e) => e.dataset.id).join()),
  );
  console.log('no sideways scroll', await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  await ctx.close();

  // ---------- desktop ----------
  ({ ctx, p } = await start({ width: 1440, height: 900 }, false));
  console.log('desktop dock', await labels(p, '#tkDock button'));
  console.log('zoom', await p.$eval('#tkZoom .tk-zoomval', (e) => e.textContent));
  bd = await board(p);
  await p.click('#tkDockNote');
  await p.waitForSelector('#tkNote.tk-npfresh');
  console.log('the Note button adds a note', true);
  await p.waitForSelector('#tkNote.tk-npfresh [contenteditable="true"]:focus');
  await p.keyboard.press('Escape');
  await p.waitForFunction((n) => Object.values(__store.boardels).filter((e) => e.type === 'note').length === n, n0);
  await settle(p);
  n2 = await at(p, '#view .drag[data-id="n2"]');
  await p.mouse.click(n2.left + 30, n2.top + 20);
  await p.waitForSelector('#tkElMenu');
  console.log('desktop element menu', await labels(p, '#tkElMenu button'));
  console.log('menu buttons name their shortcut', await p.$eval('#tkDock [aria-label="Note"]', (e) => e.title));
  // the link dot: drag it onto another note
  const dot = await at(p, '#view .tk-linkdot');
  const n1 = await at(p, '#view .drag[data-id="n1"]');
  const l0 = await links(p);
  await p.mouse.move(dot.x, dot.y);
  await p.mouse.down();
  await p.mouse.move(dot.x + 40, dot.y - 60, { steps: 4 });
  await p.mouse.move(n1.x, n1.y, { steps: 6 });
  await p.mouse.up();
  await p.waitForFunction((n) => Object.values(__store.boardels).filter((e) => e.type === 'link').length === n + 1, l0);
  console.log('dragging the link dot onto a note links them', true);
  await p.mouse.click(n2.left + 30, n2.top + 20);
  await p.waitForFunction(() => /-sn2/.test(location.hash));
  await p.keyboard.press('Delete');
  await p.waitForFunction(() => __store.boardels.n2.container === 'main');
  console.log('the Delete key takes the selected note off the page', true);
  await p.keyboard.press('Control+z');
  await p.waitForFunction(() => __store.boardels.n2.container !== 'main');
  console.log('Ctrl+Z undoes it', true);
  bd = await board(p);
  await p.mouse.move(bd.left + 900, bd.top + 400);
  await p.mouse.down({ button: 'right' });
  await p.waitForSelector('#tkRing');
  await p.mouse.up({ button: 'right' });
  console.log('a long right-click opens the tool ring', (await p.$$('#tkRing .tk-slice')).length);
  await p.keyboard.press('Escape');
  await p.click('#tkDockPointer');
  await p.waitForSelector('#tkStrip[data-key="pointer"]');
  console.log('Pointer offers', await labels(p, '#tkStrip .tk-chip'));
  await p.click('#tkStrip [aria-label="Lasso"]');
  await p.waitForFunction(
    () => document.querySelector('#tkDockPointer').getAttribute('aria-label') === 'Pointer: Lasso',
  );
  console.log(
    'the chosen mode becomes the button',
    await p.$eval('#tkDockPointer', (e) => e.getAttribute('aria-label')),
  );
  await p.keyboard.press('t');
  await p.waitForSelector('#tkStrip[data-key="tools"]');
  console.log('T opens Tools in one row', await p.$$eval('#tkStrip .tk-rows .tk-row', (x) => x.length));
  console.log('Reorder is last', await p.$eval('#tkStrip .tk-chip:last-child', (e) => e.getAttribute('aria-label')));
  await ctx.close();
  console.log('errors', JSON.stringify(errs));
  await b.close();
})();
