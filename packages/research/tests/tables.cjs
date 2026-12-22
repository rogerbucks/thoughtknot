// spec/36 tables. A table is an element whose parts are its rows. Columns are typed. The header row and the optional
// header column are real table headers. Cells are checked by their column's type, and a removed column clears its
// cells in the same change. A row is an element: it has its own trust label, and the table's Confirm leaves it alone.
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
    __store.items.tb1 = { topic: 't1', kind: 'term', ref: 'T1', name: 'Roles', status: 'not checked' };
    __emit('items');
  });
  await p.waitForFunction(() => __elm.of('tb1'));
  const rows = () =>
    p.evaluate(() =>
      __tbl
        .rows('tb1')
        .map((r) =>
          __tbl
            .cols('tb1')
            .map((c) => (r.cells[c.id] === undefined ? '' : r.cells[c.id]))
            .join('|'),
        )
        .join(' / '),
    );
  // 1. making a table gives it columns and a header column; rows are parts with cells
  await p.evaluate(() => __tbl.make('tb1', ['Role', 'Owner']));
  await p.waitForFunction(() => __tbl.cols('tb1').length === 2);
  await p.evaluate(() => __tbl.addCol('tb1', 'Effort', 'number'));
  await p.waitForFunction(() => __tbl.cols('tb1').length === 3);
  for (const cells of [
    { c1: 'Sponsor', c2: 'Dana', c3: 2 },
    { c1: 'Reviewer', c2: 'Lee' },
  ]) {
    const n = await p.evaluate(() => __tbl.rows('tb1').length);
    await p.evaluate((c) => __tbl.addRow('tb1', c), cells);
    await p.waitForFunction((n) => __tbl.rows('tb1').length === n + 1, n);
  }
  console.log(
    'columns',
    await p.evaluate(() =>
      __tbl
        .cols('tb1')
        .map((c) => c.id + ':' + c.label + ':' + c.type)
        .join(' '),
    ),
  );
  console.log('rows', await rows());
  console.log(
    'row names',
    await p.evaluate(() =>
      __parts
        .kids('tb1')
        .map((k) => __store.items[k].name + ' ' + __store.items[k].ref)
        .join(', '),
    ),
  );
  // 2. cells are checked by type; unknown columns and cells outside a table are refused
  const tryIt = (fn) =>
    p.evaluate(fn).then(
      () => 'saved',
      (e) => 'refused: ' + e.message.split('\n')[0].replace(/^.*Error: /, ''),
    );
  console.log('text in a number', await tryIt(() => __tbl.set(__parts.kids('tb1')[1], 'c3', 'lots')));
  console.log('no such column', await tryIt(() => __tbl.set(__parts.kids('tb1')[1], 'c9', 'x')));
  console.log('cells off a table', await tryIt(() => __gw.gw.patch('items', 'tb1', { cells: { c1: 'x' } })));
  console.log('no columns', await tryIt(() => __gw.gw.patch('items', 'tb1', { table: { cols: [] } })));
  // 3. the editor is a real table: column headers, row headers, labelled cells
  await p.evaluate(() => __tblView.open('tb1'));
  await p.waitForSelector('#dlg table.tktable');
  console.log(
    'editor',
    await p.evaluate(() => {
      const t = document.querySelector('#dlg table.tktable');
      return [
        'caption ' + t.caption.textContent,
        'col headers ' + [...t.querySelectorAll('thead th[scope=col]')].map((x) => x.textContent).join(','),
        'row headers ' + t.querySelectorAll('tbody th[scope=row]').length,
        'first cell ' + t.querySelector('tbody input').getAttribute('aria-label'),
      ].join(' | ');
    }),
  );
  // 4. a cell edit in the editor saves, and the first column names an item row
  await p.fill('#dlg tbody tr:nth-child(2) input[data-col=c1]', 'Approver');
  await p.press('#dlg tbody tr:nth-child(2) input[data-col=c1]', 'Enter');
  await p.waitForFunction(() => __tbl.rows('tb1')[1].cells.c1 === 'Approver');
  console.log('edited', await rows());
  // 5. turning off the header column drops the row headers. Removing a column clears its cells in one change.
  // The open table waits while a cell has the focus, so typing is never lost.
  await p.evaluate(() => document.activeElement.blur());
  await p.evaluate(() => __tbl.headers('tb1', false));
  await p.waitForFunction(() => !document.querySelector('#dlg tbody th'));
  console.log('header column off', await p.evaluate(() => document.querySelectorAll('#dlg tbody th').length));
  await p.evaluate(() => __tbl.dropCol('tb1', 'c3'));
  await p.waitForFunction(() => __tbl.cols('tb1').length === 2 && !('c3' in __tbl.rows('tb1')[0].cells));
  console.log('column removed', await rows());
  // 6. the table's Confirm leaves its rows as they are
  await p.evaluate(() => __gw.gw.patch('items', 'tb1', { status: 'official' }));
  await p.waitForFunction(() => __store.items.tb1.status === 'official');
  console.log(
    'confirm',
    await p.evaluate(() =>
      __tbl
        .rows('tb1')
        .map((r) => r.status)
        .join(','),
    ),
  );
  console.log('errors', errs.join(' | ') || 'none');
  await b.close();
})();
