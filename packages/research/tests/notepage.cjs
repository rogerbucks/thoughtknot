// The parts of a note spread out on a page of its own, and it stays the same note everywhere else.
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
      n = (text, x, y, more) =>
        Object.assign({ topic: 't1', type: 'note', container: 'c0', text, x, y, by: 'you' }, more);
    S.containers = { c0: { topic: 't1', name: 'Ideas', kind: 'board', filter: {} } };
    S.boardels = {
      a: n('Tea shop plan\n\nOpen near the station.\n\nSell loose leaf tea.', 40, 80, {
        body: [
          { id: 'bv1', t: 'voice', at: 1, secs: 9, p: [{ t: 0, x: 'Ask the baker first' }] },
          { id: 'bk1', t: 'text', text: 'Said at four seconds', cue: { tl: 'bv1', t: 4 } },
          { id: 'bx1', t: 'text', text: 'Three tables outside' },
        ],
      }),
      z: n('Rent', 420, 80),
      l: { topic: 't1', type: 'link', container: 'c0', from: 'a', to: 'z', label: 'needs', by: 'you' },
    };
    S.layout = {};
    S.items = {};
    S.pages = { p1: { topic: 't1', name: 'Ideas', containers: ['c0'], at: 1, createdAt: 1 } };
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
  const cards = (p) =>
    p.$$eval('#view svg.board .drag', (gs) =>
      gs
        .map((g) =>
          [...g.querySelectorAll('text')]
            .map((t) => t.textContent)
            .filter((t) => t && t !== 'You')
            .join(' / '),
        )
        .sort(),
    );
  const title = (p) => p.innerText('#tkTop b');
  /* a card is pressed near its corner, clear of its words */
  const AT = { position: { x: 30, y: 8 } };
  const press = async (p, sel, at) => {
    await p.click(sel, at);
    await settle(p);
  };
  const select = (p, id) => press(p, '#view .drag[data-id="' + id + '"] rect', AT);
  const MENU = '#tkElMenu [aria-label="Open as page"]';
  /* the parts of a note as notes of their own; a plain Open as page is in notewhole.cjs */
  const spread = async (p) => {
    await press(p, '#tkElMenu [aria-label="More actions"]');
    await press(p, 'button:has-text("Spread out on its page"):visible');
  };
  /* what Claude's helper adds by itself, once it has watched for a while, is not counted */
  const counts = (p) =>
    p.evaluate(
      () =>
        Object.values(__store.boardels).filter((e) => e.by !== 'claude').length +
        ' on canvases, ' +
        Object.keys(__store.pages).length +
        ' pages',
    );
  const onPage = (p, name) =>
    p.waitForFunction((n) => (document.querySelector('#tkTop b') || {}).textContent === n, name).then(() => settle(p));

  // ---------- computer ----------
  let { ctx, p } = await start({ width: 1280, height: 800 }, false);
  const before = await p.evaluate(() => JSON.stringify([__store.boardels.a, __store.boardels.z, __store.boardels.l]));
  await select(p, 'a');
  await spread(p);
  await onPage(p, 'Tea shop plan');
  console.log('its parts', JSON.stringify(await cards(p)));
  console.log(
    'recording with its moment',
    await p.evaluate(() =>
      Object.values(__store.boardels)
        .filter((e) => (e.body || []).some((x) => x.t === 'voice'))
        .map((e) => e.body.map((x) => x.id + (x.cue ? '@' + x.cue.t : '')).join('+'))
        .join(),
    ),
  );
  const same = await p.evaluate(() => {
    const e = __store.boardels.a,
      pg = Object.values(__store.pages).find((x) => x.note === 'a');
    return [
      e.text,
      e.container,
      pg.name,
      pg.parent,
      e.body.map((x) => x.t).join('+'),
      !!e.body.find((x) => x.id === 'bx1'),
    ];
  });
  console.log('the note itself', JSON.stringify(same));
  console.log(
    'read as one',
    await p.evaluate(() => __ntp.whole({ id: 'a', text: 'Tea shop plan', body: [] }).replace(/\n+/g, ' | ')),
  );
  await press(p, '#tkUp');
  await onPage(p, 'Ideas');
  console.log('back', JSON.stringify(await cards(p)), '| link kept', await p.isVisible('#view text:has-text("needs")'));
  console.log(
    'picture of its page',
    await p.$$eval('#view .drag[data-id="a"] .tk-ntthumb rect:not(.tk-ntback)', (l) => l.length),
    '| shown once',
    await p.$$eval('#view .pcard', (l) => l.length === 0),
  );
  await p.dblclick('#view .drag[data-id="a"] rect', AT);
  await onPage(p, 'Tea shop plan');
  console.log('a double press goes in, and makes nothing', await counts(p));
  await press(p, '#tkUp');
  await onPage(p, 'Ideas');
  await press(p, '#view .drag[data-id="a"] .tk-ntsign');
  await onPage(p, 'Tea shop plan');
  console.log('its sign goes in too');

  // one name, changed from either side
  await p.evaluate(() => {
    __store.boardels.a = Object.assign({}, __store.boardels.a, { text: 'Tea room plan', rev: 9 });
    __emit('boardels');
  });
  await onPage(p, 'Tea room plan');
  console.log('the page follows the note', await title(p));
  await p.evaluate(() => __ol.setMode(__ntp.page('a').id, 'outline'));
  await settle(p);
  await press(p, '#view .edLine[data-ed^="pages:"]');
  await p.fill('#view .edBox', 'Tea house plan');
  await p.keyboard.press('Enter');
  await p.waitForFunction(() => __store.boardels.a.text === 'Tea house plan');
  await onPage(p, 'Tea house plan');
  console.log('the note follows the page', await p.evaluate(() => __store.boardels.a.text));
  await p.evaluate(() => __ol.setMode(__ntp.page('a').id, 'whiteboard'));
  await settle(p);

  // Undo
  await p.evaluate(SEED);
  await p.waitForFunction(() => Object.keys(__store.pages).length === 1);
  await p.evaluate(() => (location.hash = '#pages-tt1-pp1'));
  await p.waitForSelector('#view svg.board .drag[data-id="a"]');
  await settle(p);
  await select(p, 'a');
  await spread(p);
  await onPage(p, 'Tea shop plan');
  await press(p, '#toast button:has-text("Undo")');
  await p.waitForFunction(() => Object.keys(__store.pages).length === 1);
  await settle(p);
  const strip = (s) => JSON.stringify(JSON.parse(s).map((e) => [e.text, e.body, e.h, e.x, e.y, e.container]));
  console.log(
    'one Undo takes it all back',
    await counts(p),
    strip(before) ===
      strip(await p.evaluate(() => JSON.stringify([__store.boardels.a, __store.boardels.z, __store.boardels.l]))),
  );

  // Undo is refused once one of the new notes was edited, and a copy of the page gets its own
  await p.evaluate(() => (location.hash = '#pages-tt1-pp1'));
  await p.waitForSelector('#view svg.board .drag[data-id="a"]');
  await settle(p);
  await select(p, 'a');
  await spread(p);
  await onPage(p, 'Tea shop plan');
  await p.evaluate(() => {
    const [k, e] = Object.entries(__store.boardels).find(([, x]) => x.text === 'Sell loose leaf tea.');
    __store.boardels[k] = Object.assign({}, e, { text: 'Sell green tea.', rev: 7 });
    __emit('boardels');
  });
  await p.waitForSelector('#view text:has-text("Sell green tea.")');
  await press(p, '#toast button:has-text("Undo")');
  console.log('Undo after an edit', JSON.stringify(await p.innerText('#toast')), await counts(p));
  await p.evaluate(() => __ntp.copy('p1'));
  await p.waitForFunction(() => Object.keys(__store.pages).length === 4);
  await settle(p);
  console.log(
    'a copied page',
    await p.evaluate(() => {
      const pg = Object.values(__store.pages).filter((x) => x.note);
      return pg.map(
        (x) =>
          x.name + ' of ' + (x.note === 'a' ? 'the note' : __store.boardels[x.note].copyOf ? 'its copy' : 'a copy'),
      );
    }),
  );
  await p.evaluate(SEED);
  await p.waitForFunction(() => Object.keys(__store.pages).length === 1);

  // a kind, picked in the details: the same note, with its pieces, tags, links and page
  await p.evaluate(() => {
    __store.boardels.a = Object.assign({}, __store.boardels.a, { tags: ['tea'], rev: 3 });
    __emit('boardels');
    location.hash = '#pages-tt1-pp1';
  });
  await p.waitForSelector('#view svg.board .drag[data-id="a"]');
  await settle(p);
  await press(p, '#view .drag[data-id="a"] rect', AT);
  await spread(p);
  await onPage(p, 'Tea shop plan');
  await press(p, '#tkUp');
  await onPage(p, 'Ideas');
  await select(p, 'a');
  await press(p, '#tkElMenu [aria-label="Edit"]');
  console.log(
    'kinds',
    JSON.stringify(await p.$$eval('#tkNoteParts [data-part="kind"] button', (l) => l.map((x) => x.textContent))),
  );
  await p.click('#tkNoteParts [data-k="kind.term"]');
  await p.waitForFunction(() => __store.items.a);
  await settle(p);
  console.log(
    'given a kind',
    await p.evaluate(() => {
      const i = __store.items.a;
      return JSON.stringify([
        i.name,
        i.kind,
        i.status,
        i.tags,
        !!i.body.find((x) => x.id === 'bx1'),
        __ntp.page('a').name,
      ]);
    }),
    '| link kept',
    await p.isVisible('#view text:has-text("needs")'),
    '| its page',
    await p.textContent('#view .drag[data-id="a"] .tk-ntsign text'),
  );
  await press(p, '#tkNoteUndo');
  await p.waitForSelector('#dlg[open] #tkNoteParts [data-k="kind."]');
  await settle(p);
  await press(p, '#dlg .dhead button:has-text("Close")');
  console.log('and back', await p.evaluate(() => __store.boardels.a.text));
  await p.evaluate(SEED);
  await p.waitForFunction(() => Object.keys(__store.pages).length === 1);
  await p.evaluate(() => __ol.setMode('p1', 'document'));
  await p.waitForSelector('#view .tk-docel[data-id="a"]');
  await settle(p);
  console.log(
    'Document shows each piece',
    await p.$eval('#view .tk-docel[data-id="a"]', (e) =>
      ['Ask the baker first', 'Three tables outside'].map((w) => e.textContent.split(w).length - 1),
    ),
  );
  await p.evaluate(() => __ol.setMode('p1', 'whiteboard'));
  await settle(p);

  // from the details of a new note, before it is saved
  await p.evaluate(() => (location.hash = '#pages-tt1-pp1'));
  await p.waitForSelector('#view svg.board .drag[data-id="a"]');
  await settle(p);
  await p.click('#tkDockNote');
  await p.waitForSelector('#tkNote.tk-npfresh');
  await press(p, '#tkNotePage');
  console.log('an empty one waits:', await p.innerText('#tkNoteSay'), '|', await counts(p));
  await p.click('#tkNote .tk-npwords .inl.rich');
  await p.keyboard.type('Suppliers');
  await p.keyboard.press('Enter');
  await p.keyboard.press('Enter');
  await p.keyboard.type('Two from the coast');
  await press(p, '#tkNotePage');
  await onPage(p, 'Suppliers');
  console.log('from a new note', JSON.stringify(await cards(p)), await counts(p));

  // its details say what is inside
  await press(p, '#tkUp');
  await onPage(p, 'Ideas');
  const sid = await p.evaluate(() =>
    Object.keys(__store.boardels).find((k) => /^Suppliers/.test(__store.boardels[k].text)),
  );
  await select(p, sid);
  await spread(p);
  await onPage(p, 'Suppliers');
  console.log('spread out later, on the same page', JSON.stringify(await cards(p)), await counts(p));
  await press(p, '#tkUp');
  await onPage(p, 'Ideas');
  await select(p, sid);
  await press(p, '#tkElMenu [aria-label="Edit"]');
  console.log(
    'details',
    await p.innerText('#tkNoteInside li'),
    '|',
    await p.getAttribute('#tkNotePage', 'aria-label'),
    '| pieces hidden',
    await p.isHidden('#tkNotePieces'),
  );
  await press(p, '#dlg .dhead button:has-text("Close")');
  await p.evaluate(() => __ol.setMode('p1', 'document'));
  await settle(p);
  console.log('Document', JSON.stringify(await p.innerText('#view .tk-docel[data-id="' + sid + '"] .tk-doctext')));
  await p.evaluate(() => __ol.setMode('p1', 'whiteboard'));
  await settle(p);

  // an internal page keeps what is opened on it internal
  await p.evaluate(() => {
    __store.pages.p1 = Object.assign({}, __store.pages.p1, { name: '.Working', rev: 5 });
    __emit('pages');
  });
  await onPage(p, '.Working');
  await select(p, 'z');
  await press(p, MENU);
  await onPage(p, '.Rent');
  console.log('inside an internal page', await title(p), '| holds', JSON.stringify(await cards(p)));

  // deleting the note for good takes its page and keeps the notes on it
  await p.evaluate(() => (location.hash = '#pages-tt1-pp1'));
  await p.waitForSelector('#view svg.board .drag[data-id="' + sid + '"]');
  await settle(p);
  await p.keyboard.press('b');
  await p.waitForSelector('#tkSide [data-k="more:' + sid + '"]');
  await settle(p);
  await press(p, '#tkSide [data-k="more:' + sid + '"]');
  await press(p, '#tkBrMenu [role="menuitem"]:has-text("Delete")');
  await p.waitForFunction((k) => !__store.boardels[k], sid);
  await settle(p);
  console.log(
    'deleted',
    await p.evaluate(() => ({
      pages: Object.values(__store.pages).map((x) => x.name),
      kept: Object.values(__store.boardels)
        .filter((e) => e.text === 'Two from the coast')
        .map((e) => e.container),
    })),
  );
  await ctx.close();

  // ---------- phone ----------
  ({ ctx, p } = await start({ width: 390, height: 844 }, true));
  await p.tap('#view .drag[data-id="a"] rect', AT);
  await settle(p);
  const box = await p.$eval('#tkElMenu', (m) => [
    m.getBoundingClientRect().left >= 0,
    m.getBoundingClientRect().right <= innerWidth,
  ]);
  await spread(p);
  await onPage(p, 'Tea shop plan');
  console.log('phone: the menu fits', box.join(' '), '| cards', (await cards(p)).length);
  console.log(
    'no sideways scroll',
    await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
    '| back is',
    await p.$eval('#tkUp', (e) => Math.round(e.getBoundingClientRect().height) >= 44),
  );
  await p.tap('#tkUp');
  await onPage(p, 'Ideas');
  await ctx.close();
  console.log('errors', JSON.stringify(errs));
  await b.close();
})();
