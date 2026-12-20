// Page canvas: a page's Whiteboard mode is one board. Its other containers and its sub-pages are cards on it.
// Drag a card's title to move it, drag an edge to resize, and double-click or press Enter to open it. A page with
// no board keeps the stacked layout and offers to make one.
const { chromium, out: OUT } = require('./pw.cjs');
const fs = require('fs');
// a failure's last line names its step, since the test runner shows only that line
process.on('unhandledRejection', (e) => {
  console.error(e);
  console.error('pagecanvas failed: ' + String((e && e.message) || e).split('\n')[0]);
  process.exit(1);
});
(async () => {
  fs.writeFileSync(
    OUT + '/index.html',
    fs
      .readFileSync(require('path').join(__dirname, '..', 'app', 'index.html'), 'utf8')
      .replace('<script>', '<script src="mock.js"></script><script>'),
  );
  const b = await chromium.launch({ executablePath: process.env.CHROME || undefined });
  const errs = [];
  const p = await b.newPage({ viewport: { width: 1366, height: 900 } });
  p.on('pageerror', (e) => errs.push(e.message));
  p.on('console', (m) => {
    if (m.type() === 'error') errs.push(m.text());
  });
  await p.goto('file://' + OUT + '/index.html#overview');
  // wait until the app has opened its workspace and rewritten the address (#overview-tt1). Under load that rewrite
  // can come late and undo the next goto.
  await p.waitForFunction(() => location.hash === '#overview-tt1');
  await p.evaluate(() => {
    const S = __store;
    Object.assign(S.items, {
      i2: { topic: 't1', kind: 'control', ref: 'C1', name: 'Access control', status: 'not checked' },
    });
    S.containers = {
      c0: { topic: 't1', name: 'Security board', kind: 'board', filter: {} },
      c1: { topic: 't1', name: 'Controls', kind: 'table', filter: { kind: 'control' } },
      c3: { topic: 't1', name: 'Contracts', kind: 'table', filter: { kind: 'document' } },
    };
    S.boardels = Object.assign(S.boardels || {}, {
      n1: { topic: 't1', type: 'note', container: 'c0', text: 'Start here', x: 40, y: 40 },
    });
    S.pages = {
      p1: { topic: 't1', name: 'Security', containers: ['c0', 'c1'], at: 1 },
      p2: { topic: 't1', name: 'Threats', parent: 'p1', containers: [], at: 1 },
      p3: { topic: 't1', name: 'Suppliers', containers: ['c3'], at: 2 },
    };
    ['items', 'containers', 'boardels', 'pages'].forEach(__emit);
  });
  // resolves once the page has made no DOM change for 300 ms
  const settle = () =>
    p.evaluate(
      () =>
        new Promise((ok) => {
          let t = setTimeout(done, 300);
          const cap = setTimeout(done, 5000);
          const mo = new MutationObserver(() => {
            clearTimeout(t);
            t = setTimeout(done, 300);
          });
          function done() {
            clearTimeout(t);
            clearTimeout(cap);
            mo.disconnect();
            ok();
          }
          mo.observe(document.body, { subtree: true, childList: true, attributes: true });
        }),
    );
  await p.goto('file://' + OUT + '/index.html#pages-tt1-pp1');
  await p.waitForSelector('.pcanvas svg.board .pcard');
  const cards = () =>
    p.$$eval('.pcanvas svg.board > .pcard', (x) => x.map((g) => g.querySelector('.pctitle').textContent));
  console.log('one canvas', await p.locator('section.pcanvas').count(), 'cards', JSON.stringify(await cards()));
  console.log(
    'note on the same board',
    await p.locator('.pcanvas svg.board > .drag text:text-is("Start here")').count(),
  );
  console.log('stacked blocks gone', await p.locator('section h2:text-is("Controls")').count());
  console.log('table inside its card', await p.textContent('.pcard .pcbody td:nth-child(2)'));
  console.log('board says', await p.getAttribute('.pcanvas svg.board', 'aria-label'));
  const pos = (n) =>
    p.$eval(`.pcanvas svg.board > .pcard:has(.pctitle:text-is("${n}"))`, (g) => g.getAttribute('transform'));
  const head = (n) => p.locator(`.pcanvas svg.board > .pcard:has(.pctitle:text-is("${n}")) > .pchead`);
  console.log('Controls at', await pos('Controls'));
  // drag only once the page has stopped redrawing, or the title bar grabbed can be replaced mid-drag. Under heavy
  // load a drag can still miss, so it is tried up to three times until the card's saved place has moved.
  const moved = () => p.evaluate(() => Object.values(__store.boardels).some((e) => e.type === 'card' && e.x !== 24));
  for (let n = 0; n < 3 && !(await moved()); n++) {
    await settle();
    const hb = await head('Controls').boundingBox();
    await p.mouse.move(hb.x + 60, hb.y + 12);
    await p.mouse.down();
    await p.mouse.move(hb.x + 700, hb.y + 40, { steps: 8 });
    await p.mouse.up();
    await p
      .waitForFunction(() => Object.values(__store.boardels).some((e) => e.type === 'card' && e.x !== 24), null, {
        timeout: 8000,
      })
      .catch(() => {});
  }
  if (!(await moved())) throw new Error('step: the card drag never saved a new place');
  const saved = await p.evaluate(() => {
    const e = Object.values(__store.boardels).find((x) => x.type === 'card');
    return [e.page, e.refK, e.refId, e.container, e.w, e.h].join(' ');
  });
  // the page draws the card where the saved record puts it (not where the drag left it)
  await p.waitForFunction(() => {
    const e = Object.values(__store.boardels).find((x) => x.type === 'card');
    if (!e || e.x === 24) return false;
    const g = document.querySelector('.pcard[data-id="pc~p1~c~c1"]');
    return e && g && g.getAttribute('transform') === 'translate(' + e.x + ' ' + e.y + ')';
  });
  await settle();
  await p.waitForFunction(() => {
    const e = Object.values(__store.boardels).find((x) => x.type === 'card');
    if (!e || e.x === 24) return false;
    const g = document.querySelector('.pcard[data-id="pc~p1~c~c1"]');
    return e && g && g.getAttribute('transform') === 'translate(' + e.x + ' ' + e.y + ')';
  });
  console.log('moved to', await pos('Controls'), '| saved', saved);
  await p.click('.pcard select[aria-label="Show Threats here as"]');
  await p.selectOption('.pcard select[aria-label="Show Threats here as"]', 'outline');
  await p.waitForSelector('.pcard .pagetree');
  console.log('sub-page as outline in its card', await p.locator('.pcard .pagetree').count());
  await head('Controls').dblclick();
  await p.waitForSelector('.focusv');
  console.log('double-click opens', await p.textContent('.focusv h2'));
  await p.click('.focusv button:text-is("← Back to Security")');
  await p.waitForSelector('.pcanvas .pcard');
  await p.focus('.pcanvas svg.board > .pcard:has(.pctitle:text-is("▤ Threats"))');
  await p.keyboard.press('Enter');
  await p.waitForSelector('.partof');
  console.log('Enter opens the sub-page', await p.textContent('.partof'));
  await p.goto('file://' + OUT + '/index.html#pages-tt1-pp3');
  await p.waitForSelector('.pcoffer');
  console.log('no board yet', await p.textContent('.pcoffer'), '|', await p.getAttribute('.pcoffer', 'title'));
  await p.waitForSelector('section h2:text-is("Contracts")');
  console.log('still stacked', await p.locator('section h2:text-is("Contracts")').count());
  await p.click('.pcoffer');
  await p.waitForSelector('.pcanvas .pcard');
  console.log('made', JSON.stringify(await cards()), '|', await p.textContent('#toast span'));
  console.log('errors', errs.length ? errs : 'none');
  await b.close();
})();
