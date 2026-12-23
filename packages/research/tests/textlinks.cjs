// Links typed as text: lines become notes, links and checklists as one change, from Tools, the menus and paste.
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
  const start = async (viewport, touch, topic) => {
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
    await p.evaluate((f) => {
      const S = __store,
        note = (text, x, y) => ({ topic: 't1', type: 'note', container: 'c0', text, x, y });
      Object.assign(S.topics.t1, f);
      S.containers = { c0: { topic: 't1', name: 'Ideas', kind: 'board', filter: {} } };
      S.boardels = { a: note('Tea', 40, 80), b: note('Rain causes floods', 40, 240) };
      S.layout = {};
      S.pages = { p1: { topic: 't1', name: 'Ideas', containers: ['c0'], at: 1 } };
      ['topics', 'containers', 'boardels', 'layout', 'pages'].forEach(__emit);
    }, topic || {});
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
  // the canvas in words: links as "from label to", the steps of each checklist, and how many notes there are
  const state = (p) =>
    p.evaluate(() => {
      const E = Object.entries(__store.boardels),
        I = __store.items || {},
        P = Object.values(__store.placements || {}),
        name = (id) => (__store.boardels[id] ? __store.boardels[id].text : (I[id] || {}).name).split('\n')[0],
        inside = (id) =>
          E.filter(([k, e]) => e.parent === id || P.some((l) => l.in === id && l.el.id === k))
            .sort((x, y) => x[1].createdAt - y[1].createdAt)
            .map(([, e]) => (e.done ? '[x] ' : '[ ] ') + e.text);
      return [
        E.filter(([, e]) => e.type === 'link')
          .map(([, e]) => `${name(e.from)} ${e.arrow} ${e.label || '-'} ${name(e.to)}`)
          .sort()
          .join('; '),
        E.filter(([, e]) => e.checklist)
          .map(([k, e]) => `${e.text} (${inside(k).join(', ')})`)
          .join('; '),
        E.filter(([, e]) => e.type === 'note').length + ' notes',
      ].join(' | ');
    });
  const toast = (p) => p.$eval('#toast', (e) => e.textContent);
  const undo = async (p, n) => {
    await p.click('#toast button');
    await p.waitForFunction((k) => Object.values(__store.boardels).filter((e) => e.type === 'note').length === k, n);
    await settle(p);
  };
  const open = async (p) => {
    await p.click('#tkDockTools');
    await p.click('#tkStrip [aria-label="Type links"]');
    await p.waitForSelector('#lxText');
  };
  const add = async (p) => {
    await p.keyboard.press('Control+Enter');
    await p.waitForFunction(() => !document.querySelector('#dlg').open);
    await settle(p);
  };

  // ---------- computer ----------
  let { ctx, p } = await start({ width: 1280, height: 800 }, false);
  await open(p);
  console.log('nothing typed, nothing to add', await p.$eval('#lxAdd', (e) => e.disabled));
  await p.fill(
    '#lxText',
    'Alice prefers tea\nTea -> Coffee : replaces\nAlice <-> Bob\nBob: works on\n- Plan\n- Budget\nA thought, on its own\nShopping:\n- [ ] Milk\n- [x] Eggs',
  );
  await settle(p);
  console.log('preview:', await p.$eval('.lx-said', (e) => e.textContent));
  for (const t of await p.$$eval('.lx-rows li', (l) => l.map((e) => e.textContent))) console.log('  ' + t);
  console.log('nothing is saved yet', await state(p));
  if (process.env.SHOT) await p.screenshot({ path: process.env.SHOT + '-box.png' });
  await add(p);
  console.log('added:', await state(p));
  console.log('said:', await toast(p));
  const over = await p.evaluate(() => {
    const r = [...document.querySelectorAll('#view svg.board .drag')].map((g) =>
      g.querySelector('rect').getBoundingClientRect(),
    );
    const cross = (x, y) =>
      x.left < y.right - 1 && y.left < x.right - 1 && x.top < y.bottom - 1 && y.top < x.bottom - 1;
    const v = document.querySelector('#view svg.board').parentElement.getBoundingClientRect();
    return [
      r.filter((x, i) => r.some((y, j) => j > i && cross(x, y))).length,
      r.filter((x) => x.right > v.right || x.bottom > v.bottom || x.left < v.left || x.top < v.top).length,
    ].join(', ');
  });
  console.log('notes on top of each other, notes out of view:', over);
  if (process.env.SHOT) await p.screenshot({ path: process.env.SHOT + '-canvas.png' });
  await undo(p, 2);
  console.log('one Undo:', await state(p));

  // the same lines twice add nothing the second time
  await open(p);
  await p.fill('#lxText', 'Tea -> Coffee');
  await add(p);
  await p.keyboard.press('Escape');
  await open(p);
  await p.fill('#lxText', 'tea -> coffee');
  await settle(p);
  console.log('again:', await p.$eval('.lx-said', (e) => e.textContent), await p.$eval('#lxAdd', (e) => e.disabled));

  // closing keeps the words, and an example is ready to type over
  await p.fill('#lxText', 'Half a tho');
  await p.keyboard.press('Escape');
  await p.waitForFunction(() => !document.querySelector('#dlg').open);
  await open(p);
  console.log('closed and opened again:', await p.$eval('#lxText', (e) => e.value));
  await p.click('.lx-way');
  console.log(
    'an example is picked:',
    await p.$eval('#lxText', (e) => e.value.slice(e.selectionStart, e.selectionEnd)),
  );

  // a kind the workspace has makes an item that is never official
  await p.fill('#lxText', 'Style guide is a document');
  await add(p);
  await p.waitForFunction(() => Object.values(__store.items).some((i) => i.name === 'Style guide'));
  console.log(
    'a kind:',
    await p.evaluate(() => {
      const i = Object.values(__store.items).find((x) => x.name === 'Style guide');
      return [i.kind, i.status].join(', ');
    }),
  );

  // a save that fails keeps the words in the window
  await open(p);
  await p.fill('#lxText', 'Do not -> lose me');
  await p.evaluate(() => (window.__failWrites = ['data/users/u1/rb/boardels/']));
  await p.keyboard.press('Control+Enter');
  await p.waitForFunction(() => !!document.querySelector('#dlg .ferr').textContent);
  console.log('a failed save keeps the words:', await p.$eval('#lxText', (e) => e.value));
  await p.evaluate(() => (window.__failWrites = []));
  await p.fill('#lxText', '');
  await p.keyboard.press('Escape');
  await settle(p);

  // paste
  const paste = async (text) => {
    await p.evaluate((t) => {
      const d = new DataTransfer();
      d.setData('text/plain', t);
      document.body.dispatchEvent(new ClipboardEvent('paste', { clipboardData: d, bubbles: true, cancelable: true }));
    }, text);
  };
  await paste('Sun --> Heat\n- [ ] Check the sun');
  await p.waitForFunction(() => Object.values(__store.boardels).some((e) => e.text === 'Check the sun'));
  await settle(p);
  console.log('pasted arrows:', await toast(p));
  await paste('Alice prefers tea\nBob uses maps');
  await p.waitForFunction(() => Object.values(__store.boardels).some((e) => e.text === 'Bob uses maps'));
  await settle(p);
  console.log('pasted sentences stay notes:', await toast(p));
  await ctx.close();

  // ---------- a note that says it already, and the canvas menu ----------
  ({ ctx, p } = await start({ width: 1280, height: 800 }, false));
  const on = (id) =>
    p.$eval(`#view .drag[data-id="${id}"] rect`, (g) => {
      const r = g.getBoundingClientRect();
      return { x: r.left + 40, y: r.top + 12 };
    });
  const more = async (id) => {
    const q = await on(id);
    await p.mouse.click(q.x, q.y);
    await p.waitForSelector('#tkElMenu');
    await p.click('#tkElMenu [aria-label="More actions"]');
    await settle(p);
    return (await p.$('#tkStrip [aria-label="Make its notes and links"]')) !== null;
  };
  console.log('offered on a note with a link in it', await more('b'));
  await p.click('#tkStrip [aria-label="Make its notes and links"]');
  await p.waitForFunction(() => Object.values(__store.boardels).some((e) => e.text === 'floods'));
  await settle(p);
  console.log('from a note:', await state(p));
  await undo(p, 2);
  await p.keyboard.press('Escape');
  await p.keyboard.press('Escape');
  console.log('not offered on a plain note', !(await more('a')));
  await ctx.close();

  // ---------- a workspace where notes hold notes ----------
  ({ ctx, p } = await start({ width: 1280, height: 800 }, false, { ctnLinks: true }));
  await open(p);
  await p.fill('#lxText', 'Tea\n- [ ] Boil water');
  await settle(p);
  await p.fill('#lxText', 'Tea:\n- [ ] Boil water\n- [ ] Pour');
  await add(p);
  console.log('a note there already becomes the checklist:', await state(p));
  console.log(
    'its steps are held by links',
    await p.evaluate(() => Object.values(__store.placements || {}).filter((l) => l.in === 'a').length),
  );
  await undo(p, 2);
  console.log('one Undo:', await state(p));
  await ctx.close();

  // ---------- phone ----------
  ({ ctx, p } = await start({ width: 390, height: 844 }, true));
  await p.tap('#tkToolsBtn');
  await p.tap('#tkStrip [aria-label="Type links"]');
  await p.waitForSelector('#lxText');
  await p.fill('#lxText', 'Sun -> Moon : follows');
  await settle(p);
  console.log(
    'phone: nothing is wider than the screen',
    await p.$eval('#dlg', (e) => e.scrollWidth <= e.clientWidth + 1),
  );
  if (process.env.SHOT) await p.screenshot({ path: process.env.SHOT + '-phone.png' });
  await p.tap('#lxAdd');
  await p.waitForFunction(() => !document.querySelector('#dlg').open);
  await settle(p);
  console.log('phone:', await state(p));
  await ctx.close();
  console.log('errors', errs.length ? errs.join(' | ') : 'none');
  await b.close();
})();
