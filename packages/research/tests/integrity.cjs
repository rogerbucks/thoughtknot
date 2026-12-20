// spec/12: record versions, schema checks on save, AI cannot mark official, journal rollback.
const { chromium, out: OUT } = require('./pw.cjs');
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
  await p.waitForTimeout(800);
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
  await p.waitForTimeout(200);
  console.log(
    'cut-off change rolled back',
    await p.evaluate(() =>
      [!__store.items.half, !!__store.items.orig, Object.keys(__store['journal'] || {}).length].join(' '),
    ),
  );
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
    await p.evaluate(() => new Promise((r) => setTimeout(() => r(__store.items.i1.rev), 300))),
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
    await p.evaluate(
      () =>
        new Promise((r) =>
          setTimeout(() => r([__store.items.i1.name, __store.items.i1.version, __store.items.i1.rev].join(' ')), 300),
        ),
    ),
  );
  await p.evaluate(() => __emit('items'));
  await p.waitForTimeout(300);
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
  await p.waitForTimeout(300);
  console.log(
    'after reload save',
    await tryIt(() => __rb.patch('items', 'i1', { name: 'My edit' })),
    'rev',
    await p.evaluate(() => new Promise((r) => setTimeout(() => r(__store.items.i1.rev), 300))),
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
