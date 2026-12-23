// One reading order: moves in Document by button and by drag, and what follows them.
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
      if (!localStorage.getItem('rb.user')) localStorage.setItem('rb.user', JSON.stringify({}));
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
        d: note('Also in it', 340, 420),
        e: note('Costs', 640, 620),
        h: { topic: 't1', type: 'group', container: 'c0', label: 'Money', members: ['e'] },
        g: { topic: 't1', type: 'group', container: 'c0', label: 'Risks', members: ['c', 'd'] },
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
  const order = (p) =>
    p.$$eval('.tk-doc h2,.tk-doc h3,.tk-docel', (x) =>
      x
        .map((e) => (/^H/.test(e.tagName) ? '[' + e.textContent + ']' : e.textContent.split(/[\n,(]/)[0].slice(0, 9)))
        .join(' '),
    );
  const ats = (p) =>
    p.evaluate(() =>
      Object.values(__store.placements)
        .sort((a, b) => a.at - b.at)
        .map((x) => x.el.id + '=' + +x.at.toFixed(2))
        .join(' '),
    );
  const undo = async (p) => {
    const was = await order(p);
    await p.click('#toast button:text-is("Undo")');
    await p.waitForFunction(
      (w) =>
        [...document.querySelectorAll('.tk-doc h2,.tk-doc h3,.tk-docel')]
          .map((e) => (/^H/.test(e.tagName) ? '[' + e.textContent + ']' : e.textContent.split(/[\n,(]/)[0].slice(0, 9)))
          .join(' ') !== w,
      was,
    );
    return order(p);
  };
  const move = async (p, name, word) => {
    const was = await order(p);
    await p.focus('.tk-doc [aria-label="Move ' + name + ' ' + word + '"]');
    await p.keyboard.press('Enter');
    await p.waitForFunction(
      (w) =>
        [...document.querySelectorAll('.tk-doc h2,.tk-doc h3,.tk-docel')]
          .map((e) => (/^H/.test(e.tagName) ? '[' + e.textContent + ']' : e.textContent.split(/[\n,(]/)[0].slice(0, 9)))
          .join(' ') !== w,
      was,
    );
    await settle(p);
    return order(p);
  };

  // ---------- computer ----------
  let { ctx, p } = await start({ width: 1280, height: 800 }, false);
  await p.click('#tkTop [data-mode="document"]');
  await p.waitForSelector('.tk-doc');
  console.log('at first', await order(p));
  console.log('one press down', await move(p, 'Second', 'down'));
  console.log('one record written', await ats(p));
  console.log('the button keeps the focus', await p.evaluate(() => document.activeElement.getAttribute('aria-label')));
  console.log('undone', await undo(p), '|', await ats(p));
  console.log('the first cannot go up', await p.isDisabled('.tk-doc [aria-label="Move Second up"]'));
  console.log('past the end, into the group', await move(p, 'NIST CSF', 'down'));
  console.log('the group holds it', await p.evaluate(() => __store.boardels.g.members.join(',')));
  console.log(
    'and out again',
    await move(p, 'NIST CSF', 'up'),
    await p.evaluate(() => __store.boardels.g.members.join(',')),
  );
  console.log('a group moves whole', await move(p, 'the group', 'down'));
  console.log(
    'the canvas keeps its places',
    await p.evaluate(() => JSON.stringify([__store.boardels.c.x, __store.boardels.c.y])),
  );
  // a drag by the grip, above the first paragraph
  await p.hover('.tk-docel[data-id="m"]');
  const g = await p.locator('.tk-docel[data-id="m"] .tk-docgrip').boundingBox(),
    top = await p.locator('.tk-docel').first().boundingBox();
  await p.mouse.move(g.x + 8, g.y + 8);
  await p.mouse.down();
  await p.mouse.move(g.x, g.y - 30, { steps: 3 });
  await p.mouse.move(g.x, top.y + 3, { steps: 3 });
  console.log('a line shows where', await p.$$eval('.tk-docline', (x) => x.length));
  await p.mouse.up();
  await p.waitForFunction(() => document.querySelector('.tk-docel').dataset.id === 'm');
  console.log('dragged first', await order(p));
  await p.click('.tk-docorder');
  await p.waitForFunction(() => !document.querySelector('.tk-docorder'));
  console.log('the canvas order', await order(p), '|', await ats(p));
  console.log('undone', await undo(p));
  await p.evaluate(() => {
    __store.pages.p1.containers = ['c0', 'c1'];
    __emit('pages');
  });
  await p.waitForSelector('.tk-doc h2:text-is("Frameworks")');
  await move(p, 'the section Frameworks', 'up');
  console.log('sections', await p.evaluate(() => __store.pages.p1.containers.join(',')));
  // ---------- typing where the words are ----------
  const el = '.tk-docel[data-id="a"]';
  const words = () => p.$eval(el + ' .tk-docwords', (e) => e.textContent);
  const first = await words();
  await p.hover(el);
  await p.click(el + ' .tk-docedit');
  await p.keyboard.press('Escape');
  await p.waitForSelector(el + ' .tk-docwords');
  console.log(
    'Escape puts the box away, nothing saved',
    (await words()) === first,
    await p.evaluate(() => document.activeElement.getAttribute('aria-label')),
  );
  /* the grip and Edit are in the margin, left of the words; the rest is on the right */
  await p.hover(el);
  console.log(
    'left margin',
    await p.$eval(el, (e) => {
      const x = (s) => e.querySelector(s).getBoundingClientRect(),
        t = x('.tk-doctext'),
        shown = getComputedStyle(e.querySelector('.tk-docleft')).opacity === '1';
      return [
        shown,
        x('.tk-docgrip').right <= t.left,
        x('.tk-docedit').right <= t.left,
        x('.tk-docacts').left >= t.right,
      ];
    }),
  );
  /* one click types, with the caret where it fell: here after the last letter */
  const spot = (sel, end) =>
    p.$eval(
      sel,
      (e, last) => {
        const r = document.createRange();
        r.selectNodeContents(e);
        const b = r.getBoundingClientRect();
        return [last ? b.right - 1 : b.left + 1, b.top + b.height / 2];
      },
      end,
    );
  await p.mouse.click(...(await spot(el + ' .tk-docwords li:last-child', true)));
  await p.waitForSelector(el + ' .inl.rich');
  await p.keyboard.type(', said better and ');
  await p.keyboard.press('Control+b');
  await p.keyboard.type('more');
  await p.keyboard.press('Control+Enter');
  await p.waitForFunction(() => /better/.test(__store.boardels.a.text));
  await settle(p);
  console.log('typed in place', JSON.stringify(await p.evaluate(() => __store.boardels.a.text)), await words());
  console.log(
    'bold shows as bold',
    await p.$eval(el + ' .tk-docwords b,' + el + ' .tk-docwords strong', (e) => e.textContent),
  );
  await p.click('#toast button');
  await p.waitForFunction(
    (t) => document.querySelector('.tk-docel[data-id="a"] .tk-docwords').textContent === t,
    first,
  );
  console.log('Undo brings back the words', true);

  await settle(p);
  await p.mouse.click(...(await spot(el + ' .tk-docwords li:first-child', false)));
  await p.waitForSelector(el + ' .inl.rich');
  await p.keyboard.type('Number ');
  await p.keyboard.press('Escape');
  await p.waitForFunction(() => /Number/.test(__store.boardels.a.text));
  console.log(
    'the caret goes where the click was',
    await p.evaluate(() => /- Number one/.test(__store.boardels.a.text)),
  );
  await settle(p);
  /* selecting words, to copy them, does not open them */
  const a0 = await spot(el + ' .tk-docwords li:last-child', false),
    a1 = await spot(el + ' .tk-docwords li:last-child', true);
  await p.mouse.move(...a0);
  await p.mouse.down();
  await p.mouse.move(...a1, { steps: 4 });
  await p.mouse.up();
  console.log(
    'selected words stay to copy',
    await p.evaluate(() => String(getSelection()).length > 1 && !document.querySelector('.tk-doc .inl.rich')),
  );

  await p.click('#tkTop [data-mode="outline"]');
  await p.waitForSelector('.pagetree');
  console.log(
    'Outline follows',
    await p.$$eval('.pagetree li', (x) => x.map((e) => e.firstChild.textContent.slice(0, 16)).join(' | ')),
  );
  await ctx.close();

  // ---------- phone ----------
  ({ ctx, p } = await start({ width: 390, height: 844 }, true));
  await p.click('#tkMenuBtn');
  await p.click('#tkSheet [data-mode="document"]');
  await p.waitForSelector('.tk-doc');
  await settle(p);
  const acts = '.tk-docel[data-id="a"] .tk-docacts';
  console.log('phone: buttons wait for a tap', !(await p.isVisible(acts)));
  await p.tap('.tk-docel[data-id="a"] .tk-docwords');
  console.log('a tap types', await p.isVisible('.tk-docel[data-id="a"] .inl.rich'));
  await p.waitForSelector(acts, { state: 'visible' });
  console.log(
    'big enough',
    await p.$$eval(acts + ' button,.tk-docel[data-id="a"] .tk-docleft button', (x) =>
      x.every((e) => e.offsetWidth >= 44 && e.offsetHeight >= 44),
    ),
  );
  await p.tap(acts + ' [aria-label="Move First up"]');
  await p.waitForFunction(() => document.querySelector('.tk-docel').dataset.id === 'a');
  console.log('moved', await order(p));
  console.log('no sideways scroll', await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  await ctx.close();
  console.log('errors', errs.length ? errs.join(' | ') : 'none');
  await b.close();
})();
