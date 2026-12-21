// A navigation draws the view once. This person's own presence write does not redraw it; someone else's does.
// A board's first open saves where its items go, and those saves coming back do not redraw it.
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
  await settle(p);
  await p.evaluate(() => {
    window.__draws = 0;
    new MutationObserver(() => window.__draws++).observe(document.querySelector('#view'), { childList: true });
  });
  for (const v of ['data', 'research', 'review']) {
    await p.evaluate((v) => (location.hash = '#' + v), v);
    await p.waitForFunction((v) => location.hash.startsWith('#' + v), v);
    await settle(p);
  }
  console.log('draws for 3 navigations', await p.evaluate(() => window.__draws));
  await p.evaluate(() => {
    window.__draws = 0;
    __store.presence = __store.presence || {};
    __store.presence.someone = { topic: 't1', view: 'data', at: Date.now() };
    __emit('presence');
  });
  await p.waitForFunction(() => window.__draws > 0);
  await settle(p);
  console.log('draws when someone else arrives', await p.evaluate(() => window.__draws));
  // a board's first open places its new items and saves the places, without drawing again when the saves come back
  await p.evaluate(() => {
    for (let i = 2; i <= 9; i++)
      __store.items['i' + i] = {
        topic: 't1',
        kind: 'control',
        ref: 'C' + i,
        name: 'Control ' + i,
        status: 'not checked',
      };
    __emit('items');
  });
  await settle(p);
  await p.evaluate(() => (window.__draws = 0));
  await p.evaluate(() => (location.hash = '#map'));
  await p.waitForFunction(() => location.hash.startsWith('#map'));
  await p.waitForFunction(() => Object.keys(__store.layout || {}).length >= 9);
  await settle(p);
  console.log('places saved on first board open', await p.evaluate(() => Object.keys(__store.layout).length));
  console.log('draws for the first board open', await p.evaluate(() => window.__draws));
  console.log('errors', errs.length ? errs.join(' | ') : 'none');
  await b.close();
})().catch((e) => {
  console.log('CRASH', e.message);
  process.exit(1);
});
