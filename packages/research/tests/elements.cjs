// spec/36 migration step 6. Notes and items are one thing: an element. Giving a note a kind turns it into an item in
// place, keeping its id, spot, links and placements, as one change with Undo. The new item is never official.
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
    Object.assign(S.items, { ei1: { topic: 't1', kind: 'term', ref: 'T7', name: 'Old term' } });
    S.containers = S.containers || {};
    S.containers.ec1 = { topic: 't1', name: 'Ideas', kind: 'board', filter: {} };
    S.boardels = S.boardels || {};
    S.boardels.en1 = {
      topic: 't1',
      type: 'note',
      container: 'ec1',
      text: 'Cloud rules\nWhy they matter here',
      x: 30,
      y: 60,
      by: 'you',
      createdAt: '2026-01-02T00:00:00Z',
    };
    S.boardels.en2 = { topic: 't1', type: 'note', container: 'ec1', text: 'Plain', x: 300, y: 60, by: 'you' };
    S.boardels.el1 = { topic: 't1', type: 'link', container: 'ec1', from: 'en1', to: 'ei1', label: 'about' };
    S.layout = S.layout || {};
    S.layout.t1_ec1_ei1 = { topic: 't1', item: 'ei1', container: 'ec1', x: 90, y: 200 };
    S.pages = S.pages || {};
    S.pages.ep1 = { topic: 't1', name: 'Main', parent: '', at: 1, containers: ['ec1'] };
    ['items', 'containers', 'boardels', 'layout', 'pages'].forEach(__emit);
  });
  await p.waitForFunction(() => __store.pages && __store.pages.ep1);
  await p.evaluate(() => __plf.auto('t1', true));
  await p.waitForFunction(() => (__store.placements || {})['pl-ep1-en1']);
  const state = () =>
    p.evaluate(() => {
      const S = __store,
        it = S.items.en1,
        n = S.boardels.en1,
        lo = S.layout.t1_ec1_en1,
        pl = Object.values(S.placements || {})
          .filter((x) => x.el.id === 'en1')
          .map((x) => x.page + ':' + x.el.c);
      return [
        n ? 'note:' + n.text.split('\n')[0] : 'no note',
        it ? 'item:' + [it.kind, it.ref, it.name, it.note, it.status, it.createdAt].join('|') : 'no item',
        lo ? 'spot:' + lo.x + ',' + lo.y : 'no spot',
        'link:' + (S.boardels.el1 ? S.boardels.el1.from + '>' + S.boardels.el1.to : 'gone'),
        'placed:' + (pl.join(',') || 'none'),
      ].join(' ');
    });
  // 1. a note and an item read the same way
  console.log(
    'read',
    await p.evaluate(() =>
      ['en1', 'ei1', 'nope']
        .map((id) => {
          const e = __elm.of(id);
          return e ? id + '=' + (e.kind || '-') + ':' + e.text.split('\n')[0] : id + '=none';
        })
        .join(' '),
    ),
  );
  console.log('before', await state());
  // 2. giving it a kind keeps the id, spot, link and placement, and it is not checked
  await p.evaluate(() => __elm.give('en1', 'term'));
  await p.waitForFunction(() => __store.items.en1 && !__store.boardels.en1);
  console.log('given', await state());
  await p.waitForFunction(() => (__elm.of('en1') || {}).kind === 'term');
  console.log('reads as', await p.evaluate(() => __elm.of('en1').kind + ':' + __elm.of('en1').text));
  // 3. Undo puts the note back as it was
  await p.evaluate(() => __elm.undo());
  await p.waitForFunction(() => !__store.items.en1 && __store.boardels.en1);
  await p.waitForFunction(() => (__elm.of('en1') || {}).kind === '');
  console.log('undone', await state());
  // 4. once the item has changed, for example by a Confirm, Undo leaves it alone
  await p.evaluate(() => __elm.give('en1', 'term'));
  await p.waitForFunction(() => (__elm.of('en1') || {}).kind === 'term');
  await p.evaluate(() => __gw.gw.patch('items', 'en1', { status: 'official' }));
  await p.waitForFunction(() => (__elm.of('en1') || {}).status === 'official');
  console.log('after a change', await p.evaluate(() => __elm.undo()), await state());
  // 5. only a note can be given a kind, and only a kind the workspace knows
  const tryIt = (fn) =>
    p.evaluate(fn).then(
      () => 'saved',
      (e) => 'refused: ' + e.message.split('\n')[0].replace(/^.*Error: /, ''),
    );
  console.log('an item', await tryIt(() => __elm.give('ei1', 'term')));
  console.log('a link', await tryIt(() => __elm.give('el1', 'term')));
  console.log('bad kind', await tryIt(() => __elm.give('en2', 'poster')));
  console.log('plain stays', await p.evaluate(() => (__store.boardels.en2 ? 'note' : 'gone')));
  console.log('errors', errs.join(' | ') || 'none');
  await b.close();
})();
