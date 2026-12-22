// Interface navigation: five jobs in the rail or the phone menu, the top bar, the share pill and the command palette.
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
  const seed = (p) =>
    p.evaluate(() => {
      const S = __store;
      S.containers = { c0: { topic: 't1', name: 'Security board', kind: 'board', filter: {} } };
      S.boardels = { n1: { topic: 't1', type: 'note', container: 'c0', text: 'Start here', x: 40, y: 40 } };
      S.pages = {
        p1: { topic: 't1', name: 'Security', containers: ['c0'], at: 1 },
        p2: { topic: 't1', name: 'Suppliers', containers: [], at: 2 },
      };
      ['containers', 'boardels', 'pages'].forEach(__emit);
    });
  const openPage = (p) =>
    p.waitForFunction(
      () => {
        if (document.querySelector('#view .pcanvas')) return true;
        location.hash = '#pages-tt1-pp1';
        return false;
      },
      null,
      { polling: 500 },
    );
  const visible = (p, sel) => p.$$eval(sel, (x) => x.filter((e) => e.getBoundingClientRect().height > 0).length);
  const start = async (viewport, touch) => {
    const ctx = await b.newContext({ viewport, hasTouch: touch, isMobile: touch });
    const p = await ctx.newPage();
    p.on('pageerror', (e) => errs.push(e.message));
    p.on('console', (m) => {
      if (m.type() === 'error') errs.push(m.text());
    });
    await p.addInitScript(() => {
      localStorage.setItem('rb.ui', '2');
      localStorage.setItem('rb.guide', '1');
    });
    await p.goto('file://' + OUT + '/index.html#overview');
    // a phone keeps the navigator folded, so wait for the app's own address change instead of its tree
    if (touch) await p.waitForFunction(() => /^#overview-t/.test(location.hash) && !!document.querySelector('#tkTop'));
    else await loaded(p);
    await seed(p);
    await openPage(p);
    return { ctx, p };
  };

  // desktop: the rail holds search, the five jobs and Settings; the top bar holds the breadcrumb, view switch and Share
  let { ctx, p } = await start({ width: 1440, height: 900 }, false);
  console.log('desktop: old header, tabs and navigator hidden', (await visible(p, 'header.top, #tabs, #side')) === 0);
  console.log(
    'desktop rail',
    await p.$$eval('#tkRail button.tk-ib', (x) => x.map((e) => e.getAttribute('aria-label')).join(', ')),
  );
  console.log('desktop rail is 68 px', await p.$eval('#tkRail', (e) => Math.round(e.getBoundingClientRect().width)));
  console.log('Boards is current', await p.$eval('#tkRail [data-job="boards"]', (e) => e.getAttribute('aria-current')));
  console.log('top bar is 56 px', await p.$eval('#tkTop', (e) => Math.round(e.getBoundingClientRect().height)));
  console.log('breadcrumb', await p.$eval('#tkTop .tk-crumb', (e) => e.textContent));
  console.log(
    'view switch',
    await p.$$eval('#tkTop .tk-segbtn', (x) =>
      x.map((e) => e.dataset.mode + '=' + e.getAttribute('aria-pressed')).join(' '),
    ),
  );
  console.log('share pill', await p.$eval('#tkSharePill', (e) => e.textContent));
  console.log('Share is the one primary button', await p.$$eval('.tk-primary', (x) => x.map((e) => e.id).join(',')));
  console.log(
    'every rail and top button has a name',
    await p.$$eval('#tkRail button, #tkTop button', (x) =>
      x.every((e) => (e.getAttribute('aria-label') || e.textContent).trim()),
    ),
  );
  await p.click('#tkTop [data-mode="outline"]');
  await p.waitForFunction(
    () => document.querySelector('#tkTop [data-mode="outline"]').getAttribute('aria-pressed') === 'true',
  );
  console.log(
    'Outline switches the page view',
    await p.evaluate(() => JSON.parse(localStorage.getItem('rb.pmode')).p1),
  );
  await p.click('#tkTop [data-mode="whiteboard"]');
  await p.click('#tkTop .tk-crumb');
  await p.waitForSelector('#tkCrumbMenu:popover-open');
  await p.click('#tkCrumbMenu >> text=Suppliers');
  await p.waitForFunction(() => /-pp2/.test(location.hash));
  console.log('breadcrumb switches boards', await p.$eval('#tkTop .tk-crumb b', (e) => e.textContent));
  await p.click('#tkSharePill');
  await p.waitForFunction(() => /^#review/.test(location.hash));
  console.log(
    'share pill opens Check',
    await p.$eval('#tkRail [data-job="check"]', (e) => e.getAttribute('aria-current')),
  );
  // the palette: Ctrl+K, every other view, actions, and Ask Claude for anything else
  await p.keyboard.press('Control+k');
  await p.waitForSelector('#tkPal[open]');
  await p.keyboard.type('orphans');
  console.log('palette finds a view', await p.$eval('#tkPal [aria-selected="true"] .tk-pallab', (e) => e.textContent));
  await p.keyboard.press('Enter');
  await p.waitForFunction(() => /^#orphans/.test(location.hash));
  console.log('Enter goes there', await p.evaluate(() => location.hash.split('-')[0]));
  await p.keyboard.press('Control+k');
  await p.waitForSelector('#tkPal[open]');
  await p.keyboard.type('export');
  console.log(
    'palette finds an action',
    await p.$eval('#tkPal [aria-selected="true"] .tk-pallab', (e) => e.textContent),
  );
  await p.fill('#tkPalQ', 'what is missing here');
  console.log(
    'anything else is a request to Claude',
    await p.$$eval('#tkPal .tk-palask .tk-pallab', (x) => x.map((e) => e.textContent).join()),
  );
  await p.keyboard.press('Escape');
  // set before the page loads, so no write from the page being left can race it
  await p.addInitScript(() => localStorage.setItem('rb.labels', '1'));
  await p.goto('file://' + OUT + '/index.html#overview');
  await p.reload();
  await loaded(p);
  await seed(p);
  // the reload's own first render can land after the seed: send the pages again until the rail lists them
  await p.waitForFunction(
    () => {
      if (document.querySelectorAll('#tkRail .tk-railpage').length === 2) return true;
      ['containers', 'pages'].forEach(__emit);
      return false;
    },
    null,
    { polling: 500 },
  );
  await p.click('#tkRail [data-job="boards"]');
  await p.waitForFunction(() => /^#pages/.test(location.hash));
  console.log('labels widen the rail', await p.$eval('#tkRail', (e) => Math.round(e.getBoundingClientRect().width)));
  console.log(
    'and list the boards',
    await p.$$eval('#tkRail .tk-railpage', (x) => x.map((e) => e.textContent).join(', ')),
  );
  await ctx.close();

  // phone: title and Share at the top; Menu, Ask and Tools at the bottom; the menu sheet holds the rest
  ({ ctx, p } = await start({ width: 390, height: 844 }, true));
  console.log('phone: no rail', (await visible(p, '#tkRail')) === 0);
  console.log(
    'phone top bar',
    await p.$eval(
      '#tkTop',
      (e) => Math.round(e.getBoundingClientRect().height) + ' px, ' + e.querySelector('.tk-title').textContent,
    ),
  );
  console.log('Share carries the fix count', await p.$eval('#tkShare .tk-badge', (e) => e.textContent));
  console.log(
    'bottom bar',
    await p.$$eval('#tkBottom > button', (x) =>
      x.map((e) => e.getAttribute('aria-label') || e.textContent).join(' | '),
    ),
  );
  console.log(
    'bottom bar at the bottom',
    await p.$eval('#tkBottom', (e) => Math.round(innerHeight - e.getBoundingClientRect().bottom)),
  );
  console.log(
    'touch targets at least 44 px',
    await p.$$eval('#tkTop button, #tkBottom button', (x) =>
      x.every((e) => e.getBoundingClientRect().width >= 44 && e.getBoundingClientRect().height >= 44),
    ),
  );
  await p.click('#tkMenuBtn');
  await p.waitForSelector('#tkSheet[open]');
  console.log('menu opens with search first', await p.$eval('#tkSheet input', (e) => e.id));
  console.log(
    'menu holds',
    await p.$$eval(
      '#tkSheet .tk-sheethead, #tkSheet .tk-sheetitem span:not(.tk-badge), #tkSheet .tk-vpname b, #tkViewAll, #tkSheet .tk-sheetlabels',
      (x) => x.map((e) => e.textContent).join(', '),
    ),
  );
  await p.click('#tkViewAll');
  await p.waitForSelector('#tkViews[open]');
  await p.click('#tkViews [data-mode="graph"]');
  await p.waitForFunction(() => !document.querySelector('dialog[open]'));
  await p.waitForFunction(() => document.querySelector('#tkTop .tk-sub').textContent.endsWith('Graph'));
  console.log('the menu switches the view to', await p.$eval('#tkTop .tk-sub', (e) => e.textContent));
  await p.click('#tkMenuBtn');
  await p.waitForSelector('#tkSheet[open]');
  await p.check('#tkMenuLabels');
  await p.waitForFunction(() => document.body.classList.contains('tk-labels'));
  console.log(
    'labels from the menu',
    await p.$$eval('#tkBottom .tk-lab', (x) => x.filter((e) => e.offsetWidth > 0).length),
  );
  console.log('no sideways scroll', await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  await ctx.close();
  console.log('errors', JSON.stringify(errs));
  await b.close();
})();
