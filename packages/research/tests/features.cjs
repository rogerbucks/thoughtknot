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
  await p.goto('file://' + OUT + '/index.html#map');
  await p.evaluate(() => {
    const S = __store;
    S.topics.t2 = { name: 'Other topic', createdAt: 9 };
    S.items.i2 = { topic: 't1', kind: 'framework', ref: 'F2', name: 'CSF Govern', status: 'my link', createdAt: 2 };
    S.items.i3 = { topic: 't1', kind: 'document', ref: 'D1', name: 'Fluff policy', status: 'official', createdAt: 5 };
    S.items.x9 = { topic: 't2', kind: 'term', name: 'Fluff elsewhere', status: 'not checked' };
    S.layout = {
      t1_i1: { topic: 't1', item: 'i1', x: 400, y: 300 },
      t1_i2: { topic: 't1', item: 'i2', x: 100, y: 500 },
      t1_i3: { topic: 't1', item: 'i3', x: 700, y: 80 },
    };
    S.boardels = {
      g1: { topic: 't1', type: 'group', label: 'Inner', members: ['i1', 'i2'] },
      g2: { topic: 't1', type: 'group', label: 'Outer', members: ['g1'] },
    };
    S.comments = {
      c1: { topic: 't1', target: 'i3', text: '@Alex check this', uid: 'u2', mentions: ['u1'], createdAt: 1 },
    };
    S.containers = { k1: { topic: 't1', name: 'Space', kind: 'spatial', filter: {} } };
    S.pages = { p1: { topic: 't1', name: 'Spatial page', containers: ['k1'], at: 1 } };
    ['topics', 'items', 'layout', 'boardels', 'comments', 'containers', 'pages'].forEach(__emit);
  });
  await p.waitForTimeout(800);
  console.log('groups drawn', await p.$$eval('g.grp', (x) => x.length));
  // drag i3 into Inner group frame
  const gb = await (await p.$('g.grp[data-id="g1"]')).boundingBox();
  const n3 = await (await p.$('g.nd[data-id="i3"]')).boundingBox();
  await p.mouse.move(n3.x + 20, n3.y + 20);
  await p.mouse.down();
  await p.mouse.move(gb.x + gb.width / 2 - 60, gb.y + gb.height - 30, { steps: 8 });
  await p.mouse.up();
  await p.waitForTimeout(600);
  console.log('inner members', JSON.stringify(await p.evaluate(() => __store.boardels.g1.members)));
  // side bar
  console.log('side visible', await p.isVisible('#side'));
  await p.fill('#sideq', 'fluff');
  await p.check('#sidefocus');
  await p.waitForTimeout(400);
  console.log(
    'dimmed',
    await p.$$eval('g.nd.dim', (x) => x.length),
    'side pages',
    await p.textContent('#sidebody').then((t) => t.slice(0, 160)),
  );
  // navigator other workspaces + for you
  await p.goto('file://' + OUT + '/index.html#nav');
  await p.waitForTimeout(400);
  await p.fill('#navq', 'fluff');
  await p.waitForTimeout(300);
  const nv = (await p.textContent('#view')).replace(/\s+/g, ' ');
  console.log('nav other', /Other workspaces \(1\)/.test(nv), 'foryou', /For you \(1\)/.test(nv));
  // spatial
  await p.click('#sidebody a:text-is("Spatial page")');
  await p.waitForTimeout(500);
  console.log('spatial boxes', await p.$$eval('svg.spatial g.nd', (x) => x.length));
  await p.click('button:has-text("Swap axes")');
  await p.waitForTimeout(400);
  console.log('swap', JSON.stringify(await p.evaluate(() => __store.containers.k1.sp)));
  const sb = await (await p.$('svg.spatial g.nd')).boundingBox();
  await p.mouse.move(sb.x + 20, sb.y + 15);
  await p.mouse.down();
  await p.mouse.move(sb.x + 220, sb.y + 115, { steps: 6 });
  await p.mouse.up();
  await p.waitForTimeout(400);
  console.log('pins', JSON.stringify(await p.evaluate(() => __store.containers.k1.pins)));
  await p.screenshot({ path: OUT + '/spatial.png' });
  // comments resolve + mention
  await p.goto('file://' + OUT + '/index.html#map');
  await p.waitForTimeout(400);
  await p.fill('#sideq', '');
  await p.uncheck('#sidefocus');
  await p.waitForSelector('g.nd[data-id="i3"]');
  await p.waitForTimeout(300);
  await p.evaluate(() => document.querySelector('g.nd[data-id="i3"]').scrollIntoView({ block: 'center' }));
  const n = await (await p.$('g.nd[data-id="i3"]')).boundingBox();
  await p.mouse.click(n.x + 30, n.y + 20);
  await p.waitForTimeout(600);
  const hasCm = await p.$('dialog .cmbox');
  console.log('item dialog has comments', !!hasCm);
  if (hasCm) {
    await p.click('dialog button:text-is("Resolve thread")');
    await p.waitForTimeout(500);
    console.log('resolved', await p.evaluate(() => __store.comments.c1.resolved));
  }
  await p.keyboard.press('Escape');
  // rules fix
  await p.evaluate(() => {
    window.__fixtest = 1;
  });
  // links
  await p.goto('file://' + OUT + '/index.html#research');
  await p.waitForTimeout(300);
  await p.click('button:text-is("Link an artifact or page")');
  await p.fill('#f_url', 'https://claude.ai/artifact/abc');
  await p.fill('#f_title', 'Skill map');
  await p.click('dialog button[type=submit]');
  await p.waitForTimeout(400);
  console.log('links', (await p.textContent('#view')).includes('Claude artifact'));
  const ph = await b.newPage({ viewport: { width: 390, height: 844 }, hasTouch: true });
  ph.on('pageerror', (e) => errs.push('phone ' + e.message));
  for (const v of ['nav', 'pages', 'rules', 'map', 'research']) {
    await ph.goto('file://' + OUT + '/index.html#' + v);
    await ph.waitForTimeout(300);
    if (await ph.evaluate(() => document.documentElement.scrollWidth > innerWidth)) console.log('phone overflow', v);
  }
  await ph.click('#sideToggle');
  await ph.waitForTimeout(200);
  console.log('phone drawer', await ph.isVisible('#side'));
  console.log('errors', errs);
  await b.close();
})();
