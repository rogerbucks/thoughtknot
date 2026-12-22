// A new note on the canvas: typing at once, with Talk, Photo, Timeline and Sketch there from the first moment.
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
      gs.filter((g) => g.dataset.id !== 'a').map((g) => [...g.querySelectorAll('text')].pop().textContent),
    );
  const tool = (k) => '#view .tk-nnbar [data-tool="' + k + '"]';
  const add = async (p) => {
    await p.click('#tkDockNote');
    await p.waitForSelector('#view .tk-nnbar');
  };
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
  console.log('tools at once:', (await p.$$eval('#view .tk-nntool', (l) => l.map((x) => x.textContent))).join(', '));
  await p.keyboard.type('Quick idea');
  console.log('formatting waits', await p.isHidden('#view .rich-bar'));
  await p.click(tool('format'));
  console.log('until Format', await p.isVisible('#view .rich-bar'));
  await p.keyboard.type(' stays');
  await p.keyboard.press('Control+Enter');
  await has(p, 1);
  console.log('typing is as quick as before', await notes(p));
  await clear(p);

  // words, then a tool: the words go along and are saved once
  await add(p);
  await p.keyboard.type('With words');
  await p.click(tool('tkPzTalk'));
  await p.waitForSelector('#tkNote');
  console.log('Talk is on', /Stop/.test(await p.innerText('#tkPzTalk')), '| words:', await words(p));
  await p.evaluate(() => __dictSay('Spoken too.'));
  await p.click('#tkPzTalk');
  await settle(p);
  console.log('both kept', await notes(p));
  await close(p);
  await clear(p);

  // no words: the first piece is the first save
  await add(p);
  await p.click(tool('tkPzSketch'));
  await p.waitForSelector('#tkNote svg.tk-sk');
  console.log('nothing saved yet', await notes(p), '| tags wait', !(await p.$('#tkNoteParts > *')));
  const r = await p.locator('#tkNote svg.tk-sk').first().boundingBox();
  await p.mouse.move(r.x + 40, r.y + 40);
  await p.mouse.down();
  await p.mouse.move(r.x + 120, r.y + 90, { steps: 4 });
  await p.mouse.up();
  await has(p, 1);
  console.log('a stroke saves the note', await notes(p), '| tags', !!(await p.$('#tkNoteParts > *')));
  await close(p);
  console.log('on the canvas it says', await drawn(p));
  await clear(p);

  // the file window opens from the press itself
  await add(p);
  const [files] = await Promise.all([p.waitForEvent('filechooser'), p.click(tool('tkPzAdd'))]);
  await files.setFiles({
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
  await p.click(tool('tkPzTalk'));
  await p.waitForSelector('#tkNote');
  await close(p);
  console.log('nothing said', await notes(p), await drawn(p));
  await add(p);
  await p.click(tool('tkPzLine'));
  await has(p, 1);
  await close(p);
  await has(p, 0);
  console.log('an empty timeline', await notes(p), await drawn(p));

  // a save that fails gives the words back, also after the note is closed
  await p.evaluate(() => (window.__failWrites = ['data/users/u1/rb/boardels/']));
  await add(p);
  await p.keyboard.type('Do not lose me');
  await p.click(tool('more'));
  await p.waitForSelector('#tkNote');
  await settle(p);
  console.log('not saved, and still there:', await words(p));
  await p.click('#dlg .dhead button:has-text("Close")');
  await p.waitForSelector('#dlg[open] textarea[readonly]');
  console.log('closed, given back:', await p.$eval('#dlg textarea', (e) => e.value));
  await p.evaluate(() => (window.__failWrites = []));
  await p.click('#dlg .btn.primary');
  await has(p, 1);
  console.log('saved again', await notes(p));
  await clear(p);

  // a note that is there already has the same tools, and its new words go along
  await p.dblclick('#view .drag[data-id="a"] rect');
  await p.waitForSelector('#view .tk-nnbar');
  await p.keyboard.press('Control+A');
  await p.keyboard.type('First, changed');
  await p.click(tool('more'));
  await p.waitForFunction(() => __store.boardels.a.text === 'First, changed');
  await settle(p);
  console.log('an older note', await words(p));
  await close(p);
  await ctx.close();

  // ---------- phone ----------
  ({ ctx, p } = await start({ width: 390, height: 844 }, true));
  const addPhone = async () => {
    await p.tap('#tkToolsBtn');
    await p.tap('#tkStrip [aria-label="Note"]');
    await p.waitForSelector('#view .tk-nnbar');
    await settle(p);
  };
  await addPhone();
  const fit = await p.$$eval('#view .tk-nntool', (l) =>
    l.map((x) => {
      const q = x.getBoundingClientRect();
      return q.left >= 0 && q.right <= innerWidth && q.height >= 44 && x.scrollWidth <= x.clientWidth;
    }),
  );
  console.log('phone: every tool fits and is 44 high', fit.length, fit.every(Boolean));
  await p.keyboard.type('On the phone');
  await p.tap(tool('tkPzSketch'));
  await p.waitForSelector('#tkNote svg.tk-sk');
  await has(p, 1);
  console.log('phone: words kept', await notes(p), '| sketch open', await p.isVisible('#tkNote .tk-skbar'));
  await close(p);
  await clear(p);
  await addPhone();
  await p.tap(tool('tkPzTalk'));
  await p.waitForSelector('#tkNote');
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
  await ctx.close();
  console.log('errors', errs.length ? errs.join(' | ') : 'none');
  await b.close();
})();
