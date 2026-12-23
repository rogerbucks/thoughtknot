// Motion on slides: things come in one by one, on a press or by themselves, and one slide turns into the next.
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
  const start = async (viewport, touch, calm) => {
    const ctx = await b.newContext({
      viewport,
      hasTouch: touch,
      isMobile: touch,
      reducedMotion: calm ? 'reduce' : 'no-preference',
    });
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
    show = '.slides.show .big .slide',
    btn = (name) => '.slides button:text-is("' + name + '")',
    motion = (name) => '.sld-motion button:text-is("' + name + '")',
    on = async (p, name) => {
      await p.click(motion(name));
      await p.waitForSelector('.sld-motion button[aria-pressed="true"]:text-is("' + name + '")');
      await settle(p);
    },
    go = async (p, n) => {
      await p.click('.sld-strip .sld-thumb:nth-child(' + n + ') .sld-open');
      await p.waitForSelector('.sld-strip .sld-thumb.on:nth-child(' + n + ')');
      await settle(p);
    },
    /* the words a person sees while presenting, in the order of the slide */
    seen = (p) =>
      read(p, show, (e) =>
        [...e.querySelectorAll('.sld-text p,.sld-text li,.sld-links text')]
          .filter((x) => getComputedStyle(x).visibility === 'visible' && !(x.nodeName === 'P' && x.querySelector('p')))
          .map((x) => x.textContent.trim().split(' ')[0])
          .join(' '),
      ),
    label = (p) => read(p, show, (e) => e.getAttribute('aria-label')),
    numbers = (p) => p.$$eval(big + ' .sld-badge', (x) => x.map((e) => e.textContent).join(' ')),
    undo = (p) => p.click('#toast button:text-is("Undo")');
  const open = async (p) => {
    await p.click('#tkTop #tkView');
    await p.click('#tkViews .tk-vpcard[data-mode="slides"]');
    await p.waitForSelector(big);
    await settle(p);
  };

  // ---------- setting it up ----------
  let { ctx, p } = await start({ width: 1280, height: 900 }, false);
  await open(p);
  await p.click(btn('Motion'));
  await p.waitForSelector('.sld-motion');
  await go(p, 3);
  await on(p, 'One by one, on a press');
  await p.waitForSelector(big + ' .sld-badge');
  console.log('each point has a number', await numbers(p));
  await p.click(big + ' li:has-text("Two staff")');
  await p.waitForSelector(btn('One part'));
  await settle(p);
  await p.click(big + ' li:has-text("Two staff")');
  await p.waitForSelector(big + ' .sld-part.on');
  await on(p, 'With the one before');
  await p.waitForFunction((s) => document.querySelectorAll(s).length === 3, big + ' .sld-badge');
  console.log('one part comes with the one before', await numbers(p));
  await on(p, 'Wipe');
  await p.click(motion('Earlier'));
  await p.waitForSelector(motion('Earlier') + ':disabled');
  await p.waitForSelector(big + ' .sld-badge');
  console.log(
    'it can come earlier',
    await numbers(p),
    '|',
    await p.evaluate(() => __store.layouts['lo-p1-slides-e'].moves.map((q) => [q.fx, q.st, q.i, q.o].join(' ')).join()),
  );
  await undo(p);
  await p.waitForSelector(motion('Earlier') + ':not(:disabled)');
  console.log('Undo puts its turn back', true);
  await p.evaluate(() => {
    __store.boardels.e.text += '\n- Ask again in August';
    __emit('boardels');
  });
  await p.waitForFunction((s) => document.querySelectorAll(s).length === 4, big + ' .sld-badge');
  console.log('a new point comes in too', await numbers(p));

  // ---------- presenting ----------
  await p.click(btn('Present'));
  await p.waitForSelector(show);
  const steps = [await seen(p)];
  for (let i = 0; i < 3; i++) {
    await p.keyboard.press('ArrowRight');
    steps.push(await seen(p));
  }
  console.log('each press brings in the next', JSON.stringify(steps));
  console.log('it is read out', await read(p, '.slides.show>.sr-only', (e) => e.textContent));
  await p.keyboard.press('ArrowLeft');
  console.log('back takes the last one out', await seen(p));
  await p.evaluate(() => __emit('boardels'));
  await settle(p);
  console.log('a redraw keeps the step', await seen(p));
  await p.keyboard.press('ArrowRight');
  await p.keyboard.press('ArrowRight');
  console.log('then the next slide', await label(p));
  await p.keyboard.press('ArrowLeft');
  console.log('and back, with all of it there', await label(p), '|', await seen(p));
  await p.keyboard.press('Escape');
  await p.waitForSelector('.slides:not(.show)');

  // ---------- links draw once both ends are there ----------
  await go(p, 4);
  await p.click(btn('Layout'));
  await p.click('.sld-tray .sld-open:text-is("Map")');
  await p.waitForSelector(big + '.lay-map');
  await p.click(btn('Motion'));
  await on(p, 'One by one, on a press');
  await p.click(btn('Present'));
  await p.waitForSelector(show + ' .sld-links>g', { state: 'attached' });
  const map = [await seen(p)];
  for (let i = 0; i < 5; i++) {
    await p.keyboard.press(' ');
    map.push(await seen(p));
  }
  console.log('a link shows once both its ends do', JSON.stringify(map));
  await p.keyboard.press('Escape');
  await p.waitForSelector('.slides:not(.show)');

  // ---------- by itself ----------
  await on(p, 'One by one, by itself');
  await p.click(btn('Present'));
  await p.waitForSelector(show + ' .sld-links>g', { state: 'attached' });
  await p.waitForFunction((s) => !document.querySelector(s), show + ' .sld-wait');
  console.log('by itself, no press', await seen(p));
  await p.keyboard.press('Escape');
  await p.waitForSelector('.slides:not(.show)');

  // ---------- glide ----------
  await p.evaluate(() => {
    const S = __store;
    S.pages.p2 = { topic: 't1', name: 'Next page', parent: 'p1', containers: ['c3'], at: 2 };
    __emit('pages');
  });
  await settle(p);
  await on(p, 'Glide');
  /* the sub-page shows the same canvas as slide 4 */
  await p.evaluate(() => {
    window.__names = [];
    const was = document.startViewTransition.bind(document);
    document.startViewTransition = (fn) =>
      was(() => {
        fn();
        __names.push(
          [...document.querySelectorAll('.slides.show [style*="view-transition-name"]')].map((e) =>
            e.textContent.trim().slice(0, 12),
          ),
        );
      });
  });
  await go(p, 4);
  await p.click(btn('Present'));
  await p.waitForSelector(show);
  await p.waitForFunction((s) => !document.querySelector(s), show + ' .sld-wait');
  await p.keyboard.press('ArrowRight');
  await p.waitForFunction(() => __names.length === 1);
  console.log('next slide', await label(p), '| glides', JSON.stringify(await p.evaluate(() => __names)));
  await p.waitForFunction(() => !document.getAnimations().length);
  await p.keyboard.press('Escape');
  await p.waitForSelector('.slides:not(.show)');
  await go(p, 1);
  await on(p, 'None');

  // ---------- run by itself, and pause ----------
  await p.click(btn('Present'));
  await p.waitForSelector(show);
  await p.click(btn('Run by itself'));
  await p.waitForFunction((s) => document.querySelector(s).getAttribute('aria-label').startsWith('2 '), show);
  await p.click(btn('Pause'));
  console.log(
    'it runs by itself, and Pause stops it',
    await label(p),
    await read(p, '.sld-auto', (e) => e.textContent),
  );
  await p.keyboard.press('Escape');
  await p.waitForSelector('.slides:not(.show)');
  const refused = await p.evaluate(() =>
    __gw.gw
      .put('layouts', 'lo-p1-slides-x', {
        topic: 't1',
        page: 'p1',
        view: 'slides',
        el: { c: 'boardels', id: 'x' },
        moves: [{ s: 'wide', on: 'el', n: 0, j: 0, fx: 'spin', st: 'press' }],
      })
      .then(
        () => 'saved',
        (e) => e.message,
      ),
  );
  console.log('an unknown motion is refused:', refused);
  await ctx.close();

  // ---------- less motion, on a phone ----------
  ({ ctx, p } = await start({ width: 390, height: 844 }, true, true));
  await p.click('#tkMenuBtn');
  await p.click('#tkSheet button:text-is("All views")');
  await p.click('#tkViews .tk-vpcard[data-mode="slides"]');
  await p.waitForSelector(big);
  await settle(p);
  await go(p, 3);
  await p.click(btn('Motion'));
  await p.waitForSelector('.sld-motion');
  await on(p, 'One by one, on a press');
  await on(p, 'Fade');
  await p.click(btn('Present'));
  await p.waitForSelector(show);
  await p.tap(show);
  console.log(
    'with less motion it is simply there',
    await seen(p),
    '| moving',
    await p.evaluate(() => document.getAnimations().filter((a) => a.playState === 'running').length),
    '| no sideways scroll',
    await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
  );
  console.log('errors', errs);
  await b.close();
})();
