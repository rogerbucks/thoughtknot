// A navigation draws the view once. This person's own presence write does not redraw it; someone else's does.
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
  console.log('errors', errs.length ? errs.join(' | ') : 'none');
  await b.close();
})().catch((e) => {
  console.log('CRASH', e.message);
  process.exit(1);
});
