// Canvas, flow on a link: dots that travel to its arrow, on only when the person asks.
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
  const ctx = await b.newContext({ viewport: { width: 1280, height: 800 } });
  const p = await ctx.newPage();
  p.on('pageerror', (e) => errs.push(e.message));
  p.on('console', (m) => {
    if (m.type() === 'error') errs.push(m.text());
  });
  await p.addInitScript(() => localStorage.setItem('rb.guide', '1'));
  await p.goto('file://' + OUT + '/index.html#overview');
  await loaded(p);
  await p.evaluate(() => {
    const S = __store,
      note = (text, x, y) => ({ topic: 't1', type: 'note', container: 'c0', text, x, y, w: 190, h: 60 }),
      link = (from, to, more) => ({ topic: 't1', type: 'link', container: 'c0', from, to, label: '', ...more });
    S.containers = { c0: { topic: 't1', name: 'Ideas', kind: 'board', filter: {} } };
    S.items = {
      i1: { topic: 't1', kind: 'framework', name: 'Plan', status: 'official' },
      i2: { topic: 't1', kind: 'framework', name: 'Do', status: 'official' },
    };
    S.relations = { r1: { topic: 't1', from: 'i1', to: 'i2', label: 'depends on', status: 'official', by: 'you' } };
    S.layout = {
      t1_c0_i1: { topic: 't1', item: 'i1', container: 'c0', x: 140, y: 440 },
      t1_c0_i2: { topic: 't1', item: 'i2', container: 'c0', x: 640, y: 440 },
    };
    S.boardels = {
      a: note('First', 140, 200),
      b: note('Second', 640, 240),
      d: note('Third', 640, 60),
      l1: link('a', 'b'),
      l2: link('a', 'd', { arrow: 'none' }),
    };
    S.pages = { p1: { topic: 't1', name: 'Ideas', containers: ['c0'], at: 1 } };
    ['containers', 'items', 'relations', 'layout', 'boardels', 'pages'].forEach(__emit);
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

  // which links show dots, and on how many paths
  const dots = () =>
    p.$$eval(
      '#view .bedge',
      (l) =>
        l
          .map((g) => [g.getAttribute('data-id'), g.querySelectorAll('.tkflow').length])
          .filter((x) => x[1])
          .map((x) => x.join(' x'))
          .join(', ') || 'none',
    );
  const on = async (id, n) => {
    await p.waitForFunction(
      ([i, k]) => document.querySelectorAll(`#view .bedge[data-id="${i}"] .tkflow`).length === k,
      [id, n],
    );
    await settle(p);
  };
  // Read in one step: a line held over a redraw has left the page, and its place is wrong.
  const mid = (id) =>
    p.evaluate((i) => {
      const e = document.querySelector(`#view .bedge[data-id="${i}"] .edge`),
        q = e.getPointAtLength(e.getTotalLength() * 0.3).matrixTransform(e.getScreenCTM());
      return { x: q.x, y: q.y };
    }, id);
  const pick = async (id) => {
    await p.keyboard.press('Escape');
    await settle(p);
    const q = await mid(id);
    await p.mouse.click(q.x, q.y);
    await p.waitForFunction(() => !!document.querySelector('#tkElMenu'));
    await settle(p);
  };
  const press = (name) => p.click(`#tkElMenu [aria-label="${name}"]`);
  const bar = () => p.$$eval('#tkElMenu button', (l) => l.map((e) => e.getAttribute('aria-label')).join(', '));
  // how the dots move now: the animation of the first one
  const moves = () =>
    p.$eval('#view .tkflow', (e) => {
      const a = getComputedStyle(e);
      return a.animationName + ' ' + a.animationTimingFunction;
    });

  console.log('at the start no link flows:', await dots());
  await pick('l:l1');
  console.log('its bar:', await bar());
  await press('Show flow');
  await on('l:l1', 1);
  console.log('asked for, the dots run along the line:', await dots(), '·', await moves());
  console.log(
    'saved',
    await p.evaluate(() => JSON.stringify([__store.boardels.l1.flow, __store.boardels.l1.arrow || '-'])),
  );
  console.log('the button now reads', (await bar()).split(', ')[5]);
  if (process.env.SHOT) await p.screenshot({ path: process.env.SHOT + '-flow.png' });
  await press('Arrows on both ends');
  await on('l:l1', 2);
  console.log('with two arrows the dots leave the middle for each end:', await dots());
  await press('No arrow');
  await on('l:l1', 0);
  console.log('with no arrow nothing moves, and it is not offered:', await dots(), '·', /flow/.test(await bar()));
  await press('Arrow on the right');
  await on('l:l1', 1);
  console.log('the arrow brings it back:', await dots());

  // the dots stay on the line while a box is dragged
  const box = await p.evaluate(() => {
    const r = document.querySelector('#view .drag[data-id="b"] rect').getBoundingClientRect();
    return { x: r.left + 60, y: r.top + 20 };
  });
  await p.keyboard.press('Escape');
  await p.mouse.move(box.x, box.y);
  await p.mouse.down();
  await p.mouse.move(box.x + 60, box.y + 40, { steps: 4 });
  await settle(p);
  console.log(
    'in a drag the dots follow the line',
    await p.$eval('#view .bedge[data-id="l:l1"]', (g) => {
      const f = g.querySelector('.tkflow');
      return !!f && f.getAttribute('d').includes(g.querySelector('.edge').getAttribute('d').slice(1));
    }),
  );
  await p.mouse.up();
  // the place the page holds: its own layout, or the board's place (spec/36)
  await p.waitForFunction(() => __cpl.place('b')[0] !== 640);
  // The drag's save draws the board again seconds later, which shuts an open menu: wait for that first.
  await settle(p, 4500);

  // a relation, from its menu, by the keyboard's own way in: found and asked in one step, so no redraw comes between
  await p.evaluate(() =>
    document
      .querySelector('#view .bedge[data-id="r:r1"] .edge')
      .dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 500, clientY: 400 })),
  );
  await p.getByRole('menuitem', { name: 'Show flow' }).click();
  await on('r:r1', 1);
  console.log('a relation flows and stays', await p.evaluate(() => __store.relations.r1.status), '·', await dots());
  await p.keyboard.press('Control+z');
  await on('r:r1', 0);
  console.log('one Undo takes it back:', await dots());

  // the arrow of a relation, from its bar, is a step as well
  await pick('r:r1');
  await press('No arrow');
  await p.waitForFunction(() => __store.relations.r1.arrow === 'none');
  await settle(p);
  const said = () => p.evaluate(() => [__store.relations.r1.arrow || '-', __store.relations.r1.status].join(', '));
  const turned = await said();
  await p.keyboard.press('Control+z');
  await p.waitForFunction(() => !__store.relations.r1.arrow);
  await settle(p);
  console.log('its arrow, and Undo:', turned, '·', await said());

  // several picked: the links between them, but none without an arrow
  await p.keyboard.press('Control+a');
  await p.click('#tkMany [data-tool="more"]');
  await p.getByRole('button', { name: 'Show flow' }).click();
  await on('r:r1', 1);
  console.log('for several picked:', await dots(), '·', await p.$eval('#toast', (e) => e.textContent));

  // less motion: the dots are there and stand still
  await p.emulateMedia({ reducedMotion: 'reduce' });
  console.log('with less motion the dots stay, still:', await dots(), '·', await moves());
  await p.emulateMedia({ reducedMotion: 'no-preference' });

  // many at once move in steps
  await p.evaluate(() => {
    for (let i = 0; i < 151; i++)
      __store.boardels['m' + i] = {
        topic: 't1',
        type: 'link',
        container: 'c0',
        from: 'a',
        to: 'b',
        label: '',
        flow: true,
      };
    __emit('boardels');
  });
  await on('l:m150', 1);
  console.log('more than 150 at once:', await moves());

  const why = (f) =>
    p.evaluate(
      ([w, o]) =>
        __flow[w]('boardels', 'l1', o).then(
          () => 'saved',
          (e) => e.message,
        ),
      f,
    );
  console.log('the AI cannot change it:', await why(['ai', { flow: false }]));
  console.log('only on or off:', await why(['set', { flow: 'fast' }]));
  console.log(
    'a line of several curves is cut in the middle too',
    await p.evaluate(() =>
      __flow
        .paths('M0 0 C10 0 20 0 30 0 C40 0 50 0 60 0', { from: true, to: true })
        .map((d) => [d.split(' ')[0], d.split(' ').slice(-2).join(' ')].join(' to '))
        .join(' and '),
    ),
  );
  console.log('errors', errs.length ? errs : 'none');
  await b.close();
})();
