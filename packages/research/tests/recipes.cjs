// spec/36 recipes. A page's settings for one view become a record in the workspace, so everyone sees the same set-up.
// Settings kept in this browser move into recipes once, after a backup. Workspace-wide settings stay in the browser.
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
    S.pages = S.pages || {};
    S.pages.rp1 = { topic: 't1', name: 'Plan', parent: '', at: 1, containers: [] };
    S.pages.rp2 = { topic: 't1', name: 'Matrix', parent: '', at: 2, containers: [] };
    __emit('pages');
    localStorage.setItem(
      'rb.vrecipe',
      JSON.stringify({ 'page:rp1': { timeline: { lane: 'kind' } }, ws: { plan: { zoom: 'week' } } }),
    );
  });
  await p.waitForFunction(() => __store.pages && __store.pages.rp2);
  const recs = () =>
    p.evaluate(() =>
      Object.entries(__store.recipes || {})
        .map(([id, r]) => id + '=' + r.view + JSON.stringify(r.settings))
        .sort()
        .join(' '),
    );
  // 1. this browser's page settings move into recipes; workspace-wide settings stay here
  console.log('moved', await p.evaluate(() => __rcp.auto('t1', true).then((r) => r.made)));
  await p.waitForFunction(() => Object.keys(__store.recipes || {}).length > 0);
  console.log('recipes', await recs());
  console.log(
    'browser keeps',
    await p.evaluate(() => Object.keys(JSON.parse(localStorage.getItem('rb.vrecipe'))).join(',')),
  );
  // 2. a view reads its page's recipe, and a second move adds nothing
  console.log('read', await p.evaluate(() => JSON.stringify(__rcp.get('page:rp1', 'timeline'))));
  console.log('again', await p.evaluate(() => __rcp.auto('t1', true).then((r) => r.made)));
  // 3. changing a setting updates the recipe, keeping its other settings
  await p.evaluate(() => __rcp.set('page:rp1', 'timeline', { zoom: 'month' }));
  await p.waitForFunction(() => (__store.recipes['rc-rp1-timeline'].settings || {}).zoom === 'month');
  // 4. the first setting for another page and view makes its recipe
  await p.evaluate(() => __rcp.set('page:rp2', 'matrix', { mode: 'grid' }));
  await p.waitForFunction(() => __store.recipes['rc-rp2-matrix']);
  console.log('changed', await recs());
  // 5. workspace-wide settings still read from this browser
  console.log('workspace', await p.evaluate(() => JSON.stringify(__rcp.get('ws', 'plan'))));
  // 6. a recipe must name its view, and its settings must be an object
  const tryIt = (fn) =>
    p.evaluate(fn).then(
      () => 'saved',
      (e) => 'refused: ' + e.message.split('\n')[0].replace(/^.*Error: /, ''),
    );
  console.log(
    'bad view',
    await tryIt(() => __gw.gw.put('recipes', 'rx', { topic: 't1', page: 'rp1', view: 'Bad View', settings: {} })),
  );
  console.log(
    'bad settings',
    await tryIt(() => __gw.gw.put('recipes', 'rx', { topic: 't1', page: 'rp1', view: 'plan', settings: 'wide' })),
  );
  // 7. deleting a page takes its recipes with it
  await p.evaluate(() => __gw.gw.del('pages', 'rp2'));
  await p.waitForFunction(() => !__store.recipes['rc-rp2-matrix']);
  console.log('page gone', await recs());
  console.log('errors', errs.length ? errs.join(' | ') : 'none');
  await b.close();
})().catch((e) => {
  console.log('CRASH', e.message);
  process.exit(1);
});
