// spec/12 integrity rule 12: an Undo never writes over a later change. When a record it would put back was edited,
// confirmed, made again or deleted since, nothing is undone and the person is told why.
const OUT = require('./pw.cjs').out;
const { chromium, loaded, settle } = require('./pw.cjs');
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
    ['u2', 'u3', 'u5', 'u6'].forEach((id, i) => {
      __store.items[id] = { topic: 't1', kind: 'term', name: 'Term ' + (i + 2), rev: 1 };
    });
    __emit('items');
  });
  await p.waitForFunction(() => __ver && __gw);
  const P = 'data/users/u1/rb/items/';
  // runs a change and keeps its log in the page, then waits until the page has the change back
  const run = (ops, seen) =>
    p
      .evaluate(([ops]) => __ver.runOps(ops, 'Test change').then((log) => (window.__log = log).length), [ops])
      .then(() => p.waitForFunction(seen));
  const undo = () =>
    p.evaluate(() =>
      __ver.undoOps(window.__log).then(
        () => 'undone',
        (e) => 'refused: ' + e.message,
      ),
    );
  const item = (id) =>
    p.evaluate(
      (id) =>
        JSON.stringify(__store.items[id] ? __store.items[id].name + '/' + (__store.items[id].status || '') : null),
      id,
    );
  // 1. an item made and then confirmed stays when its making is undone
  await run(
    [{ set: P + 'u1', data: { topic: 't1', kind: 'term', name: 'Made' }, undo: { del: P + 'u1' } }],
    () => !!__store.items.u1,
  );
  await p.evaluate(() => __gw.gw.patch('items', 'u1', { status: 'official' }));
  await p.waitForFunction(() => (__store.items.u1 || {}).status === 'official');
  await settle(p);
  console.log('confirmed since', await undo(), await item('u1'));
  // 2. an edit nobody touched since is undone
  await run(
    [
      {
        upd: P + 'u2',
        data: { name: 'Renamed' },
        undo: { set: P + 'u2', data: { topic: 't1', kind: 'term', name: 'Term 2', rev: 1 } },
      },
    ],
    () => (__store.items.u2 || {}).name === 'Renamed',
  );
  await settle(p);
  console.log('untouched edit', await undo(), await item('u2'));
  // 3. an edit someone else changed again since stays
  await run(
    [
      {
        upd: P + 'u3',
        data: { name: 'Mine' },
        undo: { set: P + 'u3', data: { topic: 't1', kind: 'term', name: 'Term 3', rev: 1 } },
      },
    ],
    () => (__store.items.u3 || {}).name === 'Mine',
  );
  await p.evaluate(() => {
    Object.assign(__store.items.u3, { name: 'Theirs', rev: 9 });
    __emit('items');
  });
  await settle(p);
  console.log('edited since', await undo(), await item('u3'));
  // 4. a delete stays undone-proof once the record was made again
  await run(
    [{ del: P + 'u5', undo: { set: P + 'u5', data: { topic: 't1', kind: 'term', name: 'Term 5', rev: 1 } } }],
    () => !__store.items.u5,
  );
  await p.evaluate(() => {
    __store.items.u5 = { topic: 't1', kind: 'term', name: 'New 5', rev: 7 };
    __emit('items');
  });
  await settle(p);
  console.log('made again since', await undo(), await item('u5'));
  // 5. an edit to a record deleted since does not bring it back
  await run(
    [
      {
        upd: P + 'u6',
        data: { name: 'Six' },
        undo: { set: P + 'u6', data: { topic: 't1', kind: 'term', name: 'Term 6', rev: 1 } },
      },
    ],
    () => (__store.items.u6 || {}).name === 'Six',
  );
  await p.evaluate(() => {
    delete __store.items.u6;
    __emit('items');
  });
  await settle(p);
  console.log('deleted since', await undo(), await item('u6'));
  // 6. the places a map's first open gives its items are the app's own, so there is nothing to undo
  const placed = () => p.evaluate(() => Object.values(__store.layout || {}).filter((l) => l.by === 'auto').length);
  const before = await placed();
  await p.goto('file://' + OUT + '/index.html#map-tt1');
  await p.waitForFunction((n) => Object.values(__store.layout || {}).filter((l) => l.by === 'auto').length > n, before);
  await settle(p);
  console.log(
    'first places are no step',
    await p.evaluate(() => document.getElementById('tkUndo').getAttribute('aria-disabled')),
  );
  console.log('errors', errs.length ? errs.join(' | ') : 'none');
  await b.close();
})().catch((e) => {
  console.log('CRASH', e.message);
  process.exit(1);
});
