const OUT = require('./pw.cjs').out;
const { chromium } = require('./pw.cjs');
const fs = require('fs'),
  path = require('path');
(async () => {
  fs.writeFileSync(
    OUT + '/index.html',
    fs
      .readFileSync(path.join(__dirname, '..', 'app', 'index.html'), 'utf8')
      .replace('<script>', '<script src="mock.js"></script><script>'),
  );
  const b = await chromium.launch({ executablePath: process.env.CHROME || undefined });
  const p = await b.newPage({ viewport: { width: 1280, height: 900 } });
  const errs = [];
  p.on('pageerror', (e) => errs.push(e.message));
  p.on('console', (m) => {
    if (m.type() === 'error') errs.push(m.text());
  });
  await p.goto('file://' + OUT + '/index.html#data');
  await p.waitForTimeout(500);
  await p.evaluate(() => {
    const S = __store;
    S.topics.v1 = { name: 'Security words', vocab: { owner: 'Alex', version: '1', sourceKind: 'own' }, createdAt: 2 };
    const c = (id, topic, name) =>
      (S.items[id] = { topic, kind: 'term', ref: 'T' + id.slice(1), name, status: 'not checked' });
    c('c1', 'v1', 'Event');
    c('c2', 'v1', 'Incident');
    c('c3', 'v1', 'Breach');
    c('c4', 'v1', 'Privacy event');
    c('c5', 'v1', 'Data breach');
    c('c6', 'v1', 'Alert');
    c('c7', 'v1', 'Loop A');
    c('c8', 'v1', 'Loop B');
    c('w1', 't1', 'ISMS');
    c('w2', 't1', 'Policy set');
    c('w3', 't1', 'Access policy');
    S.relations = S.relations || {};
    const r = (id, topic, from, label, to) => (S.relations[id] = { topic, from, to, label, status: 'not checked' });
    r('r1', 'v1', 'c2', 'is a kind of', 'c1');
    r('r2', 'v1', 'c3', 'is a kind of', 'c2');
    r('r3', 'v1', 'c4', 'is a kind of', 'c1');
    r('r4', 'v1', 'c5', 'is a kind of', 'c3');
    r('r5', 'v1', 'c5', 'is a kind of', 'c4');
    r('r6', 'v1', 'c7', 'is a kind of', 'c8');
    r('r7', 'v1', 'c8', 'is a kind of', 'c7');
    r('r8', 't1', 'w1', 'contains', 'w2');
    r('r9', 't1', 'w3', 'is part of', 'w2');
    ['topics', 'items', 'relations'].forEach(__emit);
  });
  await p.waitForTimeout(400);
  const lines = () =>
    p.$$eval('dialog .vtree li, main .vtree li', (l) =>
      l.map((x) => {
        let d = 0,
          e = x;
        while ((e = e.parentElement.closest('li'))) d++;
        return (
          '  '.repeat(d) +
          x.firstChild.textContent +
          ([...x.children].find((c) => c.matches('.small')) || { textContent: '' }).textContent
        );
      }),
    );
  await p.click('button:text-is("Vocabularies")');
  await p.waitForTimeout(200);
  await p.click('dialog button:text-is("Tree")');
  await p.waitForTimeout(200);
  console.log('vocab tree', JSON.stringify(await lines(), null, 1));
  console.log(
    'loops',
    await p.$$eval('dialog .vtree .pill.warn', (x) => x.length),
    'loose',
    await p.textContent('dialog .vtree > p'),
  );
  await p.click('dialog .vtree li:has-text("Event") > .tname >> nth=0');
  await p.waitForTimeout(100);
  console.log(
    'collapsed',
    await p.$eval(
      'dialog .vtree li[aria-expanded]',
      (x) => x.getAttribute('aria-expanded') + ' ' + x.querySelector('ul').hidden,
    ),
  );
  // a container page shows its items as a tree
  await p.keyboard.press('Escape');
  await p.goto('file://' + OUT + '/index.html#pages');
  await p.waitForTimeout(300);
  await p.click('button:text-is("New page")');
  await p.fill('#f_name', 'Structure');
  await p.click('dialog button[type=submit]');
  await p.waitForTimeout(500);
  await p.click('button:text-is("New container")');
  await p.fill('#f_name', 'All items');
  await p.selectOption('#f_kind', 'table');
  await p.click('dialog button[type=submit]');
  await p.waitForTimeout(500);
  await p.waitForFunction(() => document.querySelectorAll('select[aria-label="Show as"]').length >= 2);
  const sels = await p.$$('select[aria-label="Show as"]');
  console.log('views', JSON.stringify(await sels[1].$$eval('option', (o) => o.map((x) => x.value))));
  await sels[1].selectOption('tree');
  await p.waitForTimeout(500);
  console.log('page tree', JSON.stringify(await lines()));
  // Claude reads the tree
  await p.goto('file://' + OUT + '/index.html#claude');
  await p.waitForTimeout(400);
  await p.evaluate(() => {
    window.__lastReply = '';
  });
  await p.fill('#chatIn', 'tree check');
  await p.click('#chatSend');
  await p.waitForFunction(() => window.__lastReply, null, { timeout: 8000 }).catch(() => {});
  console.log('claude', await p.evaluate(() => window.__lastReply));
  console.log('errors', JSON.stringify(errs));
  await b.close();
})();
