// The view gallery and the four quick views: places that hold still, the keys, the question box, peeking, and the phone.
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
  const start = async (viewport, touch) => {
    const ctx = await b.newContext({ viewport, hasTouch: touch, isMobile: touch });
    const p = await ctx.newPage();
    p.on('pageerror', (e) => errs.push(e.message));
    p.on('console', (m) => {
      if (m.type() === 'error') errs.push(m.text());
    });
    await p.addInitScript(() => localStorage.setItem('rb.guide', '1'));
    await p.goto('file://' + OUT + '/index.html#overview');
    await p.waitForFunction(() => /^#overview-t/.test(location.hash) && !!document.querySelector('#tkTop'));
    await p.evaluate(() => {
      const S = __store,
        it = (ref, start, due) => ({
          topic: 't1',
          kind: 'framework',
          ref,
          name: 'Item ' + ref,
          status: 'not checked',
          start,
          due,
        });
      S.items = { i1: it('F1', '2027-01-04', '2027-01-20'), i2: it('F2', '2027-01-10', '2027-02-01') };
      S.containers = { c0: { topic: 't1', name: 'Ideas canvas', kind: 'board', filter: {} } };
      S.boardels = { a: { topic: 't1', type: 'note', container: 'c0', text: 'First idea', x: 40, y: 80 } };
      S.layout = {
        t1_c0_i1: { topic: 't1', item: 'i1', container: 'c0', x: 340, y: 80 },
        t1_c0_i2: { topic: 't1', item: 'i2', container: 'c0', x: 340, y: 240 },
      };
      S.placements = {};
      S.pages = { p1: { topic: 't1', name: 'Ideas', containers: ['c0'], at: 1 } };
      ['items', 'containers', 'boardels', 'layout', 'placements', 'pages'].forEach(__emit);
    });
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
  const saved = (p) => p.evaluate(() => JSON.parse(localStorage.getItem('rb.pmode') || '{}').p1 || 'canvas');

  // ---------- computer ----------
  let { ctx, p } = await start({ width: 1280, height: 800 }, false);
  const quick = () =>
    p.$$eval('#tkTop .tk-recent button', (x) =>
      x.map((e) => e.innerText.trim() + (e.getAttribute('aria-pressed') === 'true' ? '*' : '')).join(', '),
    );
  const isNow = (m) => p.waitForSelector('#tkTop .tk-recent [data-mode="' + m + '"][aria-pressed="true"]');
  console.log('quick views', await quick());
  await p.keyboard.press('2');
  await isNow('document');
  console.log('key 2', await quick());
  console.log('tooltip', await p.$eval('#tkTop .tk-recent [data-mode="document"]', (e) => e.title || e.dataset.tip));
  await p.keyboard.press('g');
  await p.waitForSelector('#tkViews:popover-open');
  // only the views that were there when the gallery came, so a new view elsewhere changes nothing here
  const known = 'whiteboard document outline slides graph timeline plan workflow matrix decision'.split(' ');
  console.log(
    await p.$$eval(
      '#tkViews section',
      (x, known) =>
        x
          .map(
            (s) =>
              s.querySelector('h3').textContent +
              ': ' +
              [...s.querySelectorAll('.tk-vpcard')]
                .filter((c) => known.includes(c.dataset.mode))
                .map((c) => c.querySelector('b').textContent + (c.getAttribute('aria-disabled') ? ' (faded)' : ''))
                .join(', '),
          )
          .join('\n'),
      known,
    ),
  );
  console.log('a faded one says', await p.$eval('.tk-vpcard[data-mode="matrix"] small', (e) => e.textContent));
  // typing 1 in the box is a letter in the box
  await p.keyboard.type('1');
  console.log('typing in the box keeps', await quick());
  await p.fill('#tkViewQ', 'who is linked to what');
  console.log('question', await p.$$eval('#tkViews .tk-vpname b', (x) => x.map((e) => e.textContent).join(', ')));
  // peek, and back
  await p.hover('.tk-vpcard[data-mode="graph"]');
  await p.waitForFunction(() => !document.querySelector('.tk-doc'));
  console.log('peek shows another view; saved is still', await saved(p));
  await p.keyboard.press('Escape');
  await p.waitForSelector('.tk-doc');
  console.log('Escape puts it back', await quick());
  // Enter picks the first match, and it takes the place of the view used longest ago
  await p.keyboard.press('g');
  await p.waitForSelector('#tkViews:popover-open');
  await p.keyboard.type('graph');
  await p.keyboard.press('Enter');
  await isNow('graph');
  console.log('after Enter', await quick(), '| saved', await saved(p));
  await p.keyboard.press('1');
  await isNow('whiteboard');
  console.log('key 1', await quick());
  // the view a page opens in: saved with the page, and a person's own choice wins
  await p.keyboard.press('2');
  await isNow('document');
  await p.keyboard.press('g');
  await p.click('#tkViewDefault');
  await p.waitForFunction(() => __store.pages.p1.view === 'document');
  await settle(p);
  console.log('default', await p.textContent('#toast span'), '| own choice left', await saved(p));
  await p.keyboard.press('1');
  await isNow('whiteboard');
  console.log('own choice wins', await saved(p));
  await p.evaluate(() => {
    localStorage.removeItem('rb.pmode');
    __emit('pages');
  });
  await isNow('document');
  console.log('with no choice of its own', await quick());
  await p.keyboard.press('g');
  await p.waitForSelector('#tkViews:popover-open');
  console.log(
    'marked',
    await p.$$eval('.tk-vpfirst', (x) => x.map((e) => e.closest('.tk-vpcard').dataset.mode).join(' ')),
    '| button gone',
    !(await p.$('#tkViewDefault')),
  );
  await p.keyboard.press('Escape');
  await p.click('#toast button:text-is("Undo")');
  await p.waitForFunction(() => !__store.pages.p1.view);
  await isNow('whiteboard');
  console.log('undone', await quick());
  await ctx.close();

  // ---------- phone ----------
  ({ ctx, p } = await start({ width: 390, height: 844 }, true));
  await p.tap('#tkMenuBtn');
  await p.waitForSelector('#tkSheet[open] .tk-vpstrip');
  console.log('phone menu', await p.$$eval('#tkSheet .tk-vpname b', (x) => x.map((e) => e.textContent).join(', ')));
  await p.tap('#tkViewAll');
  await p.waitForSelector('#tkViews[open]');
  console.log(
    'phone gallery fits',
    await p.evaluate(() => document.querySelector('#tkViews').scrollWidth <= innerWidth),
    'cards at least 44 px',
    await p.$$eval('#tkViews .tk-vpcard', (x) =>
      x.every((e) => e.getBoundingClientRect().height >= 44 && e.getBoundingClientRect().width >= 44),
    ),
  );
  await p.tap('#tkViews .tk-vpcard[data-mode="outline"]');
  await p.waitForFunction(
    () => !document.querySelector('dialog[open]') && /Outline/.test(document.querySelector('.tk-sub').textContent),
  );
  console.log('chosen', await p.$eval('.tk-sub', (e) => e.textContent));
  console.log('errors', JSON.stringify(errs));
  await b.close();
})();
