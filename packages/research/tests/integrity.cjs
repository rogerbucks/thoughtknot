// spec/12: record versions, schema checks on save, AI cannot mark official, journal rollback.
const { chromium, out: OUT, settle } = require('./pw.cjs');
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
  await p.goto('file://' + OUT + '/index.html#data');
  await settle(p);
  // a change that was cut off: its journal is still marked running, one step had run; the next start-up rolls it back
  await p.evaluate(() => {
    const S = window.__store;
    S.journal = {
      jcut: { label: 'split', parts: 1, state: 'running', at: 1 },
      jcut_0: {
        job: 'jcut',
        n: 0,
        ops: [
          {
            set: 'data/users/u1/rb/items/half',
            data: { topic: 't1', name: 'Half moved' },
            undo: { del: 'data/users/u1/rb/items/half' },
          },
          {
            del: 'data/users/u1/rb/items/orig',
            undo: { set: 'data/users/u1/rb/items/orig', data: { topic: 't1', kind: 'term', name: 'Original' } },
          },
        ],
      },
    };
    S.items.half = { topic: 't1', name: 'Half moved' };
    return __rb.recover();
  });
  await settle(p);
  console.log(
    'cut-off change rolled back',
    await p.evaluate(() =>
      [!__store.items.half, !!__store.items.orig, Object.keys(__store['journal'] || {}).length].join(' '),
    ),
  );
  // a cut-off change whose undo fails keeps its journal and says so; the next start-up finishes the undo
  const toastNow = () => p.evaluate(() => document.querySelector('#toast').textContent);
  await p.evaluate(() => {
    const S = window.__store;
    S.journal = {
      jfail: { label: 'merge', parts: 1, state: 'running', at: 2 },
      jfail_0: {
        job: 'jfail',
        n: 0,
        ops: [
          {
            del: 'data/users/u1/rb/items/gone',
            undo: { set: 'data/users/u1/rb/items/gone', data: { topic: 't1', kind: 'term', name: 'Gone' } },
          },
        ],
      },
    };
    window.__failWrites = ['data/users/u1/rb/items/gone'];
    return __rb.recover();
  });
  await p.waitForFunction(() => /could not be fully undone/.test(document.querySelector('#toast').textContent));
  console.log('undo failed', await toastNow());
  console.log('journal kept', await p.evaluate(() => !!(__store.journal && __store.journal.jfail)));
  await p.evaluate(() => {
    window.__failWrites = [];
    return __rb.recover();
  });
  await p.waitForFunction(() => !(__store.journal && __store.journal.jfail));
  console.log('next start-up finished it', await p.evaluate(() => !!__store.items.gone));
  const tryIt = (fn) =>
    p.evaluate(fn).then(
      () => 'saved',
      (e) => 'refused: ' + e.message.split('\n')[0].replace(/^.*Error: /, ''),
    );
  console.log('bad link', await tryIt(() => __rb.patch('items', 'i1', { url: 'javascript:alert(1)' })));
  console.log('bad trust label', await tryIt(() => __rb.patch('items', 'i1', { status: 'approved' })));
  console.log('no workspace', await tryIt(() => __rb.put('items', 'zz', { name: 'Loose' })));
  console.log(
    'good save',
    await tryIt(() => __rb.patch('items', 'i1', { url: 'https://example.org/csf' })),
    'rev',
    await settle(p).then(() => p.evaluate(() => __store.items.i1.rev)),
  );
  // another tab saves rev 5, changing the name; this page still holds the older copy
  await p.evaluate(() => {
    __store.items.i1.rev = 5;
    __store.items.i1.name = 'Changed elsewhere';
  });
  console.log(
    'stale save, other field',
    await tryIt(() => __rb.patch('items', 'i1', { version: '2.0' })),
    '| merged',
    await settle(p).then(() =>
      p.evaluate(() => [__store.items.i1.name, __store.items.i1.version, __store.items.i1.rev].join(' ')),
    ),
  );
  await p.evaluate(() => __emit('items'));
  await settle(p);
  await p.evaluate(() => {
    __store.items.i1.rev = 9;
    __store.items.i1.name = 'Changed again';
  });
  console.log(
    'stale save, same field',
    await tryIt(() => __rb.patch('items', 'i1', { name: 'My edit' })),
    '| kept',
    await p.evaluate(() => __store.items.i1.name),
  );
  console.log('stale save, same value', await tryIt(() => __rb.patch('items', 'i1', { name: 'Changed again' })));
  await p.evaluate(() => __emit('items'));
  await settle(p);
  console.log(
    'after reload save',
    await tryIt(() => __rb.patch('items', 'i1', { name: 'My edit' })),
    'rev',
    await settle(p).then(() => p.evaluate(() => __store.items.i1.rev)),
  );
  console.log(
    'AI marks official',
    await tryIt(() => __rb.asSrc('ai', () => __rb.patch('items', 'i1', { status: 'official' }))),
  );
  console.log(
    'person marks official',
    await tryIt(() => __rb.patch('items', 'i1', { status: 'official', verifiedAt: '2026-12-20' })),
  );
  console.log('errors', JSON.stringify(errs));
  await b.close();
})();
