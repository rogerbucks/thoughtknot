// Long tables show 200 rows at a time, with a button for the next 200, so a big workspace never draws every row.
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
  await p.waitForSelector('#view .morerow');
  await settle(p);
  const state = async () =>
    [
      await p.locator('#view tbody tr:not(.morerow)').count(),
      (await p.locator('#view .morerow button').allTextContents()).join(''),
    ].join(' | ');
  console.log('first open', await state());
  await p.click('#view .morerow button');
  await p.waitForFunction(() => document.querySelectorAll('#view tbody tr:not(.morerow)').length > 200);
  await settle(p);
  console.log('after one more', await state());
  await p.click('#view .morerow button');
  await p.waitForFunction(() => !document.querySelector('#view .morerow'));
  await settle(p);
  console.log('after all', await state());
  console.log('errors', errs.length ? errs.join(' | ') : 'none');
  await b.close();
})().catch((e) => {
  console.log('CRASH', e.message);
  process.exit(1);
});
