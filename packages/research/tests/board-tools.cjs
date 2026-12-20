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
  await p.goto('file://' + OUT + '/index.html#map');
  await p.evaluate(() => {
    const S = __store;
    S.items.i2 = { topic: 't1', kind: 'framework', ref: 'F2', name: 'CSF Govern', status: 'my link' };
    S.items.i3 = { topic: 't1', kind: 'document', ref: 'D1', name: 'Fluff policy', status: 'not checked' };
    S.layout = {
      t1_i1: { topic: 't1', item: 'i1', x: 400, y: 300 },
      t1_i2: { topic: 't1', item: 'i2', x: 100, y: 500 },
      t1_i3: { topic: 't1', item: 'i3', x: 700, y: 80 },
    };
    S.boardels = { n1: { topic: 't1', type: 'note', text: 'fluff to check', x: 40, y: 40, by: 'you', uid: 'u2' } };
    S.relations = { r1: { topic: 't1', from: 'i1', to: 'i2', label: 'contains', status: 'my link' } };
    S.presence = { u2: { topic: 't1', view: 'map', at: Date.now() } };
    ['items', 'layout', 'boardels', 'relations', 'presence'].forEach(__emit);
  });
  await p.waitForTimeout(800);
  await p.waitForFunction(() => document.querySelectorAll('g.nd').length >= 2 && document.querySelector('g.note'));
  console.log('here', await p.textContent('#hereNow'));
  console.log('note label', await p.$$eval('g.note text.code', (x) => x.map((y) => y.textContent)));
  // shift-select i1,i2 and group
  let g = await p.$$('g.nd');
  let a = await g[0].boundingBox(),
    c = await g[1].boundingBox();
  await p.keyboard.down('Shift');
  await p.mouse.click(a.x + 20, a.y + 20);
  await p.waitForTimeout(200);
  g = await p.$$('g.nd');
  c = await g[1].boundingBox();
  await p.mouse.click(c.x + 20, c.y + 20);
  await p.keyboard.up('Shift');
  await p.waitForTimeout(300);
  await p.click('button:has-text("Group (2)")');
  await p.fill('#f_label', 'NIST');
  await p.click('dialog button[type=submit]');
  await p.waitForTimeout(500);
  await p.waitForSelector('g.grp');
  const gr = await p.$('g.grp');
  const gb = await gr.boundingBox();
  console.log('group', !!gr);
  await p.mouse.move(gb.x + 8, gb.y + 8);
  await p.mouse.down();
  await p.mouse.move(gb.x + 108, gb.y + 58, { steps: 6 });
  await p.mouse.up();
  await p.waitForTimeout(500);
  console.log(
    'after group drag',
    JSON.stringify([
      (__l = await p.evaluate(() => [__store.layout.t1_i1, __store.layout.t1_i2].map((l) => [l.x, l.y]))),
    ]),
  );
  // tidy whole board (hierarchy expected)
  await p.click('button:text-is("Tidy up")');
  await p.waitForTimeout(500);
  await p.waitForSelector('g.note');
  console.log('toast', await p.textContent('#toast'));
  // comment on note
  const nn = await p.$('g.note');
  const nb = await nn.boundingBox();
  await p.mouse.click(nb.x + 30, nb.y + 30);
  await p.waitForTimeout(600);
  await p.fill('dialog .cmbox textarea', 'Needs a source');
  await p.click('dialog .cmbox button');
  await p.waitForTimeout(600);
  await p.keyboard.press('Escape');
  await p.waitForTimeout(300);
  console.log('badge', await p.$$eval('g.cmb', (x) => x.length));
  // navigator
  await p.goto('file://' + OUT + '/index.html#nav');
  await p.waitForTimeout(400);
  await p.fill('#navq', 'fluff');
  await p.waitForTimeout(200);
  console.log('nav', (await p.textContent('#view')).replace(/\s+/g, ' ').slice(0, 300));
  // rules
  await p.goto('file://' + OUT + '/index.html#rules');
  await p.waitForTimeout(400);
  await p.click('summary:has-text("Reading order")');
  await p.click('tbody tr:nth-child(2) button:text-is("↑")');
  await p.waitForTimeout(400);
  console.log('order', JSON.stringify((await p.evaluate(() => __store.topics.t1.ruleOrder || [])).slice(0, 3)));
  await p.click('button:text-is("Check rules for contradictions")');
  await p.waitForTimeout(800);
  // pages views
  await p.goto('file://' + OUT + '/index.html#pages');
  await p.waitForTimeout(300);
  await p.click('button:text-is("New page")');
  await p.fill('#f_name', 'Fluff thread');
  await p.click('dialog button[type=submit]');
  await p.waitForTimeout(500);
  await p.click('button:text-is("New container")');
  await p.fill('#f_name', 'All items');
  await p.selectOption('#f_kind', 'table');
  await p.click('dialog button[type=submit]');
  await p.waitForTimeout(500);
  await p.waitForFunction(() => document.querySelectorAll('select[aria-label="Show as"]').length >= 2);
  const sels = await p.$$('select[aria-label="Show as"]');
  await sels[1].selectOption('outline');
  await p.waitForTimeout(500);
  console.log('outline', await p.$$eval('ul.outline', (x) => x.length));
  const sels2 = await p.$$('select[aria-label="Show as"]');
  await sels2[1].selectOption('graph');
  await p.waitForTimeout(500);
  await p.screenshot({ path: OUT + '/views.png', fullPage: true });
  await p.goto('file://' + OUT + '/index.html#map');
  await p.waitForTimeout(500);
  await p.screenshot({ path: OUT + '/groups.png' });
  const ph = await b.newPage({ viewport: { width: 390, height: 844 }, hasTouch: true });
  ph.on('pageerror', (e) => errs.push('phone ' + e.message));
  for (const v of ['nav', 'pages', 'rules', 'map']) {
    await ph.goto('file://' + OUT + '/index.html#' + v);
    await ph.waitForTimeout(300);
    if (await ph.evaluate(() => document.documentElement.scrollWidth > innerWidth)) console.log('phone overflow', v);
  }
  console.log('errors', errs);
  await b.close();
})();
