// Writing for an audience marked publishable stays internal while it uses content from Obsidian that the owner has
// not cleared. Copy is held too. Once the owner clears it, the rebuilt writing is publishable again.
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
    S.items.i2 = {
      topic: 't1',
      kind: 'document',
      ref: 'D1',
      name: 'Vault policy',
      status: 'official',
      updatedAt: 5,
      obsidian: { at: 4, fields: ['definition'] },
    };
    S.items.i1.updatedAt = 3;
    __emit('items');
  });
  await p.waitForTimeout(600);
  await p.click('button:text-is("Add executive")');
  await p.waitForTimeout(400);
  await p.click('button:text-is("Write")');
  await p.waitForTimeout(600);
  const outs = () =>
    p.evaluate(() =>
      Object.values(__store.outputs || {}).map((o) => [o.name, Object.keys(o.builtFrom.items).sort(), o.publishable]),
    );
  const card = () => p.$$eval('.card.out .pill', (x) => x.map((y) => y.textContent));
  console.log('written', JSON.stringify(await outs()));
  console.log('label', JSON.stringify(await card()));
  await p.click('.card.out button:text-is("Copy")');
  await p.waitForTimeout(200);
  console.log('copy', await p.textContent('#toast'));

  await p.goto('file://' + OUT + '/index.html#feeds');
  await p.waitForTimeout(400);
  await p.click(
    'section:has(h2:text-is("From Obsidian: kept inside")) tr:has-text("Vault policy") button:text-is("Allow sharing")',
  );
  await p.waitForTimeout(400);
  await p.goto('file://' + OUT + '/index.html#outputs');
  await p.waitForTimeout(400);
  console.log('after clearing', JSON.stringify(await card()));
  await p.click('button:has-text("Rebuild 1 stale")');
  await p.waitForTimeout(800);
  console.log('rebuilt', JSON.stringify(await outs()));
  console.log('label', JSON.stringify(await card()));
  console.log('errors', JSON.stringify(errs));
  await b.close();
})();
