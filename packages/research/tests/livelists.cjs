// spec/36 Live lists. A saved query finds rows by fields, properties, tags and words. Each grid cell edits the thing
// itself. Picked rows change together as one change with one Undo. The grid never marks anything official.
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
  const p = await b.newPage({ viewport: { width: 1400, height: 900 } });
  p.on('pageerror', (e) => errs.push(e.message));
  await p.goto('file://' + OUT + '/index.html#overview');
  await loaded(p);
  await p.evaluate(() => {
    const S = __store;
    Object.assign(S.items, {
      ls1: {
        topic: 't1',
        kind: 'standard',
        name: 'ISO 27001',
        status: 'not checked',
        props: { region: 'EU' },
        tags: ['cloud'],
      },
      ls2: { topic: 't1', kind: 'standard', name: 'NIST CSF', status: 'my link', due: '2027-01-15' },
      ls3: { topic: 't1', kind: 'term', name: 'Control', status: 'not checked' },
    });
    S.boardels = S.boardels || {};
    S.boardels.lsn = { topic: 't1', type: 'note', container: 'c0', text: 'Cloud note #cloud', x: 0, y: 0, by: 'you' };
    ['items', 'boardels'].forEach(__emit);
  });
  await p.waitForFunction(() => __store.items.ls3);
  const names = (q) =>
    p.evaluate(
      (q) =>
        __ll
          .rows({ topic: 't1', scope: 'ws', query: q })
          .map((x) => x.o.name || x.o.text)
          .join(', '),
      q,
    );
  // 1. the query words
  console.log(
    'parse',
    await p.evaluate(() =>
      JSON.stringify(__ll.parse('kind:standard status:"not checked" #cloud -#draft due<2027-03-01 iso')),
    ),
  );
  console.log('kind', await names('kind:standard'));
  console.log('tag', await names('#cloud'));
  console.log('date', await names('due<2027-03-01'));
  console.log('property', await names('region=EU'));
  console.log('not', await names('kind:standard -#cloud'));
  // 2. save a Live list and see its grid
  await p.goto('file://' + OUT + '/index.html#lists');
  await p.waitForSelector('#llname');
  await p.fill('#llname', 'Standards');
  await p.fill('#llq', 'kind:standard');
  await p.click('button:text-is("Save as Live list")');
  await p.waitForSelector('#lllist li');
  await p.waitForSelector('.llgrid');
  console.log('list', await p.textContent('#lllist'));
  console.log('head', await p.$$eval('.llgrid th', (t) => t.map((x) => x.textContent).join(' | ')));
  // 3. a cell edits the item's own property, with Undo
  await p.fill('.llgrid tr[data-id="ls1"] input[aria-label^="region"]', 'US');
  await p.press('.llgrid tr[data-id="ls1"] input[aria-label^="region"]', 'Tab');
  await p.waitForFunction(() => __store.items.ls1.props.region === 'US');
  console.log('cell', await p.evaluate(() => __store.items.ls1.props.region));
  await p.evaluate(() => __gw.undo());
  await p.waitForFunction(() => __store.items.ls1.props.region === 'EU');
  console.log('cell undone', await p.evaluate(() => __store.items.ls1.props.region));
  // 4. picked rows change together, and one Undo puts both back
  await p.check('.llgrid tr[data-id="ls1"] input[type=checkbox]');
  await p.check('.llgrid tr[data-id="ls2"] input[type=checkbox]');
  await p.evaluate(() => __ll.set(__ll.rows({ topic: 't1', scope: 'ws', query: 'kind:standard' }), 'owner', 'Ana'));
  await p.waitForFunction(() => __store.items.ls2.owner === 'Ana');
  console.log('many', await p.evaluate(() => [__store.items.ls1.owner, __store.items.ls2.owner].join(' ')));
  await p.evaluate(() => __gw.undo());
  await p.waitForFunction(() => !__store.items.ls2.owner);
  console.log(
    'many undone',
    await p.evaluate(() => [__store.items.ls1.owner || '-', __store.items.ls2.owner || '-'].join(' ')),
  );
  // 5. the grid never marks anything official
  console.log(
    'official',
    await p.evaluate(() =>
      __ll.set([{ c: 'items', o: { id: 'ls1' } }], 'status', 'official').then(
        () => 'saved',
        (e) => 'refused: ' + e.message,
      ),
    ),
  );
  console.log('errors', errs.length ? errs.join(' | ') : 'none');
  await b.close();
})().catch((e) => {
  console.log('CRASH', e.message);
  process.exit(1);
});
