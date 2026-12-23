// spec/63 Test questions check Claude's answers against the workspace. They run only on request, use only the tools that
// read, and this page marks the answer by its words. Claude cannot change them.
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
    window.__asked = [];
    window.__answers = [
      [
        'test-question',
        (t) => {
          window.__asked.push(t);
          if (/Which version/.test(t)) return 'The current one is **v2.0**, by its owner.';
          if (/Who owns/.test(t)) return 'It does not say.';
          return 'It came out in February 2024.';
        },
      ],
    ];
    __store.items = {
      a1: {
        topic: 't1',
        kind: 'framework',
        ref: 'F1',
        name: 'Safety Frame',
        owner: 'Acme Labs',
        version: 'v2.0',
        status: 'official',
        createdAt: 1,
      },
      a2: {
        topic: 't1',
        kind: 'framework',
        ref: 'F2',
        name: 'Not confirmed',
        owner: 'Someone',
        version: '9',
        status: 'not checked',
        createdAt: 1,
      },
      a3: {
        topic: 't1',
        kind: 'framework',
        ref: 'F3',
        name: 'Vault frame',
        owner: 'Vault owner',
        version: '7',
        status: 'official',
        createdAt: 1,
        obsidian: { at: 4, fields: [] },
      },
      a4: {
        topic: 't1',
        kind: 'framework',
        ref: 'F4',
        name: 'Ended frame',
        owner: 'Old owner',
        version: '1',
        status: 'official',
        createdAt: 1,
        validTo: '2020-01-01',
      },
    };
    __emit('items');
  });
  await p.goto(URL + '#claude');
  await settle(p);
  const tests = () =>
    p.evaluate(() =>
      (__store.topics.t1.tests || []).map((q) => [
        q.q,
        q.must || q.ref.field,
        q.last && q.last.ok,
        q.last && q.last.missing,
      ]),
    );
  const rows = () =>
    p.$$eval('.tk-tq', (l) =>
      l.map(
        (x) =>
          x.querySelector('.pill').textContent +
          ' | ' +
          x.querySelector('b').textContent +
          ' | ' +
          x.querySelector('p').textContent,
      ),
    );
  console.log('nothing asked by opening it', await p.evaluate(() => __asked.length));
  await p.click('button:text-matches("from official facts$")');
  await settle(p);
  console.log('from facts', JSON.stringify(await tests()));
  await p.click('button:text-is("Add a question")');
  await p.fill('#f_q', 'When was it published?');
  await p.click('dialog button[type=submit]');
  await settle(p);
  console.log('needs an answer', await p.textContent('dialog .ferr'));
  await p.fill('#f_must', '26 February 2024 | February 2024');
  await p.click('dialog button[type=submit]');
  await settle(p);
  console.log('still nothing asked', await p.evaluate(() => __asked.length));
  await p.click('#tqrun');
  await p.waitForFunction(() => (__store.topics.t1.tests || []).every((q) => q.last));
  await settle(p);
  for (const r of await rows()) console.log('row', r);
  console.log('toast', await p.textContent('#toast'));
  const call = await p.evaluate(() => __calls[__calls.length - 1]);
  console.log(
    'asked',
    await p.evaluate(() => __asked.length),
    'only reads',
    call.tools.every((t) => /^(get|query|search|read|find)_/.test(t)),
    call.tools.includes('search_workspace'),
  );
  // the mark follows the fact: a new version is a new right answer
  await p.evaluate(() => {
    __store.items.a1.version = 'v2.0.1';
    __emit('items');
  });
  await settle(p);
  await p.locator('.tk-tq', { hasText: 'Which version' }).locator('button:text-is("Run")').click();
  await p.waitForFunction(() => __store.topics.t1.tests[0].last.ok === false);
  await settle(p);
  console.log('new version', JSON.stringify((await tests())[0]));
  await p.evaluate(() => {
    __store.items.a1.status = 'not checked';
    __emit('items');
  });
  await settle(p);
  console.log('no longer official', (await rows())[0]);
  // Claude cannot write them
  console.log(
    'Claude',
    await p.evaluate(() =>
      __rb
        .asSrc('ai', () => __rb.patch('topics', 't1', { tests: [] }))
        .then(
          () => 'saved',
          (e) => 'refused: ' + e.message,
        ),
    ),
  );
  await p.locator('.tk-tq').first().locator('button:text-is("Delete")').click();
  await settle(p);
  const left = (await tests()).length;
  await p.click('#toast button');
  await settle(p);
  console.log('deleted', left, 'undo', (await tests()).length);
  console.log('errors', errs.length ? errs.join(' | ') : 'none');
  await b.close();
})().catch((e) => {
  console.log('CRASH', e.message);
  process.exit(1);
});
