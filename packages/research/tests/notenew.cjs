// A new note opens in the editor, ready to type or draw. A note typed on the canvas has the same tools above its words.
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
    await p.addInitScript((quiet) => {
      localStorage.setItem('rb.guide', '1');
      /* a phone has no dictation for the app */
      if (quiet) window.__noDict = true;
    }, touch);
    await p.goto('file://' + OUT + '/index.html#overview');
    if (touch) await p.waitForFunction(() => /^#overview-t/.test(location.hash) && !!document.querySelector('#tkTop'));
    else await loaded(p);
    await p.evaluate(() => {
      const S = __store;
      S.containers = { c0: { topic: 't1', name: 'Ideas', kind: 'board', filter: {} } };
      S.boardels = { a: { topic: 't1', type: 'note', container: 'c0', text: 'First', x: 40, y: 80, by: 'you' } };
      S.layout = {};
      S.pages = { p1: { topic: 't1', name: 'Ideas', containers: ['c0'], at: 1 } };
      ['containers', 'boardels', 'layout', 'pages'].forEach(__emit);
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
  /* every note but the first, as its words and the kinds of its pieces */
  const notes = (p) =>
    p.evaluate(() =>
      JSON.stringify(
        Object.entries(__store.boardels)
          .filter(([k, e]) => k !== 'a' && e.type === 'note')
          .map(([, e]) => [e.text, (e.body || []).map((x) => x.t).join('+')]),
      ),
    );
  const has = (p, n) =>
    p
      .waitForFunction((k) => Object.values(__store.boardels).filter((e) => e.type === 'note').length === k + 1, n)
      .then(() => settle(p));
  const drawn = (p) =>
    p.$$eval('#view .drag', (gs) =>
      gs
        .filter((g) => g.dataset.id !== 'a')
        .map(
          (g) =>
            (
              [...g.querySelectorAll('text')].pop() || {
                textContent: g.querySelector('.imgpic')
                  ? 'a picture'
                  : g.querySelectorAll('path.ink').length + ' strokes',
              }
            ).textContent,
        ),
    );
  const tool = (k) => '#view .tk-nnbar [data-tool="' + k + '"]';
  const add = async (p) => {
    await p.click('#tkDockNote');
    await p.waitForSelector('#tkNote.tk-npfresh');
  };
  /* on the canvas itself: an older note, with nothing in it but words */
  const inline = async (p) => {
    await p.dblclick('#view .drag[data-id="a"] rect');
    await p.waitForSelector('#view .tk-nnbar');
    await p.keyboard.press('ControlOrMeta+A');
  };
  const draw = async (p, pts) => {
    const r = await p.evaluate(() => document.querySelector('#tkNote .tk-facepad').getBoundingClientRect().toJSON());
    const at = pts.map(([x, y]) => [r.x + x * r.width, r.y + y * r.height]);
    await p.mouse.move(...at[0]);
    await p.mouse.down();
    for (const q of at.slice(1)) await p.mouse.move(...q, { steps: 4 });
    await p.mouse.up();
  };
  const SQUARE = [
    [0.2, 0.2],
    [0.4, 0.2],
    [0.4, 0.5],
    [0.2, 0.5],
    [0.2, 0.2],
  ];
  const strokes = (p) =>
    p.evaluate(() =>
      Object.values(__store.boardels)
        .flatMap((e) => (e.body || []).filter((x) => x.t === 'sketch'))
        .map((x) => x.s.map((q) => q.p.length / 2 + ' points').join(', ')),
    );
  const close = async (p) => {
    await p.click('#dlg .dhead button:has-text("Close")');
    await p.waitForSelector('#dlg:not([open])', { state: 'attached' });
    await settle(p);
  };
  const clear = async (p) => {
    await p.evaluate(() => {
      __store.boardels = { a: __store.boardels.a };
      __emit('boardels');
    });
    await settle(p);
  };
  const words = (p) => p.innerText('#tkNote .tk-npwords .inl.rich');

  // ---------- computer ----------
  let { ctx, p } = await start({ width: 1280, height: 800 }, false);
  await add(p);
  console.log(
    'ready to type',
    await p.evaluate(() => !!document.activeElement.closest('.tk-npwords')),
    '| and to draw',
    await p.isVisible('#tkNote .tk-facepad'),
    '| pen tools wait',
    await p.isHidden('#tkNote .tk-skbar'),
  );
  console.log(
    'tools:',
    (await p.$$eval('#tkNote .tk-pzbar button', (l) => l.filter((x) => x.offsetWidth).map((x) => x.textContent))).join(
      ', ',
    ),
  );
  await p.keyboard.type('Quick idea');
  console.log('formatting waits', await p.isHidden('#tkNote .rich-bar'));
  await p.click('#tkNoteFormat');
  console.log('until Format', await p.isVisible('#tkNote .rich-bar'));
  await p.keyboard.type(' stays');
  await p.keyboard.press('Escape');
  await has(p, 1);
  console.log('Escape keeps the words', await notes(p));
  await clear(p);

  // several in a row
  await add(p);
  await p.keyboard.type('One');
  await p.keyboard.press('Control+Shift+Enter');
  await p.keyboard.type('Two');
  await p.click('#tkNoteNext');
  await p.keyboard.type('Three');
  await p.keyboard.press('Control+Enter');
  await has(p, 3);
  console.log('three in a row', await notes(p));
  console.log(
    'under each other',
    await p.evaluate(() => {
      const l = Object.entries(__store.boardels)
        .filter(([k]) => k !== 'a')
        .map(([, e]) => e)
        .sort((x, y) => x.y - y.y);
      return l.map((e) => e.text).join() + ' ' + l.every((e, i) => !i || (e.x === l[0].x && e.y - l[i - 1].y >= 60));
    }),
  );
  await clear(p);

  // only a drawing: two quick strokes, the first one a loop
  await add(p);
  console.log('nothing saved yet', await notes(p), '| tags wait', !(await p.$('#tkNoteParts > *')));
  await draw(p, SQUARE);
  await draw(p, [
    [0.4, 0.35],
    [0.7, 0.35],
  ]);
  await has(p, 1);
  console.log(
    'a drawing alone',
    await notes(p),
    await strokes(p),
    '| pen tools',
    await p.isVisible('#tkNote .tk-skbar'),
  );
  await close(p);
  console.log('on the canvas it says', await drawn(p));
  const g = await p.locator('#view .drag:not([data-id="a"]) rect').first().boundingBox();
  await p.mouse.dblclick(g.x + 30, g.y + 10);
  await p.waitForSelector('#tkNote svg.tk-sk');
  console.log('and opens where its drawing is', await p.locator('#tkNote path.ink').count());
  await close(p);
  await clear(p);

  // a drawing made while talking keeps its own moment, not that of the empty pad
  await add(p);
  await p.click('#tkPzTalk');
  await p.evaluate(() => __dictSay('Spoken too.'));
  await draw(p, SQUARE);
  await p.click('#tkPzTalk');
  await has(p, 1);
  console.log(
    'talk and draw',
    await notes(p),
    '| tied',
    await p.evaluate(() => {
      const b = Object.values(__store.boardels).find((e) => e.body).body,
        v = b.find((x) => x.t === 'voice'),
        k = b.find((x) => x.t === 'sketch');
      return !!v && !!k.cue && k.cue.tl === v.id && !('first' in k);
    }),
  );
  await close(p);
  await clear(p);

  // the file window opens from the press itself
  await inline(p);
  const [files] = await Promise.all([p.waitForEvent('filechooser'), p.click(tool('tkPzAdd'))]);
  await close(p);
  console.log('a photo from the canvas', files.isMultiple());
  await add(p);
  const [photo] = await Promise.all([p.waitForEvent('filechooser'), p.click('#tkPzAdd')]);
  await photo.setFiles({
    name: 'plan.png',
    mimeType: 'image/png',
    buffer: Buffer.from(
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
      'base64',
    ),
  });
  await has(p, 1);
  await close(p);
  console.log('a photo alone', await notes(p), await drawn(p));
  await clear(p);

  // nothing added, nothing kept
  await add(p);
  await p.click('#tkPzTalk');
  await close(p);
  console.log('nothing said', await notes(p), await drawn(p));
  await add(p);
  await p.click('#tkPzLine');
  await has(p, 1);
  await close(p);
  await has(p, 0);
  console.log('an empty timeline', await notes(p), await drawn(p));

  // a save that fails gives the words back, also when the next note is open already
  await p.evaluate(() => (window.__failWrites = ['data/users/u1/rb/boardels/']));
  await add(p);
  await p.keyboard.type('Do not lose me');
  await p.click('#tkNoteTitle');
  await settle(p);
  console.log('not saved, and still there:', await words(p));
  await p.click('#tkNoteNext');
  await p.waitForSelector('#dlg[open] textarea[readonly]');
  console.log('left, and given back:', await p.$eval('#dlg textarea', (e) => e.value));
  await p.evaluate(() => (window.__failWrites = []));
  await p.click('#dlg .btn.primary');
  await has(p, 1);
  console.log('saved again', await notes(p));
  await clear(p);

  // an older note, typed on the canvas, has the same tools, and its new words go along
  await inline(p);
  console.log('on the canvas:', (await p.$$eval('#view .tk-nntool', (l) => l.map((x) => x.textContent))).join(', '));
  await p.keyboard.type('First, changed');
  await p.click(tool('tkPzTalk'));
  await p.waitForFunction(() => __store.boardels.a.text === 'First, changed');
  await settle(p);
  console.log('its words go along', await words(p), '| Talk is on', /Stop/.test(await p.innerText('#tkPzTalk')));
  await close(p);
  await ctx.close();

  // ---------- phone ----------
  ({ ctx, p } = await start({ width: 390, height: 844 }, true));
  const addPhone = async () => {
    await p.tap('#tkToolsBtn');
    await p.tap('#tkStrip [aria-label="Note"]');
    await p.waitForSelector('#tkNote.tk-npfresh');
    await settle(p);
  };
  const fits = (sel) =>
    p.$$eval(sel, (l) =>
      l
        .filter((x) => x.offsetWidth)
        .map((x) => {
          const q = x.getBoundingClientRect();
          return q.left >= 0 && q.right <= innerWidth && q.height >= 44 && x.scrollWidth <= x.clientWidth;
        }),
    );
  await addPhone();
  const fit = await fits('#tkNote .tk-pzbar button');
  console.log('phone: every tool fits and is 44 high', fit.length, fit.every(Boolean));
  console.log(
    'phone: words and pad are above the keyboard',
    await p.evaluate(() => {
      const w = document.querySelector('#tkNote .tk-npwords').getBoundingClientRect(),
        k = document.querySelector('#tkNote .tk-facepad').getBoundingClientRect();
      return w.top > 0 && w.bottom < 300 && k.top + 200 < innerHeight - 336;
    }),
  );
  await p.keyboard.type('On the phone');
  const pad = () => p.evaluate(() => document.querySelector('#tkNote .tk-facepad').getBoundingClientRect().top);
  const top = await pad();
  await draw(p, SQUARE);
  await draw(p, SQUARE.slice(0, 3));
  await has(p, 1);
  console.log('phone: type and draw', await notes(p), await strokes(p), '| the pad stays put', (await pad()) === top);
  await close(p);
  console.log('phone: after closing', await notes(p));
  await clear(p);
  await addPhone();
  await p.tap('#tkPzTalk');
  await settle(p);
  console.log(
    'phone: with no dictation the words wait for the keyboard',
    await p.evaluate(() => !!document.activeElement.closest('.tk-npwords')),
    '|',
    await p.innerText('#tkNoteSay'),
  );
  await p.keyboard.type('Said with the keyboard');
  await close(p);
  await has(p, 1);
  console.log('phone: saved', await notes(p));
  await clear(p);
  await p.tap('#view .drag[data-id="a"] rect');
  await p.tap('#tkElMenu [aria-label="Edit"]');
  await p.waitForSelector('#view .tk-nnbar');
  await settle(p);
  const old = await fits('#view .tk-nntool');
  console.log('phone: on the canvas too', old.length, old.every(Boolean));
  await ctx.close();
  console.log('errors', errs.length ? errs.join(' | ') : 'none');
  await b.close();
})();
