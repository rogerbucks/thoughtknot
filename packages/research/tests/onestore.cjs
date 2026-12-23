// Page model step 3, stage 2: notes move into the items store and back, and every view shows the same.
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
  const ctx = await b.newContext({ viewport: { width: 1280, height: 800 } });
  const p = await ctx.newPage();
  p.on('pageerror', (e) => errs.push(e.message));
  p.on('console', (m) => {
    if (m.type() === 'error') errs.push(m.text());
  });
  await p.addInitScript(() => localStorage.setItem('rb.guide', '1'));
  await p.goto('file://' + OUT + '/index.html#overview');
  await loaded(p);
  await p.evaluate(() => {
    const S = __store,
      note = (text, x, y) => ({ topic: 't1', type: 'note', container: 'main', text, x, y, by: 'you' });
    S.items = { i1: { topic: 't1', kind: 'framework', name: 'Plan', status: 'not checked' } };
    S.boardels = {
      a: Object.assign(note('First idea', 60, 60), { w: 220, color: 'yellow' }),
      b: note('Second idea', 400, 60),
      l1: { topic: 't1', type: 'link', container: 'main', from: 'a', to: 'i1', label: 'explains', by: 'you' },
    };
    S.layout = { t1_i1: { topic: 't1', item: 'i1', x: 60, y: 300 } };
    S.comments = { m1: { topic: 't1', target: 'a', text: 'Check this', by: 'you' } };
    ['items', 'boardels', 'layout', 'comments'].forEach(__emit);
  });
  await p.evaluate(() => (location.hash = '#map'));
  await p.waitForSelector('svg.board .drag[data-id="b"]');
  await settle(p);
  const where = () =>
    p.evaluate(() => {
      const S = __store,
        sides = (c) =>
          Object.keys(S[c] || {})
            .filter((k) => S[c][k].type === 'note')
            .sort()
            .join('+') || '-';
      return `boardels ${sides('boardels')} items ${sides('items')} flag ${!!S.topics.t1.oneStore}`;
    });
  const seen = () =>
    p.evaluate(() =>
      [
        __onem.counts('t1'),
        [...document.querySelectorAll('svg.board .drag')]
          .map((g) => g.getAttribute('data-id'))
          .sort()
          .join(','),
      ].join(' | '),
    );
  const before = await seen();
  console.log('before', await where(), '|', before);

  // the move
  console.log('moved', await p.evaluate(() => __onem.run('t1')));
  await settle(p);
  console.log('after', await where(), '|', (await seen()) === before ? 'the same on screen' : await seen());
  console.log(
    'the record is the same',
    await p.evaluate(() => {
      const a = __store.items.a;
      return [a.text, a.x, a.y, a.w, a.color, a.kind === undefined].join();
    }),
  );

  // after the move, saves of a note go to the items store
  // after the move, saves of a note go to the items store
  const to = (id, how, data) =>
    p.evaluate(([id, how, data]) => __one.to({ home: 'p', id }, how, data), [id, how, data]);
  console.log('a save of a note goes to', await to('a', 'update', { x: 1 }));
  console.log('a new note goes to', await to('n9', 'set', { topic: 't1', type: 'note', text: 'x' }));
  console.log('a link stays', await to('l9', 'set', { topic: 't1', type: 'link' }));
  const q = await p.$eval('svg.board .drag[data-id="b"]', (g) => {
    const r = g.getBoundingClientRect();
    return { x: r.left + 40, y: r.top + 12 };
  });
  await p.mouse.move(q.x, q.y);
  await p.mouse.down();
  await p.mouse.move(q.x + 20, q.y + 20, { steps: 3 });
  await p.keyboard.down('Control');
  await p.mouse.move(q.x + 60, q.y + 40, { steps: 3 });
  await p.mouse.up();
  await p.keyboard.up('Control');
  await p.waitForFunction(() => __store.items.b.x === 460);
  await settle(p);
  console.log('a drag saves the note in items', await where());

  // giving a moved note a kind keeps one record, now an item
  await p.evaluate(() => __elm.give('a', 'term'));
  await p.waitForFunction(() => __store.items.a && __store.items.a.kind === 'term');
  await settle(p);
  console.log('given a kind', await where(), '| item', await p.evaluate(() => __store.items.a.name));
  await p.evaluate(() => __elm.undo());
  await p.waitForFunction(() => __store.items.a && __store.items.a.type === 'note' && !__store.items.a.kind);
  await settle(p);
  console.log('its Undo', await where());

  // a change of many notes at once reads the lists as the app sees them, so a clash with another window is found
  await p.evaluate(async () => {
    for (let i = 0; i < 22; i++)
      await __gw.gw.put('boardels', 'm' + i, {
        topic: 't1',
        type: 'note',
        container: 'main',
        text: 'Many ' + i,
        x: 40 * i,
        y: 500,
      });
  });
  await p.waitForFunction(() => Object.keys(__store.items).filter((k) => /^m\d/.test(k)).length === 22);
  await settle(p);
  // another window has just changed one of them, and this window has not heard yet
  await p.evaluate(() => {
    window.__seen = JSON.parse(JSON.stringify(__store.items));
    const m = __store.items.m3;
    __store.items.m3 = { ...m, color: 'red', rev: (m.rev || 0) + 5, updatedAt: Date.now() + 1000 };
  });
  const many = await p.evaluate(() => {
    const base = 'data/users/u1/rb/boardels/';
    return __gw.gw
      .run(
        Object.keys(__store.items)
          .filter((k) => /^m\d/.test(k))
          .map((k) => ({ upd: base + k, data: { color: 'blue' }, undo: { set: base + k, data: __seen[k] } })),
        'Colour many notes',
      )
      .then(
        () => 'saved',
        (e) => 'refused: ' + e.message,
      );
  });
  await settle(p);
  console.log(
    'many notes at once, one changed elsewhere',
    many,
    '· that one is',
    await p.evaluate(() => __store.items.m3.color),
    '|',
    await where().then((w) => w.replace(/\+m\d+/g, '').replace(/m\d+\+?/g, '')),
  );
  await p.evaluate(async () => {
    for (let i = 0; i < 22; i++) await __gw.gw.del('boardels', 'm' + i);
  });
  await p.waitForFunction(() => !Object.keys(__store.items).some((k) => /^m\d/.test(k)));
  await settle(p);

  // the way back, then the move again
  const counts = await p.evaluate(() => __onem.counts('t1'));
  console.log('back', await p.evaluate(() => __onem.run('t1', true)));
  await settle(p);
  console.log(
    'after the way back',
    await where(),
    '| counts kept',
    (await p.evaluate(() => __onem.counts('t1'))) === counts,
  );
  console.log('again', await p.evaluate(() => __onem.run('t1')), await where());
  console.log('and once more changes nothing', await p.evaluate(() => __onem.run('t1')));
  // a way back cut off halfway, after a reload: note a went back, note b did not. Recovery puts it as it was.
  await p.evaluate(() => {
    const S = __store,
      P = 'data/users/u1/rb/',
      t = { ...S.topics.t1 },
      a = { ...S.items.a },
      b = { ...S.items.b },
      flag = { oneStore: false, updatedAt: 777, rev: (t.rev || 0) + 1 },
      shift = (id, o) => [
        { set: P + 'boardels/' + id, data: o, undo: { del: P + 'boardels/' + id }, check: true, phys: 1 },
        { del: P + 'items/' + id, undo: { set: P + 'items/' + id, data: o }, phys: 1 },
      ];
    S.journal = {
      jback: { label: 'Keep notes apart from items again', parts: 1, state: 'running', at: 2 },
      jback_0: {
        job: 'jback',
        n: 0,
        ops: [{ upd: P + 'topics/t1', data: flag, undo: { set: P + 'topics/t1', data: t } }].concat(
          shift('a', a),
          shift('b', b),
        ),
      },
    };
    Object.assign(S.topics.t1, flag);
    S.boardels.a = a;
    delete S.items.a;
    ['topics', 'boardels', 'items'].forEach(__emit);
    return __rb.recover();
  });
  await p.waitForFunction(() => !(__store.journal && __store.journal.jback));
  await settle(p);
  console.log(
    'a cut-off way back is undone',
    await where(),
    '| counts kept',
    (await p.evaluate(() => __onem.counts('t1'))) === counts,
  );
  console.log(errs.length ? 'errors: ' + errs.join(' | ') : 'no page errors');
  await b.close();
})();
