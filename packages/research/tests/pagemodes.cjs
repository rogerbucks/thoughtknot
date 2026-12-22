// Page modes: a page opens as its whiteboard; Outline lists the page and its sub-pages; Graph shows what the page
// holds and what it links to outside itself. The choice is kept per page in this browser.
const { chromium, out: OUT } = require('./pw.cjs');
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
      i3: { topic: 't1', kind: 'risk', ref: 'R1', name: 'Data breach', status: 'not checked' },
      i4: { topic: 't1', kind: 'document', ref: 'D1', name: 'Vendor contract', status: 'not checked' },
    });
    S.relations = {
      r1: { topic: 't1', from: 'i2', to: 'i3', label: 'reduces' },
      r2: { topic: 't1', from: 'i2', to: 'i4', label: 'is required by' },
    };
    S.containers = {
      c1: { topic: 't1', name: 'Controls', kind: 'table', filter: { kind: 'control' } },
      c2: { topic: 't1', name: 'Risks', kind: 'table', filter: { kind: 'risk' } },
      c3: { topic: 't1', name: 'Contracts', kind: 'table', filter: { kind: 'document' } },
    };
    S.pages = {
      p1: { topic: 't1', name: 'Security', containers: ['c1'], at: 1 },
      p2: { topic: 't1', name: 'Threats', parent: 'p1', containers: ['c2'], at: 1 },
      p3: { topic: 't1', name: 'Suppliers', containers: ['c3'], at: 2 },
    };
    ['items', 'relations', 'containers', 'pages'].forEach(__emit);
  });
  await p.goto('file://' + OUT + '/index.html#pages-tt1-pp1');
  await p.waitForSelector('.pmodes');
  const modes = () =>
    p.$$eval('.pmodes button', (x) =>
      x.map((b) => b.textContent + (b.getAttribute('aria-pressed') === 'true' ? '*' : '')),
    );
  console.log('modes', JSON.stringify(await modes()));
  console.log('whiteboard shows the container', await p.isVisible('section h2:text-is("Controls")'));
  const cards = () => p.$$eval('.subpg .subpg-name', (x) => x.map((t) => t.textContent));
  console.log('sub-page cards', JSON.stringify(await cards()), await p.textContent('.subpg > .small'));
  await p.selectOption('select[aria-label="Add an existing page here as a sub-page"]', { label: 'Suppliers' });
  await p.waitForFunction(() => document.querySelectorAll('.subpg').length === 2);
  console.log('added', JSON.stringify(await cards()), await p.textContent('#toast span'));
  await p.click('#toast button:text-is("Undo")');
  await p.waitForFunction(() => document.querySelectorAll('.subpg').length === 1);
  console.log('undone', JSON.stringify(await cards()));
  const fmt = (v) => p.selectOption('select[aria-label="Show Threats here as"]', v);
  await fmt('whiteboard');
  await p.waitForSelector('.subpg .subc h4');
  console.log(
    'inline whiteboard',
    await p.textContent('.subpg .subc h4'),
    JSON.stringify(await p.$$eval('.subpg .subc th', (x) => x.map((t) => t.textContent).slice(0, 3))),
  );
  console.log(
    'inline row',
    await p.textContent('.subpg .subc td:nth-child(2)'),
    'add row',
    await p.locator('.subpg .subc button:text-is("Add row")').count(),
  );
  await fmt('outline');
  await p.waitForSelector('.subpg .pagetree');
  console.log(
    'inline outline',
    JSON.stringify(await p.$$eval('.subpg .pagetree li', (x) => x.map((li) => li.firstChild.textContent))),
  );
  await fmt('slides');
  await p.waitForSelector('.subpg .slide[tabindex]');
  console.log('inline slides', await p.getAttribute('.subpg .slide[tabindex]', 'aria-label'));
  await fmt('card');
  await p.waitForFunction(() => !document.querySelector('.subpg .slide[tabindex]'));
  console.log('card again', await p.$eval('.subpg', (e) => e.className));
  await p.click('.subpg-name:text-is("Threats")');
  await p.waitForSelector('.partof');
  console.log('sub-page says', await p.textContent('.partof'), '| its cards', await p.textContent('.subpgsec .empty'));
  await p.click('.partof a');
  await p.waitForSelector('.subpg');
  await p.click('.subpg button:text-is("Move up")');
  await p.waitForFunction(() => !document.querySelector('.subpg'));
  console.log('moved up', await p.textContent('#toast span'));
  await p.click('#toast button:text-is("Undo")');
  await p.waitForSelector('.subpg');
  console.log('back under', JSON.stringify(await cards()));
  await p.click('.pmodes button:text-is("Outline")');
  await p.waitForSelector('.pagetree');
  console.log('modes', JSON.stringify(await modes()));
  console.log(
    'outline',
    JSON.stringify(await p.$$eval('.pagetree li', (x) => x.map((li) => li.firstChild.textContent))),
  );
  console.log('container sections gone', !(await p.isVisible('section h2:text-is("Controls")')));
  await p.click('.pmodes button:text-is("Graph")');
  await p.waitForSelector('.gr-map');
  console.log('graph says', await p.textContent('.gr-bar [role=status]'));
  console.log('graph elements', JSON.stringify(await p.$$eval('.gr-n text', (x) => x.map((t) => t.textContent))));
  console.log(
    'sub-pages',
    JSON.stringify(await p.locator('.gr-card h3:text-is("Sub-pages") + ul li').allTextContents()),
  );
  console.log(
    'links out',
    JSON.stringify(await p.locator('.gr-card h3:text-is("Links out of this page") + ul li').allTextContents()),
  );
  await p.click('.pmodes button:text-is("Slides")');
  await p.waitForSelector('.slide[tabindex]');
  const slide = () => p.getAttribute('.slide[tabindex]', 'aria-label');
  console.log('slide', await slide(), 'previous off', await p.isDisabled('.slnav button:text-is("← Previous")'));
  console.log('slide shows', JSON.stringify(await p.$$eval('.slide[tabindex] h3', (x) => x.map((t) => t.textContent))));
  // a redraw between the focus and the key takes the focus away, and the key goes nowhere: then press it again. Both
  // keys stop at an end, so a second press changes nothing.
  const press = async (key, n) => {
    for (let i = 0; i < 10; i++) {
      await p.locator('.slide[tabindex]').press(key);
      const there = p.waitForFunction(
        (x) => document.querySelector('.slide[tabindex]').getAttribute('aria-label').startsWith(x),
        n,
        { timeout: 3000 },
      );
      if (await there.then(() => true).catch(() => false)) return;
    }
    throw new Error('the slide did not change to ' + n);
  };
  await press('ArrowRight', '2');
  console.log('slide', await slide(), 'trail', await p.textContent('.slide[tabindex] .sld-trail'));
  // a redraw replaces the slide, and the focus follows
  await p
    .waitForFunction(() => document.activeElement.matches('.slide[tabindex]'), null, { timeout: 5000 })
    .catch(() => {});
  console.log('focus stays on the slide', await p.evaluate(() => document.activeElement.matches('.slide[tabindex]')));
  console.log('next off at the end', await p.isDisabled('.slnav button:text-is("Next →")'));
  await press('Home', '1');
  console.log('home', await slide());
  await p.click('#sidebody a:text-is("Overview")');
  await p.goto('file://' + OUT + '/index.html#pages-tt1-pp1');
  await p.waitForSelector('.pmodes');
  console.log('kept on return', JSON.stringify(await modes()));
  await p.click('.pmodes button:text-is("Canvas")');
  await p.waitForSelector('section h2:text-is("Controls")');
  console.log('back to whiteboard', JSON.stringify(await modes()));
  console.log('errors', errs.length ? errs : 'none');
  await b.close();
})();
