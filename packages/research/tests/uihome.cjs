// The first screen: Home with the last board and every workspace, a welcome on the first visit, and links that lead
// nowhere.
const { chromium, out: OUT, settle } = require('./pw.cjs');
const fs = require('fs');
(async () => {
  fs.writeFileSync(
    OUT + '/index.html',
    fs
      .readFileSync(require('path').join(__dirname, '..', 'app', 'index.html'), 'utf8')
      .replace('<script>', '<script src="mock.js"></script><script>'),
  );
  const b = await chromium.launch({ executablePath: process.env.CHROME || undefined });
  const errs = [];
  const URL = 'file://' + OUT + '/index.html';
  // each visit is a fresh page: what the store holds comes from here, and what the device remembers stays
  const visit = async (ctx, hash, store, ready) => {
    const p = await ctx.newPage();
    p.on('pageerror', (e) => errs.push(e.message));
    p.on('console', (m) => {
      if (m.type() === 'error') errs.push(m.text());
    });
    await p.goto(URL + (hash || ''));
    await p.waitForFunction(() => !!document.querySelector('#tkTop') && !document.querySelector('.tk-homewait'));
    await p.evaluate((st) => {
      ['containers', 'boardels', 'pages', 'topics'].forEach((k) => (__store[k] = st[k] || {}));
      ['containers', 'boardels', 'pages', 'topics'].forEach(__emit);
    }, store);
    await p.waitForSelector(ready);
    await settle(p);
    return p;
  };
  const at = Date.UTC(2020, 5, 15, 12);
  const note = (topic, container, text, x, y) => ({ topic, type: 'note', container, text, x, y, updatedAt: at });
  const STORE = {
    topics: {
      a1: { name: 'Cloud security', createdAt: 1, updatedAt: 1000 },
      b1: { name: 'Supplier risk', createdAt: 2, updatedAt: 2000 },
    },
    containers: {
      ca: { topic: 'a1', name: 'Roadmap board', kind: 'board', filter: {} },
      cb: { topic: 'b1', name: 'Suppliers board', kind: 'board', filter: {} },
    },
    pages: {
      pa1: { topic: 'a1', name: 'Start', containers: [], at: 1 },
      pa2: { topic: 'a1', name: 'Roadmap', containers: ['ca'], at: 2 },
      pb1: { topic: 'b1', name: 'Suppliers', containers: ['cb'], at: 1 },
    },
    boardels: {
      n1: note('a1', 'ca', 'First', 40, 40),
      n2: note('a1', 'ca', 'Second', 320, 160),
      n3: note('b1', 'cb', 'Third', 40, 40),
    },
  };
  const phone = () => b.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  const text = (p, sel) => p.$$eval(sel, (x) => x.map((e) => e.innerText.replace(/\s*\n\s*/g, ' / ')).join(' | '));
  const title = (p) => text(p, '#tkTop .tk-title');
  const count = (p, sel) => p.locator(sel).count();
  const guide = (p) => count(p, 'dialog[open] #tkGuide');

  // the first visit: a welcome, with nothing over it
  let ctx = await phone();
  let p = await visit(ctx, '', {}, '.tk-welcome');
  console.log('first visit', await title(p), '|', await text(p, '.tk-welcome h2, .tk-welcome button'));
  console.log('no guide over the welcome', (await guide(p)) === 0);
  await p.close();

  // workspaces, but no board opened on this device yet
  p = await visit(ctx, '', STORE, '.tk-homelist');
  console.log('opens on', await p.evaluate(() => location.hash.split('-')[0]), await title(p));
  console.log('workspaces, newest change first', await text(p, '.tk-homelist li'));
  console.log('carry on before any board was opened', await text(p, '.tk-homelast .tk-homename'));
  console.log('Home has nothing to share', (await count(p, '#tkShare')) === 0);
  // a workspace opens at a board, whose bar names the workspace; the guide shows now, once
  await p.tap('[data-ws="b1"]');
  await p.waitForSelector('#tkGuide');
  console.log('a workspace opens its board', await title(p));
  await p.keyboard.press('Escape');
  // the board's own late address change must land first, or it replaces the next line's
  await settle(p);
  await p.evaluate(() => (location.hash = '#pages-ta1-ppa2'));
  await p.waitForFunction(() => /Roadmap/.test(document.querySelector('#tkTop').innerText));
  await p.close();

  // coming back: the last board first, and each workspace at its own last board
  p = await visit(ctx, '', STORE, '.tk-homelast .tk-homepic');
  console.log(
    'coming back',
    (await text(p, '.tk-homelast .tk-homename')).replace(/just now|\d+ minutes? ago/, '(a moment ago)'),
  );
  console.log('its picture has the notes', await count(p, '.tk-homepic rect'));
  await p.tap('#tkHomeOpen');
  await p.waitForSelector('#view svg.board');
  await settle(p);
  console.log('Open goes to it', await title(p), '| guide again', await guide(p));
  await p.tap('#tkMenuBtn');
  await p.tap('#tkSheet .tk-sheetitem >> text=Home');
  await p.waitForSelector('.tk-homelist');
  console.log('Menu goes back to Home', await title(p));
  await p.close();

  // links: a good one, a workspace that is not here, one that arrives late, and a board that is gone
  p = await visit(ctx, '#pages-ta1-ppa2', STORE, '#view svg.board');
  console.log('a link opens its board', await title(p));
  await p.close();
  p = await visit(ctx, '#pages-tzz9-ppz9', STORE, '.tk-homelost');
  console.log('a link to nothing', await title(p), '|', await text(p, '.tk-homelost'));
  console.log(
    'workspaces still listed',
    await count(p, '.tk-homelist li'),
    '| address kept',
    await p.evaluate(() => location.hash),
  );
  await p.evaluate(() => {
    __store.topics.zz9 = { name: 'Shared late', createdAt: 3 };
    __store.pages.pz9 = { topic: 'zz9', name: 'Late board', containers: [], at: 1 };
    __emit('pages');
    __emit('topics');
  });
  await p.waitForFunction(() => /Late board/.test(document.querySelector('#tkTop').innerText));
  console.log('the workspace arrives, and the link opens', await title(p));
  await p.close();
  p = await visit(ctx, '#pages-tzz9-ppz9', STORE, '.tk-homelost');
  await p.tap('[data-ws="a1"]');
  await p.waitForSelector('#view svg.board');
  console.log('another workspace can be opened instead', await title(p));
  await p.evaluate(() => (location.hash = '#pages-ta1-pgone1'));
  await p.waitForSelector('.tk-homelost');
  console.log('a deleted board says so too', await title(p));
  await p.close();

  // the choice in Settings: the last board, or the report
  const choose = async (v) => {
    p = await visit(ctx, '#settings', STORE, '#view select');
    await p.evaluate((v2) => {
      const s = [...document.querySelectorAll('#view select')].find((x) =>
        [...x.options].some((o) => o.value === 'board'),
      );
      s.value = v2;
      s.dispatchEvent(new Event('change', { bubbles: true }));
    }, v);
    await p.waitForFunction((v2) => JSON.parse(localStorage.getItem('rb.user') || '{}').openView === v2, v);
    await p.close();
  };
  await choose('board');
  p = await visit(ctx, '', STORE, '#view svg.board');
  console.log('set to the last board', await title(p));
  await p.close();
  await choose('overview');
  p = await visit(ctx, '', STORE, '#view .hero');
  console.log('set to the report', await title(p));
  await ctx.close();

  // desktop: the same screen beside the rail
  ctx = await b.newContext({ viewport: { width: 1280, height: 800 } });
  p = await visit(ctx, '', STORE, '.tk-homelist');
  console.log(
    'desktop: Home is current',
    await p.$eval('#tkRail [data-job="home"]', (e) => e.getAttribute('aria-current')),
    '|',
    await count(p, '#tkShare, #tkSharePill'),
    'share buttons',
  );
  await ctx.close();
  console.log('errors', JSON.stringify(errs));
  await b.close();
})();
