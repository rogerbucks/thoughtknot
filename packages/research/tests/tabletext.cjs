// spec/36 tables as text. A table copies out as Markdown or CSV, and rows paste in from either, or from a
// spreadsheet. A paste is one change with Undo, and a CSV cell never starts a spreadsheet formula.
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
  const cols = () =>
    p.evaluate(() =>
      __tbl
        .cols('tb1')
        .map((c) => c.label + ':' + c.type)
        .join(' '),
    );
  // 1. the parser reads CSV with quotes, tab-separated text and Markdown tables
  console.log(
    'parse',
    await p.evaluate(() =>
      JSON.stringify([
        __tbt.parse('a,b\n"x, y","say ""hi"""\n'),
        __tbt.parse('a\tb\n1\t2'),
        __tbt.parse('| a | b |\n|---|:-:|\n| 1 \\| 2 | 3 |'),
      ]),
    ),
  );
  // 2. pasting into an element that is not a table makes it one; the first line names the columns
  await p.evaluate(() => __tbt.paste('tb1', 'Role,Owner\nSponsor,Dana\nReviewer,Lee'));
  await p.waitForFunction(() => __tbl.rows('tb1').length === 2);
  console.log('made', await cols(), '|', await rows());
  console.log(
    'refs',
    await p.evaluate(() =>
      __tbl
        .rows('tb1')
        .map((r) => __store.items[r.id].ref)
        .join(' '),
    ),
  );
  // 3. a second paste matches columns by name and adds new ones; Undo takes the whole paste back
  await p.evaluate(() => __tbt.paste('tb1', '| owner | Role | Effort |\n|---|---|---|\n| Kim | Writer | 3 |'));
  await p.waitForFunction(() => __tbl.rows('tb1').length === 3);
  console.log('added', await cols(), '|', await rows());
  await p.click('#toast button:text-is("Undo")');
  await p.waitForFunction(() => __tbl.rows('tb1').length === 2 && __tbl.cols('tb1').length === 2);
  console.log('undo', await cols(), '|', await rows());
  // 4. out as Markdown and as CSV; a cell that looks like a formula is made safe
  await p.evaluate(() => __tbl.set(__tbl.rows('tb1')[1].id, __tbl.cols('tb1')[1].id, '=HYPERLINK("x")'));
  await p.waitForFunction(() => /HYPERLINK/.test(JSON.stringify(__tbl.rows('tb1'))));
  console.log('markdown', JSON.stringify(await p.evaluate(() => __tbt.md('tb1'))));
  console.log('csv', JSON.stringify(await p.evaluate(() => __tbt.csv('tb1'))));
  // 5. a paste with no rows, or too many columns, is refused and changes nothing
  console.log(
    'refused',
    await p.evaluate(() =>
      __tbt.paste('tb1', 'Only a header').then(
        () => 'saved',
        (e) => e.message,
      ),
    ),
  );
  // 6. the open table has the three buttons, and Paste rows opens a labelled box
  await p.evaluate(() => __tbt.open('tb1'));
  await p.waitForSelector('#dlg .tkTableBox');
  console.log(
    'buttons',
    await p.$$eval('#dlg .tkTableBox > .frow button', (x) => x.map((b) => b.textContent).join(', ')),
  );
  await p.click('#dlg button:text-is("Paste rows…")');
  await p.waitForSelector('#dlg .tbtPaste');
  await p.fill('#dlg .tbtPaste', 'Role\tOwner\nEditor\tSam');
  await p.click('#dlg button:text-is("Paste")');
  await p.waitForFunction(() => __tbl.rows('tb1').length === 3);
  await p.waitForSelector('#dlg .tkTableBox');
  console.log('pasted in the box', await rows());
  console.log('errors', errs.join(' | ') || 'none');
  await b.close();
})();
