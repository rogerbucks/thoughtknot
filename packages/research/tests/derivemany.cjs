// Derived notes from several notes, an item, a section and a whole page (spec/29), and the Obsidian hold on them.
const { chromium, out: OUT, settle } = require('./pw.cjs');
const fs = require('fs');
(async () => {
  fs.writeFileSync(
    OUT + '/index.html',
    fs
      .readFileSync(require('path').join(__dirname, '..', 'app', 'index.html'), 'utf8')
      .replace('<script>', '<script src="mock.js"></script><script>'),
  );
  const b = await chromium.launch({ executablePath: process.env.CHROME || undefined });
  const p = await b.newPage({ viewport: { width: 1440, height: 900 } });
  const errs = [];
  p.on('pageerror', (e) => errs.push(e.message));
  p.on('console', (m) => {
    if (m.type() === 'error') errs.push(m.text());
  });
  await p.addInitScript(() => localStorage.setItem('rb.guide', '1'));
  await p.goto('file://' + OUT + '/index.html#overview');
  await p.waitForFunction(() => /^#overview-t/.test(location.hash) && !!document.querySelector('#tkTop'));
  await p.evaluate(() => {
    // Claude's answer names every source it was given, and how much text came with it
    window.__answers = [
      [
        'You derive a short piece of writing',
        (t) => {
          window.__srcs = JSON.parse(/\nSources: (\[.*\])\n/.exec(t)[1]);
          return JSON.stringify({ text: 'Made from ' + window.__srcs.map((s) => s.id).join(' + ') });
        },
      ],
    ];
    const S = __store,
      note = (text, x, y) => ({ topic: 't1', type: 'note', container: 'c0', text, x, y, by: 'you' });
    S.items = {
      i2: {
        topic: 't1',
        kind: 'document',
        ref: 'D2',
        name: 'ISO 27001',
        definition: 'Security management.',
        owner: 'ISO',
        props: { clauses: 93 },
      },
      i3: { topic: 't1', kind: 'document', ref: 'D3', name: 'Vault policy', obsidian: { at: 1, fields: ['note'] } },
    };
    S.containers = {
      c0: { topic: 't1', name: 'Security canvas', kind: 'board', filter: {} },
      c1: { topic: 't1', name: 'Documents', kind: 'table', filter: { kind: 'document' } },
      c2: { topic: 't1', name: 'Empty canvas', kind: 'board', filter: {} },
    };
    S.layout = { t1_c0_i2: { topic: 't1', item: 'i2', container: 'c0', x: 700, y: 120 } };
    S.boardels = {
      n1: note('Cost falls by 30%.', 60, 120),
      n2: note('Staff need training.', 60, 300),
      n3: note('Buy backup space.', 400, 120),
    };
    S.pages = {
      p1: { topic: 't1', name: 'Security', containers: ['c0', 'c1'], at: 1 },
      p2: { topic: 't1', name: 'Bare', containers: ['c2'], at: 2 },
    };
    ['items', 'containers', 'layout', 'boardels', 'pages'].forEach(__emit);
  });
  await settle(p);
  await p.evaluate(() => (location.hash = '#pages-tt1-pp1'));
  await p.waitForSelector('#view svg.board .drag[data-id="n3"]');
  await settle(p);

  const made = () =>
    p.evaluate(() =>
      Object.entries(__store.boardels)
        .filter(([, e]) => e.der)
        .map(([id, e]) => ({ id, ...e })),
    );
  const newest = async () => (await made()).sort((a, c) => c.createdAt - a.createdAt)[0];
  const links = (id) =>
    p.evaluate(
      (i) =>
        Object.values(__store.boardels)
          .filter((e) => e.type === 'link' && e.from === i)
          .map((e) => e.to)
          .sort()
          .join(),
      id,
    );
  const sources = () => p.$$eval('#dersrcs li', (x) => x.map((e) => e.querySelector('span').textContent).join('; '));
  // what comes from Obsidian goes to Claude only after the person's OK (heldask has the question itself)
  const send = () => p.click('dialog.heldask[open] button:text-is("Send this time")');
  const make = async (recipe, held) => {
    const n = (await made()).length;
    await p.selectOption('#derrec', recipe);
    await p.click('#dermake');
    if (held) await send();
    await p.waitForFunction((k) => Object.values(__store.boardels).filter((e) => e.der).length > k, n);
    await settle(p);
    return newest();
  };
  const show = async (d) =>
    [d.text.split('\n')[0], d.container, d.der.state, 'links ' + ((await links(d.id)) || 'none')].join(' | ');
  const states = () => p.$$eval('#view tr[data-der]', (x) => x.map((r) => r.querySelector('.pill').textContent).join());
  const command = async (label) => {
    await p.keyboard.press('Control+k');
    await p.keyboard.type(label);
    await settle(p);
    await p.keyboard.press('Enter');
    await p.waitForSelector('#dersrcs', { state: 'attached' });
  };

  // several picked notes and an item: one new note beside the first, linked to each
  const act = (ids, kind, id) =>
    p.evaluate(
      ([many, k, i]) => {
        __der.pick(many);
        return __der.act({ kind: k, id: i, svg: document.querySelector('#view svg.board') });
      },
      [ids, kind, id],
    );
  console.log('menu', await act(['n1', 'n2', 'i2'], 'note', 'n1'));
  console.log('sources', await sources());
  const many = await make('p-clevel');
  console.log('several', await show(many));
  console.log('claude saw', JSON.stringify(await p.evaluate(() => __srcs.map((s) => s.text))));
  await p.click('#toast button:text-is("Undo")');
  await p.waitForFunction(() => !Object.values(__store.boardels).some((e) => e.der));
  console.log(
    'undone',
    await p.evaluate(() => Object.values(__store.boardels).filter((e) => e.type === 'link').length),
  );

  // one item
  await act([], 'item', 'i2');
  const item = await make('p-headline');
  console.log('item', await show(item), item.fromItems.join());

  // the whole page, from the command list: it goes on the page's canvas
  await command('Derive a note from this page');
  console.log('page source', await sources());
  const page = await make('p-clevel', true);
  console.log('page', await show(page), page.fromItems.sort().join());
  const read = await p.evaluate(() => __srcs[0].text);
  console.log(
    'page text',
    /30%/.test(read),
    /ISO 27001/.test(read),
    'its own summary left out',
    !/Made from/.test(read),
  );

  // choosing sources in the dialog: add, remove, an empty page is refused
  await command('Derive a note from this page');
  console.log('already made', await p.$$eval('#derkids li', (x) => x.length));
  await p.selectOption('#deradd', 'section:c1');
  console.log('added', await sources());
  await p.click('#dersrcs button[aria-label="Remove page Security"]');
  await p.click('#dersrcs button[aria-label="Remove section Documents"]');
  console.log('none left', await p.isDisabled('#dermake'));
  await p.selectOption('#deradd', 'page:p2');
  await p.click('#dermake');
  console.log('empty', await p.textContent('#dlg .ferr'));
  await p.keyboard.press('Escape');

  // a tag filter on the page changes nothing about what was read
  await p.evaluate(() => (location.hash = '#outputs-tt1'));
  await p.waitForSelector('#view tr[data-der]');
  console.log('current', await states());
  await p.evaluate(() => {
    __store.boardels.n1.x = 900;
    __emit('boardels');
  });
  await settle(p);
  console.log('moved a note', await states());
  await p.evaluate(() => {
    __store.items.i2.owner = 'ISO and IEC';
    __emit('items');
  });
  await settle(p);
  console.log('item changed', await states());
  await p.click('#view button:has-text("Rebuild 2 out of date")');
  await send();
  await p.waitForFunction(() => /Rebuilt 2/.test(document.querySelector('#toast').textContent));
  await settle(p);
  console.log('rebuilt', await states());

  // the Obsidian hold: the page's summary read a held item, so it stays out of exports, even once detached
  const held = () => p.evaluate((ids) => ids.map((i) => __der.held(i)).join(), [item.id, page.id]);
  console.log('held item note, page note', await held());
  console.log('export', await p.evaluate(() => __der.exported('c0')));
  await p.evaluate((id) => {
    __store.boardels[id].der = null;
    __emit('boardels');
  }, page.id);
  await settle(p);
  console.log('detached', await held(), await p.evaluate(() => __der.exported('c0')));
  const vault = await p.evaluate(() => {
    const i = __store.items.i3;
    delete __store.items.i3;
    __emit('items');
    return i;
  });
  await settle(p);
  console.log('held item deleted', await held());
  await p.evaluate((i) => {
    __store.items.i3 = i;
    __store.items.i3.obsidian.shareOk = { by: 'u1', at: 2 };
    __emit('items');
  }, vault);
  await settle(p);
  console.log('cleared', await held(), await p.evaluate(() => __der.exported('c0')));

  // a deleted source is named
  await p.evaluate(() => {
    delete __store.items.i2;
    __emit('items');
  });
  await settle(p);
  console.log('deleted', await p.textContent(`#view tr[data-der="${item.id}"]`));
  console.log('errors', JSON.stringify(errs));
  await b.close();
})();
