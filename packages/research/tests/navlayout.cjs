// Navigation layout: always-on tree, auto-minimise, orientation-aware side bar and dialogs.
const OUT = require('./pw.cjs').out;
const { chromium, settle } = require('./pw.cjs');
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
  const errs = [];
  const seed = () => {
    const S = __store;
    S.topics.t2 = { name: 'Other topic', createdAt: 9 };
    S.containers = {
      k1: { topic: 't1', name: 'Space', kind: 'spatial', filter: {} },
      k2: { topic: 't1', name: 'Loose table', kind: 'table', filter: {} },
    };
    S.pages = {
      p1: { topic: 't1', name: 'Parent page', containers: ['k1'], at: 1 },
      p2: { topic: 't1', name: 'Child page', parent: 'p1', containers: ['main'], at: 2 },
      p9: { topic: 't2', name: 'Far page', at: 1 },
    };
    ['topics', 'containers', 'pages'].forEach(__emit);
  };
  const box = (p, sel) =>
    p.$eval(sel, (e) => {
      const r = e.getBoundingClientRect();
      return [Math.round(r.left), Math.round(r.top), Math.round(r.width), Math.round(r.height)].join(',');
    });
  const mode = (p) =>
    p.evaluate(() =>
      ['nav-port', 'nav-land', 'nav-narrow', 'side-on', 'side-mini']
        .filter((c) => document.body.classList.contains(c))
        .join(' '),
    );
  const page = async (vp, touch) => {
    const p = await b.newPage({ viewport: vp, hasTouch: !!touch });
    /* these checks cover the unpinned navigator; pinning is covered by settings.test.js */ await p.addInitScript(
      () => {
        if (!localStorage.getItem('rb.user')) localStorage.setItem('rb.user', JSON.stringify({ pinNav: false }));
      },
    );
    p.on('pageerror', (e) => errs.push(e.message));
    p.on('console', (m) => {
      if (m.type() === 'error') errs.push(m.text());
    });
    await p.goto('file://' + OUT + '/index.html#map');
    await p.evaluate(seed);
    await settle(p);
    return p;
  };
  // wide landscape: docked open tree, location highlighted, minimise to a rail
  let p = await page({ width: 1366, height: 900 });
  console.log(
    'wide',
    await mode(p),
    'side',
    await box(p, '#side'),
    'main left',
    await p.$eval('main', (e) => Math.round(e.getBoundingClientRect().left)),
  );
  console.log('tree', (await p.textContent('#sidebody')).slice(0, 170));
  console.log('here', await p.textContent('#sidebody a.here'));
  await p.click('#sidebody a:text-is("Child page")');
  await settle(p);
  console.log(
    'after open page: here',
    await p.textContent('#sidebody a.here'),
    '| crumb',
    await p.getAttribute('#sidecrumb', 'title'),
  );
  await p.click('#sidebody button[aria-label="Collapse Parent page"]');
  await settle(p);
  console.log('collapsed parent hides child', !(await p.isVisible('#sidebody a:text-is("Child page")')));
  await p.click('#sidemin');
  await settle(p);
  console.log(
    'minimised',
    await mode(p),
    'side',
    await box(p, '#side'),
    'crumb visible',
    await p.isVisible('#sidecrumb'),
    'main left',
    await p.$eval('main', (e) => Math.round(e.getBoundingClientRect().left)),
  );
  await p.goto('file://' + OUT + '/index.html#map');
  await settle(p);
  console.log('remembered after reload', await mode(p));
  await p.click('#sidecrumb');
  await settle(p);
  console.log('crumb reopens', await mode(p));
  // dialog: side panel on the right in landscape
  await p.click('button:text-is("Add note")');
  await settle(p);
  console.log('landscape dialog', await box(p, 'dialog#dlg'));
  await p.keyboard.press('Escape');
  // big tree auto-minimises to the branch you are on
  await p.evaluate(() => {
    for (let i = 0; i < 45; i++)
      __store.pages['q' + i] = { topic: 't1', name: 'Bulk ' + i, at: 10 + i, containers: ['k1'] };
    __emit('pages');
  });
  await settle(p);
  console.log(
    'big tree note',
    (await p.textContent('#sidebody')).includes('Large tree'),
    'rows',
    await p.$$eval('#sidebody .trow', (x) => x.length),
  );
  await p.close();
  // narrow landscape: rail by default, opens as a drawer over the page, Escape minimises
  p = await page({ width: 1000, height: 700 });
  console.log('narrow', await mode(p), 'side', await box(p, '#side'));
  await p.click('#sideToggle');
  await settle(p);
  console.log(
    'narrow open',
    await mode(p),
    'side',
    await box(p, '#side'),
    'main left',
    await p.$eval('main', (e) => Math.round(e.getBoundingClientRect().left)),
  );
  await p.keyboard.press('Escape');
  await settle(p);
  console.log('escape', await mode(p));
  await p.close();
  // portrait phone: location bar at the bottom, opens as a sheet, tap outside closes, dialogs are bottom sheets
  p = await page({ width: 390, height: 844 }, true);
  console.log(
    'phone',
    await mode(p),
    'side',
    await box(p, '#side'),
    'crumb',
    await p.getAttribute('#sidecrumb', 'title'),
  );
  await p.click('#sidecrumb');
  await settle(p);
  const sb = await box(p, '#side');
  console.log(
    'sheet',
    await mode(p),
    'bottom-anchored',
    sb
      .split(',')
      .map(Number)
      .reduce((a, v, i) => (i === 1 ? v : i === 3 ? a + v : a), 0) === 844,
  );
  await p.screenshot({ path: OUT + '/phone-sheet.png' });
  await p.mouse.click(200, 120);
  await settle(p);
  console.log('tap outside', await mode(p));
  await p.click('button:text-is("Add note")');
  await settle(p);
  const db = (await box(p, 'dialog#dlg')).split(',').map(Number);
  console.log('portrait dialog full width', db[2] === 390, 'at bottom', Math.abs(db[1] + db[3] - 844) <= 2);
  await p.keyboard.press('Escape');
  for (const v of ['nav', 'pages', 'rules', 'map']) {
    await p.goto('file://' + OUT + '/index.html#' + v);
    await settle(p);
    if (await p.evaluate(() => document.documentElement.scrollWidth > innerWidth)) console.log('phone overflow', v);
  }
  // rotate: landscape phone switches to the rail
  await p.setViewportSize({ width: 844, height: 390 });
  await settle(p);
  console.log('rotated', await mode(p));
  await p.close();
  console.log('errors', errs);
  await b.close();
})();
