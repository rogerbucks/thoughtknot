// spec/55 link columns. A column links to rows of another table, stored once and shown from both sides. Text turns
// into links by name, with new rows for names nobody has. A deleted row leaves a link that mends.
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
    const S = __store.items,
      t = (id, name, cols) =>
        (S[id] = { topic: 't1', kind: 'term', ref: 'T9', name, status: 'not checked', table: { hcol: true, cols } }),
      r = (id, parent, at, cells) =>
        (S[id] = {
          topic: 't1',
          kind: 'term',
          ref: 'T8',
          name: String(cells.c1),
          status: 'not checked',
          parent,
          at,
          cells,
        });
    t('sup', 'Suppliers', [
      { id: 'c1', label: 'Name', type: 'text' },
      { id: 'c2', label: 'Fee', type: 'number' },
    ]);
    r('s1', 'sup', 0, { c1: 'Acme', c2: 100 });
    r('s2', 'sup', 1, { c1: 'Birch', c2: 80 });
    t('quo', 'Quotes', [
      { id: 'c1', label: 'Supplier', type: 'text' },
      { id: 'c2', label: 'Product', type: 'text' },
      { id: 'c3', label: 'Price', type: 'number' },
    ]);
    r('q1', 'quo', 0, { c1: 'acme', c2: 'Steel', c3: 40 });
    r('q2', 'quo', 1, { c1: 'Birch, Acme', c2: 'Copper', c3: 70 });
    r('q3', 'quo', 2, { c1: 'Cole', c2: 'Steel', c3: 45 });
    __emit('items');
  });
  await p.waitForFunction(() => __tbl.rows('quo').length === 3);
  const quotes = () =>
    p.evaluate(() =>
      __tbl
        .rows('quo')
        .map((r) =>
          ['c1', 'c2']
            .map((k) => (Array.isArray(r.cells[k]) ? '[' + __tl.names(r.cells[k]).join(', ') + ']' : r.cells[k] || '-'))
            .join(' '),
        )
        .join(' / '),
    );
  const suppliers = () =>
    p.evaluate(() =>
      __tbl
        .rows('sup')
        .map((r) => __tl.name(r.id))
        .join(', '),
    );
  const tryIt = (fn) =>
    p.evaluate(fn).then(
      () => 'saved',
      (e) => 'refused: ' + e.message.split('\n')[0].replace(/^.*Error: /, ''),
    );
  // 1. in the editor, a text column becomes links: names match whatever their case, and a new name gets a row
  await p.evaluate(() => __tblView.open('quo'));
  await p.click('#dlg .tlHead[data-col=c1]');
  await p.selectOption('#dlg .tlForm select', 'to:sup');
  await p.waitForFunction(() => Array.isArray(__tbl.rows('quo')[2].cells.c1));
  console.log('linked', await quotes(), '| suppliers', await suppliers());
  await p.evaluate(() => __gw.undo());
  await p.waitForFunction(() => __tbl.rows('sup').length === 2);
  console.log('undone', await quotes(), '| suppliers', await suppliers());
  await p.evaluate(() => __tl.type('quo', 'c1', { type: 'item', to: 'sup' }));
  await p.waitForFunction(() => __tbl.rows('sup').length === 3);
  // 2. a new table made from a column's own values
  await p.evaluate(() => __tl.type('quo', 'c2', { type: 'item', to: 'new' }));
  await p.waitForFunction(() => Array.isArray(__tbl.rows('quo')[0].cells.c2));
  console.log(
    'split',
    await quotes(),
    '|',
    await p.evaluate(() => {
      const t = __tbl.cols('quo')[1].to;
      return (
        __store.items[t].name +
        ': ' +
        __tbl
          .rows(t)
          .map((r) => __tl.name(r.id))
          .join(', ')
      );
    }),
  );
  // 3. the other side shows the links, and each table says what a row is
  await p.evaluate(() => __tblView.open('sup'));
  await p.waitForSelector('#dlg thead th.tlIn');
  console.log(
    'other side',
    await p.$eval('#dlg thead th.tlIn', (x) => x.textContent),
    '|',
    await p.$$eval('#dlg tbody tr', (rs) => rs.map((r) => r.querySelectorAll('td.tlIn .tlChip').length).join(',')),
  );
  console.log('says', await p.evaluate(() => __tl.grain('quo') + ' ' + __tl.grain('sup')));
  // 4. the search links, unlinks and adds, each at once
  await p.evaluate(() => __tblView.open('quo'));
  await p.click('#dlg .tlCell[data-row=q1][data-col=c1] .tlAdd');
  await p.fill('#dlg .tlSide input', 'bir');
  await p.click('#dlg .tlSide .tlRow');
  await p.waitForFunction(() => __tbl.rows('quo')[0].cells.c1.length === 2);
  await p.fill('#dlg .tlSide input', 'Dune');
  await p.click('#dlg .tlSide .tlFound .btn');
  await p.waitForFunction(() => __tbl.rows('quo')[0].cells.c1.length === 3);
  console.log('picked', await quotes(), '| suppliers', await suppliers());
  await p.click('#dlg .tlSide .btn:text-is("Done")');
  console.log('focus back', await p.evaluate(() => document.activeElement.getAttribute('aria-label')));
  await p.click('#dlg .tlCell[data-row=q1][data-col=c1] .tlX >> nth=0');
  await p.waitForFunction(() => __tbl.rows('quo')[0].cells.c1.length === 2);
  console.log('unlinked', await quotes());
  // 5. a link goes to a row of its own table, once
  console.log('wrong table', await tryIt(() => __tl.link('q1', 'c1', ['q2'])));
  console.log('twice', await tryIt(() => __tl.link('q1', 'c1', ['s1', 's1'])));
  console.log('text in a number', await tryIt(() => __tl.type('sup', 'c1', { type: 'number' })));
  // 6. a deleted row leaves a broken link; Undo mends it
  await p.evaluate(() =>
    __gw.gw
      .run(
        [{ del: 'data/users/u1/rb/items/s2', undo: { set: 'data/users/u1/rb/items/s2', data: __store.items.s2 } }],
        'Delete',
      )
      .then((log) => (window.__log = log)),
  );
  await p.waitForFunction(() => !__store.items.s2);
  await p.waitForSelector('#dlg .tlChip.gone');
  console.log('deleted', await quotes());
  await p.evaluate(() => {
    __store.items.s2 = __log[0].undo.data;
    __emit('items');
  });
  await p.waitForFunction(() => __tl.name('s2') === 'Birch');
  console.log('mended', await quotes());
  // 7. a renamed row shows its new name through the link; text out has names, not ids
  await p.evaluate(() => __tbl.set('s1', 'c1', 'Acme Ltd'));
  await p.waitForFunction(() => __tl.name('s1') === 'Acme Ltd');
  console.log('csv', JSON.stringify(await p.evaluate(() => __tbt.csv('quo'))));
  await p.evaluate(() => __tbt.paste('quo', 'Supplier,Price\nEcho,12'));
  await p.waitForFunction(() => __tbl.rows('quo').length === 4);
  console.log('pasted', await quotes(), '| suppliers', await suppliers());
  // 8. back to text keeps the names
  await p.evaluate(() => __tl.type('quo', 'c1', { type: 'text' }));
  await p.waitForFunction(() => typeof __tbl.rows('quo')[0].cells.c1 === 'string');
  console.log('text again', await quotes());
  await settle(p);
  // a copy in the same workspace keeps its links; in another workspace each link becomes the name it showed
  await p.evaluate(() => __tl.type('quo', 'c1', { type: 'item', to: 'sup' }));
  await p.evaluate(() => {
    __store.topics.t2 = { name: 'Other topic', createdAt: 2 };
    __emit('topics');
  });
  const tpl = await p.evaluate(() => __tpl.save('element', 'quo', 'Quotes'));
  await p.waitForFunction(() => __tpl.list('element').length === 1);
  for (const topic of ['t1', 't2']) {
    const id = await p.evaluate(([t, topic]) => __tpl.use(t, { topic, container: 'main', x: 0, y: 0 }), [tpl, topic]);
    console.log(
      'copy in ' + topic,
      await p.evaluate((id) => {
        const all = Object.values(__store.items),
          col = __store.items[id].table.cols[0];
        return (
          col.type +
          (col.to ? ' to ' + col.to : '') +
          ': ' +
          all
            .filter((r) => r.parent === id)
            .sort((a, b) => a.at - b.at)
            .map((r) => (Array.isArray(r.cells.c1) ? '[' + __tl.names(r.cells.c1).join(', ') + ']' : r.cells.c1))
            .join(' / ')
        );
      }, id),
    );
  }
  // 9. the same in a workspace whose notes can sit in many notes, where a row's table is a contains link
  await p.evaluate(() => {
    const plc = (__store.placements = __store.placements || {});
    Object.entries(__store.items).forEach(([id, r]) => {
      if (r.topic !== 't1' || !r.parent) return;
      const link = { topic: 't1', in: r.parent, el: { c: 'items', id }, at: r.at, by: 'you', createdAt: 1 };
      plc['pt-' + r.parent + '-' + id] = link;
      delete r.parent;
      delete r.at;
    });
    __store.topics.t1.ctnLinks = true;
    ['topics', 'items', 'placements'].forEach(__emit);
  });
  await p.waitForFunction(() => __tbl.rows('quo').length === 4);
  console.log('with contains links', await quotes(), '|', await p.evaluate(() => __tl.grain('sup')));
  await p.evaluate(() => __tbl.set('s1', 'c1', 'Acme Group'));
  await p.waitForFunction(() => __store.items.s1.name === 'Acme Group');
  await p.evaluate(() => __tbt.paste('quo', 'Supplier,Price\nFern; Gale; Birch,9'));
  await p.waitForFunction(() => __tbl.rows('quo').length === 5);
  console.log('pasted', await quotes(), '| suppliers', await suppliers());
  await p.evaluate(() => __tl.type('sup', 'c1', { type: 'item', to: 'new' }));
  await p.waitForFunction(() => Array.isArray(__tbl.rows('sup')[0].cells.c1));
  console.log(
    'split',
    await p.evaluate(() => {
      const t = __tbl.cols('sup')[0].to,
        rows = __tbl.rows(t);
      return (
        rows.map((r) => __tl.name(r.id)).join(', ') +
        ' | parent fields ' +
        rows.filter((r) => __store.items[r.id].parent).length +
        ' | places ' +
        rows.map((r) => __store.placements['pt-' + t + '-' + r.id].at).join(',')
      );
    }),
  );
  console.log('wrong table', await tryIt(() => __tl.link(__tbl.rows('quo')[0].id, 'c1', ['q2'])));
  // moved away without the table it links to, the row's link becomes the name it showed
  console.log(
    'moved away',
    await p.evaluate(() => {
      const at = (c, id) => 'data/users/u1/rb/' + c + '/' + id,
        copy = (c, id) => ({ set: at(c, id), data: JSON.parse(JSON.stringify(__store[c][id])) }),
        ops = __tl.stay([copy('items', 'quo'), copy('items', 'q3'), copy('placements', 'pt-quo-q3')], 't2');
      return ops[0].data.table.cols[0].type + ' ' + ops[1].data.cells.c1;
    }),
  );
  console.log('errors', errs.join(' | ') || 'none');
  await b.close();
})();
