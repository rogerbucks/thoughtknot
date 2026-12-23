// Open as page shows the same note, larger, with its words, drawing and picture where they are. It is not split up.
const { chromium, out: OUT, loaded, settle } = require('./pw.cjs');
const { pageOut } = require('./fixtures/ink-lib.cjs');
(async () => {
  pageOut();
  const b = await chromium.launch({ executablePath: process.env.CHROME || undefined }),
    errs = [];
  for (const touch of [false, true]) {
    const name = touch ? 'phone:' : 'computer:',
      viewport = touch ? { width: 390, height: 844 } : { width: 1280, height: 800 },
      ctx = await b.newContext({ viewport, hasTouch: touch, isMobile: touch }),
      p = await ctx.newPage();
    p.setDefaultTimeout(12000);
    p.on('pageerror', (e) => errs.push(e.message));
    p.on('console', (m) => m.type() === 'error' && errs.push(m.text()));
    await p.addInitScript(() => localStorage.setItem('rb.guide', '1'));
    await p.goto('file://' + OUT + '/index.html#overview');
    if (touch) await p.waitForFunction(() => /^#overview-t/.test(location.hash) && !!document.querySelector('#tkTop'));
    else await loaded(p);
    await p.evaluate(() => {
      const S = __store,
        base = { topic: 't1', container: 'c0', by: 'you' },
        svg =
          '<svg xmlns="http://www.w3.org/2000/svg" width="80" height="40" viewBox="0 0 80 40"><rect width="80" height="40" fill="#80B080"/></svg>',
        line = { i: 's1', c: '#1C1C1E', w: 20, p: [50, 50, 950, 50] };
      S.containers = { c0: { topic: 't1', name: 'Ideas', kind: 'board', filter: {} } };
      S.boardels = {
        a: {
          ...base,
          type: 'note',
          text: 'Tea shop plan\n\nOpen near the station',
          x: 40,
          y: 60,
          w: 170,
          body: [
            {
              id: 'b1',
              t: 'sketch',
              h: 0.1,
              on: { x: 90, y: 88, w: 60, q: 'station', n: 0, dx: -2, dy: 14 },
              s: [line],
            },
            { id: 'b2', t: 'image', name: 'Hill', svg, nw: 80, nh: 40, on: { x: 10, y: 8, w: 80, b: 1 } },
          ],
        },
        d: {
          ...base,
          type: 'note',
          text: '',
          x: 40,
          y: 320,
          body: [{ id: 'b3', t: 'sketch', h: 1, on: { x: 0, y: 0, w: 60 }, s: [line] }],
        },
        hl: { ...base, type: 'ink', pts: [44, 66, 120, 66], col: '#1C1C1E', w: 3 },
      };
      S.layout = {};
      S.items = {};
      S.pages = { p1: { topic: 't1', name: 'Ideas', containers: ['c0'], at: 1, createdAt: 1 } };
      ['containers', 'boardels', 'layout', 'items', 'pages'].forEach(__emit);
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
    const press = async (sel, at) => {
        await p.click(sel, at);
        await settle(p);
      },
      select = (id) =>
        press('#view .drag[data-id="' + id + '"] rect', {
          position: id === 'a' ? { x: 140, y: 22 } : { x: 30, y: 45 },
        }),
      onPage = (n) =>
        p.waitForFunction((n) => (document.querySelector('#tkTop b') || {}).textContent === n, n).then(() => settle(p)),
      /* what a note's box holds, and how large its words are on the screen */
      face = (id) =>
        p.evaluate((id) => {
          const g = document.querySelector('#view .drag[data-id="' + id + '"]'),
            t = [...g.querySelectorAll(':scope>text')].pop();
          return {
            ink: g.querySelectorAll('path.ink').length,
            pics: g.querySelectorAll('.imgpic').length,
            wide: t ? t.getBoundingClientRect().width : 0,
          };
        }, id),
      kept = () =>
        p.evaluate(
          () =>
            Object.values(__store.boardels).filter((e) => e.by !== 'claude').length +
            ' things, ' +
            Object.keys(__store.pages).length +
            ' pages',
        );
    const small = await face('a');
    await select('a');
    await press('#tkElMenu [aria-label="Open as page"]');
    await onPage('Tea shop plan');
    await p.waitForFunction(() => document.querySelector('#view svg.board').getScreenCTM().a > 1.05);
    await settle(p);
    if (process.env.SHOT) await p.screenshot({ path: process.env.SHOT + (touch ? 'p' : 'c') + '.png' });
    const big = await face('a');
    console.log(name, 'the same note:', big.ink, 'strokes,', big.pics, 'picture,', await kept());
    console.log(
      name,
      'larger:',
      big.wide > small.wide * 1.2,
      '| all of it in sight:',
      await p.evaluate(() => {
        const r = document.querySelector('#view .drag[data-id="a"]>rect').getBoundingClientRect();
        return r.x >= 0 && r.right <= innerWidth && r.y >= 0 && r.bottom <= innerHeight;
      }),
    );
    console.log(name, 'loose ink on it went in:', await p.evaluate(() => !__store.boardels.hl));
    await select('a');
    console.log(
      name,
      'no way into itself:',
      await p.locator('#tkElMenu [aria-label="Open page"], #view .tk-ntsign').count(),
    );
    await press('#tkUp');
    await onPage('Ideas');
    const back = await face('a');
    console.log(
      name,
      'back, as large as before:',
      Math.abs(back.wide - small.wide) < 1,
      '| its sign:',
      await p.textContent('.drag[data-id="a"] .tk-ntsign text'),
    );
    if (!touch) {
      /* Document shows it once, on the page it is on and on its own page */
      const doc = async (pid) => {
        await p.evaluate((id) => {
          __ol.setMode(id, 'document');
          location.hash = '#pages-tt1-p' + id;
        }, pid);
        await p.waitForSelector('#view .tk-docel[data-id="a"]');
        await settle(p);
        const n = await p.evaluate(() => {
          const el = document.querySelector('#view .tk-docel[data-id="a"]');
          return [
            el.textContent.split('station').length - 1,
            el.querySelectorAll('img').length,
            document.querySelectorAll('#view .tk-docel[data-id="a"]').length,
          ];
        });
        await p.evaluate((id) => __ol.setMode(id, 'whiteboard'), pid);
        return n.join(' ');
      };
      const own = await p.evaluate(() => __ntp.page('a').id);
      console.log(name, 'Document has its words, its picture and the note once:', await doc('p1'), '|', await doc(own));
      /* how far the line is from the lower left corner of its word */
      const off = () =>
        p.evaluate(() => {
          const el = document.querySelector('#view .tk-docel[data-id="a"]'),
            walk = document.createTreeWalker(el, 4),
            r = document.createRange();
          let i = -1,
            n;
          while (i < 0 && (n = walk.nextNode())) i = n.data.indexOf('station');
          r.setStart(n, i);
          r.setEnd(n, i + 7);
          const w = r.getBoundingClientRect();
          /* the other line lies on the first word */
          return [...el.querySelectorAll('.tk-docink path.ink')].some((k) => {
            const o = k.getBoundingClientRect();
            return Math.abs(o.x - w.x) < 6 && Math.abs(o.y - w.bottom) < 6;
          });
        });
      await p.evaluate(() => __ol.setMode('p1', 'document'));
      await p.evaluate(() => (location.hash = '#pages-tt1-pp1'));
      await p.waitForSelector('#view .tk-docel[data-id="a"] .tk-docink');
      await settle(p);
      const at = [await off()];
      await p.click('#view .tk-docel[data-id="a"] p >> nth=1');
      await p.keyboard.press('Home');
      await p.keyboard.type('Not too far, but ');
      await settle(p);
      at.push(await off());
      await p.keyboard.press('Escape');
      await settle(p);
      at.push(await off());
      console.log(name, 'in Document the line is under its word, while typing, and after:', ...at);
      console.log(
        name,
        'a drawing alone is only its ink there:',
        JSON.stringify((await p.innerText('#view .tk-docel[data-id="d"] .tk-doctext')).trim()),
      );
      if (process.env.SHOT) await p.screenshot({ path: process.env.SHOT + 'doc.png' });
      await p.evaluate(() => __ol.setMode('p1', 'whiteboard'));
      await p.waitForSelector('#view .drag[data-id="d"]');
      await settle(p);
    }
    await select('d');
    await press('#tkElMenu [aria-label="Open as page"]');
    await p.waitForFunction(() => Object.keys(__store.pages).length === 3);
    await settle(p);
    console.log(
      name,
      'a drawing alone opens too:',
      (await face('d')).ink,
      'stroke, named',
      await p.innerText('#tkTop b'),
    );
    await press('#toast button:has-text("Undo")');
    await p.waitForFunction(() => Object.keys(__store.pages).length === 2);
    await settle(p);
    console.log(name, 'one Undo:', await kept(), '|', await p.innerText('#tkTop b'));
    await ctx.close();
  }
  console.log('errors', errs.length ? errs.join(' | ') : 'none');
  await b.close();
})();
