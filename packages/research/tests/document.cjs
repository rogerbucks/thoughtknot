// The Document view: a page from top to bottom, in full.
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
  const start = async (viewport, touch) => {
    const ctx = await b.newContext({ viewport, hasTouch: touch, isMobile: touch });
    const p = await ctx.newPage();
    p.on('pageerror', (e) => errs.push(e.message));
    p.on('console', (m) => {
      if (m.type() === 'error') errs.push(m.text());
    });
    await p.addInitScript(() => {
      localStorage.setItem('rb.guide', '1');
      if (!localStorage.getItem('rb.user'))
        localStorage.setItem('rb.user', JSON.stringify({ boardView: { t1_c0: { hidden: ['d'] } } }));
    });
    await p.goto('file://' + OUT + '/index.html#overview');
    if (touch) await p.waitForFunction(() => /^#overview-t/.test(location.hash) && !!document.querySelector('#tkTop'));
    else await loaded(p);
    await p.evaluate(() => {
      const S = __store,
        note = (text, x, y) => ({ topic: 't1', type: 'note', container: 'c0', text, x, y });
      S.containers = {
        c0: { topic: 't1', name: 'Ideas canvas', kind: 'board', filter: {} },
        c1: { topic: 't1', name: 'Frameworks', kind: 'table', filter: { kind: 'framework' } },
      };
      S.boardels = {
        a: note('First\n\nA **bold** claim, in full.\n\n- one\n- two', 40, 80),
        b: note('Second', 40, 300),
        c: note('In a group', 340, 240),
        d: note('Hidden by me', 340, 420),
        g: { topic: 't1', type: 'group', container: 'c0', label: 'Risks', members: ['c'] },
        m: {
          topic: 't1',
          type: 'image',
          container: 'c0',
          name: 'A red square',
          alt: 'Red',
          nw: 20,
          nh: 20,
          x: 640,
          y: 300,
          w: 120,
          svg: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 20 20"><rect width="20" height="20" fill="red"/></svg>',
        },
      };
      S.layout = { t1_c0_i1: { topic: 't1', item: 'i1', container: 'c0', x: 640, y: 80 } };
      S.placements = {};
      ['b', 'a', 'm', 'c', 'd'].forEach(
        (id, i) =>
          (S.placements['pl-p1-' + id] = { topic: 't1', page: 'p1', el: { c: 'boardels', id }, section: '', at: i }),
      );
      S.pages = {
        p1: { topic: 't1', name: 'Ideas', containers: ['c0'], at: 1 },
        p2: { topic: 't1', name: 'Details', parent: 'p1', containers: [], at: 2 },
      };
      ['containers', 'boardels', 'layout', 'placements', 'pages'].forEach(__emit);
    });
    await p.waitForFunction(
      () => {
        if (document.querySelector('#view svg.board .drag[data-id="b"]')) return true;
        location.hash = '#pages-tt1-pp1';
        return false;
      },
      null,
      { polling: 500 },
    );
    await settle(p);
    return { ctx, p };
  };
  const text = (p) =>
    p.$$eval('.tk-doc h1,.tk-doc h2,.tk-doc h3,.tk-docel,.tk-dockids li', (x) =>
      x.map((e) => (/^H/.test(e.tagName) ? e.tagName + ' ' : '') + e.textContent.replace(/Edit$/, '')).join(' | '),
    );

  // ---------- computer ----------
  let { ctx, p } = await start({ width: 1280, height: 800 }, false);
  console.log('view switch', await p.$$eval('#tkTop .tk-segbtn', (x) => x.map((e) => e.innerText.trim()).join(', ')));
  await p.click('#tkTop [data-mode="document"]');
  await p.waitForSelector('.tk-doc');
  console.log(await text(p));
  console.log(
    'formatting',
    await p.$eval(
      '.tk-docel[data-id="a"] .tk-doctext',
      (e) => e.querySelectorAll('strong,b').length + ' bold, ' + e.querySelectorAll('li').length + ' in a list',
    ),
  );
  console.log('picture', await p.$eval('.tk-docpic > svg', (e) => e.getAttribute('aria-label')));
  console.log('the pen is the only tool here', (await p.$$('#tkDock #tkDockDraw')).length);
  // a change arrives just before the press, so a redraw is already on its way: the box stays, and the change shows after
  for (const how of ['.tk-docedit', '.tk-docwords']) {
    const stays = await p.evaluate(async (sel) => {
      __store.boardels.g.label = 'Risks, by ' + sel.slice(7);
      __emit('boardels');
      document.querySelector('.tk-docel[data-id="b"] ' + sel).click();
      for (let i = 0; i < 3; i++) await new Promise((ok) => requestAnimationFrame(ok));
      return !!document.querySelector('.tk-docel[data-id="b"] .inl.rich');
    }, how);
    await p.keyboard.press('Escape');
    await p.waitForFunction((t) => document.querySelector('.tk-doc').textContent.includes(t), 'by ' + how.slice(7));
    console.log('a redraw on its way,', how.slice(7), 'pressed: the box stays', stays);
  }
  await p.hover('.tk-docel[data-id="b"]');
  await p.click('.tk-docel[data-id="b"] .tk-docedit');
  await p.waitForSelector('.tk-docel[data-id="b"] .inl.rich');
  await p.keyboard.press('ControlOrMeta+A');
  await p.keyboard.type('Second, now longer');
  await p.click('.tk-doc h1');
  await p.waitForFunction(() => /now longer/.test(__store.boardels.b.text));
  console.log('saved', await p.evaluate(() => __store.boardels.b.text));
  await p.evaluate(() => {
    __store.pages.p1.containers = ['c0', 'c1'];
    __emit('pages');
  });
  await p.waitForSelector('.tk-doc h2:text-is("Frameworks")');
  console.log('two sections', await p.$$eval('.tk-doc h2', (x) => x.map((e) => e.textContent).join(', ')));
  console.log('a table stays a table', await p.$$eval('.tk-doc table', (x) => x.length));
  /* away and back in one page load: Chrome may drop the storage of a file page that reloads at once */
  await p.click('.tk-doc a:text-is("Details"), .tk-dockids button:text-is("Details")');
  await p.waitForFunction(() => /-pp2/.test(location.hash) && !document.querySelector('.tk-doc'));
  await p.goBack();
  await p.waitForSelector('.tk-doc');
  console.log('kept for this page', await p.evaluate(() => JSON.parse(localStorage.getItem('rb.pmode')).p1));
  await ctx.close();

  // ---------- phone ----------
  ({ ctx, p } = await start({ width: 390, height: 844 }, true));
  await p.click('#tkMenuBtn');
  await p.click('#tkSheet [data-mode="document"]');
  await p.waitForSelector('.tk-doc');
  await settle(p);
  console.log('phone', await p.$eval('.tk-sub', (e) => e.textContent));
  console.log('no sideways scroll', await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  await p.click('.tk-dockids a');
  await p.waitForFunction(() => /Details/.test(document.querySelector('.tk-title b').textContent));
  console.log('a sub-page opens');
  await ctx.close();
  console.log('errors', errs.length ? errs.join(' | ') : 'none');
  await b.close();
})();
