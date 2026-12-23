// spec/03 A fact can be true for a time only. The form takes the dates. A mark shows when it is out of its time.
// Claude is told. A change to the dates of an official item needs a new Confirm.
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
  const p = await b.newPage({ viewport: { width: 1280, height: 900 } });
  const errs = [];
  p.on('pageerror', (e) => errs.push(e.message));
  p.on('console', (m) => {
    if (m.type() === 'error' && !/ERR_|Failed to load/.test(m.text())) errs.push(m.text());
  });
  const URL = 'file://' + OUT + '/index.html';
  await p.goto(URL + '#overview');
  await loaded(p);
  const tool = (name, args) =>
    p.evaluate(
      ([n, a]) =>
        Promise.resolve()
          .then(() =>
            __reg
              .tools()
              .find((t) => t.name === n)
              .execute(a || {}),
          )
          .catch((e) => 'REFUSED ' + e.message),
      [name, args],
    );
  await p.evaluate(() => {
    const it = (name, more) =>
      Object.assign(
        { topic: 't1', kind: 'document', ref: 'D9', name, status: 'not checked', owner: 'Acme', createdAt: 1 },
        more,
      );
    Object.assign(__store.items, {
      e1: it('Old price', { validTo: '2020-12-31' }),
      e2: it('Future rule', { validFrom: '2999-01-01' }),
      e3: it('Rule in force', { validFrom: '2020-01-01', validTo: '2999-12-31', status: 'official' }),
      e4: it('No dates'),
    });
    __store.relations = Object.assign(__store.relations || {}, {
      rv: { topic: 't1', from: 'e1', to: 'e4', label: 'implements', status: 'my link', validTo: '2020-12-31' },
    });
    ['items', 'relations'].forEach(__emit);
  });
  await p.goto(URL + '#data');
  await settle(p);
  const row = (n) => p.locator('tr', { has: p.locator('b:text-is("' + n + '")') });
  const pills = async (n) => (await row(n).locator('.pill').allTextContents()).join(', ');
  for (const n of ['Old price', 'Future rule', 'Rule in force', 'No dates']) console.log(n, '|', await pills(n));
  const board = JSON.parse(await tool('get_board'));
  for (const i of board.items.filter((x) => x.ref === 'D9'))
    console.log('Claude', i.name, i.validFrom, i.validTo, i.validity);
  console.log(
    'link',
    board.relationships
      .filter((r) => r.validity)
      .map((r) => r.from + ' ' + r.label + ' ' + r.to + ': ' + r.validity)
      .join(),
  );
  // a save that breaks the rule is refused, from Claude and from the page
  console.log(
    'add',
    await tool('add_item', {
      kind: 'document',
      name: 'Wrong way round',
      validFrom: '2026-02-01',
      validTo: '2026-01-01',
    }),
  );
  console.log('add', await tool('add_item', { kind: 'document', name: 'Not a date', validFrom: 'soon' }));
  console.log('add', await tool('add_item', { kind: 'document', name: 'From Claude', validFrom: '2026-01-01' }));
  await settle(p);
  console.log(
    'saved',
    await p.evaluate(() => {
      const i = Object.values(__store.items).find((x) => x.name === 'From Claude');
      return i.validFrom + ' ' + i.status + ' ' + ('validTo' in i);
    }),
  );
  const say = (f) =>
    p.evaluate(
      (x) =>
        __rb.patch('items', 'e3', x).then(
          () => 'saved',
          (e) => 'refused: ' + e.message,
        ),
      f,
    );
  console.log('one date against the other as stored', await say({ validTo: '2019-01-01' }));
  console.log('not a date', await say({ validTo: 'never' }));
  // the form of a new item
  await p.click('button:text-is("Add document")');
  await p.fill('#f_name', 'Written here');
  await p.fill('#f_validFrom', '2026-03-01');
  await p.fill('#f_validTo', '2026-02-01');
  await p.click('dialog button[type=submit]');
  await settle(p);
  console.log('form', await p.textContent('dialog .ferr'));
  await p.fill('#f_validTo', '2999-02-01');
  await p.click('dialog button[type=submit]');
  await settle(p);
  console.log(
    'form saved',
    await p.evaluate(() => {
      const i = Object.values(__store.items).find((x) => x.name === 'Written here');
      return i.validFrom + ' to ' + i.validTo;
    }),
  );
  // an official item whose dates change needs a new Confirm
  await row('Rule in force').locator('button:text-is("Edit")').click();
  await settle(p);
  await p.fill('[data-k="kd.validTo"]', '2020-06-30');
  await p.locator('[data-k="kd.validTo"]').blur();
  await p.waitForFunction(() => __store.items.e3.validTo === '2020-06-30');
  console.log('official after a new date', await p.evaluate(() => __store.items.e3.status));
  console.log('errors', errs.length ? errs.join(' | ') : 'none');
  await b.close();
})().catch((e) => {
  console.log('CRASH', e.message);
  process.exit(1);
});
