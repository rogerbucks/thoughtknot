// spec/36 templates. An element with its parts, or a page with its contents, saves as a template. Using it makes
// fresh copies with new ids in one change with Undo. Links, parts and boards stay joined, and every item starts
// not checked.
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
      cols = [
        { id: 'c1', label: 'Risk', type: 'text' },
        { id: 'c2', label: 'Score', type: 'number' },
      ];
    Object.assign(S.items, {
      tt1: {
        topic: 't1',
        kind: 'term',
        ref: 'T1',
        name: 'Risk register',
        status: 'official',
        table: { cols, hcol: true },
      },
      tr1: {
        topic: 't1',
        kind: 'term',
        ref: 'T2',
        name: 'Delay',
        parent: 'tt1',
        at: 0,
        status: 'official',
        cells: { c1: 'Delay', c2: 3 },
      },
      ti1: { topic: 't1', kind: 'term', ref: 'T3', name: 'Stakeholder map', status: 'not checked' },
    });
    S.containers = S.containers || {};
    S.containers.tc1 = { topic: 't1', name: 'Workshop canvas', kind: 'board', filter: {} };
    S.boardels = S.boardels || {};
    S.boardels.tn1 = { topic: 't1', type: 'note', container: 'tc1', text: 'Agenda', x: 10, y: 10 };
    S.boardels.tl1 = { topic: 't1', type: 'link', container: 'tc1', from: 'tn1', to: 'ti1', label: 'covers' };
    S.layout = S.layout || {};
    S.layout.t1_tc1_ti1 = { topic: 't1', item: 'ti1', container: 'tc1', x: 200, y: 10 };
    S.pages = S.pages || {};
    S.pages.tp1 = { topic: 't1', name: 'Discovery workshop', parent: '', at: 5, containers: ['tc1'] };
    S.pages.tp2 = { topic: 't1', name: 'Notes', parent: 'tp1', at: 0, containers: [] };
    S.recipes = S.recipes || {};
    S.recipes['rc-tp1-timeline'] = { topic: 't1', page: 'tp1', view: 'timeline', settings: { lane: 'kind' } };
    ['items', 'containers', 'boardels', 'layout', 'pages', 'recipes'].forEach(__emit);
  });
  await p.waitForFunction(() => __parts.kids('tt1').length === 1 && __tpl.recs('tp1').length === 8);
  const count = () =>
    p.evaluate(() =>
      ['items', 'boardels', 'layout', 'pages', 'containers', 'recipes']
        .map((c) => c + ' ' + Object.keys(__store[c] || {}).length)
        .join(', '),
    );
  console.log('before', await count());
  // 1. an element template keeps the table and its rows, and its copy starts not checked
  const et = await p.evaluate(() => __tpl.save('element', 'tt1', 'Risk register'));
  await p.waitForFunction(() => __tpl.list('element').length === 1);
  console.log(
    'saved',
    await p.evaluate(() =>
      __tpl
        .list('element')
        .map((t) => t.name + ' ' + t.recs.length)
        .join(', '),
    ),
  );
  const nid = await p.evaluate((id) => __tpl.use(id, { topic: 't1', container: 'main', x: 400, y: 300 }), et);
  await p.waitForFunction((id) => __parts.kids(id).length === 1, nid);
  console.log(
    'element copy',
    await p.evaluate((id) => {
      const it = __store.items[id],
        row = __store.items[__parts.kids(id)[0]];
      return [
        it.name,
        it.ref,
        it.status,
        'cols ' + it.table.cols.map((c) => c.label).join('+'),
        'row ' + row.ref + ' ' + row.status + ' ' + row.cells.c1 + ' ' + row.cells.c2,
        'placed ' + JSON.stringify([__store.layout['t1_' + id].x, __store.layout['t1_' + id].y]),
        'new id ' + (id !== 'tt1'),
      ].join(' | ');
    }, nid),
  );
  // 2. a page template keeps sub-pages, boards, notes, links, items and page settings joined
  const pt = await p.evaluate(() => __tpl.save('page', 'tp1', 'Discovery workshop'));
  await p.waitForFunction(() => __tpl.list('page').length === 1);
  const pid = await p.evaluate((id) => __tpl.use(id, { topic: 't1', parent: '' }), pt);
  await p.waitForFunction((id) => __store.pages[id] && __store.recipes['rc-' + id + '-timeline'], pid);
  console.log(
    'page copy',
    await p.evaluate((pid) => {
      const S = __store,
        pg = S.pages[pid],
        cid = pg.containers[0],
        els = Object.entries(S.boardels).filter(([, e]) => e.container === cid),
        note = els.find(([, e]) => e.type === 'note'),
        link = els.find(([, e]) => e.type === 'link'),
        lay = Object.values(S.layout).find((l) => l.container === cid),
        sub = Object.values(S.pages).filter((x) => x.parent === pid);
      return [
        pg.name,
        'new board ' + (cid !== 'tc1'),
        'note ' + note[1].text,
        'link joined ' + (link[1].from === note[0] && link[1].to === lay.item),
        'item ' + S.items[lay.item].name + ' ' + S.items[lay.item].status + ' new ' + (lay.item !== 'ti1'),
        'sub-pages ' + sub.map((x) => x.name).join(','),
        'lane ' + S.recipes['rc-' + pid + '-timeline'].settings.lane,
      ].join(' | ');
    }, pid),
  );
  // 3. Undo takes the whole copy away again
  await p.evaluate(() => __elm.undo());
  await p.waitForFunction((id) => !__store.pages[id], pid);
  await p.waitForFunction(() => !Object.values(__store.pages).some((x) => x.name === 'Notes' && x.parent !== 'tp1'));
  console.log('undone', await count());
  // 4. a template needs a name
  const tryIt = (fn) =>
    p.evaluate(fn).then(
      () => 'saved',
      (e) => 'refused: ' + e.message.split('\n')[0].replace(/^.*Error: /, ''),
    );
  console.log('no name', await tryIt(() => __tpl.save('element', 'tt1', ' ')));
  console.log('errors', errs.join(' | ') || 'none');
  await b.close();
})();
