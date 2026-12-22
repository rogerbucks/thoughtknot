// spec/36 roll-ups. A parent shows how many parts it has, how many are ticked and how many are not official. A table
// gets a totals row as its footer: sums of number columns and averages of percent columns. Confirming a parent says
// how many parts still need their own Confirm, and leaves them as they are.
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
  const cols = [
    { id: 'c1', label: 'Option', type: 'text' },
    { id: 'c2', label: 'Cost', type: 'number' },
    { id: 'c3', label: 'Fit', type: 'percent' },
  ];
  await p.evaluate((cols) => {
    const S = __store;
    Object.assign(S.items, {
      ro1: {
        topic: 't1',
        kind: 'term',
        ref: 'T1',
        name: 'Options',
        status: 'not checked',
        table: { cols, hcol: true },
      },
      ra: {
        topic: 't1',
        kind: 'term',
        name: 'A',
        parent: 'ro1',
        at: 0,
        status: 'official',
        cells: { c1: 'A', c2: 10, c3: 80 },
      },
      rb: {
        topic: 't1',
        kind: 'term',
        name: 'B',
        parent: 'ro1',
        at: 1,
        status: 'not checked',
        done: true,
        cells: { c1: 'B', c2: 2.5, c3: 40 },
      },
      rc: { topic: 't1', kind: 'term', name: 'C', parent: 'ro1', at: 2, status: 'not checked', cells: { c1: 'C' } },
    });
    __emit('items');
  }, cols);
  await p.waitForFunction(() => __parts.kids('ro1').length === 3);
  // 1. the roll-up counts parts, ticks and parts not yet official, and adds up the number columns
  console.log('roll-up', await p.evaluate(() => JSON.stringify(__rollup.of('ro1'))));
  console.log('line', await p.evaluate(() => __rollup.text('ro1')));
  console.log('no parts', JSON.stringify(await p.evaluate(() => __rollup.text('ra'))));
  // 2. the table shows a totals row as its footer, and the roll-up beside its caption
  await p.evaluate(() => __tblView.open('ro1'));
  await p.waitForSelector('#dlg table.tktable tfoot');
  console.log(
    'footer',
    await p.evaluate(() =>
      [...document.querySelectorAll('#dlg tfoot th, #dlg tfoot td')].map((x) => x.textContent || '-').join(' | '),
    ),
  );
  console.log('caption', await p.evaluate(() => document.querySelector('#dlg caption').textContent));
  // 3. confirming the parent says how many parts still need a Confirm, and leaves them alone
  await p.evaluate(() => __gw.gw.patch('items', 'ro1', { status: 'official' }));
  await p.waitForFunction(() => /not official yet/.test(document.querySelector('#toast').textContent));
  console.log('toast', await p.evaluate(() => document.querySelector('#toast').textContent));
  console.log('parts', await p.evaluate(() => ['ra', 'rb', 'rc'].map((id) => __store.items[id].status).join(',')));
  console.log('errors', errs.join(' | ') || 'none');
  await b.close();
})();
