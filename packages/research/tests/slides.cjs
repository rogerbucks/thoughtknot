// Slides: a page cut into slides that fit the screen, and the cuts a person moves.
const { chromium, out: OUT, loaded, settle, read } = require('./pw.cjs');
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
      if (!localStorage.getItem('rb.user')) localStorage.setItem('rb.user', JSON.stringify({}));
    });
    await p.goto('file://' + OUT + '/index.html#overview');
    if (touch) await p.waitForFunction(() => /^#overview-t/.test(location.hash) && !!document.querySelector('#tkTop'));
    else await loaded(p);
    await p.evaluate(() => {
      const S = __store,
        note = (text, x, y) => ({ topic: 't1', type: 'note', container: 'c0', text, x, y });
      const long = (n) =>
        Array.from({ length: n }, (_, i) => 'Sentence ' + (i + 1) + ' says one plain thing.').join(' ');
      S.containers = {
        c0: { topic: 't1', name: 'Review canvas', kind: 'board', filter: {} },
        c1: { topic: 't1', name: 'Scores', kind: 'table', filter: { kind: 'control' } },
      };
      S.boardels = {
        a: note('Three contracts end next year, so one decision covers all of them.', 40, 80),
        m: {
          topic: 't1',
          type: 'image',
          container: 'c0',
          name: 'A sea view',
          alt: 'The sea',
          nw: 40,
          nh: 20,
          x: 640,
          y: 80,
          w: 240,
          svg: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 40 20"><rect width="40" height="20" fill="#8fb3ea"/><rect y="12" width="40" height="8" fill="teal"/></svg>',
        },
        b: note('## What we need\n\n- Data stays in the country\n- A yearly audit\n- One bill for all teams', 40, 300),
        c: note('Local support desk', 340, 240),
        d: note('Exit terms agreed', 340, 420),
        g: { topic: 't1', type: 'group', container: 'c0', label: 'Nice to have', members: ['c', 'd'] },
        e: note(long(70), 40, 620),
        h: { topic: 't1', type: 'group', container: 'c0', label: 'Background', members: ['e'] },
      };
      S.layout = {};
      S.placements = {};
      ['a', 'm', 'b', 'c', 'd', 'e'].forEach(
        (id, i) =>
          (S.placements['pl-p1-' + id] = { topic: 't1', page: 'p1', el: { c: 'boardels', id }, section: '', at: i }),
      );
      for (let i = 1; i <= 24; i++)
        S.items['k' + i] = { topic: 't1', kind: 'control', name: 'Score ' + i, status: 'not checked' };
      __emit('items');
      S.pages = {
        p1: { topic: 't1', name: 'Provider review', containers: ['c0', 'c1'], at: 1 },
        p2: { topic: 't1', name: 'Next steps', parent: 'p1', containers: [], at: 2 },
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
  /* every slide: its title and what is on it */
  const deck = (p) =>
    p.$$eval('.sld-thumb', (x) =>
      x
        .map((t) => {
          const ids = [...new Set([...t.querySelectorAll('.sld-el,tr[data-id]')].map((e) => e.dataset.id))];
          return (
            t.querySelector('button').getAttribute('aria-label').replace('Slide ', '') +
            ' [' +
            (ids.length > 5 ? ids[0] + ' to ' + ids[ids.length - 1] : ids.join(' ')) +
            ']'
          );
        })
        .join('\n  '),
    );
  const changed = async (p, act) => {
    const was = await deck(p);
    await act();
    await p.waitForFunction(
      (w) =>
        [...document.querySelectorAll('.sld-thumb')]
          .map((t) => {
            const ids = [...new Set([...t.querySelectorAll('.sld-el,tr[data-id]')].map((e) => e.dataset.id))];
            return (
              t.querySelector('button').getAttribute('aria-label').replace('Slide ', '') +
              ' [' +
              (ids.length > 5 ? ids[0] + ' to ' + ids[ids.length - 1] : ids.join(' ')) +
              ']'
            );
          })
          .join('\n  ') !== w,
      was,
    );
    await settle(p);
    return deck(p);
  };
  const big = '.big .slide[tabindex]';
  const act = (p, name) => () => p.click('.slides button:text-is("' + name + '")');

  // ---------- computer ----------
  let { ctx, p } = await start({ width: 1280, height: 800 }, false);
  await p.click('#tkTop [data-mode="slides"]');
  await p.waitForSelector(big);
  await settle(p);
  console.log('cut to fit\n  ' + (await deck(p)));
  /* nothing is below the edge of any slide, and no sentence is lost or shown twice */
  console.log(
    'every slide fits',
    await p.$$eval('.sld-thumb .sld-body', (x) => x.every((b) => b.scrollHeight <= b.clientHeight + 1)),
  );
  console.log(
    'no sentence lost',
    await p.$$eval('.sld-thumb [data-id="e"]', (x) => {
      const n = x
        .map((e) => e.textContent)
        .join(' ')
        .match(/Sentence \d+/g);
      return n.length === 70 && n.every((t, i) => t === 'Sentence ' + (i + 1));
    }),
  );
  console.log(
    'each table slide has its header',
    await p.$$eval('.sld-thumb table', (x) => x.length > 1 && x.every((t) => t.querySelectorAll('thead').length === 1)),
  );
  console.log('picture beside the words', await p.$$eval(big + ' .two', (x) => x.length));
  await p.click(big + ' [data-id="b"]');
  await p.waitForSelector('.sld-acts button:text-is("Start a slide here")');
  console.log('my own cut\n  ' + (await changed(p, act(p, 'Start a slide here'))));
  console.log(
    'stored for this view only',
    await p.evaluate(() => {
      const r = __store.layouts['lo-p1-slides-b'];
      return r.view + ' ' + r.cut + ' ' + r.el.id;
    }),
  );
  const undo = () => p.click('#toast button:text-is("Undo")');
  console.log('undone', (await changed(p, undo)).split('\n').length);
  await p.click(big + ' [data-id="a"]');
  await p.waitForSelector('.sld-acts button:text-is("Leave off the slides")');
  console.log('left off', (await changed(p, act(p, 'Leave off the slides'))).split('\n')[0]);
  await p.click('.sld-off summary');
  await changed(p, act(p, 'Put back'));
  console.log('put back', (await deck(p)).split('\n')[0], '|', await p.$$eval('.sld-off', (x) => x.length));
  await p.click('.slides button:text-is("Rename slide")');
  await p.fill('#dlg input', 'One decision covers three contracts');
  console.log('renamed', (await changed(p, () => p.click('#dlg .btn.primary'))).split('\n')[0]);
  await p.focus(big);
  await p.keyboard.press('ArrowRight');
  await p.waitForFunction(() => /^2 of/.test(document.querySelector('.big .slide').getAttribute('aria-label')));
  console.log('the arrow keys move', await p.getAttribute(big, 'aria-label'));
  await p.click('.slides button:text-is("Present")');
  await p.waitForSelector('.slides.show');
  await settle(p);
  console.log(
    'full screen covers the app',
    await read(p, '.slides.show', (e) => e.getBoundingClientRect().width === innerWidth),
  );
  await p.keyboard.press('Escape');
  await p.waitForSelector('.slides:not(.show)');
  console.log(
    'phone shape',
    (await changed(p, act(p, 'Phone'))).split('\n').length,
    await p.evaluate(() => __store.recipes['rc-p1-slides'] && __store.recipes['rc-p1-slides'].settings.screen),
  );
  // ---------- PowerPoint, and Claude's suggestion ----------
  await changed(p, act(p, 'Wide'));
  const ppt = await p.evaluate(async () => {
    const r = await __office.file({ kind: 'page', id: 'p1' }, 'pptx'),
      u = new Uint8Array(r.bytes),
      dv = new DataView(u.buffer),
      out = {};
    /* the file is stored without compression, so each part is read straight from the zip */
    for (let i = 0; dv.getUint32(i, true) === 0x04034b50;) {
      const size = dv.getUint32(i + 18, true),
        n = dv.getUint16(i + 26, true),
        name = new TextDecoder().decode(u.slice(i + 30, i + 30 + n)),
        at = i + 30 + n + dv.getUint16(i + 28, true);
      if (/slides\/slide\d+\.xml$/.test(name)) out[name] = new TextDecoder().decode(u.slice(at, at + size));
      i = at + size;
    }
    return Object.values(out).map((x) => [...x.matchAll(/<a:t>([^<]*)/g)].map((m) => m[1]));
  });
  console.log('PowerPoint has a title slide, then the same slides', ppt.length - 1);
  console.log('  ' + ppt.map((x) => x[0]).join('\n  '));
  console.log('  slide 2:', ppt[1].slice(1).join(' / '));
  await p.evaluate(() => {
    window.__answers = [
      [
        'turn a page of notes into slides',
        JSON.stringify({
          slides: [
            { first: 'a', title: 'One decision, three contracts' },
            { first: 'b', title: 'Four needs decide it' },
            { first: 'made-up', title: 'Nothing' },
          ],
          leaveOff: ['e'],
        }),
      ],
    ];
  });
  const before = await p.evaluate(() => JSON.stringify(__store.layouts));
  console.log('Claude suggests\n  ' + (await changed(p, act(p, 'Suggest with Claude'))));
  console.log('the note', await p.textContent('.sld-try span'));
  console.log('nothing saved yet', before === (await p.evaluate(() => JSON.stringify(__store.layouts))));
  await changed(p, act(p, 'Discard'));
  await changed(p, act(p, 'Suggest with Claude'));
  await p.click('.slides button:text-is("Use this")');
  await p.waitForFunction(() => !document.querySelector('.sld-try'));
  console.log(
    'used',
    await p.evaluate(() =>
      ['a', 'b', 'e'].map((id) => {
        const l = __store.layouts['lo-p1-slides-' + id];
        return [id, l.cut, l.title, l.off, l.by].join(' ');
      }),
    ),
  );
  console.log('the words stay', await p.evaluate(() => __store.boardels.a.text));
  await undo();
  await p.waitForFunction(() => !(__store.layouts['lo-p1-slides-e'] || {}).off);
  console.log('undone', await p.evaluate(() => __store.layouts['lo-p1-slides-a'].title));
  await ctx.close();

  // ---------- phone ----------
  ({ ctx, p } = await start({ width: 390, height: 844 }, true));
  await p.click('#tkMenuBtn');
  await p.click('#tkSheet [data-mode="slides"]');
  await p.waitForSelector(big);
  await settle(p);
  console.log('a phone gets phone slides', await p.$$eval('.big .sld-phone', (x) => x.length));
  await p.tap(big + ' [data-id="a"]');
  await p.waitForSelector('.sld-acts button:text-is("Edit")');
  console.log(
    'big enough',
    await p.$$eval('.slides .btn', (x) => x.every((e) => e.offsetHeight >= 44)),
    'no sideways scroll',
    await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
  );
  await ctx.close();
  console.log('errors', errs.length ? errs.join(' | ') : 'none');
  await b.close();
})();
