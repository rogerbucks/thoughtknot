// One note on several pages: the same note, with its own place on each canvas.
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
        note = (container, text, x, y) => ({ topic: 't1', type: 'note', container, text, x, y });
      S.containers = {
        c0: { topic: 't1', name: 'Ideas canvas', kind: 'board', filter: {} },
        c1: { topic: 't1', name: 'Details canvas', kind: 'board', filter: {} },
      };
      S.boardels = { a: note('c0', 'A **bold** idea\nwith more', 40, 80), b: note('c1', 'Shared note', 300, 200) };
      S.items.i2 = { topic: 't1', kind: 'framework', ref: 'F2', name: 'ISO 27001', status: 'official' };
      for (let i = 3; i < 13; i++)
        S.items['i' + i] = { topic: 't1', kind: 'term', ref: 'T' + i, name: 'Term ' + i, status: 'not checked' };
      S.layout = { t1_c0_i1: { topic: 't1', item: 'i1', container: 'c0', x: 340, y: 80 } };
      S.placements = {};
      S.pages = {
        p1: { topic: 't1', name: 'Ideas', containers: ['c0'], at: 1 },
        p2: { topic: 't1', name: 'Details', containers: ['c1'], at: 2 },
      };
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
  const state = (p) =>
    p.evaluate(() => {
      const S = __store,
        n = S.boardels.b,
        lay = Object.keys(S.layout)
          .filter((k) => S.layout[k].item === 'b')
          .map((k) => S.layout[k].container + ' ' + S.layout[k].x + ',' + S.layout[k].y),
        pl = Object.values(S.placements)
          .filter((x) => x.el.id === 'b')
          .map((x) => x.page + ':' + x.el.c)
          .sort();
      return (
        (n ? 'home ' + n.container + ' ' + n.x + ',' + n.y + ' "' + n.text + '"' : 'gone') +
        ' | also ' +
        (lay.join(' ') || 'nowhere') +
        ' | placed ' +
        (pl.join(' ') || 'nowhere')
      );
    });
  const box = (p, id) =>
    p
      .locator('#view .drag[data-id="' + id + '"] rect')
      .first()
      .boundingBox();
  const menu = async (p, act) => {
    const r = await box(p, 'b');
    await p.mouse.click(r.x + 30, r.y + 10);
    await p.waitForSelector('#tkElMenu');
    if (!act) return;
    if (await p.$('#tkElMenu [aria-label="' + act + '"]')) await p.click('#tkElMenu [aria-label="' + act + '"]');
    else {
      await p.click('#tkElMenu [aria-label="More actions"]');
      await p.click('#tkStrip [aria-label="' + act + '"]');
    }
    await settle(p);
  };
  const page = async (p, id) => {
    await p.click('#tkSide [data-k="p:' + id + '"]');
    await p.waitForFunction((x) => location.hash.indexOf('-p' + x) > 0, id);
    await settle(p);
  };
  const undo = async (p) => {
    await p.click('#toast button');
    await settle(p);
  };

  const { ctx, p } = await start({ width: 1280, height: 800 }, false);
  await p.keyboard.press('b');
  await settle(p);
  await p.click('#tkSide [aria-label="Add Shared note to this canvas"]');
  await p.waitForSelector('#view .drag[data-id="b"]');
  await settle(p);
  const added = await p.evaluate(() => __store.layout.t1_c0_b);
  console.log('added to a second page', !!added, 'home stays', await p.evaluate(() => __store.boardels.b.container));
  console.log('says', await p.$eval('#toast span', (e) => e.textContent));
  console.log('placements', await p.evaluate(() => Object.keys(__store.placements).sort().join(', ')));
  await undo(p);
  console.log('undone:', await state(p));
  await p.click('#tkSide [aria-label="Add Shared note to this canvas"]');
  await p.waitForSelector('#view .drag[data-id="b"]');
  await settle(p);

  // ---------- its own place, the same words ----------
  const r = await box(p, 'b');
  await p.keyboard.down('Alt');
  await p.keyboard.up('Alt');
  await p.mouse.move(r.x + 40, r.y + 10);
  await p.mouse.down();
  await p.mouse.move(r.x + 90, r.y + 60, { steps: 5 });
  await p.mouse.up();
  // the place on this page is the page's own layout (spec/36)
  await p.waitForFunction((a) => __cpl.place('b').join() !== a.x + ',' + a.y, added);
  await settle(p);
  console.log('a drag moves it here only', await p.evaluate(() => __store.boardels.b.x + ',' + __store.boardels.b.y));
  await p.click('#tkTop [data-mode="document"]');
  await p.waitForSelector('.tk-doc');
  console.log('Document shows it', await p.$$eval('.tk-docel', (x) => x.map((e) => e.dataset.id).join(', ')));
  await p.hover('.tk-docel[data-id="b"]');
  await p.click('.tk-docel[data-id="b"] .tk-docedit');
  await p.waitForSelector('.tk-docel[data-id="b"] .inl.rich');
  await p.keyboard.press('ControlOrMeta+A');
  await p.keyboard.type('Shared and edited');
  await p.click('.tk-doc h1');
  await p.waitForFunction(() => __store.boardels.b.text === 'Shared and edited');
  await p.click('#tkTop [data-mode="whiteboard"]');
  await page(p, 'p2');
  console.log(
    'its home shows the new words',
    await p.$eval('#view .drag[data-id="b"]', (e) => /Shared and edited/.test(e.textContent)),
  );
  console.log('the panel says', await p.$eval('#tkSide [data-el="b"] .tk-brsub', (e) => e.textContent));

  // ---------- taking it off one page ----------
  await menu(p, 'Remove from this page');
  await p.waitForFunction(() => __store.boardels.b.container === 'c0');
  console.log(
    'off its home, the other page keeps it:',
    /^home c0/.test(await state(p)),
    'places',
    await p.evaluate(() => Object.keys(__store.layout).join(', ')),
  );
  console.log('placements', await p.evaluate(() => Object.keys(__store.placements).sort().join(', ')));
  await undo(p);
  await p.waitForFunction(() => __store.boardels.b.container === 'c1');
  console.log('undone', await p.evaluate(() => Object.keys(__store.layout).sort().join(', ')));

  // ---------- deleting ----------
  await page(p, 'p1');
  const at = await box(p, 'b');
  await p.mouse.click(at.x + 30, at.y + 10);
  await settle(p);
  await p.keyboard.press('Delete');
  await p.waitForFunction(() => !__store.layout.t1_c0_b);
  console.log('Delete takes it off this page only:', await p.evaluate(() => __store.boardels.b.container));
  await undo(p);
  await p.waitForSelector('#view .drag[data-id="b"]');
  await p.click('#tkSide [data-el="b"] [aria-label^="More for"]');
  await p.waitForSelector('#tkBrMenu:popover-open');
  console.log('the row menu', await p.$eval('#tkBrMenu', (e) => e.innerText.trim().replace(/\s*\n\s*/g, ' | ')));
  await p.click('#tkBrMenu .tk-danger');
  await p.waitForFunction(() => !__store.boardels.b);
  await settle(p);
  console.log('deleted:', await state(p));
  await undo(p);
  await p.waitForFunction(() => !!__store.boardels.b && !!__store.layout.t1_c0_b);
  console.log('undone', await p.evaluate(() => Object.keys(__store.placements).sort().join(', ')));

  // ---------- the rest of the app knows ----------
  const paths = (ops) => ops.map((o) => (o.del ? 'del ' + o.del : 'set ' + (o.upd || o.set)).replace(/ .*\/rb\//, ' '));
  console.log(
    'orphans',
    await p.evaluate(
      () =>
        __many
          .orphans()
          .broken.map((x) => x.label)
          .join(', ') || 'none',
    ),
  );
  console.log(
    'a shared page takes the note along',
    await p.evaluate(() =>
      __many
        .share('p1')
        .map((x) => x.c + '/' + x.o.id)
        .filter((x) => /b$/.test(x))
        .sort()
        .join(', '),
    ),
  );
  const split = (id) =>
    p.evaluate((x) => {
      const s = __many.split(x),
        f = (l) =>
          l
            .map((m) => m.k + ' ' + m.o.id)
            .filter((m) => /b$/.test(m))
            .join(', ') || 'nothing';
      return 'moves ' + f(s.moves) + ', drops ' + f(s.drop);
    }, id);
  console.log('splitting off the other page', await split('p1'));
  console.log('splitting off its home page', await split('p2'));
  console.log('deleting its home canvas', paths(await p.evaluate(() => __many.drop('c1'))).join(', '));
  await ctx.close();
  await b.close();
  console.log('errors', errs.length ? errs.join(' / ') : 'none');
})();
