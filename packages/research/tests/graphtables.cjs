// spec/55 the workspace's tables in Graph. A table is a group and a row a dot. It starts as a map of the tables, and a
// group opens to its rows. A table that joins two others can be drawn as lines that carry its numbers.
const { chromium, out: OUT, settle, loaded } = require('./pw.cjs');
const { trade } = require('./fixtures/trade.cjs');
const fs = require('fs');
(async () => {
  fs.writeFileSync(
    OUT + '/index.html',
    fs
      .readFileSync(require('path').join(__dirname, '..', 'app', 'index.html'), 'utf8')
      .replace('<script>', '<script src="mock.js"></script><script>'),
  );
  const b = await chromium.launch({ executablePath: process.env.CHROME });
  const errs = [];
  const p = await b.newPage({ viewport: { width: 1366, height: 900 }, reducedMotion: 'reduce' });
  p.on('pageerror', (e) => errs.push(e.message));
  await p.goto('file://' + OUT + '/index.html#overview');
  await loaded(p);
  await p.evaluate(trade);
  await p.evaluate(() => {
    __store.pages = { p1: { topic: 't1', name: 'Buying', containers: [], at: 1 } };
    localStorage.setItem('rb.pmode', JSON.stringify({ p1: 'graph' }));
    __emit('pages');
    location.hash = '#pages-tt1-pp1';
  });
  await p.waitForSelector('.gr-tables');
  await settle(p);
  const press = async (q) => {
    await p.click(q);
    await settle(p);
  };
  const say = async (what) =>
    console.log(
      what,
      '|',
      await p.textContent('.gr-bar [role=status]'),
      '| groups',
      (await p.$$eval('.gr-ti', (x) => x.map((e) => e.textContent))).join(', '),
      '| highways',
      (await p.$$eval('.gr-map [data-k^="r:"]', (x) => x.map((e) => e.getAttribute('aria-label')))).sort().join('; '),
      '| dots',
      (await p.$$eval('.gr-map .gr-n', (x) => x.map((e) => e.getAttribute('aria-label')))).join('; '),
    );
  const card = () =>
    p.$eval('.gr-card', (c) =>
      [...c.querySelectorAll('h3,h4,p,li,button')]
        .filter((x) => !x.closest('li') || x.tagName === 'LI')
        .map((x) => x.textContent)
        .join(' / '),
    );
  // 1. the switch opens the table map, and its card says what one row of each table is
  await press('.gr-tables');
  await say('map');
  console.log('card', await card());
  // 2. a table opens to its rows
  await press('[data-k="f:tb:sup"]');
  await say('suppliers open');
  await press('[data-k="n:s1"]');
  console.log('row', await card());
  await press('[data-k="n:s1"]');
  // 3. quotes as lines between suppliers and products, with their numbers
  await press('[data-k="lines:quo"]');
  await say('lines');
  await press('[data-k="n:s1"]');
  console.log('row', await card());
  // 4. a step of the zoom goes back to the page
  await press('[data-k="zoom:page"]');
  console.log('back', await p.getAttribute('.gr-tables', 'aria-pressed'));
  // 5. on a phone the map fits
  await p.setViewportSize({ width: 390, height: 844 });
  await settle(p);
  await press('.gr-tables');
  console.log(
    'phone fits',
    await p.evaluate(
      () =>
        document.documentElement.scrollWidth <= innerWidth &&
        document.querySelector('.gr-map').getBoundingClientRect().right <= innerWidth,
    ),
  );
  console.log('errors', errs.length ? errs.join(' | ') : 'none');
  await b.close();
})();
