// spec/18: a restore goes through the write gateway, and waits until everything has loaded. Before that, a record that
// is stored but not seen yet would look deleted. It would be overwritten, and Undo would then delete it.
const { chromium, loaded, settle, out: OUT } = require('./pw.cjs');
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
  const open = async (before) => {
    const p = await b.newPage({ viewport: { width: 1280, height: 900 } });
    p.on('pageerror', (e) => errs.push(e.message));
    if (before) await p.addInitScript(before);
    await p.goto('file://' + OUT + '/index.html#overview');
    await loaded(p);
    await p.evaluate(() => {
      window.backup = (cols) =>
        __bk.parse(JSON.stringify({ format: 'thoughtknot-backup', version: 1, user: 'u1', collections: cols }));
      window.row = (id, data, home) => ({ id, home: home || 'p', data: Object.assign({ topic: 't1' }, data) });
      // restores a backup the way the dialog does: the plan first, then the run
      window.restore = (cols) =>
        Promise.resolve()
          .then(() => __bk.run(__bk.plan(backup(cols), false), 'restore test'))
          .then(
            () => 'restored',
            (e) => 'refused: ' + e.message,
          );
    });
    return p;
  };
  const toast = (p) => p.evaluate(() => document.querySelector('#toast').textContent.replace(/Undo$/, '').trim());
  // 1. the items have not answered yet
  const early = await open(() => (window.__holdRead = ['items']));
  console.log(
    'before items load:',
    await early.evaluate(() => restore({ items: [row('i1', { kind: 'framework', name: 'Old name' })] })),
  );
  await settle(early);
  console.log('the stored item:', await early.evaluate(() => __store.items.i1.name));
  console.log(
    'a snapshot then:',
    await early.evaluate(() =>
      __bk.snapshot().then(
        () => 'saved',
        (e) => 'refused: ' + e.message,
      ),
    ),
  );
  await early.close();
  // 2. everything has loaded
  const p = await open();
  await p.waitForFunction(() => __subs.ready());
  await p.evaluate(() =>
    __gw.gw.guard((w) => {
      if (w.data && w.data.name === 'Not allowed') throw new Error('A rule of the app.');
    }),
  );
  // one record breaks a rule a feature added: it is left out and the rest is restored
  console.log(
    'one breaks a rule:',
    await p.evaluate(() =>
      restore({
        items: [
          row('r1', { kind: 'term', name: 'Fine' }),
          row('r2', { kind: 'term', name: 'Not allowed' }),
          row('r3', { kind: 'term', name: 'Part of a restored one', parent: 'r1' }),
        ],
      }),
    ),
  );
  await settle(p);
  console.log('said:', await toast(p));
  console.log('stored:', await p.evaluate(() => ['r1', 'r2', 'r3'].map((k) => !!__store.items[k]).join(' ')));
  // what a person decided comes back with its stamp, and without the stamp it does not
  const der = (vAt) => ({ from: ['i1'], recipe: 'x', state: 'checked', by: 'claude', vAt });
  await p.evaluate(
    ([a, b]) =>
      restore({
        items: [
          row('o1', { kind: 'term', name: 'Stamped', status: 'official', verifiedAt: '2026-12-01' }),
          row('o2', { kind: 'term', name: 'No stamp', status: 'official' }),
        ],
        boardels: [
          row('d1', { type: 'note', text: 'Checked note', der: a }),
          row('d2', { type: 'note', text: 'No stamp', der: b }),
          row('d3', {
            type: 'note',
            text: 'Hello',
            tr: { fr: { text: 'Bonjour', state: 'verified', by: 'you', vAt: '2026-12-01' } },
          }),
        ],
      }),
    [der('2026-12-01'), der('')],
  );
  await settle(p);
  console.log(
    'decisions:',
    await p.evaluate(() =>
      [
        __store.items.o1.status,
        __store.items.o2.status,
        'checked note ' + !!(__store.boardels || {}).d1,
        'no stamp ' + !!(__store.boardels || {}).d2,
        'translation ' + !!(__store.boardels || {}).d3,
      ].join(' | '),
    ),
  );
  // the recycle bin puts a checked note back too
  await p.evaluate((d) => {
    __store.boardels = Object.assign(__store.boardels || {}, {
      d4: { topic: 't1', type: 'note', text: 'Checked and deleted', der: d },
    });
    __emit('boardels');
  }, der('2026-12-01'));
  await p.waitForFunction(() => __subs.has('boardels', 'd4'));
  await p.evaluate(() => __gw.gw.del('boardels', 'd4'));
  await settle(p);
  await p.goto('file://' + OUT + '/index.html#bin');
  await p.click('.binrow:has-text("Checked and deleted") button:text-is("Restore")');
  await settle(p);
  console.log('from the recycle bin:', await p.evaluate(() => !!__store.boardels.d4), '|', await toast(p));
  // only a person starts one
  console.log(
    'by a Claude tool:',
    await p.evaluate(() => __rb.asSrc('ai', () => restore({ items: [row('r9', { kind: 'term', name: 'Nine' })] }))),
  );
  console.log('errors', errs.length ? errs.join(' | ') : 'none');
  await b.close();
})();
