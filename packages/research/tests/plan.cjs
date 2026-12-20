// Stream N: .Plan actions attached to places (workspace, page, subpage, element, row, page range, saved filter),
// badges with open counts at each place, adding an action from a place, and the .Plan filters.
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
  const p = await b.newPage({ viewport: { width: 1366, height: 900 } });
  const errs = [];
  p.on('pageerror', (e) => errs.push(e.message));
  p.on('console', (m) => {
    if (m.type() === 'error') errs.push(m.text());
  });
  await p.goto('file://' + OUT + '/index.html#plan');
  await p.evaluate(() => {
    const S = __store;
    S.items.i2 = { topic: 't1', kind: 'document', ref: 'D1', name: 'Fluff policy', status: 'official', createdAt: 5 };
    S.layout = {
      t1_i1: { topic: 't1', item: 'i1', x: 400, y: 300 },
      t1_i2: { topic: 't1', item: 'i2', x: 100, y: 100 },
    };
    S.containers = { k1: { topic: 't1', name: 'Docs table', kind: 'table', filter: { kind: 'document' } } };
    S.pages = {
      pa: { topic: 't1', name: 'Alpha', at: 1, containers: ['k1'] },
      pb: { topic: 't1', name: 'Beta', at: 2 },
      pc: { topic: 't1', name: 'Beta child', parent: 'pb', at: 1 },
      pd: { topic: 't1', name: 'Delta', at: 3 },
    };
    S.plans = {
      w1: {
        topic: 't1',
        pri: 'High',
        action: 'Whole workspace check',
        at: { k: 'ws' },
        status: 'Open',
        owner: 'Alex',
        createdAt: 1,
      },
      p1: {
        topic: 't1',
        pri: 'Medium',
        action: 'Beta and below',
        at: { k: 'page', id: 'pb', sub: true },
        status: 'Open',
        createdAt: 2,
      },
      e1: {
        topic: 't1',
        pri: 'Low',
        action: 'Check the policy',
        at: { k: 'el', id: 'i2' },
        status: 'Proposed',
        owner: 'Sam',
        createdAt: 3,
      },
      r1: {
        topic: 't1',
        pri: 'Medium',
        action: 'Row work',
        at: { k: 'row', c: 'k1', id: 'i2' },
        status: 'Open',
        createdAt: 4,
      },
      g1: {
        topic: 't1',
        pri: 'Low',
        action: 'Range work',
        at: { k: 'range', from: 'pa', to: 'pb' },
        status: 'Open',
        createdAt: 5,
      },
      f1: {
        topic: 't1',
        pri: 'Low',
        action: 'Fluff pages',
        at: { k: 'filter', q: 'fluff', name: 'Fluff' },
        status: 'Open',
        createdAt: 6,
      },
      o1: { topic: 't1', pri: 'Low', action: 'Old free text', where: 'somewhere', status: 'Open', createdAt: 7 },
      d1: {
        topic: 't1',
        pri: 'Low',
        action: 'Finished',
        at: { k: 'page', id: 'pa' },
        status: 'Open',
        stage: 'Done',
        createdAt: 8,
      },
    };
    ['items', 'layout', 'containers', 'pages', 'plans'].forEach(__emit);
  });
  await p.waitForTimeout(800);
  const txt = async (sel) => (await p.textContent(sel)).replace(/\s+/g, ' ');
  const rowsOf = async () =>
    p.$$eval('#view table tbody tr', (x) => x.map((r) => r.children[1].textContent.replace(/Automation.*/, '').trim()));
  console.log('queue', JSON.stringify(await rowsOf()));
  console.log(
    'where cells',
    JSON.stringify(await p.$$eval('#view table tbody tr', (x) => x.map((r) => r.children[3].textContent.trim()))),
  );
  // filters
  await p.selectOption('#planWhere', 'range');
  await p.waitForTimeout(300);
  console.log('where=range', JSON.stringify(await rowsOf()));
  await p.selectOption('#planWhere', 'none');
  await p.waitForTimeout(300);
  console.log('where=none', JSON.stringify(await rowsOf()));
  await p.selectOption('#planWhere', '');
  await p.selectOption('#planOwner', 'Sam');
  await p.waitForTimeout(300);
  console.log('owner=Sam', JSON.stringify(await rowsOf()));
  await p.selectOption('#planOwner', '');
  await p.selectOption('#planStatus', 'Done');
  await p.waitForTimeout(300);
  console.log('status=Done', JSON.stringify(await rowsOf()));
  await p.selectOption('#planStatus', '');
  await p.waitForTimeout(200);
  console.log('saved filter', await p.evaluate(() => localStorage.getItem('rb.planf')));
  // pages: tree badges and page header
  await p.goto('file://' + OUT + '/index.html#pages');
  await p.waitForTimeout(500);
  console.log(
    'tree badges',
    JSON.stringify(await p.$$eval('#view ul.tree li', (x) => x.map((l) => l.textContent.trim()))),
  );
  await p.click('ul.tree a:text-is("Beta child")');
  await p.waitForTimeout(400);
  const hb = await p.$('#view button:has-text(".Plan")');
  console.log('page header', await hb.textContent());
  await hb.click();
  await p.waitForTimeout(300);
  console.log(
    'place dialog',
    JSON.stringify(await p.$$eval('dialog ul.planhere > li > b', (x) => x.map((b) => b.textContent))),
  );
  // add an action here (subpage anchor)
  await p.click('dialog button:text-is("Add action here")');
  await p.waitForTimeout(200);
  console.log('picker kind', await p.inputValue('#f_atk'), 'page', await p.inputValue('#f_atpage'));
  await p.fill('#f_action', 'Child page task');
  await p.fill('#f_owner', 'Alex');
  await p.click('dialog button[type=submit]');
  await p.waitForTimeout(500);
  const added = await p.evaluate(() => Object.values(__store.plans).find((x) => x.action === 'Child page task'));
  console.log('added', JSON.stringify({ at: added.at, owner: added.owner }));
  // table row badges and + action
  await p.click('ul.tree a:text-is("Alpha")');
  await p.waitForTimeout(400);
  console.log('row acts', await txt('#view table tr[data-row="i2"] .acts'));
  await p.click('#view table tr[data-row="i2"] .pbd');
  await p.waitForTimeout(300);
  console.log(
    'row dialog',
    JSON.stringify(await p.$$eval('dialog ul.planhere > li > b', (x) => x.map((b) => b.textContent))),
  );
  await p.keyboard.press('Escape');
  await p.waitForTimeout(200);
  // navigator: badges and add for filtered pages
  await p.goto('file://' + OUT + '/index.html#nav');
  await p.waitForTimeout(400);
  console.log('nav workspaces', await txt('#view section:has(h2:text-matches("^Workspaces")) ul'));
  console.log('nav pages', await txt('#view section:has(h2:text-matches("^Pages")) ul'));
  console.log('nav elements', await txt('#view section:has(h2:text-matches("^Elements")) ul'));
  await p.fill('#navq', 'beta');
  await p.waitForTimeout(300);
  await p.click('button:has-text("Add action for these")');
  await p.waitForTimeout(200);
  console.log('filter picker', await p.inputValue('#f_atk'), await p.inputValue('#f_atq'));
  // range form from scratch
  await p.selectOption('#f_atk', 'range');
  await p.selectOption('#f_atfrom', 'pc');
  await p.selectOption('#f_atto', 'pd');
  await p.fill('#f_action', 'Range two');
  await p.click('dialog button[type=submit]');
  await p.waitForTimeout(500);
  const r2 = await p.evaluate(() => Object.values(__store.plans).find((x) => x.action === 'Range two'));
  console.log('range saved', JSON.stringify(r2.at));
  // board: element badge, item dialog shows .Plan here
  await p.goto('file://' + OUT + '/index.html#map');
  await p.waitForTimeout(600);
  console.log(
    'board badge',
    await p.$$eval('g.nd[data-id="i2"] g.plb text', (x) => x.map((t) => t.textContent).join(',')),
    'none on i1',
    await p.$$eval('g.nd[data-id="i1"] g.plb', (x) => x.length),
  );
  // edit keeps the Kanban stage
  await p.goto('file://' + OUT + '/index.html#plan');
  await p.waitForTimeout(400);
  await p.evaluate(() => {
    __store.plans.p1.stage = 'Doing';
    __emit('plans');
  });
  await p.waitForTimeout(300);
  await p.click('#view tr:has-text("Beta and below") button:text-is("Edit")');
  await p.waitForTimeout(200);
  console.log(
    'edit picker',
    await p.inputValue('#f_atk'),
    await p.inputValue('#f_atpage'),
    await p.isChecked('#f_atsub'),
  );
  await p.click('dialog button[type=submit]');
  await p.waitForTimeout(400);
  console.log('stage kept', await p.evaluate(() => __store.plans.p1.stage));
  // Claude's add_plan tool attaches to a page or an item
  await p.goto('file://' + OUT + '/index.html#claude');
  await p.waitForTimeout(400);
  await p.fill('#chatIn', 'plan check');
  await p.click('#chatSend');
  await p.waitForFunction(() => window.__lastReply, null, { timeout: 8000 }).catch(() => {});
  console.log('claude add_plan', await p.evaluate(() => window.__lastReply));
  const ph = await b.newPage({ viewport: { width: 390, height: 844 }, hasTouch: true });
  ph.on('pageerror', (e) => errs.push('phone ' + e.message));
  await ph.goto('file://' + OUT + '/index.html#plan');
  await ph.waitForTimeout(400);
  if (await ph.evaluate(() => document.documentElement.scrollWidth > innerWidth)) console.log('phone overflow plan');
  console.log('errors', errs);
  await b.close();
})();
