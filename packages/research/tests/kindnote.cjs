// A note with a kind opens in the same editor as any other note: its words, its details, pieces, tags and pages.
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
  const SEED = () => {
    const S = __store,
      item = (name, more) =>
        Object.assign({ topic: 't1', kind: 'document', name, status: 'not checked', rev: 1 }, more);
    S.containers = {
      c0: { topic: 't1', name: 'Ideas', kind: 'board', filter: {} },
      c1: { topic: 't1', name: 'Later', kind: 'board', filter: {} },
    };
    S.boardels = {
      a: { topic: 't1', type: 'note', container: 'c0', text: 'Rent\n\nAsk for a year.', x: 40, y: 300, by: 'you' },
    };
    S.items = {
      s1: item('Food hygiene code', {
        ref: 'S1',
        status: 'official',
        verifiedAt: '2026-11-02',
        verifiedBy: 'me',
        owner: 'Town hall',
        version: '3',
        asOf: '2026-01-05',
        url: 'https://example.org/code',
        note: 'Covers the kitchen.',
        impact: 'Medium',
        tags: ['kitchen'],
        body: [
          { id: 'bf0', t: 'field', f: '@note' },
          { id: 'bx1', t: 'text', text: 'Read chapter two' },
          { id: 'bx2', t: 'text', text: 'Print it' },
        ],
      }),
      s2: item('Fire code', { ref: 'S2', asOf: 'Spring 2024', url: '' }),
    };
    S.layout = {
      t1_c0_s1: { topic: 't1', item: 's1', container: 'c0', x: 40, y: 80 },
      t1_c0_s2: { topic: 't1', item: 's2', container: 'c0', x: 320, y: 80 },
    };
    S.pages = {
      p1: { topic: 't1', name: 'Ideas', containers: ['c0'], at: 1, createdAt: 1 },
      p2: { topic: 't1', name: 'Later', containers: ['c1'], at: 2, createdAt: 2 },
    };
    ['containers', 'boardels', 'layout', 'items', 'pages'].forEach(__emit);
  };
  const start = async (viewport, touch) => {
    const ctx = await b.newContext({ viewport, hasTouch: touch, isMobile: touch });
    const p = await ctx.newPage();
    p.setDefaultTimeout(12000);
    p.on('pageerror', (e) => errs.push(e.message));
    p.on('console', (m) => {
      if (m.type() === 'error') errs.push(m.text());
    });
    await p.addInitScript(() => localStorage.setItem('rb.guide', '1'));
    await p.goto('file://' + OUT + '/index.html#overview');
    if (touch) await p.waitForFunction(() => /^#overview-t/.test(location.hash) && !!document.querySelector('#tkTop'));
    else await loaded(p);
    await p.evaluate(SEED);
    await p.waitForFunction(
      () => {
        if (document.querySelector('#view svg.board .drag[data-id="s1"]')) return true;
        location.hash = '#pages-tt1-pp1';
        return false;
      },
      null,
      { polling: 500 },
    );
    await settle(p);
    return { ctx, p };
  };
  const AT = { position: { x: 30, y: 8 } };
  const press = async (p, sel, at) => {
    await p.click(sel, at);
    await settle(p);
  };
  const open = async (p, id) => {
    await press(p, '#view .drag[data-id="' + id + '"] rect', AT);
    await press(p, '#tkElMenu [aria-label="Edit"]');
    await p.waitForSelector('#dlg[open] #tkNote');
  };
  const shut = (p) => press(p, '#dlg .dhead button:has-text("Close")');
  const item = (p, id, keys) => p.evaluate(([i, k]) => JSON.stringify(k.map((x) => __store.items[i][x])), [id, keys]);
  const parts = (p) => p.$$eval('#tkNoteParts [data-part]', (l) => l.map((x) => x.dataset.part).join(' '));
  const rows = (p) => p.$$eval('#tkNoteParts [data-kd]', (l) => l.map((x) => x.dataset.kd).join(' '));
  const until = (p, f, a) => p.waitForFunction(f, a).then(() => settle(p));
  const said = (p) => p.innerText('#tkNoteSay span');
  /* types over all the words */
  const words = async (p, lines) => {
    await p.click('#tkNote .tk-npwords:not(.tk-pztext) .inl.rich');
    await p.keyboard.press('ControlOrMeta+A');
    for (const [i, l] of lines.entries()) {
      if (i) await p.keyboard.press('Enter');
      await p.keyboard.type(l);
    }
    await press(p, '#tkNoteTitle');
  };

  // ---------- computer ----------
  let { ctx, p } = await start({ width: 1280, height: 800 }, false);
  await open(p, 's1');
  console.log('words', JSON.stringify(await p.innerText('#tkNote .tk-npwords .inl.rich')));
  console.log('parts', await parts(p), '| details', await rows(p));
  console.log('kind', (await p.innerText('#tkNoteParts [data-part="kind"]')).replace(/\n+/g, ' / '));
  const pieces = () => p.$$eval('#tkNotePieces .tk-pztext', (l) => l.map((x) => x.querySelector('.inl').textContent));
  console.log('pieces', JSON.stringify(await pieces()));

  // its note changes and it stays official; its name changes and it does not
  await words(p, ['Food hygiene code', 'Covers the kitchen and the shop.']);
  await until(p, () => /shop/.test(__store.items.s1.note));
  console.log('new note', await item(p, 's1', ['name', 'note', 'status', 'verifiedAt']), '|', await said(p));
  await p.fill('[data-k="kd.version"]', '4');
  await press(p, '#tkNoteTitle');
  await until(p, () => __store.items.s1.version === '4');
  console.log(
    'new version',
    await item(p, 's1', ['version', 'status', 'verifiedAt', 'verifiedBy']),
    '|',
    await said(p),
  );
  await press(p, '#tkNoteUndo');
  await until(p, () => __store.items.s1.version === '3');
  console.log('Undo', await item(p, 's1', ['version', 'status', 'verifiedAt', 'verifiedBy']));
  console.log(
    'nothing else changed',
    await item(p, 's1', ['tags', 'owner', 'asOf', 'url']),
    JSON.stringify(await pieces()),
  );

  // a piece moves past the fields of the kind, which are not shown among the pieces
  await press(p, '#tkNotePieces [data-piece="bx2"] [data-k="up"]');
  await until(p, () => __store.items.s1.body.findIndex((x) => x.id === 'bx2') === 1);
  console.log('moved', JSON.stringify(await pieces()));
  await press(p, '#tkNotePieces [data-piece="bx1"] [data-k="off"]');
  await until(p, () => __store.items.s1.body.length === 2);
  await press(p, '#tkNoteUndo');
  await until(p, () => __store.items.s1.body.length === 3);
  console.log('taken out and back', JSON.stringify(await pieces()));

  // tags and pages, as for any note
  await press(p, '[data-k="tags.add"]');
  await p.fill('[data-k="tags.in"]', 'law');
  await press(p, '[data-k="tags.in.go"]');
  await until(p, () => __store.items.s1.tags.length === 2);
  await press(p, '[data-k="pages.add"]');
  await press(p, '[data-k="pages.to.p2"]');
  await until(p, () => Object.values(__store.layout).some((l) => l.item === 's1' && l.container === 'c1'));
  console.log('tags and pages', (await p.innerText('#tkNoteParts [data-part="pages"]')).replace(/\n+/g, ' / '));
  await press(p, '[data-k="page.p2"]');
  await until(p, () => !Object.values(__store.layout).some((l) => l.item === 's1' && l.container === 'c1'));
  console.log('taken off', await item(p, 's1', ['tags', 'status']), '|', await said(p));
  await shut(p);

  // every other detail is one press away, with the rules of the form
  await open(p, 's2');
  console.log('used details', await rows(p));
  await press(p, '[data-k="details.more"]');
  console.log('all details', await rows(p));
  await p.fill('[data-k="kd.owner"]', 'Fire service');
  await press(p, '#tkNoteTitle');
  await until(p, () => __store.items.s2.owner === 'Fire service');
  console.log('a date in words is kept', await item(p, 's2', ['owner', 'asOf']));
  await p.fill('[data-k="kd.url"]', 'http://new.example');
  await press(p, '#tkNoteTitle');
  console.log('a link has to be safe:', await said(p), '|', await item(p, 's2', ['url']));
  await p.fill('[data-k="kd.url"]', 'https://new.example');
  await press(p, '#tkNoteTitle');
  await until(p, () => __store.items.s2.url === 'https://new.example');
  await p.selectOption('[data-k="kd.impact"]', 'High');
  await until(p, () => __store.items.s2.impact === 'High');
  await p.check('[data-k="kd.key"]');
  await until(p, () => __store.items.s2.key === true);
  await p.fill('[data-k="kd.props"]', 'floors: 2');
  await press(p, '#tkNoteTitle');
  await until(p, () => (__store.items.s2.props || {}).floors === 2);
  console.log('saved', await item(p, 's2', ['url', 'impact', 'key', 'props', 'status']));
  await words(p, ['Food hygiene code']);
  console.log('a name that is taken:', await said(p), '|', await item(p, 's2', ['name']));
  await words(p, ['Fire safety code']);
  await until(p, () => __store.items.s2.name === 'Fire safety code');
  await shut(p);

  // what is being typed as the panel closes is saved too
  await open(p, 's2');
  await p.fill('[data-k="kd.owner"]', 'Fire brigade');
  await p.keyboard.press('Escape');
  await until(p, () => __store.items.s2.owner === 'Fire brigade');
  console.log('saved on Escape', await item(p, 's2', ['owner']));

  // a plain note gets a kind and stays open, with its details; Undo makes it plain again
  await press(p, '#view .drag[data-id="a"] rect', AT);
  await press(p, '#tkElMenu [aria-label="More actions"]');
  await press(p, '#tkStrip [aria-label="Details"]');
  await press(p, '[data-k="kind.term"]');
  await p.waitForSelector('#tkNoteParts [data-k="kind.confirm"]');
  await settle(p);
  console.log(
    'given a kind',
    await item(p, 'a', ['kind', 'name', 'note', 'status']),
    '|',
    await said(p),
    '|',
    await parts(p),
  );
  await press(p, '#tkNoteUndo');
  await until(p, () => !!document.querySelector('#dlg[open] #tkNoteParts [data-k="kind."]'));
  console.log(
    'plain again, and still open',
    await parts(p),
    await p.evaluate(() => [!!__store.items.a, __store.boardels.a.text]),
  );
  await ctx.close();

  // ---------- phone ----------
  ({ ctx, p } = await start({ width: 390, height: 844 }, true));
  await p.tap('#view .drag[data-id="s1"] rect', { position: { x: 6, y: 5 } });
  await settle(p);
  await p.tap('#tkElMenu [aria-label="Edit"]');
  await p.waitForSelector('#dlg[open] #tkNote');
  await p.tap('[data-k="details.more"]');
  await settle(p);
  console.log(
    'phone: details fit',
    await p.$$eval('#tkNoteParts [data-kd]', (l) =>
      l.every((x) => [x, ...x.children].every((e) => e.getBoundingClientRect().right <= innerWidth)),
    ),
    '| no sideways scroll',
    await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
  );
  await ctx.close();
  console.log('errors', JSON.stringify(errs));
  await b.close();
})();
