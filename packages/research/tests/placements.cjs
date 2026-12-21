// spec/36 migration step 2: the set-up turns board containers and groups into sections and the elements on them
// into placements, as one change with one Undo; a second run adds nothing; deletes take placements along.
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
    const S = __store,
      note = (text, container) => ({ topic: 't1', type: 'note', container, text, x: 10, y: 10, by: 'you' });
    S.items.pi1 = { topic: 't1', kind: 'term', name: 'Placed item' };
    S.containers = S.containers || {};
    S.containers.pc1 = { topic: 't1', name: 'Ideas', kind: 'board', filter: {} };
    S.containers.pc2 = { topic: 't1', name: 'Terms table', kind: 'table', filter: {} };
    S.boardels = S.boardels || {};
    Object.assign(S.boardels, {
      pn1: note('First', 'pc1'),
      pn2: note('Second', 'pc1'),
      pn3: note('Deep', 'pc1'),
      pim: {
        topic: 't1',
        type: 'image',
        container: 'pc1',
        name: 'Chart',
        svg: '<svg></svg>',
        x: 0,
        y: 0,
        w: 40,
        h: 40,
      },
      plk: { topic: 't1', type: 'link', container: 'pc1', from: 'pn1', to: 'pn2', label: 'see' },
      pg1: { topic: 't1', type: 'group', container: 'pc1', label: 'Cluster', members: ['pn1', 'pg2'] },
      pg2: { topic: 't1', type: 'group', container: 'pc1', label: 'Inner', members: ['pn3'] },
    });
    S.layout = S.layout || {};
    S.layout.t1_pc1_pi1 = { topic: 't1', item: 'pi1', container: 'pc1', x: 90, y: 40 };
    S.pages = S.pages || {};
    S.pages.pp1 = { topic: 't1', name: 'Main', parent: '', at: 1, containers: ['pc1', 'pc2'] };
    S.pages.pp2 = { topic: 't1', name: 'Second view', parent: '', at: 2, containers: ['pc1'] };
    ['items', 'containers', 'boardels', 'layout', 'pages'].forEach(__emit);
  });
  await p.waitForFunction(() => __store.pages && __store.pages.pp2);
  const count = (c) => p.evaluate((c) => Object.keys(__store[c] || {}).length, c);
  const show = (page) =>
    p.evaluate((page) => {
      const secs = Object.values(__store.sections || {}).filter((s) => s.page === page);
      const name = (id) => ((__store.sections || {})[id] || {}).name;
      const pl = Object.values(__store.placements || {})
        .filter((x) => x.page === page)
        .sort((a, b) => a.at - b.at)
        .map((x) => x.el.id + '@' + name(x.section) + (x.home ? '*' : ''));
      return secs.map((s) => s.name + (s.parent ? '<' : '')).join(', ') + ' | ' + pl.join(' ');
    }, page);
  // 1. the set-up makes sections and placements; the first page is each note's home
  console.log('made', await p.evaluate(() => __plc.setUp('t1').then((r) => r.made)));
  await p.waitForFunction(() => Object.keys(__store.placements || {}).length > 0);
  console.log('main', await show('pp1'));
  console.log('second', await show('pp2'));
  // 2. a second run adds nothing
  console.log('again', await p.evaluate(() => __plc.setUp('t1').then((r) => r.made)));
  // 3. one Undo takes the whole set-up back
  await p.evaluate(() => __gw.undo());
  await p.waitForFunction(() => Object.keys(__store.placements || {}).length === 0);
  console.log('undo left', await count('placements'), await count('sections'));
  await p.evaluate(() => __plc.setUp('t1'));
  await p.waitForFunction(() => Object.keys(__store.placements || {}).length > 0);
  // 4. deleting a note takes its placements on every page with it
  await p.evaluate(() => __gw.gw.del('boardels', 'pn2'));
  await p.waitForFunction(() => !__store.boardels.pn2);
  console.log(
    'note gone',
    await p.evaluate(
      () => __plc.of('pn2').length + ' ' + Object.keys(__store.placements).filter((k) => k.endsWith('-pn2')).length,
    ),
  );
  // 5. sections go two levels deep at most; a placement must name its page
  const tryIt = (fn) =>
    p.evaluate(fn).then(
      () => 'saved',
      (e) => 'refused: ' + e.message.split('\n')[0].replace(/^.*Error: /, ''),
    );
  console.log(
    'third level',
    await tryIt(() =>
      __gw.gw.put('sections', 'sx', { topic: 't1', page: 'pp1', name: 'Too deep', parent: 'sc-pp1-pg1' }),
    ),
  );
  console.log(
    'no page',
    await tryIt(() => __gw.gw.put('placements', 'px', { topic: 't1', el: { c: 'boardels', id: 'pn1' } })),
  );
  // 6. deleting a page takes its sections and placements, and leaves the other page alone
  await p.evaluate(() => __gw.gw.del('pages', 'pp2'));
  await p.waitForFunction(() => !__store.pages.pp2);
  console.log(
    'page gone',
    await p.evaluate(() => __plc.on('pp2').length + __plc.sections('pp2').length),
    await show('pp1'),
  );
  console.log('errors', errs.length ? errs.join(' | ') : 'none');
  await b.close();
})().catch((e) => {
  console.log('CRASH', e.message);
  process.exit(1);
});
