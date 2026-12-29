// Canvas, Undo and Redo: many steps back and again, and never over what someone else changed since.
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
    await p.addInitScript(() => localStorage.setItem('rb.guide', '1'));
    await p.goto('file://' + OUT + '/index.html#overview');
    if (touch) await p.waitForFunction(() => /^#overview-t/.test(location.hash) && !!document.querySelector('#tkTop'));
    else await loaded(p);
    await p.evaluate(() => {
      const S = __store,
        note = (text, x, y) => ({ topic: 't1', type: 'note', container: 'c0', text, x, y });
      S.containers = { c0: { topic: 't1', name: 'Ideas', kind: 'board', filter: {} } };
      S.boardels = {
        a: note('First', 40, 80),
        b: note('Second', 40, 240),
        c: note('Third', 340, 240),
        d: note('Alone', 340, 420),
        l1: { topic: 't1', type: 'link', container: 'c0', from: 'a', to: 'b', label: 'because' },
        l2: { topic: 't1', type: 'link', container: 'c0', from: 'b', to: 'c', label: '' },
      };
      S.layout = { t1_c0_i1: { topic: 't1', item: 'i1', container: 'c0', x: 640, y: 80 } };
      S.pages = { p1: { topic: 't1', name: 'Ideas', containers: ['c0'], at: 1 } };
      ['containers', 'boardels', 'layout', 'pages'].forEach(__emit);
    });
    await p.waitForFunction(
      () => {
        if (document.querySelector('#view svg.board .drag[data-id="d"]')) return true;
        location.hash = '#pages-tt1-pp1';
        return false;
      },
      null,
      { polling: 500 },
    );
    await settle(p);
    return { ctx, p };
  };
  // the place the page holds: its own layout, or the board's place (spec/36)
  const xy = (p, k) => p.evaluate((i) => __cpl.place(i).join(), k);
  const drawn = (p, k) =>
    p.$eval(`#view .drag[data-id="${k}"]`, (g) =>
      /translate\(([-\d.]+) ([-\d.]+)\)/.exec(g.getAttribute('transform')).slice(1).map(Number).join(),
    );
  const at = (p, k) =>
    p.$eval(`#view .drag[data-id="${k}"] rect`, (g) => {
      const r = g.getBoundingClientRect();
      return { x: r.left + 50, y: r.top + 12 };
    });
  const drag = async (p, k, dx, dy) => {
    const q = await at(p, k);
    await p.keyboard.down('ControlOrMeta');
    await p.mouse.move(q.x, q.y);
    await p.mouse.down();
    await p.mouse.move(q.x + dx, q.y + dy, { steps: 4 });
    await p.mouse.up();
    await p.keyboard.up('ControlOrMeta');
  };
  const till = (p, k, want) =>
    p.waitForFunction(([i, w]) => __cpl.place(i).join() === w, [k, want]).then(() => settle(p));
  const said = (p, text) =>
    p.waitForFunction((t) => document.querySelector('#toast').textContent.includes(t), text).then(() => settle(p));
  const all = (p) => p.evaluate(() => Object.values(__store.boardels).filter((e) => e.type === 'note').length);
  const buttons = (p) =>
    p.evaluate(() => ['tkUndo', 'tkRedo'].map((i) => document.getElementById(i).getAttribute('aria-disabled')).join());

  // ---------- computer ----------
  let { ctx, p } = await start({ width: 1280, height: 800 }, false);
  console.log('nothing to undo yet', await buttons(p));
  await drag(p, 'a', 40, 20);
  await till(p, 'a', '80,100');
  await drag(p, 'd', 60, 0);
  await till(p, 'd', '400,420');
  await drag(p, 'a', 0, 30);
  await till(p, 'a', '80,130');
  console.log('three moves', await xy(p, 'a'), await xy(p, 'd'), await buttons(p));
  await p.keyboard.press('ControlOrMeta+z');
  await p.keyboard.press('ControlOrMeta+z');
  await p.keyboard.press('ControlOrMeta+z');
  await till(p, 'a', '40,80');
  await said(p, 'undone');
  console.log('three quick undos', await drawn(p, 'a'), await drawn(p, 'd'), await buttons(p));
  await p.keyboard.press('ControlOrMeta+Shift+z');
  await p.keyboard.press('Control+y');
  await till(p, 'd', '400,420');
  await said(p, 'done again');
  console.log('two redos', await drawn(p, 'a'), await drawn(p, 'd'), await buttons(p));
  await p.click('#tkUndo');
  await till(p, 'd', '340,420');
  await said(p, 'undone');
  console.log('the button undoes too', await drawn(p, 'd'));

  // a new change ends what could be done again
  await drag(p, 'c', 20, 20);
  await till(p, 'c', '360,260');
  console.log('a new change clears Redo', await buttons(p));

  // ---------- delete and add ----------
  let q = await at(p, 'b');
  await p.mouse.click(q.x, q.y);
  await p.keyboard.press('Delete');
  await p.waitForFunction(() => __store.boardels.b.container === 'main');
  await settle(p);
  const links = () => p.$$eval('#view svg.board .bedge[data-id^="l:"]', (x) => x.length);
  console.log('taken off with its links', await all(p), await links());
  await p.keyboard.press('ControlOrMeta+z');
  await p.waitForFunction(() => __store.boardels.b.container !== 'main');
  await said(p, 'undone');
  console.log('undo brings it back with them', await all(p), await links());
  await p.keyboard.press('ControlOrMeta+Shift+z');
  await p.waitForFunction(() => __store.boardels.b.container === 'main');
  await said(p, 'done again');
  console.log('redo takes it off again', await all(p), await links());
  await p.click('#tkUndo');
  await p.waitForFunction(() => __store.boardels.b.container !== 'main');
  await said(p, 'undone');

  // the message's own Undo is a step back as well
  await p.keyboard.press('ControlOrMeta+a');
  await p.waitForSelector('#tkMany');
  await p.keyboard.press('ArrowRight');
  await till(p, 'b', '48,240');
  await p.waitForSelector('#toast button');
  await p.click('#toast button');
  await till(p, 'b', '40,240');
  await said(p, 'Undone');
  console.log("a message's Undo can be redone", await buttons(p));
  await p.keyboard.press('ControlOrMeta+Shift+z');
  await till(p, 'b', '48,240');
  await said(p, 'done again');
  await p.keyboard.press('ControlOrMeta+z');
  await till(p, 'b', '40,240');
  await said(p, 'undone');

  // ---------- someone else changed it since ----------
  await p.keyboard.press('Escape');
  await settle(p);
  await drag(p, 'a', 30, 0);
  await till(p, 'a', '110,100');
  await p.evaluate(() => {
    // someone else moves it on the same page: the page's layout changes
    const L = (__store.layouts || {})['lo-p1-canvas-a'],
      r = L || __store.boardels.a;
    Object.assign(r, { x: 500, rev: (r.rev || 0) + 1 });
    __emit(L ? 'layouts' : 'boardels');
  });
  await p.waitForFunction(() =>
    /translate\(500 /.test(document.querySelector('#view .drag[data-id="a"]').getAttribute('transform')),
  );
  await p.keyboard.press('Escape');
  await p.keyboard.press('ControlOrMeta+z');
  await said(p, 'changed since');
  console.log('a change by someone else is never undone', await xy(p, 'a'));
  await drag(p, 'c', 10, 0);
  await till(p, 'c', '370,260');
  await p.evaluate(() => {
    Object.assign(__store.boardels.c, { text: 'New words', rev: (__store.boardels.c.rev || 0) + 1 });
    __emit('boardels');
  });
  await p.waitForFunction(() => document.querySelector('#view .drag[data-id="c"]').textContent.includes('New words'));
  await p.keyboard.press('ControlOrMeta+z');
  await till(p, 'c', '360,260');
  console.log('their change to something else stays', await p.evaluate(() => __store.boardels.c.text));
  await ctx.close();

  // ---------- phone ----------
  ({ ctx, p } = await start({ width: 390, height: 844 }, true));
  await p.tap('#tkToolsBtn');
  await p.tap('#tkStrip [aria-label="Note"]');
  await p.keyboard.type('Typed');
  await p.click('#dlg .dhead button:has-text("Close")');
  await p.waitForFunction(() => Object.values(__store.boardels).some((e) => e.text === 'Typed'));
  await settle(p);
  await p.click('#tkToolsBtn');
  await p.click('#tkStrip [aria-label="Undo"]');
  await p.waitForFunction(() => !Object.values(__store.boardels).some((e) => e.text === 'Typed'));
  await said(p, 'undone');
  await p.click('#tkStrip [aria-label="Redo"]');
  await p.waitForFunction(() => Object.values(__store.boardels).some((e) => e.text === 'Typed'));
  await said(p, 'done again');
  console.log('phone: Undo and Redo are in Tools', await all(p));
  // what the person added holds someone else's work by now: Undo must not delete that with it
  await p.evaluate(() => {
    const e = Object.values(__store.boardels).find((x) => x.text === 'Typed');
    Object.assign(e, { note: 'Checked by Sam', rev: (e.rev || 0) + 1 });
    __emit('boardels');
  });
  await settle(p);
  await p.click('#tkStrip [aria-label="Undo"]');
  await said(p, 'changed since');
  console.log('an added note with their work in it stays', await all(p));
  await ctx.close();
  console.log('errors', errs.length ? errs.join(' | ') : 'none');
  await b.close();
})();
