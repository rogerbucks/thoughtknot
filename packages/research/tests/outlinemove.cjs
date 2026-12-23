// spec/36 Outline: branches open and close by level or one by one, and lines move by drag, by button and by key.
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
    await p.addInitScript(() => localStorage.setItem('rb.guide', '1'));
    await p.goto('file://' + OUT + '/index.html#overview');
    if (touch) await p.waitForFunction(() => /^#overview-t/.test(location.hash) && !!document.querySelector('#tkTop'));
    else await loaded(p);
    await p.evaluate(() => {
      const S = __store,
        note = (text, x, y, more) => ({ topic: 't1', type: 'note', container: 'c0', text, x, y, by: 'you', ...more });
      S.containers = {
        c0: { topic: 't1', name: 'Ideas canvas', kind: 'board', filter: {} },
        c1: { topic: 't1', name: 'Next steps', kind: 'board', filter: {} },
        c2: { topic: 't1', name: 'Far canvas', kind: 'board', filter: {} },
      };
      S.boardels = {
        a: note('Alpha idea', 40, 80),
        b: note('Beta', 40, 300),
        b1: note('Beta one', 60, 420, { parent: 'b', at: 0 }),
        b2: note('Beta two', 60, 520, { parent: 'b', at: 1 }),
        c: note('Cost', 340, 240),
        d: note('Delay', 340, 420),
        e: note('Euro', 640, 620),
        g: { topic: 't1', type: 'group', container: 'c0', label: 'Risks', members: ['c', 'd'] },
        h: { topic: 't1', type: 'group', container: 'c0', label: 'Money', members: ['e'] },
        l: { topic: 't1', type: 'link', container: 'c0', from: 'b', to: 'a', label: 'backs' },
        z: note('Zulu', 40, 40, { container: 'c1' }),
      };
      S.layout = {};
      S.placements = {};
      ['a', 'b', 'c', 'd', 'e', 'z'].forEach(
        (id, i) =>
          (S.placements['pl-p1-' + id] = {
            topic: 't1',
            page: 'p1',
            el: { c: 'boardels', id },
            section: '',
            at: i,
            home: true,
          }),
      );
      S.pages = {
        p1: { topic: 't1', name: 'Ideas', containers: ['c0', 'c1'], at: 1 },
        p2: { topic: 't1', name: 'Details', parent: 'p1', containers: ['c2'], at: 2 },
        p3: { topic: 't1', name: 'Extras', parent: 'p1', containers: [], at: 3 },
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
    await p.evaluate(() => __ol.setMode('p1', 'outline'));
    await p.waitForSelector('.pagetree .olRow');
    await settle(p);
    return { ctx, p };
  };
  // each line's words, with > for each level it is in, and the count a closed branch shows
  const seen = () =>
    [...document.querySelectorAll('.pagetree .olRow')]
      .map((r) => {
        let deep = 0;
        for (let u = r.parentNode.parentNode; !u.classList.contains('pagetree'); u = u.parentNode)
          if (u.tagName === 'UL') deep++;
        const n = r.querySelector('.olCount');
        return (
          '>'.repeat(deep) +
          r.querySelector('.olWords').firstChild.textContent.replace(/^Note: | \(Canvas\)$/g, '') +
          (n ? '[' + n.textContent + ']' : '')
        );
      })
      .join(' ');
  const tree = (p) => p.evaluate(seen);
  const changed = async (p, act) => {
    const was = await tree(p);
    await act();
    await p.waitForFunction(([f, w]) => new Function('return (' + f + ')()')() !== w, [seen.toString(), was]);
    await settle(p);
    return tree(p);
  };
  const undo = (p) => changed(p, () => p.click('#toast button:text-is("Undo")'));
  const row = (p, name) => p.locator('.olRow', { has: p.locator(`.edLine:text-is("${name}")`) });
  const press = (p, name, way) =>
    changed(p, async () => {
      await row(p, name).hover();
      await row(p, name).locator(`[aria-label^="${way}"]`).click();
    });
  // drags a line by its grip to a part of another line: 0 is its top edge, 1 its bottom edge
  const drag = async (p, from, to, part, drop) => {
    await row(p, from).hover();
    const g = await row(p, from).locator('.olGrip').boundingBox(),
      t = await row(p, to).boundingBox();
    await p.mouse.move(g.x + g.width / 2, g.y + g.height / 2);
    await p.mouse.down();
    await p.mouse.move(t.x + 60, t.y + t.height * part, { steps: 4 });
    const mark = await p.evaluate(() =>
      document.querySelector('.olInto') ? 'box' : document.querySelector('.olLine:not([hidden])') ? 'line' : 'none',
    );
    if (drop) return mark + ' | ' + (await changed(p, () => p.mouse.up()));
    await p.keyboard.press('Escape');
    await p.mouse.up();
    await settle(p);
    return mark + ' | ' + (await tree(p));
  };

  const { ctx, p } = await start({ width: 1280, height: 1000 }, false);
  console.log('all', await tree(p));
  // 1. levels, and one branch by hand; the choice is kept and writes nothing to the workspace
  const level = (name) => changed(p, () => p.click(`.olLevels button:text-is("${name}")`));
  console.log('sections', await level('Sections'));
  console.log('groups', await level('Groups'));
  console.log('notes', await level('Notes'));
  const fold = (name) => changed(p, () => row(p, name).locator('.olFold').click());
  console.log('one closed', await fold('Risks'));
  console.log(
    'no level is on',
    await p.$$eval('.olLevels [aria-pressed="true"]', (x) => x.length),
    '| arrow keeps the focus',
    await p.evaluate(() => document.activeElement.getAttribute('aria-label')),
  );
  await p.evaluate(() => __ol.setMode('p1', 'document'));
  await p.waitForSelector('.tk-doc');
  await p.evaluate(() => __ol.setMode('p1', 'outline'));
  await p.waitForSelector('.pagetree .olRow');
  await settle(p);
  console.log('after another view', await tree(p));
  console.log(
    'kept for me',
    await p.evaluate(() => JSON.stringify(JSON.parse(localStorage.getItem('rb.user')).pageView)),
  );
  console.log('everything', await level('Inside notes'));

  // 2. a click puts the caret where it was made; the end of a line and a group's name edit too
  await p.click('.edLine:text-is("Alpha idea")', { position: { x: 3, y: 8 } });
  await p.keyboard.type('My ');
  await p.keyboard.press('Enter');
  await p.waitForFunction(() => __store.boardels.a.text === 'My Alpha idea');
  await settle(p);
  await p.click('.edLine:text-is("Risks")');
  await p.fill('.pagetree .edBox', 'Dangers');
  await p.keyboard.press('Enter');
  await p.waitForFunction(() => __store.boardels.g.label === 'Dangers');
  await settle(p);
  console.log('edited', await p.evaluate(() => __store.boardels.a.text + ', ' + __store.boardels.g.label));

  // 3. buttons and keys
  console.log('up', await press(p, 'Beta', 'Move up'));
  console.log('undo', await undo(p));
  console.log('in', await press(p, 'Beta two', 'Move inside'));
  console.log('out', await press(p, 'Beta two', 'Move out'));
  await p.locator('.edLine:text-is("Beta two")').focus();
  console.log('key out', await changed(p, () => p.keyboard.press('Alt+ArrowLeft')));
  console.log(
    'has a place',
    await p.evaluate(() => __store.boardels.b2.container + ' ' + (__store.boardels.b2.parent || 'free')),
  );
  console.log(
    'key keeps the focus',
    await p.evaluate(() => document.activeElement.textContent),
    '|',
    await changed(p, () => p.keyboard.press('Alt+ArrowUp')),
  );
  console.log('group up', await press(p, 'Money', 'Move up'));
  console.log('section down', await press(p, 'Ideas canvas', 'Move down'));
  console.log('undo', await undo(p));
  console.log('page down', await press(p, 'Details', 'Move down'));

  // 4. drags
  console.log('escape', await drag(p, 'Zulu', 'Beta', 0.1, false));
  const places = () =>
    p.evaluate(() => ['a', 'b'].map((k) => __store.boardels[k].x + ',' + __store.boardels[k].y).join(' '));
  const was = await places();
  console.log('before a note', await drag(p, 'Beta', 'My Alpha idea', 0.1, true));
  console.log('into a group', await drag(p, 'My Alpha idea', 'Dangers', 0.5, true));
  console.log('members', await p.evaluate(() => __store.boardels.g.members.join(' ')));
  console.log('the canvas keeps its places', was === (await places()));
  console.log('into a note', await drag(p, 'Zulu', 'Euro', 0.5, true));
  console.log('undo', await undo(p));
  console.log('to a canvas of a sub-page', await drag(p, 'Beta', 'Far canvas', 0.5, true));
  console.log(
    'its parts and link go along',
    await p.evaluate(() => ['b', 'b1', 'l'].map((k) => __store.boardels[k].container).join(' ')),
    '| home',
    await p.evaluate(() =>
      Object.values(__store.placements)
        .filter((x) => x.el.id === 'b')
        .map((x) => x.page + ' ' + x.home)
        .join(),
    ),
  );
  console.log('undo', await undo(p));
  console.log('back', await p.evaluate(() => ['b', 'b1', 'l'].map((k) => __store.boardels[k].container).join(' ')));
  console.log('a group to another canvas', await drag(p, 'Money', 'Next steps', 0.5, true));
  console.log(
    'group and note',
    await p.evaluate(() => __store.boardels.h.container + ' ' + __store.boardels.e.container),
  );
  console.log('a page inside a page', await drag(p, 'Details', 'Extras', 0.5, true));
  // 5. a move into a closed branch opens it
  await fold('Dangers');
  console.log('opens', await drag(p, 'Zulu', 'Dangers', 0.5, true));
  // an item goes to another canvas, and the rows of a list keep their own order
  await changed(p, () =>
    p.evaluate(() => {
      const S = __store,
        item = (ref, name) => ({ topic: 't1', kind: 'control', ref, name, status: 'not checked' });
      S.items = { k1: item('K1', 'Lock'), k2: item('K2', 'Key'), k3: item('K3', 'Alarm') };
      S.layout.t1_c2_k1 = { topic: 't1', item: 'k1', container: 'c2', x: 40, y: 40, by: 'you' };
      S.containers.c4 = { topic: 't1', name: 'Controls', kind: 'list', filter: { kind: 'control' } };
      S.pages.p3 = { ...S.pages.p3, containers: ['c4'] };
      ['items', 'layout', 'containers', 'pages'].forEach(__emit);
    }),
  );
  console.log('row', await drag(p, 'Alarm', 'Key', 0.1, true));
  console.log('list order', await p.evaluate(() => __store.containers.c4.order.join(' ')));
  await changed(p, async () => {
    const line = p.locator('.olRow:has(+ ul .olRow)', { hasText: 'Far canvas' }).locator('+ ul .olGrip').first(),
      to = await row(p, 'Next steps').boundingBox();
    await line.scrollIntoViewIfNeeded();
    const g = await line.boundingBox();
    await p.mouse.move(g.x + g.width / 2, g.y + g.height / 2);
    await p.mouse.down();
    await p.mouse.move(to.x + 60, to.y + to.height / 2, { steps: 4 });
    await p.mouse.up();
  });
  console.log(
    'item moved',
    await p.evaluate(() =>
      Object.values(__store.layout)
        .map((l) => l.item + ' ' + l.container)
        .join(),
    ),
  );
  // with contains links, a move changes one link: the note stays in the other notes that hold it
  const links = () =>
    p.evaluate(() =>
      Object.values(__store.placements)
        .filter((x) => x.in)
        .map((x) => x.in + '>' + x.el.id)
        .sort()
        .join(' '),
    );
  await changed(p, () =>
    p.evaluate(() => {
      const S = __store,
        link = (inn, id, at) =>
          (S.placements['pt-' + inn + '-' + id] = {
            topic: 't1',
            in: inn,
            el: { c: 'boardels', id },
            at,
            createdAt: 1,
          });
      S.topics.t1.ctnLinks = true;
      link('b', 'b1', 0);
      link('d', 'b1', 0);
      ['topics', 'placements'].forEach(__emit);
    }),
  );
  console.log('links', await links());
  console.log('put inside', await press(p, 'Zulu', 'Move inside'), '|', await links());
  await p.locator('.edLine:text-is("Beta one")').first().focus();
  console.log('taken out of one', await changed(p, () => p.keyboard.press('Alt+ArrowLeft')), '|', await links());
  await undo(p);
  console.log('undo', await links());
  console.log('no parent written', await p.evaluate(() => __store.boardels.z.parent || 'none'));
  // and the levels go by depth
  console.log('level names', (await p.$$eval('.olLevels button', (x) => x.map((e) => e.textContent))).join(', '));
  console.log('1 level', await level('1 level'));
  console.log('2 levels', await level('2 levels'));
  console.log('3 levels', await level('3 levels'));
  console.log('all levels', await level('All levels'));
  await ctx.close();

  // 6. a phone: a tap types and shows the buttons under the line, big enough; the words are saved before the move
  const m = await start({ width: 390, height: 844 }, true);
  await m.p.tap('.edLine:text-is("Beta")');
  await m.p.waitForSelector('.pagetree .edBox');
  await settle(m.p);
  const box = await m.p.$$eval('.olRow:focus-within :is(.olMv,.olGrip,.edMore)', (x) =>
    x.map((e) => Math.min(e.getBoundingClientRect().width, e.getBoundingClientRect().height) >= 44),
  );
  console.log('phone buttons', box.length, box.every(Boolean));
  await m.p.fill('.pagetree .edBox', 'Better');
  console.log(
    'typed, then moved',
    await changed(m.p, async () => {
      await m.p.tap('.olRow:focus-within [aria-label^="Move up"]');
      await m.p.waitForFunction(() => __store.boardels.b.text === 'Better');
      await m.p.waitForFunction(() => __store.placements['pl-p1-b'].at !== 1);
    }),
  );
  console.log('fits', await m.p.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  console.log('errors', errs.join(' | ') || 'none');
  await b.close();
})();
