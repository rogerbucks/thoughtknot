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
  await p.goto('file://' + OUT + '/index.html#claude');
  await p.evaluate(() => {
    const S = __store;
    S.items.i3 = { topic: 't1', kind: 'document', ref: 'D1', name: 'Fluff policy', status: 'not checked' };
    __emit('items');
  });
  await p.waitForTimeout(600);
  await p.fill('#chatIn', 'model check');
  await p.click('#chatSend');
  await p.waitForFunction(() => window.__lastReply, null, { timeout: 8000 }).catch(() => {});
  console.log(
    'tools offered',
    JSON.stringify(await p.evaluate(() => __calls[__calls.length - 1].tools.filter((t) => /model|standard/.test(t)))),
  );
  console.log('reply', await p.evaluate(() => window.__lastReply));
  console.log(
    'relations',
    JSON.stringify(
      await p.evaluate(() =>
        Object.values(__store.relations || {}).map((r) =>
          [r.label, r.status, r.strength || '', r.by || '', r.why || '', r.sourceUrl || ''].join(':'),
        ),
      ),
    ),
  );
  console.log(
    'term',
    JSON.stringify(
      await p.evaluate(() =>
        Object.values(__store.items)
          .filter((i) => i.kind === 'term')
          .map((i) => [i.name, i.aka, i.definition]),
      ),
    ),
  );
  await p.goto('file://' + OUT + '/index.html#data');
  await p.waitForTimeout(500);
  const dv = (await p.textContent('#view')).replace(/\s+/g, ' ');
  console.log(
    'data view aka',
    /Also: AC, access management/.test(dv),
    'definition',
    /Limiting who can use what/.test(dv),
  );
  await p.goto('file://' + OUT + '/index.html#map');
  await p.waitForTimeout(500);
  const lv = (await p.textContent('#view')).replace(/\s+/g, ' ');
  console.log('map strength label', /maps to \(close\)/.test(lv), 'why', /Why: Both cover/.test(lv));
  await p.click('button:has-text("Add term")').catch(() => {});
  // per-topic model: add a kind and a verb
  await p.goto('file://' + OUT + '/index.html#data');
  await p.waitForTimeout(500);
  await p.click('button:text-is("Data model")');
  await p.waitForTimeout(300);
  await p.click('dialog button:text-is("Add kind")');
  await p.fill('#f_label', 'Regulations');
  await p.fill('#f_prefix', 'R');
  await p.fill('#f_meaning', 'A law or rule set by a regulator.');
  await p.click('dialog button[type=submit]');
  await p.waitForTimeout(600);
  await p.click('dialog button:text-is("Add verb")');
  await p.fill('#f_verb', 'is enforced by');
  await p.fill('#f_inverse', 'enforces');
  await p.click('dialog button[type=submit]');
  await p.waitForTimeout(600);
  console.log('topic model', JSON.stringify(await p.evaluate(() => __store.topics.t1.model)));
  console.log('panel rows', await p.$$eval('dialog tbody tr', (x) => x.length));
  await p.click('dialog button:text-is("Add verb")');
  await p.fill('#f_verb', 'then uses');
  await p.click('dialog button[type=submit]');
  await p.waitForTimeout(300);
  console.log('order word refused', await p.textContent('dialog .ferr'));
  await p.keyboard.press('Escape');
  await p.waitForTimeout(300);
  console.log(
    'add regulation button',
    await p.$$eval('button', (x) => x.some((b) => b.textContent === 'Add regulation')),
  );
  console.log('errors', JSON.stringify(errs));
  await b.close();
})();
