// spec/12 integrity rule 7: one write path. A feature's own record check and guard apply to every save. A
// many-record change with one bad step writes nothing. A delete takes what depends on it, with one Undo.
const OUT = require('./pw.cjs').out;
const { chromium, loaded } = require('./pw.cjs');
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
  await p.goto('file://' + OUT + '/index.html#overview');
  await loaded(p);
  await p.evaluate(() => {
    const S = __store;
    S.items.g1 = { topic: 't1', kind: 'term', name: 'Alpha' };
    S.items.g2 = { topic: 't1', kind: 'term', name: 'Beta' };
    S.items.g3 = { topic: 't1', kind: 'term', name: 'Gamma' };
    S.relations = S.relations || {};
    S.relations.gr1 = { topic: 't1', from: 'g2', to: 'g3', label: 'maps to', status: 'my link' };
    S.relations.gr2 = { topic: 't1', from: 'g1', to: 'g3', label: 'maps to', status: 'my link' };
    ['items', 'relations'].forEach(__emit);
  });
  await p.goto('file://' + OUT + '/index.html#data');
  await p.waitForFunction(() => document.body.innerText.includes('Gamma'));
  const tryIt = (fn, arg) =>
    p.evaluate(fn, arg).then(
      () => 'saved',
      (e) => 'refused: ' + e.message.split('\n')[0].replace(/^.*Error: /, ''),
    );
  // 1. a feature's own record check applies to a single save
  await p.evaluate(() =>
    __gw.gw.schema('items', (o) => {
      if (o.name === 'Forbidden') throw new Error('That name is not allowed here.');
    }),
  );
  console.log(
    'schema',
    await tryIt(() => __gw.gw.put('items', 'g9', { topic: 't1', kind: 'term', name: 'Forbidden' })),
  );
  console.log('schema kept out', await p.evaluate(() => !__store.items.g9));
  // 2. a guard sees who writes, and refuses a guest's delete. The route is not 'guest', which named sharing guards.
  await p.evaluate(() =>
    __gw.gw.guard((w) => {
      if (w.kind === 'del' && w.opts.route === 'visitor') throw new Error('A guest cannot delete.');
    }),
  );
  console.log('guard', await tryIt(() => __gw.gw.del('items', 'g1', { by: 'p7', route: 'visitor' })));
  console.log('guard kept', await p.evaluate(() => !!__store.items.g1));
  // 3. a many-record change whose second step is bad writes nothing
  console.log(
    'many',
    await tryIt(() =>
      __gw.gw.run(
        [
          {
            set: 'data/users/u1/rb/items/g5',
            data: { topic: 't1', kind: 'term', name: 'Fine' },
            undo: { del: 'data/users/u1/rb/items/g5' },
          },
          {
            set: 'data/users/u1/rb/items/g6',
            data: { topic: 't1', kind: 'term', name: 'Bad', url: 'javascript:alert(1)' },
            undo: { del: 'data/users/u1/rb/items/g6' },
          },
        ],
        'Two items',
      ),
    ),
  );
  console.log('many wrote nothing', await p.evaluate(() => !__store.items.g5 && !__store.items.g6));
  // 4. deleting an item takes its links with it, as one change with one Undo
  await p.evaluate(() =>
    __gw.gw.cascade('items', (id) =>
      Object.entries(__store.relations)
        .filter(([, r]) => r.from === id || r.to === id)
        .map(([k]) => ['relations', k]),
    ),
  );
  console.log('cascade', await tryIt(() => __gw.gw.del('items', 'g2')));
  console.log(
    'cascade removed',
    await p.evaluate(() => [!__store.items.g2, !__store.relations.gr1, !!__store.relations.gr2].join(' ')),
  );
  // the recycle bin keeps one copy of each record the change removed
  console.log(
    'cascade binned',
    await p.evaluate(() =>
      Object.keys(__store.bin || {})
        .map((k) => k.split('.')[1])
        .sort()
        .join(' '),
    ),
  );
  await p.evaluate(() => __gw.undo());
  console.log(
    'undo emptied bin',
    (await p.evaluate(() =>
      Object.keys(__store.bin || {})
        .map((k) => k.split('.')[1])
        .sort()
        .join(' '),
    )) === '',
  );
  console.log('undo restored', await p.evaluate(() => [!!__store.items.g2, !!__store.relations.gr1].join(' ')));
  console.log(
    'layer',
    await p.evaluate(() =>
      [__gw.gw.layerOf('items'), (__gw.gw.layer('layout', 'presentation'), __gw.gw.layerOf('layout'))].join(' '),
    ),
  );
  console.log('errors', errs.length ? errs.join(' | ') : 'none');
  await b.close();
})().catch((e) => {
  console.log('CRASH', e.message);
  process.exit(1);
});
