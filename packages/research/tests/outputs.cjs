const OUT = require('./pw.cjs').out;
const { chromium } = require('./pw.cjs');
const fs = require('fs');
(async () => {
  fs.writeFileSync(
    OUT + '/index.html',
    fs
      .readFileSync(require('path').join(__dirname, '..', 'app', 'index.html'), 'utf8')
      .replace('<script>', '<script src="mock.js"></script><script>'),
  );
  const b = await chromium.launch({ executablePath: process.env.CHROME || undefined });
  const p = await b.newPage({ viewport: { width: 1280, height: 900 } });
  const errs = [];
  p.on('pageerror', (e) => errs.push(e.message));
  p.on('console', (m) => {
    if (m.type() === 'error') errs.push(m.text());
  });
  await p.goto('file://' + OUT + '/index.html#outputs');
  await p.evaluate(() => {
    const S = __store;
    S.items.i2 = { topic: 't1', kind: 'document', ref: 'D1', name: 'Fluff policy', status: 'official', updatedAt: 5 };
    S.items.i1.updatedAt = 3;
    __emit('items');
  });
  await p.waitForTimeout(600);
  console.log('tab', await p.$$eval('#tabs a', (x) => x.some((a) => a.textContent === 'Outputs')));
  await p.click('button:text-is("Add executive")');
  await p.waitForTimeout(400);
  await p.click('button:text-is("Add auditor")');
  await p.waitForTimeout(400);
  console.log(
    'audiences',
    JSON.stringify(
      await p.evaluate(() =>
        (__store.topics.t1.audiences || []).map((a) => [a.name, a.detail, a.showUnchecked, a.publishable]),
      ),
    ),
  );
  for (let k = 0; k < 2; k++) {
    await p.locator('button:text-is("Write")').nth(k).click();
    await p.waitForTimeout(600);
  }
  const outs = () =>
    p.evaluate(() =>
      Object.values(__store.outputs || {})
        .map((o) => [o.name, Object.keys(o.builtFrom.items).length, o.publishable])
        .sort(),
    );
  console.log('outputs', JSON.stringify(await outs()), 'writes', await p.evaluate(() => window.__writes));
  console.log('summary', await p.textContent('section:has(h2:text-is("Outputs")) .sowhat'));
  // change the unchecked item: only the auditor output (which includes it) goes stale
  await p.evaluate(() => {
    __store.items.i1.updatedAt = 99;
    __store.items.i1.version = '2.0';
    __emit('items');
  });
  await p.waitForTimeout(500);
  console.log(
    'after change',
    await p.textContent('section:has(h2:text-is("Outputs")) .sowhat'),
    '|',
    await p.$$eval('.card.out.stale p.small', (x) => x.map((y) => y.textContent)),
  );
  await p.click('button:has-text("Rebuild 1 stale")');
  await p.waitForTimeout(800);
  console.log(
    'after rebuild',
    await p.textContent('section:has(h2:text-is("Outputs")) .sowhat'),
    'writes',
    await p.evaluate(() => window.__writes),
    'outputs',
    (await outs()).length,
  );
  console.log('errors', JSON.stringify(errs));
  await b.close();
})();
