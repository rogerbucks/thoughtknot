// spec/55 live lists over tables. A list starts from a table, follows links, shows gaps, counts each row once and is
// edited in place. A summary groups it, rolls up and drills down, and shows the rows behind a number.
const OUT = require('./pw.cjs').out;
const { chromium, loaded } = require('./pw.cjs');
const { trade } = require('./fixtures/trade.cjs');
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
  await p.evaluate(trade);
  await p.evaluate(() => void (location.hash = 'lists'));
  await p.waitForSelector('#tlstart');
  await p.waitForFunction(() => __tbl.rows('quo').length === 6);
  const ask = (ll) =>
    p.evaluate((x) => [__tll.say(x), ...__tll.lines(x), 'totals ' + __tll.totals(x).join(', ')].join('\n  '), ll);
  const quotes = { back: 'c1', of: 'quo' };

  // 1. following links: forward, back, through two links, and one number from many rows
  console.log(
    '1',
    await ask({
      fromTable: 'sup',
      show: [
        { col: 'c1' },
        { path: [{ col: 'c3' }], key: '' },
        { path: [quotes, { col: 'c2' }], key: '' },
        { path: [quotes], col: 'c3', agg: 'min' },
        { path: [quotes], agg: 'count' },
        { path: [{ rel: 'supports', way: 'to' }], key: '' },
      ],
      where: [],
    }),
  );
  // 2. filters on one link speak of one quote; "none" shows the gap
  const show = [{ col: 'c1' }];
  const steel = { path: [quotes, { col: 'c2' }], key: '', op: '=', val: 'steel' };
  const under = { path: [quotes], col: 'c3', op: '<', val: '50' };
  console.log('2 both', await ask({ fromTable: 'sup', show, where: [steel, under] }));
  console.log('2 none', await ask({ fromTable: 'sup', show, where: [{ path: [quotes], op: 'some', not: true }] }));
  console.log('2 none for steel', await ask({ fromTable: 'sup', show, where: [{ ...steel, not: true }] }));
  // 3. a fee on each supplier is counted once, though a supplier has several quotes
  console.log(
    '3',
    await ask({
      fromTable: 'sup',
      each: [quotes],
      show: [{ col: 'c1' }, { col: 'c2' }, { path: [quotes], col: 'c3' }],
      where: [],
      by: 2,
      desc: true,
    }),
  );
  // 4. a list from a kind of note
  console.log(
    '4',
    await ask({
      fromKind: 'standard',
      show: [{ key: '' }, { path: [{ rel: 'supports', way: 'from' }], key: '' }],
      where: [],
    }),
  );
  // 5. summaries: two ways, levels, dates by quarter, and a supplier side that shares its quote with the product
  const sum = (ll) => p.evaluate((x) => __tll.sum(x).join('\n  '), ll);
  const val = { path: [], col: 'c3', agg: 'sum' };
  const by = (down, across) => ({ fromTable: 'quo', show: [], where: [], sum: { down, across, val } });
  console.log(
    '5 supplier by product\n ',
    await sum(by({ path: [{ col: 'c1' }], key: '' }, { path: [{ col: 'c2' }], key: '' })),
  );
  console.log('5 country\n ', await sum(by({ path: [{ col: 'c1' }, { col: 'c3' }], key: '' }, null)));
  console.log('5 quarter\n ', await sum(by({ path: [], col: 'c4', part: 'quarter' }, null)));
  console.log(
    '5 from suppliers\n ',
    await sum({
      fromTable: 'sup',
      show: [],
      where: [],
      sum: {
        down: { path: [], key: '' },
        across: { path: [quotes, { col: 'c2' }], key: '' },
        val: { path: [quotes], col: 'c3', agg: 'min' },
      },
    }),
  );
  console.log(
    '5 levels',
    await p.evaluate(() => {
      const ll = { fromTable: 'quo' },
        up = (c) =>
          __tll
            .ups(ll, c)
            .map((u) => u.label)
            .join(', ');
      return [
        up({ path: [{ col: 'c1' }], key: '' }),
        up({ path: [], col: 'c4' }),
        __tll.down(ll, { path: [{ col: 'c1' }, { col: 'c3' }], key: '' }).label,
      ].join(' | ');
    }),
  );
  // 6. on screen: a list is made at once, a filter by walking the map, and a cell edited in place
  await p.selectOption('#tlstart', 't:quo');
  await p.waitForSelector('.tlList tbody tr');
  const view = () =>
    p.evaluate(() =>
      [
        document.querySelector('.tlList caption').textContent,
        ...[...document.querySelectorAll('.tlList :is(tbody,tfoot) tr')].map((r) =>
          [...r.cells].map((c) => (c.querySelector('input,select') || {}).value || c.textContent).join(' | '),
        ),
        document.querySelector('.tlTrust').textContent,
      ].join('\n  '),
    );
  console.log('6 made', await view());
  await p.click('#tladd-where');
  await p.click('.tlMap .tlTable:text-is("Suppliers")');
  await p.click('.tlMap .tlTable:text-is("Countries")');
  await p.waitForFunction(() => document.querySelectorAll('.tlCrumb button').length === 3);
  await p.fill('.tlReads input', 'norland');
  await p.press('.tlReads input', 'Enter');
  await p.waitForSelector('.tlBar .tlChip');
  await p.waitForFunction(() => document.querySelectorAll('.tlList tbody tr').length === 3);
  console.log('6 filtered', await view());
  const cell = p.locator('.tlList tbody tr[data-id=q1] input[type=number]');
  await cell.fill('41');
  await cell.press('Tab');
  await p.waitForFunction(
    () => __store.items.q1.cells.c3 === 41 && /152/.test(document.querySelector('.tlList tfoot').textContent),
  );
  console.log(
    '6 edited',
    await p.evaluate(() => __store.items.q1.cells.c3 + ', ' + document.querySelector('.tlList tfoot').textContent),
  );
  // 7. the summary on screen: roll up, press a number, and back to the rows
  await p.click('#tlsum');
  await p.waitForSelector('.tlSum');
  await p.selectOption('#tlsum-val', { label: 'Price (total)' });
  await p.waitForFunction(() => /152/.test(document.querySelector('.tlSum tfoot').textContent));
  console.log('7 sum', await view());
  await p.click('button:has-text("Roll up to Country")');
  await p.waitForFunction(() => /Norland/.test((document.querySelector('.tlSum tbody') || {}).textContent));
  await p.click('.tlSum tbody .tlSumV');
  await p.waitForSelector('#tlbehind li');
  console.log(
    '7 rolled up',
    await view(),
    '|',
    await p.evaluate(() => [...document.querySelectorAll('#tlbehind li')].map((x) => x.textContent).join(' / ')),
  );
  await p.click('button:has-text("Drill down to Supplier")');
  await p.waitForFunction(() => /Acme/.test(document.querySelector('.tlSum tbody').textContent));
  await p.click('#tlsum');
  await p.waitForSelector('.tlList:not(.tlSum)');
  await p.evaluate(() => __gw.undo());
  await p.waitForSelector('.tlSum');
  console.log('7 undone', 'summary is back');
  // 8. what a list may hold
  const tryIt = (f) =>
    p.evaluate(
      (x) =>
        __ll.save(Object.assign({ name: 'x', fromTable: 'quo' }, x)).then(
          () => 'saved',
          (e) => 'refused: ' + e.message.split('\n')[0],
        ),
      f,
    );
  console.log(
    '8',
    await tryIt({ show: [{ path: [1, 2, 3, 4, 5].map(() => ({ col: 'c1' })) }] }),
    '|',
    await tryIt({ where: [{ op: 'zap' }] }),
    '|',
    await tryIt({ show: [{ agg: 'zap' }] }),
  );
  // 9. in words: Claude sees names only, and a name that does not fit makes no list
  console.log(
    '9 tool',
    JSON.stringify(
      await p.evaluate(() =>
        __tll.tool('query_tables', {
          from: 'Suppliers',
          columns: [{ of: 'Name' }, { of: 'Quotes > Price', how: 'min' }],
          filters: [{ of: 'Quotes > Product', is: '=', value: 'Steel', no: true }],
        }),
      ),
    ),
  );
  console.log(
    '9 tables',
    JSON.stringify(await p.evaluate(() => __tll.tool('get_tables').find((t) => t.table === 'Suppliers'))),
  );
  console.log(
    '9 refused',
    await p.evaluate(() => {
      try {
        __tll.words({ from: 'Suppliers', columns: ['Weight'] });
      } catch (e) {
        return e.message;
      }
    }),
  );
  // 10. the box above the lists: the answer opens as a list, and the question said nothing of the rows
  await p.evaluate(() => {
    window.__answers = [
      [
        'You turn a question about a research workspace into a list',
        (txt) => {
          window.__asked = txt;
          return /weight/.test(txt)
            ? '{"cannot":"No table has a weight."}'
            : '{"name":"No steel quote","from":"Suppliers","columns":[{"of":"Name"},{"of":"Country"}],"filters":[{"of":"Quotes > Product","is":"=","value":"Steel","no":true}]}';
        },
      ],
    ];
  });
  await p.fill('#tlask', 'suppliers with no quote for steel');
  await p.press('#tlask', 'Enter');
  await p.waitForFunction(() => /no quote/.test((document.querySelector('.tlList caption') || {}).textContent));
  console.log('10 asked', await view());
  console.log(
    '10 rows sent',
    await p.evaluate(() => /Acme|Birch|Norland/.test(window.__asked)),
    '| columns sent',
    await p.evaluate(() => /"Price"/.test(window.__asked)),
  );
  await p.fill('#tlask', 'suppliers by weight');
  await p.click('#tlaskgo');
  await p.waitForSelector('.tlSaid');
  console.log('10 cannot', await p.textContent('.tlSaid'));
  // 11. a deleted start table is said in the list, not hidden
  await p.evaluate(() => {
    delete __store.items.sup;
    __emit('items');
  });
  await p.waitForFunction(() => /was deleted/.test(document.body.textContent));
  console.log('11', 'the list says its table was deleted');
  console.log('errors', errs.length ? errs.join(' | ') : 'none');
  await b.close();
})();
