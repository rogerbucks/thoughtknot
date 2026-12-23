// A look by Claude for the whole deck: a preview with reasons, only what fits, and one Undo.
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
  const btn = (name) => '.slides button:text-is("' + name + '")';
  const { ctx, p } = await start({ width: 1280, height: 900 }, false);
  /* each slide of the deck: its theme and its layout */
  const deck = () =>
    p.$$eval('.sld-strip .slide', (x) =>
      x
        .map((e) => (/lay-(\w+)/.exec(e.className) || [0, 'usual'])[1] + ' ' + /th-(\w+)/.exec(e.className)[1])
        .join(', '),
    );
  const stored = () => p.evaluate(() => JSON.stringify([__store.layouts || {}, __store.recipes || {}]));
  await p.evaluate(() => {
    const S = __store;
    S.boardels.v = {
      topic: 't1',
      type: 'note',
      container: 'c1',
      text: 'Straight from a vault',
      x: 700,
      y: 300,
      obsidian: { at: 1, path: 'b.md' },
    };
    S.layouts = {
      'lo-p1-slides-e': {
        topic: 't1',
        page: 'p1',
        view: 'slides',
        el: { c: 'boardels', id: 'e' },
        spots: [{ s: 'wide', on: 'el', n: 0, j: 0, x: 300, y: 300, w: 500, k: 1 }],
        by: 'you',
      },
    };
    ['boardels', 'layouts'].forEach(__emit);
    window.__answers = [
      [
        'make their slides look good',
        JSON.stringify({
          theme: 'forest',
          between: 'glide',
          why: 'Calm colours for a town plan.',
          slides: [
            { n: 1, layout: 'cover', motion: 'none', why: 'It opens the talk.' },
            { n: 2, layout: 'number', motion: 'press', why: 'One figure carries it.' },
            { n: 3, layout: 'cards', motion: 'press', why: 'Three asks.' },
            { n: 4, layout: 'map', motion: 'auto', why: 'The notes are linked.' },
            { n: 9, layout: 'cards', motion: 'none', why: 'Not there.' },
          ],
        }),
      ],
    ];
    window.__calls.length = 0;
  });
  await p.click('#tkTop #tkView');
  await p.click('#tkViews .tk-vpcard[data-mode="slides"]');
  await p.waitForSelector('.slides .big .slide');
  await settle(p);
  const was = await deck(),
    before = await stored();
  console.log('the deck', was);
  await p.click(btn('Ask Claude for a look'));
  await p.waitForSelector('.sld-try');
  await settle(p);
  console.log('Claude suggests', await deck());
  console.log('why', await read(p, '.sld-why', (e) => [...e.children].map((x) => x.textContent).join(' ')));
  const told = await p.evaluate(() => JSON.stringify(window.__calls));
  console.log(
    'told the layouts that fit',
    /number/.test(told) && /ring/.test(told),
    '| told of the vault',
    told.includes('vault'),
    '| told of the slide placed by hand',
    told.includes('Two staff and four'),
  );
  console.log('nothing saved yet', before === (await stored()));
  await p.click(btn('Discard'));
  await p.waitForFunction(() => !document.querySelector('.sld-try'));
  await settle(p);
  console.log('Discard brings the deck back', was === (await deck()));
  await p.click(btn('Ask Claude for a look'));
  await p.waitForSelector('.sld-try');
  await p.click(btn('Use this'));
  await p.waitForFunction(() => !document.querySelector('.sld-try'));
  await settle(p);
  console.log('used', await deck());
  console.log(
    'saved',
    await p.evaluate(() => {
      const L = __store.layouts,
        of = (id) =>
          [L['lo-p1-slides-' + id].lays, L['lo-p1-slides-' + id].plays].map((x) => x.map((q) => q.k).join() || 'none');
      return JSON.stringify([of('a'), of('b'), of('n1'), __store.recipes['rc-p1-slides'].settings]);
    }),
  );
  await p.click('#toast button:text-is("Undo")');
  await p.waitForFunction(() => !document.querySelector('.sld-strip .th-forest'));
  await settle(p);
  console.log('one Undo takes all of it back', was === (await deck()));
  await p.evaluate(() => {
    window.__answers = [['make their slides look good', '{"theme":"neon","slides":[{"n":2,"layout":"flip"}]}']];
  });
  await p.click(btn('Ask Claude for a look'));
  await p.waitForSelector('#toast:has-text("no usable look")');
  console.log('an answer the app does not know changes nothing', was === (await deck()));
  console.log('errors', errs);
  await ctx.close();
  await b.close();
})();
