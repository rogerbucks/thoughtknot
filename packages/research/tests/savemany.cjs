// spec/12 integrity rule 3 for a change of many records, such as a drag of several notes: the stored copies are read
// first. A newer one is merged or refuses the change. Also a first place on the canvas, and the person's settings.
const { chromium, settle, out: OUT } = require('./pw.cjs');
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
  const p = await b.newPage({ viewport: { width: 1280, height: 900 } });
  p.on('pageerror', (e) => errs.push(e.message));
  await p.goto('file://' + OUT + '/index.html#data');
  await settle(p);
  await p.waitForFunction(() => __subs.ready());
  await p.evaluate(() => {
    window.B = 'data/users/u1/rb/boardels/';
    window.note = (id, more) =>
      Object.assign({ topic: 't1', type: 'note', container: 'main', text: 'Note ' + id, x: 1, y: 1, rev: 3 }, more);
    window.put3 = () => {
      __store.boardels = { n1: note('n1'), n2: note('n2'), n3: note('n3') };
      __emit('boardels');
    };
    const old = (id) => ({ set: B + id, data: note(id) });
    window.move = (id, x) => ({ upd: B + id, data: { x, y: x, updatedAt: 500 }, undo: old(id) });
    window.drop = (id) => ({ del: B + id, undo: old(id) });
    window.run = (ops) =>
      __ver.runOps(ops, 'Move').then(
        (log) => {
          window.log = log;
          return 'saved';
        },
        (e) => 'refused: ' + e.message,
      );
    window.els = () =>
      Object.keys(__store.boardels)
        .map((k) => [k, __store.boardels[k].text, __store.boardels[k].x, 'rev ' + __store.boardels[k].rev].join(' '))
        .join(', ');
  });
  const start = async () => {
    await p.evaluate(() => put3());
    await settle(p);
  };
  await start();
  console.log(
    'other field changed elsewhere:',
    await p.evaluate(() => {
      Object.assign(__store.boardels.n1, { text: 'Edited there', rev: 8 });
      return run([move('n1', 50), move('n2', 60)]);
    }),
    '|',
    await p.evaluate(() => els()),
  );
  await settle(p);
  console.log(
    'its Undo keeps that edit:',
    await p.evaluate(() =>
      __ver.undoOps(log).then(
        () => els(),
        (e) => e.message,
      ),
    ),
  );
  await start();
  console.log(
    'same field changed elsewhere:',
    await p.evaluate(() => {
      Object.assign(__store.boardels.n1, { x: 900, rev: 8 });
      return run([move('n2', 60), move('n1', 50)]);
    }),
    '|',
    await p.evaluate(() => els()),
  );
  await start();
  console.log(
    'deleted after an edit elsewhere:',
    await p.evaluate(() => {
      Object.assign(__store.boardels.n3, { text: 'Edited there', rev: 8 });
      return run([drop('n3')]);
    }),
    '| in the bin:',
    await p.evaluate(() =>
      Object.values(__store.bin || {})
        .map((x) => x.data.text)
        .join(', '),
    ),
  );
  // two quick drags from this page, before the store has shown the first
  await start();
  console.log(
    'two quick drags:',
    await p.evaluate(async () => {
      const a = run([move('n1', 50), move('n2', 50)]),
        c = run([move('n1', 70), move('n2', 70)]);
      return [await a, await c].join(' ');
    }),
    '|',
    await p.evaluate(() => els()),
  );
  // an Undo reads the stored copies too: an edit this page has not seen yet is not written over
  await start();
  console.log(
    'Undo over an edit not seen yet:',
    await p.evaluate(async () => {
      await run([move('n1', 50)]);
      Object.assign(__store.boardels.n1, { text: 'Edited there', rev: 9, updatedAt: 900 });
      return __ver.undoOps(log).then(
        () => 'undone',
        (e) => e.message,
      );
    }),
    '|',
    await p.evaluate(() => __store.boardels.n1.text),
  );
  // words saved a moment before a move are not taken back by the Undo of the move
  await start();
  console.log(
    'words, then a move, then Undo:',
    await p.evaluate(async () => {
      const words = __rb.patch('boardels', 'n1', { text: 'New words' });
      await Promise.all([words, run([move('n1', 50)])]);
      await __ver.undoOps(log);
      return [__store.boardels.n1.text, __store.boardels.n1.x].join(' ');
    }),
  );
  // a place this page would give an item, when another window has just stored one
  await p.evaluate(() => {
    __store.layout = { t1_i1: { topic: 't1', item: 'i1', container: 'main', x: 777, y: 7, by: 'you', rev: 2 } };
  });
  await p.goto('file://' + OUT + '/index.html#map');
  await settle(p);
  console.log('a place moved by hand elsewhere stays:', await p.evaluate(() => __store.layout.t1_i1.x));
  // an item and its place are deleted together, and this page hears of the place first
  await p.evaluate(() => {
    __store.items.i9 = { topic: 't1', kind: 'term', name: 'Short-lived', status: 'not checked' };
    __store.layout.t1_i9 = { topic: 't1', item: 'i9', container: 'main', x: 300, y: 300, by: 'you', rev: 1 };
    ['layout', 'items'].forEach(__emit);
  });
  await settle(p);
  await p.evaluate(() => {
    delete __store.items.i9;
    delete __store.layout.t1_i9;
    __emit('layout');
  });
  await settle(p);
  console.log('a deleted item gets no new place:', await p.evaluate(() => !__store.layout.t1_i9));
  await p.evaluate(() => __emit('items'));
  await settle(p);
  // settings changed on another device stay when one is changed here
  await p.evaluate(() => {
    __store['data/users/u1'].settings = { theme: 'dark', spacing: 'wide', updatedAt: 5 };
    __set.saveUser({ links: 'underline' });
  });
  await settle(p);
  console.log(
    'settings:',
    await p.evaluate(() => {
      const s = __store['data/users/u1'].settings;
      return [s.theme, s.spacing, s.links].join(' ');
    }),
  );
  // notes kept with the items (one store): a change of many still finds a newer copy, few or many at a time
  await p.evaluate(() => {
    __store.boardels = {};
    for (let i = 0; i < 25; i++) __store.boardels['m' + i] = note('m' + i);
    __emit('boardels');
  });
  await settle(p);
  await p.evaluate(() => __onem.run('t1'));
  await settle(p);
  const kept = (from, to) =>
    p.evaluate(
      async ([from, to]) => {
        const id = 'm' + (to - 1);
        Object.assign(__store.items[id], { text: 'Edited there', rev: __store.items[id].rev + 5 });
        const ops = [];
        for (let i = from; i < to; i++) ops.push(move('m' + i, 53));
        const r = await run(ops);
        return [r, __store.items[id].text, __store.items[id].x, Object.keys(__store.boardels).length].join(' ');
      },
      [from, to],
    );
  console.log('one store, 3 notes:', await kept(0, 3));
  await settle(p);
  console.log('one store, 22 notes:', await kept(3, 25));
  console.log('errors', errs.length ? errs.join(' | ') : 'none');
  await b.close();
})();
