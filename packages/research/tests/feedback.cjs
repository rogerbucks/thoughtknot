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
    __store.items.i1.updatedAt = 3;
    __store.topics.t1.audiences = [
      { id: 'a1', name: 'Auditor', detail: 'full', kinds: [], showUnchecked: true, publishable: false },
    ];
    __emit('items');
    __emit('topics');
  });
  await p.waitForTimeout(500);
  await p.click('button:has-text("Reviewer panel")');
  await p.fill('#f_names', 'Sam | Auditor\nKim');
  await p.click('dialog button[type=submit]');
  await p.waitForTimeout(400);
  console.log(
    'panel',
    JSON.stringify(await p.evaluate(() => __store.topics.t1.panel.map((x) => [x.name, x.audience]))),
  );
  await p.goto('file://' + OUT + '/index.html#data');
  await p.waitForTimeout(400);
  await p.click('tr:has-text("NIST CSF") button:text-is("Feedback")');
  await p.waitForTimeout(200);
  await p.selectOption('#f_kind', 'wrong');
  await p.click('dialog button[type=submit]');
  await p.waitForTimeout(200);
  console.log('needs text', await p.textContent('dialog .ferr'));
  await p.selectOption('#f_reviewer', { label: 'Sam (Auditor)' });
  await p.fill('#f_text', 'Version is 2.0, not 1.1.');
  await p.click('dialog button[type=submit]');
  await p.waitForTimeout(500);
  console.log('in dialog', (await p.textContent('dialog .fbl')).replace(/\s+/g, ' '));
  await p.click('dialog .fbl button:text-is("Add to Plan")');
  await p.waitForTimeout(400);
  console.log(
    'plan',
    JSON.stringify(await p.evaluate(() => Object.values(__store.plans || {}).map((x) => [x.pri, x.action]))),
  );
  await p.keyboard.press('Escape');
  await p.waitForTimeout(300);
  console.log(
    'badge',
    await p.textContent('tr:has-text("NIST CSF") .pill[title]'),
    'status kept',
    await p.evaluate(() => __store.items.i1.status),
  );
  // a new version of the item: old feedback no longer counts
  await p.evaluate(() => {
    __store.items.i1.updatedAt = 50;
    __emit('items');
  });
  await p.waitForTimeout(400);
  console.log('after edit badge', await p.$$eval('tr:has-text("NIST CSF") .pill[title]', (x) => x.length));
  console.log('errors', JSON.stringify(errs));
  await b.close();
})();
