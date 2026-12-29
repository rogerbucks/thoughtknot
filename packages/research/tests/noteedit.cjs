// Note details: the words, tags and pages first, the rest under More, and one panel for several notes.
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
        note = (text, x, y, more) =>
          Object.assign({ topic: 't1', type: 'note', container: 'c0', text, x, y, by: 'you' }, more);
      S.containers = {
        c0: { topic: 't1', name: 'Ideas canvas', kind: 'board', filter: {} },
        c1: { topic: 't1', name: 'Details canvas', kind: 'board', filter: {} },
      };
      S.boardels = {
        a: note('Reviews happen. Nobody owns the exceptions.', 40, 80, { tags: ['access', 'audit'] }),
        b: note('Leavers keep their rights #urgent', 300, 80, { tags: ['access'] }),
        c: note('Who signs an exception?', 560, 80),
      };
      S.layout = {};
      S.placements = {};
      S.plans = {};
      S.pages = {
        p1: { topic: 't1', name: 'Ideas', containers: ['c0'], at: 1 },
        p2: { topic: 't1', name: 'Details', containers: ['c1'], at: 2 },
      };
      ['containers', 'boardels', 'layout', 'placements', 'plans', 'pages'].forEach(__emit);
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
  const note = (p, id) => p.evaluate((i) => JSON.parse(JSON.stringify(__store.boardels[i] || null)), id);
  const parts = (p) =>
    p.evaluate(() =>
      [...document.querySelectorAll('#tkNoteParts > *')].map((e) => e.getAttribute('aria-label') || e.textContent),
    );
  const says = (p) => p.evaluate(() => (document.querySelector('#tkNoteSay span') || {}).textContent || '');
  const k = (key) => '#tkNoteParts [data-k="' + key + '"]';
  const press = async (p, key) => {
    await p.click(k(key));
    await settle(p);
  };
  const type = async (p, key, text) => {
    await p.fill(k(key), text);
    await p.press(k(key), 'Enter');
    await settle(p);
  };
  const undo = async (p) => {
    await p.click('#tkNoteUndo');
    await settle(p);
  };
  const details = async (p, id) => {
    // read in one step, because a redraw can replace the box between finding it and measuring it
    const r = await (
      await p.waitForFunction((i) => {
        const e = document.querySelector('#view .drag[data-id="' + i + '"] rect');
        return e && e.getBoundingClientRect().toJSON();
      }, id)
    ).jsonValue();
    await p.mouse.click(r.x + 30, r.y + 10);
    await p.waitForSelector('#tkElMenu');
    if (await p.$('#tkElMenu [aria-label="Details"]')) await p.click('#tkElMenu [aria-label="Details"]');
    else {
      await p.click('#tkElMenu [aria-label="More actions"]');
      await p.click('#tkStrip [aria-label="Details"]');
    }
    await p.waitForSelector('#tkNote');
    await settle(p);
  };
  const write = async (p, text) => {
    await p.click('#tkNote .inl.rich');
    await p.keyboard.press('ControlOrMeta+A');
    await p.keyboard.type(text);
  };
  const close = async (p) => {
    await p.click('#dlg .dhead button:has-text("Close")');
    await p.waitForSelector('#dlg:not([open])', { state: 'attached' });
    await settle(p);
  };

  const { ctx, p } = await start({ width: 1280, height: 800 }, false);

  // ---------- one note: what shows first ----------
  await details(p, 'a');
  console.log('shows', JSON.stringify(await parts(p)));
  console.log('formatting waits for the cursor', await p.isHidden('#tkNote .rich-bar'));

  // ---------- words ----------
  await write(p, 'Not these words');
  await p.keyboard.press('Escape');
  await settle(p);
  console.log('Escape:', (await note(p, 'a')).text, '|', await says(p), '| open', await p.isVisible('#tkNote'));
  await write(p, 'Nobody owns the exceptions.');
  await p.click('#tkNoteTitle');
  await p.waitForFunction(() => __store.boardels.a.text === 'Nobody owns the exceptions.');
  await settle(p);
  console.log('click outside:', await says(p));
  await undo(p);
  console.log('undone:', (await note(p, 'a')).text, '|', await p.innerText('#tkNote .inl.rich'));
  await write(p, ' ');
  await p.click('#tkNoteTitle');
  await settle(p);
  console.log('empty:', (await note(p, 'a')).text, '|', await says(p));
  await write(p, 'Closing saves too');
  await p.mouse.click(300, 600);
  await p.waitForFunction(() => __store.boardels.a.text === 'Closing saves too');
  await settle(p);
  console.log('a click beside the panel closes it', !(await p.$('#dlg[open]')));

  // ---------- tags and pages ----------
  await details(p, 'a');
  await press(p, 'tags.add');
  await type(p, 'tags.in', 'Owner, audit');
  console.log('tags', (await note(p, 'a')).tags.join(' '), '|', await says(p));
  await press(p, 'tag.audit');
  console.log('off', (await note(p, 'a')).tags.join(' '));
  await undo(p);
  console.log('undone', (await note(p, 'a')).tags.join(' '));
  const places = () => p.$$eval('[data-part="pages"] .tk-npchip', (x) => x.map((e) => e.textContent).join(', '));
  await press(p, 'pages.add');
  await press(p, 'pages.to.p2');
  console.log('on pages', await places(), '|', await says(p));
  await press(p, 'page.p1');
  console.log('moved', await places(), '| home', (await note(p, 'a')).container);
  await undo(p);
  console.log('undone', await places(), '| home', (await note(p, 'a')).container);

  // ---------- More ----------
  await press(p, 'more');
  console.log('More', JSON.stringify(await p.$$eval('[data-more] b', (x) => x.map((e) => e.textContent))));
  await press(p, 'more.todo');
  await type(p, 'todo.in', 'Find an owner');
  console.log(
    'to-do',
    await p.evaluate(() => Object.values(__store.plans).map((r) => r.action + ' ' + JSON.stringify(r.at))),
  );
  await p.check('#tkNoteParts .tk-nptodo input');
  await settle(p);
  console.log('ticked', await p.evaluate(() => Object.values(__store.plans).map((r) => r.stage)), await says(p));
  await press(p, 'more');
  await press(p, 'more.version');
  await press(p, 'ver.make.p-first');
  await p.waitForSelector('.tk-npver');
  await settle(p);
  // Found and read in one step: a card drawn again in between has no spaces in its innerText.
  console.log('version', await p.evaluate(() => document.querySelector('.tk-npver').innerText.replace(/\s+/g, ' ')));
  await write(p, 'The words are new. So is this');
  await p.click('#tkNoteTitle');
  await p.waitForSelector('.tk-npver button:has-text("Update it")');
  await settle(p);
  await p.click('.tk-npver button:has-text("Update it")');
  await p.waitForSelector('.tk-npver button:has-text("Make again")');
  await settle(p);
  console.log('updated', await p.$eval('.tk-npver p', (e) => e.textContent));
  await press(p, 'more');
  await press(p, 'more.dates');
  await p.fill(k('date.due'), '2099-03-07');
  await settle(p);
  console.log('due', JSON.stringify((await note(p, 'a')).props || (await note(p, 'a')).due));
  await press(p, 'more');
  await press(p, 'more.comments');
  await p.fill('[data-part="comments"] textarea', 'Ask the data owner');
  await p.click('[data-part="comments"] button:text-is("Comment")');
  await p.waitForFunction(() => Object.keys(__store.comments || {}).length === 1);
  await settle(p);
  console.log('no second to-do list in the comments', !(await p.$('#tkNote .planat')));
  await close(p);
  await details(p, 'a');
  console.log('used parts show', JSON.stringify(await parts(p)));
  await close(p);

  // ---------- languages: picked once in Settings, and overridden on a note ----------
  await p.goto('file://' + OUT + '/index.html#settings');
  await p.click('#tkLangs [data-lang="de"]');
  await p.waitForSelector('#tkLangs [data-lang="de"][aria-pressed="true"]');
  await p.goto('file://' + OUT + '/index.html#pages-tt1-pp1');
  await p.waitForFunction(() => !!(__store.boardels.b.tr || {}).de, null, { timeout: 30000 });
  await settle(p);
  const de = async () => {
    const n = await note(p, 'b'),
      t = (n.tr || {}).de;
    return (t ? t.state + ' ' + t.text : 'none') + ' | off ' + JSON.stringify(n.trOff || []);
  };
  await details(p, 'b');
  console.log('first', (await parts(p))[0], '|', await p.textContent(k('lang')), '|', await de());
  await press(p, 'lang');
  await p.fill(k('lang.de'), 'Von Hand');
  await p.click('#tkNoteTitle');
  await p.waitForFunction(() => __store.boardels.b.tr.de.state === 'edited');
  await settle(p);
  console.log('by hand', await de());
  const calls = await p.evaluate(() => window.__trCalls);
  await write(p, 'Leavers keep rights');
  await p.click('#tkNoteTitle');
  await p.waitForFunction(() => __store.boardels.b.text === 'Leavers keep rights');
  await settle(p, 2500);
  console.log('kept when the note changes', await de(), '| calls', (await p.evaluate(() => window.__trCalls)) - calls);
  await press(p, 'lang.de.off');
  await settle(p, 2500);
  console.log('turned off', await de(), '|', await p.textContent(k('lang')));
  await undo(p);
  console.log('undone', await de());
  await p.selectOption(k('lang.src'), 'fr');
  await settle(p);
  console.log('language set by hand', (await note(p, 'b')).lang);
  await close(p);

  // ---------- several notes ----------
  await p.keyboard.press('ControlOrMeta+A');
  await settle(p);
  const r = await p.locator('#view .drag[data-id="b"] rect').first().boundingBox();
  await p.evaluate(() => openNotes());
  await p.waitForSelector('#tkNote');
  await settle(p);
  console.log(await p.textContent('#tkNoteTitle'), JSON.stringify(await parts(p)), !!r);
  const chips = () =>
    p.$$eval('.tk-nmchip', (x) => x.map((e) => e.getAttribute('aria-label') + ' ' + e.getAttribute('aria-pressed')));
  console.log('shared', JSON.stringify(await chips()));
  const tags = async () =>
    JSON.stringify([(await note(p, 'a')).tags, (await note(p, 'b')).tags, (await note(p, 'c')).tags]);
  await press(p, 'tag.access');
  console.log('on all', await tags());
  await undo(p);
  console.log('one Undo', await tags());
  await press(p, 'todo.add');
  await type(p, 'todo.in', 'Agree the rule');
  console.log(
    'one to-do',
    await p.evaluate(() =>
      (({ id, more }) => id + ' and ' + more.length + ' more')(
        Object.values(__store.plans).find((x) => x.action === 'Agree the rule').at,
      ),
    ),
  );
  await p.fill(k('date.start'), '2099-03-03');
  await settle(p);
  console.log(
    'dates',
    await says(p),
    await p.$$eval('[data-part="dates"] label', (x) => x.map((e) => e.innerText.trim())),
  );
  await close(p);
  await details(p, 'c');
  console.log('shows on each', await p.$$eval('.tk-nptodo .tk-btn', (x) => x.map((e) => e.textContent)));
  const off = '#tkNoteMenu button:has-text("Remove from this page")';
  await p.click('#tkNoteMore');
  console.log('its only page: remove is offered (spec/41)', await p.locator(off).count());
  await close(p);
  await details(p, 'a');
  await p.click('#tkNoteMore');
  await p.click(off);
  await p.waitForSelector('#view .drag[data-id="a"]', { state: 'detached' });
  await settle(p);
  console.log('removed here, still on', (await note(p, 'a')).container, '|', await p.textContent('#toast button'));

  // ---------- off their only page: they stay in the workspace, and their group forgets them all ----------
  await p.evaluate(() => {
    __store.boardels.g = {
      topic: 't1',
      type: 'group',
      container: 'c0',
      label: 'Pair',
      members: ['b', 'c'],
      x: 280,
      y: 40,
    };
    __emit('boardels');
    openNotes(['b', 'c']);
  });
  await p.waitForSelector('#tkNote');
  await settle(p);
  const homes = async () => [
    (await note(p, 'b')).container,
    (await note(p, 'c')).container,
    (await note(p, 'g'))?.members,
  ];
  await press(p, 'page.p1');
  console.log('off their only page', JSON.stringify(await homes()));
  // Claude reads the canvas 4 s after a change. This time it asks for an item that is there, so its read fails.
  await settle(p, 5000);
  console.log('Undo outlasts a failed read by Claude', await p.locator('#tkNoteUndo').count());
  await undo(p);
  console.log('undone', JSON.stringify(await homes()));
  await close(p);
  await p.evaluate(() => openNotes(['c']));
  await p.waitForSelector('#tkNote');
  await settle(p);
  await press(p, 'page.p1');
  console.log('then on', await places(), '| can leave it', await p.locator(k('page.c:main')).count());
  await ctx.close();

  // ---------- a phone ----------
  const q = (await start({ width: 390, height: 844 }, true)).p;
  await q.evaluate(() => openNotes(['a']));
  await q.waitForSelector('#tkNote');
  await settle(q);
  console.log(
    'phone: fits',
    await q.evaluate(() => {
      const d = document.querySelector('#dlg .dbox');
      return d.scrollWidth <= d.clientWidth;
    }),
    'targets of 44 px',
    await q.$$eval('#tkNote button:not(.rich-bar button)', (x) =>
      x.filter((e) => e.offsetWidth).every((e) => e.getBoundingClientRect().height >= 43.5),
    ),
  );
  console.log('errors', JSON.stringify(errs));
  await b.close();
})();
