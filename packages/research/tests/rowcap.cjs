// Nothing is held back (spec/30): a long list adds the rest by itself as its end comes near, with no button to press.
const OUT = require('./pw.cjs').out;
const { chromium, loaded, settle } = require('./pw.cjs');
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
  const p = await b.newPage({ viewport: { width: 1280, height: 900 } });
  p.on('pageerror', (e) => errs.push(e.message));
  await p.goto('file://' + OUT + '/index.html#overview');
  await loaded(p);
  await p.evaluate(() => {
    for (let i = 2; i <= 450; i++)
      __store.items['i' + i] = {
        topic: 't1',
        kind: 'framework',
        ref: 'F' + i,
        name: 'Framework ' + i,
        status: 'not checked',
      };
    __emit('items');
  });
  await p.goto('file://' + OUT + '/index.html#data');
  await p.waitForSelector('#view .growend');
  await settle(p);
  const rows = () => p.locator('#view tbody tr:not(.growend)').count();
  const table = p.locator('#view table', { hasText: 'Framework 2' });
  console.log('heading', await p.locator('#view h2', { hasText: 'Frameworks and sources' }).textContent());
  console.log(
    'first open',
    await rows(),
    '| rows a screen reader is told of',
    await table.getAttribute('aria-rowcount'),
  );
  // The end row is replaced as soon as it nears the screen, so the scroll is one step: Playwright's own scroll waits for
  // the row to hold still first, and can find it gone.
  const toView = (el) => el.scrollIntoView({ block: 'center' });
  const toEnd = async (sel, many) => {
    await p.locator(sel + ' .growend').evaluate(toView);
    await p.waitForFunction(
      ([s, n]) => document.querySelectorAll(s + ' .growend ~ *, ' + s + ' [aria-rowindex]').length > n,
      [sel, many],
    );
    await settle(p);
  };
  await toEnd('#view', 200);
  console.log('after scrolling to the end', await rows());
  await p.evaluate(() => __emit('items'));
  await settle(p);
  console.log('after a redraw', await rows());
  // the browser's own find looks only at what is drawn, so the rest is drawn first
  await p.keyboard.press('Control+f');
  console.log("for the browser's find", await rows(), '| left', await p.locator('#view .growend').count());

  await p.goto('file://' + OUT + '/index.html#nav');
  await p.waitForSelector('#view .growend');
  await settle(p);
  const els = p.locator('#view section', { hasText: 'Elements (' }).last();
  console.log('navigator', await els.locator('h2').textContent(), '|', await els.locator('li:not(.growend)').count());
  await els.locator('.growend').evaluate(toView);
  await p.waitForFunction(() => document.querySelectorAll('#view li[aria-posinset]').length > 200);
  await p.evaluate(() => window.dispatchEvent(new Event('beforeprint')));
  console.log('navigator, printed', await els.locator('li').count());

  // the finder: every match, with Ask Claude in sight under them
  await p.keyboard.press('Control+k');
  await p.fill('#tkPalQ', 'framework');
  await settle(p);
  const ask = p.locator('#tkPalList .tk-palask');
  console.log('finder', await p.locator('#tkPalList [role=option]').count(), '|', await ask.textContent());
  const seen = () =>
    ask.evaluate((a) => {
      const l = a.parentElement.getBoundingClientRect(),
        r = a.getBoundingClientRect();
      return r.top >= l.top && r.bottom <= l.bottom + 1;
    });
  console.log('Ask Claude in sight', await seen());
  for (let i = 0; i < 60; i++) await p.keyboard.press('ArrowDown');
  await settle(p);
  const on = p.locator('#tkPalList [aria-selected=true]');
  console.log(
    '60 down',
    await on.count(),
    '| in sight',
    await on.evaluate((o) => {
      const l = o.parentElement.getBoundingClientRect(),
        r = o.getBoundingClientRect();
      return r.top >= l.top - 1 && r.bottom <= l.bottom + 1;
    }),
  );
  await p.keyboard.press('Escape');

  // a full list in a small box scrolls, and takes the keyboard
  await p.goto('file://' + OUT + '/index.html#blindspots');
  await p.waitForSelector('.quad');
  await settle(p);
  const uk = p.locator('.quad.quk');
  console.log(
    'blind spots',
    await uk.locator('.pill').textContent(),
    '| drawn',
    await uk.locator('li:not(.growend)').count(),
    '| tab stop',
    await uk.locator('.fulllist').getAttribute('tabindex'),
  );
  // the comparison grid draws more columns as it is scrolled sideways
  await p.evaluate(() => {
    Object.values(__store.items).forEach((x, i) => (x.props = { effort: i, value: i % 5 }));
    __store.containers = { c1: { topic: 't1', name: 'All', kind: 'table', filter: { kind: 'framework' } } };
    __store.pages = { p1: { topic: 't1', name: 'All', containers: ['c1'], at: 1 } };
    ['items', 'containers', 'pages'].forEach(__emit);
  });
  await p.goto('file://' + OUT + '/index.html#pages-tt1-pp1');
  await p.locator('.pmodes button:text-is("Matrix")').dispatchEvent('click'); // the view menu holds it
  await p.click('.seg button:text-is("Comparison grid")');
  await p.waitForSelector('table.cmp .growend', { state: 'attached' });
  await settle(p);
  const cols = () =>
    p.$$eval('table.cmp tr', (x) => [...new Set(x.map((r) => r.querySelectorAll('[data-id]').length))]);
  const before = await cols();
  await p.locator('table.cmp .growend').evaluate(toView);
  await p.waitForFunction((n) => document.querySelectorAll('table.cmp thead [data-id]').length > n, before[0]);
  await settle(p);
  const after = await cols();
  console.log(
    'comparison grid',
    before.length === 1 && after.length === 1 && after[0] > before[0],
    '|',
    (await p.locator('table.cmp').locator('xpath=ancestor::section').textContent()).match(/\d+ things side by side/)[0],
  );
  console.log('more buttons anywhere', await p.getByText(/\b\d+ more\b|not shown|showing the first/i).count());
  console.log('errors', errs.length ? errs.join(' | ') : 'none');
  await b.close();
})().catch((e) => {
  console.log('CRASH', e.message);
  process.exit(1);
});
