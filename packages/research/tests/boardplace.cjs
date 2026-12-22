// spec/36 migration step 2, part 2. Board writes keep placements in step in the same change. Moving a note or
// changing a page's boards moves its placements. Remove from this page keeps the item; deleting it for good does not.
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
    Object.assign(S.items, {
      bi1: { topic: 't1', kind: 'term', name: 'Kept item' },
      bi2: { topic: 't1', kind: 'term', name: 'Gone item' },
    });
    S.containers = S.containers || {};
    S.containers.bc1 = { topic: 't1', name: 'Ideas', kind: 'board', filter: {} };
    S.containers.bc2 = { topic: 't1', name: 'Later', kind: 'board', filter: {} };
    S.boardels = S.boardels || {};
    S.boardels.bn0 = { topic: 't1', type: 'note', container: 'bc1', text: 'Old note', x: 10, y: 10, by: 'you' };
    S.layout = S.layout || {};
    S.layout.t1_bc1_bi1 = { topic: 't1', item: 'bi1', container: 'bc1', x: 90, y: 40 };
    S.pages = S.pages || {};
    S.pages.bp1 = { topic: 't1', name: 'Main', parent: '', at: 1, containers: ['bc1'] };
    S.pages.bp2 = { topic: 't1', name: 'Both', parent: '', at: 2, containers: ['bc1', 'bc2'] };
    ['items', 'containers', 'boardels', 'layout', 'pages'].forEach(__emit);
  });
  await p.waitForFunction(() => __store.pages && __store.pages.bp2);
  // every placement as page:element, with * for the element's home page
  const show = () =>
    p.evaluate(() =>
      Object.values(__store.placements || {})
        .map((x) => x.page + ':' + x.el.id + (x.home ? '*' : ''))
        .sort()
        .join(' '),
    );
  const until = (fn, arg) => p.waitForFunction(fn, arg);
  // 1. the set-up runs on its own for a workspace that has none yet
  console.log('auto', await p.evaluate(() => __plf.auto('t1', true).then((r) => r.made)));
  await until(() => Object.keys(__store.placements || {}).length > 0);
  console.log('set up', await show());
  // 2. a new note gets a placement on each page that shows its board, in the same change
  await p.evaluate(() =>
    __gw.gw.put('boardels', 'bn1', { topic: 't1', type: 'note', container: 'bc1', text: 'New', x: 0, y: 0 }),
  );
  await until(() => (__store.placements || {})['pl-bp2-bn1']);
  console.log('new note', await show());
  // 3. moving the note to a board only the second page shows drops its first-page placement
  await p.evaluate(() => __gw.gw.patch('boardels', 'bn1', { container: 'bc2' }));
  await until(() => !(__store.placements || {})['pl-bp1-bn1']);
  console.log('moved', await show());
  // 4. a page that starts showing a board gets placements for what is on it
  await p.evaluate(() => __gw.gw.patch('pages', 'bp1', { containers: ['bc1', 'bc2'] }));
  await until(() => (__store.placements || {})['pl-bp1-bn1']);
  console.log('page board', await show());
  // 5. an item brought onto a board gets placements too
  await p.evaluate(() =>
    __gw.gw.put('layout', 't1_bc2_bi2', { topic: 't1', item: 'bi2', container: 'bc2', x: 5, y: 5 }),
  );
  await until(() => (__store.placements || {})['pl-bp1-bi2']);
  console.log('item placed', await show());
  // 6. the element menu: Remove for an item brought onto this board and for a note, and no other delete
  const acts = (id, cid) =>
    p.evaluate(
      ([id, cid]) => {
        const A = __plf.acts(id, { cid, filter: {} });
        return [(A.del && A.del.label) || '-', (A.extra || []).map((a) => a.label).filter((l) => /^Delete/.test(l))];
      },
      [id, cid],
    );
  console.log('menu item', JSON.stringify(await acts('bi1', 'bc1')));
  console.log('menu note', JSON.stringify(await acts('bn1', 'bc2')));
  // 7. Remove keeps the item and drops its board position and placements; Undo puts them back
  await p.evaluate(() => __plf.remove('bi1', { cid: 'bc1', filter: {} }));
  await until(() => !__store.layout.t1_bc1_bi1);
  console.log('removed', await p.evaluate(() => !!__store.items.bi1), await show());
  await p.evaluate(() => __gw.undo());
  await until(() => (__store.placements || {})['pl-bp1-bi1']);
  console.log('remove undone', await show());
  // 8. Deleting for good, from the panel, takes the item, its position and its placements as one change; Undo restores all
  await p.evaluate(() => __bdel.run('bi2'));
  await until(() => !__store.items.bi2);
  console.log('deleted', await p.evaluate(() => !!__store.layout.t1_bc2_bi2), await show());
  await p.click('#toast button');
  // the store tells the app about each record a moment after it is written: wait until the app holds them all again,
  // or the next step would work from what it held before
  await until(() => __plc.of('bi2').length === 2 && (__plf.acts('bi2', { cid: 'bc2', filter: {} }).del || {}).label);
  console.log('delete undone', await p.evaluate(() => !!__store.layout.t1_bc2_bi2), await show());
  // 9. deleting one board position alone drops its placements
  await p.evaluate(() => __gw.gw.del('layout', 't1_bc2_bi2'));
  await until(() => !(__store.placements || {})['pl-bp1-bi2']);
  console.log('position gone', await show());
  console.log('errors', errs.length ? errs.join(' | ') : 'none');
  await b.close();
})().catch((e) => {
  console.log('CRASH', e.message);
  process.exit(1);
});
