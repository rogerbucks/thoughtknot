// Stream H: board toolbar (select, lasso, pan, zoom, fit, minimise), hide and show, edge label edit and split; collapse and hide on pages.
const { chromium, out: OUT } = require('./pw.cjs');
const fs = require('fs');
(async () => {
  fs.writeFileSync(
    OUT + '/index.html',
    fs
      .readFileSync(require('path').join(__dirname, '..', 'app', 'index.html'), 'utf8')
      .replace('<script>', '<script src="mock.js"></script><script>'),
  );
  const b = await chromium.launch({ executablePath: process.env.CHROME || undefined });
  const p = await b.newPage({ viewport: { width: 1400, height: 900 } });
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
      t1_i1: { topic: 't1', item: 'i1', x: 100, y: 100 },
      t1_i2: { topic: 't1', item: 'i2', x: 400, y: 100 },
      t1_i3: { topic: 't1', item: 'i3', x: 100, y: 400 },
    };
    S.boardels = {
      n1: { topic: 't1', type: 'note', text: 'Lead to chase', x: 600, y: 400, by: 'you' },
      k1: { topic: 't1', type: 'link', container: 'main', from: 'i1', to: 'n1', label: 'see', by: 'you' },
    };
    S.containers = { c1: { topic: 't1', name: 'Risk table', kind: 'table', filter: {} } };
    S.pages = { p1: { topic: 't1', name: 'First page', containers: ['c1'], at: 1 } };
    ['items', 'layout', 'boardels', 'containers', 'pages'].forEach(__emit);
  });
  await p.waitForSelector('.bbar');
  console.log(
    'toolbar',
    await p.$$eval('.bbar button', (x) => x.map((y) => y.getAttribute('aria-label').split(':')[0]).join(' | ')),
  );
  const svg = await p.$('svg.board');
  const box = await svg.boundingBox();
  const at = (x, y) => [box.x + x, box.y + y];
  // rectangle select from empty space around the two top boxes
  let [x0, y0] = at(80, 80),
    [x1, y1] = at(700, 250);
  await p.mouse.move(x0, y0);
  await p.mouse.down();
  await p.mouse.move((x0 + x1) / 2, (y0 + y1) / 2, { steps: 4 });
  await p.mouse.move(x1, y1, { steps: 4 });
  await p.mouse.up();
  await p.waitForTimeout(300);
  console.log(
    'rectangle picks',
    await p.evaluate(() =>
      [...document.querySelectorAll('svg.board .msel')]
        .map((g) => g.getAttribute('data-id'))
        .sort()
        .join(','),
    ),
  );
  await p.click('.bbar button[aria-label^="Lasso"]');
  // lasso around the bottom-left box only
  const ring = [
    [60, 370],
    [330, 370],
    [330, 520],
    [60, 520],
    [60, 372],
  ].map((q) => at(q[0], q[1]));
  await p.mouse.move(...ring[0]);
  await p.mouse.down();
  for (const q of ring.slice(1)) await p.mouse.move(q[0], q[1], { steps: 5 });
  await p.mouse.up();
  await p.waitForTimeout(300);
  console.log(
    'lasso picks',
    await p.evaluate(() =>
      [...document.querySelectorAll('svg.board .msel')].map((g) => g.getAttribute('data-id')).join(','),
    ),
  );
  await p.click('.bbar button:has-text("Hide 1")');
  await p.waitForTimeout(600);
  console.log(
    'hidden from view',
    await p.evaluate(() => !document.querySelector('svg.board .drag[data-id="i3"]')),
    'data kept',
    await p.evaluate(() => !!__store.items.i3),
    'show button',
    await p.textContent('.bbar button:has-text("hidden")'),
  );
  await p.click('.bbar button:has-text("hidden, show")');
  await p.waitForTimeout(600);
  console.log('shown again', await p.evaluate(() => !!document.querySelector('svg.board .drag[data-id="i3"]')));
  await p.click('.bbar button[aria-label="Zoom out"]');
  await p.waitForTimeout(300);
  console.log(
    'zoom',
    await p.textContent('.bbar .bz'),
    await p.evaluate(() => document.querySelector('svg.board').style.width),
  );
  await p.click('.bbar button[aria-label="Actual size"]');
  await p.waitForTimeout(300);
  console.log('actual', await p.textContent('.bbar .bz'));
  await p.click('.bbar button[aria-label^="Pan"]');
  await p.waitForTimeout(300);
  // A late redraw can replace the board while the test widens it, so each try reads the current board again.
  const panOnce = async () => {
    await p.evaluate(() => {
      document.querySelector('svg.board').style.width = '3000px';
    });
    [x0, y0] = at(900, 300);
    await p.mouse.move(x0, y0);
    await p.mouse.down();
    await p.mouse.move(x0 - 200, y0, { steps: 5 });
    await p.mouse.up();
    return p
      .waitForFunction(() => document.querySelector('.boardwrap').scrollLeft > 0, null, { timeout: 2000 })
      .then(() => true)
      .catch(() => false);
  };
  let panned = false;
  for (let i = 0; i < 3 && !panned; i++) panned = await panOnce();
  console.log('pan scrolls', panned);
  // edge: double-click the link label to relabel it, then split it
  await p.click('.bbar button[aria-label^="Select"]');
  await p.dispatchEvent('g.bedge[data-id="l:k1"]', 'dblclick');
  await p.waitForSelector('dialog[open] input');
  await p.fill('dialog[open] input[type=text], dialog[open] input:not([type])', 'depends on');
  await p.click('dialog[open] button:text-is("Save")');
  await p.waitForTimeout(400);
  console.log('relabelled', await p.evaluate(() => __store.boardels.k1.label));
  await p.focus('g.bedge[data-id="l:k1"]');
  await p.keyboard.press('Enter');
  await p.waitForSelector('dialog[open] input');
  await p.check('dialog[open] input[type=checkbox]');
  await p.fill('dialog[open] textarea', 'Why it depends');
  await p.click('dialog[open] button:text-is("Save")');
  await p.waitForTimeout(600);
  console.log(
    'split',
    await p.evaluate(() => {
      const e = Object.values(__store.boardels);
      const n = e.find((x) => x.text === 'Why it depends');
      return [!__store.boardels.k1, !!n, e.filter((x) => x.type === 'link' && x.label === 'depends on').length].join(
        ' ',
      );
    }),
    'journal cleared',
    await p.evaluate(() => Object.keys(__store['journal'] || {}).length),
  );
  await p.click('.bbar button[aria-label="Minimise the toolbar"]');
  await p.waitForTimeout(600);
  console.log(
    'minimised',
    await p.$$eval('.bbar button', (x) => x.length),
    'remembered',
    await p.evaluate(() => JSON.parse(localStorage.getItem('rb.user')).boardBar),
  );
  // pages: collapse and hide for me
  await p.goto('file://' + OUT + '/index.html#pages-tt1-pp1');
  await p.waitForSelector('#view button:text-is("Hide for me")');
  await p.click('#view button[aria-label="Collapse Risk table"]');
  await p.waitForTimeout(600);
  console.log(
    'collapsed',
    await p.evaluate(() => !document.querySelector('#view .card table')),
    await p.getAttribute('#view button[aria-label="Expand Risk table"]', 'aria-expanded'),
  );
  await p.click('#view button:text-is("Hide for me")');
  await p.waitForTimeout(300);
  console.log(
    'hidden note',
    await p.textContent('.hidnote'),
    'page data kept',
    await p.evaluate(() => __store.pages.p1.containers.join(',')),
  );
  await p.click('.hidnote button');
  await p.waitForTimeout(600);
  console.log('shown', await p.$$eval('#view h2', (x) => x.some((h) => h.textContent === 'Risk table')));
  console.log('errors', JSON.stringify(errs));
  await b.close();
})();
