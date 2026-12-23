// All pages at once, in any view: the ways in, what each view shows, and changes that go to the real page.
const { chromium, out: OUT, loaded, settle } = require('./pw.cjs');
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
  const SEED = () => {
    const S = __store,
      n = (container, text, y) => ({ topic: 't1', type: 'note', container, text, x: 40, y, by: 'you' }),
      c = (name, kind) => ({ topic: 't1', name, kind: kind || 'board', filter: {} }),
      pg = (name, at, containers, parent) => ({
        topic: 't1',
        name,
        at,
        containers,
        parent: parent || '',
        createdAt: at,
      });
    S.containers = { c1: c('Tea'), c2: c('Leaves'), c3: c('Shop'), c4: c('Lost'), k1: c('Tasks', 'kanban') };
    S.boardels = {
      a: n('c1', 'Tea is brewed', 40),
      a2: n('c1', 'Water first', 200),
      b: n('c2', 'Green leaves', 40),
      d: n('c3', 'Open at nine', 40),
      e: n('c4', 'Parent is gone', 40),
      l: { topic: 't1', type: 'link', container: 'c1', from: 'a', to: 'a2', label: 'needs', by: 'you' },
    };
    S.layout = {};
    S.placements = {};
    S.items = {
      i1: {
        topic: 't1',
        kind: 'framework',
        name: 'Rent paid',
        status: 'not checked',
        start: '2027-01-04',
        due: '2027-01-20',
      },
      i2: {
        topic: 't1',
        kind: 'framework',
        name: 'Doors open',
        status: 'not checked',
        start: '2027-02-01',
        due: '2027-02-02',
      },
    };
    S.plans = { t1a: { topic: 't1', action: 'Paint the sign', stage: 'Next', pri: 'High' } };
    S.pages = {
      p1: pg('Tea', 1, ['c1']),
      p3: pg('Shop', 3, ['c3', 'k1']),
      p2: pg('Leaves', 2, ['c2'], 'p1'),
      p4: pg('Lost', 4, ['c4'], 'gone'),
    };
    ['containers', 'boardels', 'layout', 'placements', 'items', 'plans', 'pages'].forEach(__emit);
  };
  const start = async (viewport, touch) => {
    const ctx = await b.newContext({ viewport, hasTouch: touch, isMobile: touch });
    const p = await ctx.newPage();
    p.setDefaultTimeout(12000);
    p.on('pageerror', (e) => errs.push(e.message));
    p.on('console', (m) => {
      if (m.type() === 'error') errs.push(m.text());
    });
    await p.addInitScript(() => localStorage.setItem('rb.guide', '1'));
    await p.goto('file://' + OUT + '/index.html#overview');
    if (touch) await p.waitForFunction(() => /^#overview-t/.test(location.hash) && !!document.querySelector('#tkTop'));
    else await loaded(p);
    await p.evaluate(SEED);
    await p.waitForFunction(
      () => {
        if (document.querySelector('#view svg.board .drag[data-id="a"]')) return true;
        location.hash = '#pages-tt1-pp1';
        return false;
      },
      null,
      { polling: 500 },
    );
    await settle(p);
    return { ctx, p };
  };
  let { ctx, p } = await start({ width: 1280, height: 900 }, false);
  const all = () => p.waitForFunction(() => /-pallpages/.test(location.hash));
  const mode = async (id) => {
    await p.keyboard.press('g');
    await p.waitForSelector('#tkViews:popover-open');
    await p.click('#tkViews .tk-vpcard[data-mode="' + id + '"]');
    await p.waitForFunction((m) => !!document.querySelector('#tkTop [data-mode="' + m + '"][aria-pressed="true"]'), id);
    await settle(p);
  };
  const texts = (sel) => p.$$eval(sel, (x) => x.map((e) => e.textContent.trim()).join(' | '));

  // ---------- the ways in ----------
  await p.keyboard.press('2');
  await p.waitForSelector('.tk-doc');
  await p.click('#tkRail [data-job="boards"]');
  await all();
  await p.waitForSelector('.alldoc');
  console.log(
    'rail again: title',
    await p.innerText('#tkTop .tk-crumb b'),
    '| view kept',
    await p.$$eval('.tk-doc', (x) => x.length),
  );
  await p.click('.tk-doc[data-page="p3"] .allhead button');
  await p.waitForFunction(() => /-pp3/.test(location.hash));
  console.log('Open page', await p.innerText('#tkTop .tk-crumb b'));
  await p.keyboard.press('b');
  await p.waitForSelector('#tkSide');
  await p.click('#tkSide .allfold');
  console.log(
    'the arrow folds',
    await p.$eval('#tkSide .allfold', (e) => e.getAttribute('aria-expanded')),
    await p.$$eval('#tkSide [data-drop-page]', (x) => x.length),
  );
  await p.click('#tkSide .allfold');
  await p.click('#tkSide .allgo');
  await all();
  await settle(p);
  console.log(
    'the word opens all',
    await p.$eval('#tkSide .allgo', (e) => e.innerText.replace(/\s+/g, ' ') + ' ' + e.getAttribute('aria-current')),
  );
  console.log('no add to this page', await p.$$eval('#tkSide [aria-label$="to this page"]', (x) => x.length));
  await p.click('#tkSide [aria-label="Close"]');

  // ---------- what each view shows ----------
  await mode('whiteboard');
  console.log('Canvas', await texts('.allcard > button > :is(b, small)'));
  console.log('its pictures', await texts('.allcard .allpic text'));
  await mode('document');
  console.log('Document', await texts('.alldoc h1'));
  console.log('its notes', await texts('.alldoc .tk-docwords'));
  console.log('no list of sub-pages', await p.$$eval('.alldoc .tk-dockids', (x) => x.length));
  await mode('outline');
  console.log(
    'Outline',
    await p.$$eval('.pagetree b', (x) => x.map((e) => e.textContent.trim()).join(' | ')),
    await p.$$eval('.pagetree .olNote', (x) => x.length),
  );
  await mode('slides');
  console.log('Slides', await p.$$eval('.sld-strip h3', (x) => x.map((e) => e.textContent).join(' | ')));
  await mode('graph');
  console.log(
    'Graph',
    await p.innerText('.gr-card h3'),
    '|',
    await p.$$eval('.gr-card .gr-go', (x) => x.map((e) => e.textContent).join(', ')),
    '| zoom',
    await p.$$eval('.gr-zoom', (x) => x.length),
  );
  await mode('kanban');
  console.log('Kanban', await p.$$eval('.kanban', (x) => x.length), await texts('.kanban .kcard .edLine'));
  await mode('timeline');
  console.log(
    'Timeline',
    await p.$eval('#view', (e) => ['Rent paid', 'Doors open'].every((t) => e.textContent.includes(t))),
  );

  // ---------- a change goes to the page it was made on ----------
  await mode('document');
  await p.hover('.tk-docel[data-id="a2"]');
  await p.click('.tk-docel[data-id="a2"] [aria-label="Move Water first up"]');
  await p.waitForFunction(() => document.querySelector('.tk-doc[data-page="p1"] .tk-docel').dataset.id === 'a2');
  console.log('moved on its own page', await texts('.tk-doc[data-page="p1"] .tk-docwords'));
  await p.hover('.tk-docel[data-id="b"]');
  await p.click('.tk-docel[data-id="b"] .tk-docoff');
  await p.waitForFunction(() => !document.querySelector('.tk-docel[data-id="b"]'));
  console.log(
    'taken off its own page',
    await p.$$eval('.tk-docel', (x) => x.map((e) => e.dataset.id).join(' ')),
    '| note kept',
    await p.evaluate(() => !!__store.boardels.b),
  );
  await p.click('#toast button');
  await p.waitForSelector('.tk-docel[data-id="b"]');
  console.log('Undo puts it back');
  const stored = () => p.evaluate(() => JSON.stringify(__store).includes('allpages'));
  console.log('stored on the stand-in', await stored());
  console.log(
    'a save on it',
    await p.evaluate(() =>
      __gw.gw.patch('pages', 'allpages', { name: 'x' }).then(
        () => 'saved',
        (e) => e.message,
      ),
    ),
  );

  // ---------- the tag filter counts, a link opens it ----------
  await p.reload();
  await p.waitForFunction(() => !!document.querySelector('#tkTop'));
  await p.evaluate(SEED);
  /* the reload's own first load can land after the seed: send the records again until they show */
  await p.waitForFunction(
    () => {
      if (document.querySelectorAll('.allcard, .alldoc .tk-doc').length === 4) return true;
      ['containers', 'boardels', 'layout', 'placements', 'items', 'plans', 'pages'].forEach(__emit);
      return false;
    },
    null,
    { polling: 500 },
  );
  /* Chrome can lose a file page's own storage on a reload, so the view it opens in is not checked here */
  console.log('a link opens it', await p.innerText('#tkTop .tk-crumb b'));
  await p.keyboard.press('g');
  await p.waitForSelector('#tkViews:popover-open');
  console.log('no default to set', await p.$$eval('#tkViewDefault', (x) => x.length));
  await p.keyboard.press('Escape');
  await ctx.close();

  // ---------- phone ----------
  ({ ctx, p } = await start({ width: 390, height: 844 }, true));
  await p.click('#tkMenuBtn');
  await p.click('#tkSheet .tk-sheetitem:has-text("All pages")');
  await p.waitForSelector('.allcards');
  await settle(p);
  console.log(
    'phone',
    await p.innerText('#tkTop b'),
    await p.$$eval('.allcard', (x) => x.length),
    'fits',
    await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
  );
  await p.click('.allcard[data-id="p2"] button');
  await p.waitForFunction(() => /-pp2/.test(location.hash));
  console.log('a card opens its page', await p.innerText('#tkTop b'));
  console.log('errors', JSON.stringify(errs));
  await b.close();
})();
