// Layouts and themes of slides: only layouts that fit are offered, each is one change with Undo, and nothing is lost.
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
        note = (text, x, y, container = 'c0') => ({ topic: 't1', type: 'note', container, text, x, y }),
        link = (from, to, label) => ({ topic: 't1', type: 'link', container: 'c3', from, to, label }),
        board = (name) => ({ topic: 't1', name, kind: 'board', filter: {} });
      S.containers = {
        c0: board('Open on Sundays'),
        c1: board('What we heard'),
        c2: board('What we ask for'),
        c3: board('How it fits'),
      };
      S.boardels = {
        a: note('A six-month trial, starting in March', 40, 80),
        m: {
          topic: 't1',
          type: 'image',
          container: 'c0',
          name: 'A library',
          alt: 'A library',
          nw: 40,
          nh: 24,
          x: 640,
          y: 80,
          w: 240,
          svg: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 40 24"><rect width="40" height="24" fill="#8fb3ea"/><rect y="16" width="40" height="8" fill="teal"/><circle cx="32" cy="5" r="3" fill="gold"/></svg>',
        },
        b: note('412 people came on our one test Sunday', 40, 80, 'c1'),
        c: note('Parents want somewhere to go at the weekend', 40, 300, 'c1'),
        d: note('Shift workers cannot come on weekdays', 340, 300, 'c1'),
        e: note(
          '- Open 10 to 4, from March to August\n- Two staff and four volunteers\n- Look at the numbers in July',
          40,
          80,
          'c2',
        ),
        n1: note('Sunday opening', 40, 80, 'c3'),
        n2: note('More families visit', 400, 80, 'c3'),
        n3: note('Children read more', 760, 80, 'c3'),
        n4: note('Two more staff', 40, 360, 'c3'),
        n5: note('Volunteer hosts', 400, 360, 'c3'),
        l1: link('n1', 'n2', 'leads to'),
        l2: link('n2', 'n3', 'leads to'),
        l3: link('n1', 'n4', 'needs'),
        l4: link('n5', 'n4', 'eases'),
      };
      S.layout = {};
      S.placements = {};
      S.recipes = {};
      ['a', 'm', 'b', 'c', 'd', 'e', 'n1', 'n2', 'n3', 'n4', 'n5'].forEach(
        (id, i) =>
          (S.placements['pl-p1-' + id] = { topic: 't1', page: 'p1', el: { c: 'boardels', id }, section: '', at: i }),
      );
      S.pages = { p1: { topic: 't1', name: 'Library', containers: ['c0', 'c1', 'c2', 'c3'], at: 1 } };
      ['containers', 'boardels', 'layout', 'placements', 'pages', 'recipes'].forEach(__emit);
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
  const big = '.slides .big .slide',
    btn = (name) => '.slides button:text-is("' + name + '")',
    names = (p) => p.$$eval('.sld-tray .sld-open', (x) => x.map((e) => e.textContent));
  const words = (p) =>
    p.$$eval('.sld-thumb:not(.sld-tray *)', (x) => x.map((t) => t.querySelector('button').getAttribute('aria-label')));
  const text = (p) =>
    read(p, big, (e) =>
      [...e.querySelectorAll('h3,.sld-body')]
        .map((x) => x.textContent)
        .join('')
        .replace(/\s+/g, ''),
    );
  const go = async (p, n) => {
    await p.click('.sld-strip .sld-thumb:nth-child(' + n + ') .sld-open');
    await p.waitForSelector('.sld-strip .sld-thumb.on:nth-child(' + n + ')');
    await settle(p);
  };
  const pick = async (p, name) => {
    await p.click('.sld-tray .sld-open:text-is("' + name + '")');
    await p.waitForSelector('.sld-tray .sld-open[aria-pressed="true"]:text-is("' + name + '")');
    await settle(p);
  };
  const undo = (p) => p.click('#toast button:text-is("Undo")');
  /* everything lies inside the slide, nothing is cut off, and no two things lie on each other */
  const tidy = (p) =>
    read(p, big, (e) => {
      const f = e.getBoundingClientRect(),
        body = e.querySelector('.sld-body'),
        r = [...e.querySelectorAll(':scope>h3,.sld-text>*,.sld-cell')]
          .filter((x) => !x.querySelector('.sld-cell'))
          .map((x) => x.getBoundingClientRect()),
        inside = r.every(
          (q) => q.left >= f.left && q.top >= f.top && q.right <= f.right + 1 && q.bottom <= f.bottom + 1,
        ),
        apart = r.every((q, i) =>
          r.every(
            (w, j) =>
              j <= i ||
              q.right <= w.left + 1 ||
              w.right <= q.left + 1 ||
              q.bottom <= w.top + 1 ||
              w.bottom <= q.top + 1,
          ),
        );
      return inside && apart && body.scrollHeight <= body.clientHeight + 1 && body.scrollWidth <= body.clientWidth + 1;
    });

  // ---------- computer ----------
  let { ctx, p } = await start({ width: 1280, height: 900 }, false);
  await p.click('#tkTop #tkView');
  await p.click('#tkViews .tk-vpcard[data-mode="slides"]');
  await p.waitForSelector(big);
  await settle(p);
  const cuts = JSON.stringify(await words(p)),
    page = await p.evaluate(() => JSON.stringify([__store.boardels, __store.placements]));
  await p.click(btn('Layout'));
  await p.waitForSelector('.sld-tray');
  for (let n = 1; n <= 4; n++) {
    await go(p, n);
    const all = await names(p),
      was = await text(p),
      bad = [];
    console.log('slide ' + n + ' offers', all.join(', '));
    for (const name of all.slice(1).concat('Usual')) {
      await pick(p, name);
      if (!(await tidy(p))) bad.push(name + ' is not tidy');
      if (was !== (await text(p))) bad.push(name + ' changed the words');
    }
    console.log('each is tidy and keeps every word', bad.length ? bad : true);
  }
  console.log(
    'the cuts stayed',
    cuts === JSON.stringify(await words(p)),
    '| the page did not change',
    page === (await p.evaluate(() => JSON.stringify([__store.boardels, __store.placements]))),
  );

  // ---------- a map follows the canvas and its links ----------
  await pick(p, 'Map');
  const map = () =>
    read(p, big, (e) => {
      const at = (id) => e.querySelector('.sld-cell[data-id="' + id + '"]').getBoundingClientRect();
      return [
        at('n1').right < at('n2').left && at('n2').right < at('n3').left && at('n1').bottom < at('n4').top,
        [...e.querySelectorAll('.sld-links text')].map((t) => t.textContent).join(', '),
      ];
    });
  console.log('a map lies as the canvas does', ...(await map()));

  // ---------- placed by hand, then another layout ----------
  await go(p, 2);
  await pick(p, 'Cards');
  await p.click(big + ' .sld-cell[data-id="c"]');
  await p.click(btn('Place'));
  await p.click('.sld-spots button[aria-label="Move to the bottom right"]');
  await p.waitForFunction(() => ((__store.layouts['lo-p1-slides-c'] || {}).spots || []).length === 1);
  await settle(p);
  console.log('a card can be placed', await p.$$eval(big + ' .sld-free.sld-cell', (x) => x.length));
  await pick(p, 'Steps down');
  console.log('a new layout takes it back', await p.$$eval(big + ' .sld-free', (x) => x.length));
  await undo(p);
  await p.waitForSelector(big + '.lay-cards .sld-free.sld-cell');
  console.log('one Undo brings back both', true);

  // ---------- a layout that no longer fits ----------
  await p.evaluate(() => {
    __store.boardels.d.text = Array.from({ length: 60 }, (_, i) => 'Point ' + i + ' is plain.').join(' ');
    __emit('boardels');
  });
  await p.waitForSelector('.sld-tray>p');
  console.log('when it no longer fits', await read(p, '.sld-tray>p', (e) => e.textContent));
  await p.evaluate(() => {
    __store.boardels.d.text = 'Shift workers cannot come on weekdays';
    __emit('boardels');
  });
  await p.waitForSelector(big + '.lay-cards');
  console.log('it comes back when it fits again', true);

  // ---------- themes ----------
  await p.click(btn('Theme'));
  await p.waitForSelector('.sld-tray .sld-open:text-is("Night")');
  const themes = await names(p),
    plain = [];
  for (const t of themes) {
    await pick(p, t);
    const low = await read(p, big, (e) => {
      const c = document.createElement('canvas').getContext('2d', { willReadFrequently: true }),
        lum = (v) => {
          c.fillStyle = v;
          c.fillRect(0, 0, 1, 1);
          const [r, g, b] = [...c.getImageData(0, 0, 1, 1).data]
            .slice(0, 3)
            .map((x) => ((x /= 255) <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4));
          return 0.2126 * r + 0.7152 * g + 0.0722 * b;
        },
        ratio = (a, b) => (Math.max(lum(a), lum(b)) + 0.05) / (Math.min(lum(a), lum(b)) + 0.05),
        v = (n) => getComputedStyle(e).getPropertyValue(n).trim(),
        soft = getComputedStyle(e.querySelector('.sld-trail')).color;
      return Math.min(
        ratio(v('--si'), v('--sb')),
        ratio(v('--si'), v('--sc')),
        ratio(v('--sa'), v('--sb')),
        ratio(v('--sa'), v('--sc')),
        ratio(soft, v('--sb')),
      );
    });
    if (low < 4.5) plain.push(t + ' ' + low.toFixed(2));
  }
  console.log('themes', themes.join(', '), '| every colour of letters is clear enough', plain.length ? plain : true);
  await pick(p, 'Night');
  console.log(
    'a theme is for the whole deck',
    await p.$$eval('.sld-strip .slide', (x) => x.every((e) => e.classList.contains('th-night'))),
    await p.evaluate(() => __store.recipes['rc-p1-slides'].settings.theme),
  );
  await undo(p);
  await p.waitForSelector(big + ':not(.th-night)');
  console.log('Undo takes the theme back', await read(p, big, (e) => /th-\w+/.exec(e.className)[0]));
  const refused = await p.evaluate(() =>
    __gw.gw
      .put('layouts', 'lo-p1-slides-x', {
        topic: 't1',
        page: 'p1',
        view: 'slides',
        el: { c: 'boardels', id: 'x' },
        lays: [{ s: 'wide', n: 0, k: 'constructor' }],
      })
      .then(
        () => 'saved',
        (e) => e.message,
      ),
  );
  console.log('an unknown layout is refused:', refused);
  await ctx.close();

  // ---------- phone ----------
  ({ ctx, p } = await start({ width: 390, height: 844 }, true));
  await p.click('#tkMenuBtn');
  await p.click('#tkSheet button:text-is("All views")');
  await p.click('#tkViews .tk-vpcard[data-mode="slides"]');
  await p.waitForSelector(big);
  await settle(p);
  await go(p, 2);
  await p.click(btn('Layout'));
  await p.waitForSelector('.sld-tray');
  const small = await names(p),
    untidy = [];
  for (const name of small.slice(1)) {
    await pick(p, name);
    if (!(await tidy(p))) untidy.push(name);
  }
  console.log('phone offers', small.join(', '), '| tidy', untidy.length ? untidy : true);
  console.log(
    'a phone keeps its own',
    await p.evaluate(() => __store.layouts['lo-p1-slides-b'].lays.map((q) => q.s + ' ' + q.k).join()),
    '| no sideways scroll',
    await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
  );
  console.log('errors', errs);
  await b.close();
})();
