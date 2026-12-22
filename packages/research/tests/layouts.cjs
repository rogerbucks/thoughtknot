// spec/36 layouts. How a sub-page shows on its parent page is a layout record in the workspace, so everyone sees the
// same arrangement. Formats kept in this browser move into layouts once, after a backup. Deletes take layouts along.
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
    S.pages.lp1 = { topic: 't1', name: 'Parent', parent: '', at: 1, containers: [] };
    S.pages.lp2 = { topic: 't1', name: 'Child', parent: 'lp1', at: 1, containers: [] };
    S.pages.lp3 = { topic: 't1', name: 'Other child', parent: 'lp1', at: 2, containers: [] };
    __emit('pages');
    localStorage.setItem('rb.subfmt', JSON.stringify({ lp1: { lp2: 'outline' }, gone: { x: 'slides' } }));
  });
  await p.waitForFunction(() => __store.pages && __store.pages.lp3);
  const recs = () =>
    p.evaluate(() =>
      Object.entries(__store.layouts || {})
        .map(([id, r]) => id + '=' + r.view + ':' + r.el.id + ':' + r.fmt)
        .sort()
        .join(' '),
    );
  // 0. nothing moves until every collection has loaded once
  console.log(
    'not loaded',
    await p.evaluate(() => {
      __lyt.loaded(false);
      return __lyt.auto('t1', true).then((r) => {
        __lyt.loaded(true);
        return r.made + ' ' + Object.keys(__store.layouts || {}).length;
      });
    }),
  );
  console.log(
    'one collection missing',
    await p.evaluate(() => {
      __lyt.loaded(false, 'rels');
      return __lyt.auto('t1', true).then((r) => {
        __lyt.loaded(true, 'rels');
        return r.made + ' ' + Object.keys(__store.layouts || {}).length;
      });
    }),
  );
  // 1. this browser's sub-page formats move into layouts; formats for unknown pages stay behind
  console.log('moved', await p.evaluate(() => __lyt.auto('t1', true).then((r) => r.made)));
  await p.waitForFunction(() => Object.keys(__store.layouts || {}).length > 0);
  console.log('layouts', await recs());
  console.log(
    'browser keeps',
    await p.evaluate(() => Object.keys(JSON.parse(localStorage.getItem('rb.subfmt'))).join(',')),
  );
  // 2. the page reads the layout, and a second move adds nothing
  console.log('read', await p.evaluate(() => __lyt.fmt('lp1', 'lp2') + ' ' + __lyt.fmt('lp1', 'lp3')));
  console.log('again', await p.evaluate(() => __lyt.auto('t1', true).then((r) => r.made)));
  // 3. changing a format updates its layout or makes a new one
  await p.evaluate(() => __lyt.setFmt('lp1', 'lp2', 'slides'));
  await p.evaluate(() => __lyt.setFmt('lp1', 'lp3', 'graph'));
  await p.waitForFunction(() => (__store.layouts['lo-lp1-canvas-lp3'] || {}).fmt === 'graph');
  await p.waitForFunction(() => __store.layouts['lo-lp1-canvas-lp2'].fmt === 'slides');
  console.log('changed', await recs());
  // 4. a layout must name its view and element, and use a known format
  const tryIt = (fn) =>
    p.evaluate(fn).then(
      () => 'saved',
      (e) => 'refused: ' + e.message.split('\n')[0].replace(/^.*Error: /, ''),
    );
  console.log(
    'no element',
    await tryIt(() =>
      __gw.gw.put('layouts', 'lx', { topic: 't1', page: 'lp1', view: 'canvas', el: { c: 'x', id: '' } }),
    ),
  );
  console.log(
    'bad format',
    await tryIt(() =>
      __gw.gw.put('layouts', 'lx', {
        topic: 't1',
        page: 'lp1',
        view: 'canvas',
        el: { c: 'pages', id: 'lp2' },
        fmt: 'poster',
      }),
    ),
  );
  // 5. deleting a sub-page takes the layouts that place it
  await p.evaluate(() => __gw.gw.del('pages', 'lp3'));
  await p.waitForFunction(() => !__store.layouts['lo-lp1-canvas-lp3']);
  console.log('child gone', await recs());
  // 6. deleting the parent page takes its layouts
  await p.evaluate(() => __gw.gw.del('pages', 'lp1'));
  await p.waitForFunction(() => Object.keys(__store.layouts || {}).length === 0);
  console.log('parent gone', (await recs()) || 'none');
  console.log('errors', errs.length ? errs.join(' | ') : 'none');
  await b.close();
})().catch((e) => {
  console.log('CRASH', e.message);
  process.exit(1);
});
