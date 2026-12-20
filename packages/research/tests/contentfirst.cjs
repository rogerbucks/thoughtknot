// Content first: the page's content leads on phone and desktop; tools wait behind Tools and the More menu.
const { chromium, out: OUT, loaded } = require('./pw.cjs');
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
  // share of the first screen that the content gets: from the top of the page's main card to the bottom of the screen
  const share = (p) =>
    p.evaluate(() => {
      const c = document.querySelector('#view .pcanvas, #view section.card:not(.cf-hide)');
      const nav = document.querySelector('#side');
      const navTop =
        nav && document.body.classList.contains('nav-port') ? nav.getBoundingClientRect().top : innerHeight;
      const top = c.getBoundingClientRect().top;
      return Math.round(((Math.min(navTop, innerHeight) - top) / innerHeight) * 100) >= 75;
    });
  const shown = (p, sel) => p.$$eval(sel, (x) => x.filter((e) => e.getBoundingClientRect().height > 0).length);
  // open the page; the app's own first address change can undo an early one, so ask again until the page shows
  const openPage = (p) =>
    p.waitForFunction(
      () => {
        if (document.querySelector('#view .cf-head')) return true;
        location.hash = '#pages-tt1-pp1';
        return false;
      },
      null,
      { polling: 500 },
    );
  const run = async (name, viewport, touch) => {
    const ctx = await b.newContext({ viewport, hasTouch: touch, isMobile: touch });
    const p = await ctx.newPage();
    p.on('pageerror', (e) => errs.push(e.message));
    p.on('console', (m) => {
      if (m.type() === 'error') errs.push(m.text());
    });
    await p.addInitScript(() => {
      window.__lean = true;
    });
    await p.goto('file://' + OUT + '/index.html#overview');
    await p.waitForFunction(() => /^#overview-t/.test(location.hash));
    await p.evaluate(() => {
      const S = __store;
      S.containers = { k1: { topic: 't1', name: 'Notes', kind: 'board', filter: {} } };
      S.pages = { p1: { topic: 't1', name: 'Market sizing', containers: ['k1'], at: 1 } };
      ['containers', 'pages'].forEach(__emit);
    });
    await openPage(p);
    console.log(name, 'lean by default', await p.evaluate(() => document.body.classList.contains('cf-lean')));
    console.log(name, 'header is one row', await p.$eval('header.top', (e) => e.getBoundingClientRect().height <= 60));
    console.log(name, 'content gets 75% of the first screen', await share(p));
    console.log(name, 'page list and admin hidden', (await shown(p, '#view .cf-hide')) === 0);
    console.log(
      name,
      'navigator not pinned open',
      await p.evaluate(() => !document.body.classList.contains('side-pin') || innerWidth >= 1100),
    );
    await p.click('#cfMore');
    await p.waitForSelector('#cfMenu:popover-open');
    console.log(
      name,
      'More menu holds',
      await p.$$eval('#cfMenu .cfitems button', (x) => x.map((e) => e.id).join(' ')),
    );
    await p.keyboard.press('Escape');
    await p.click('#view .cf-toolbtn');
    await p.waitForFunction(() => !document.body.classList.contains('cf-lean'));
    console.log(name, 'Tools shows page tools', (await shown(p, '#view .cf-hide')) > 0);
    console.log(name, 'header actions back in place', await p.$$eval('header.top > #newTopic', (x) => x.length === 1));
    console.log(name, 'choice kept on this device', await p.evaluate(() => localStorage.getItem('rb.tools')));
    await p.click('#view .cf-toolbtn');
    await p.waitForFunction(() => document.body.classList.contains('cf-lean'));
    console.log(name, 'Tools again hides them', (await shown(p, '#view .cf-hide')) === 0);
    await ctx.close();
  };
  await run('phone', { width: 390, height: 844 }, true);
  await run('desktop', { width: 1440, height: 900 }, false);
  // where storage is blocked, Tools still turns lean off for this visit
  const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  const p = await ctx.newPage();
  p.on('pageerror', (e) => errs.push(e.message));
  await p.addInitScript(() => {
    window.__lean = true;
    Storage.prototype.setItem = () => {
      throw new Error('blocked');
    };
    Storage.prototype.getItem = () => {
      throw new Error('blocked');
    };
  });
  await p.goto('file://' + OUT + '/index.html#overview');
  await p.waitForFunction(() => /^#overview-t/.test(location.hash));
  await p.evaluate(() => {
    __store.containers = { k1: { topic: 't1', name: 'Notes', kind: 'board', filter: {} } };
    __store.pages = { p1: { topic: 't1', name: 'Market sizing', containers: ['k1'], at: 1 } };
    ['containers', 'pages'].forEach(__emit);
  });
  await openPage(p);
  await p.click('#view .cf-toolbtn');
  await p.waitForFunction(() => !document.body.classList.contains('cf-lean'));
  console.log('storage blocked: Tools still shows page tools', (await shown(p, '#view .cf-hide')) > 0);
  await ctx.close();
  console.log('errors', JSON.stringify(errs));
  await b.close();
})();
