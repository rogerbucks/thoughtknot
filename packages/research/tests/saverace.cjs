// spec/12 integrity rule 3: two saves in the same moment lose nothing. The mock store plays the other window. It writes
// a copy with the same rev over this page's save, as a store without conditional writes allows.
const { chromium, settle, out: OUT } = require('./pw.cjs');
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
  await p.waitForFunction(() => __subs.ready());
  // a fresh record that the page has read
  const fresh = async (id, more) => {
    await p.evaluate(
      ([i, m]) => {
        __store.items[i] = Object.assign(
          { topic: 't1', kind: 'term', ref: 'T1', name: 'Old', status: 'not checked', rev: 4, updatedAt: 40 },
          m,
        );
        __emit('items');
      },
      [id, more || {}],
    );
    await p.waitForFunction((i) => __subs.has('items', i), id);
  };
  // the other window read the same copy as this page, and its whole save lands just after this page's
  const over = (id, theirs) =>
    p.evaluate(
      ([i, t]) => {
        const old = JSON.parse(JSON.stringify(__store.items[i]));
        return { old, t };
      },
      [id, theirs],
    );
  const race = async (id, mine, theirs) => {
    const { old } = await over(id, theirs);
    await p.evaluate(
      async ([i, m, t, o]) => {
        document.querySelector('#toast').textContent = '';
        await __rb.patch('items', i, m);
        __store.items[i] = Object.assign({}, o, t, { rev: o.rev + 1, updatedAt: 99 });
        __emit('items');
      },
      [id, mine, theirs, old],
    );
    await settle(p);
  };
  const say = (id, ...ks) =>
    p.evaluate(([i, k]) => k.map((x) => x + ' ' + (__store.items[i][x] ?? 'none')).join(', '), [id, ks]);
  const toast = () => p.evaluate(() => document.querySelector('#toast').textContent);

  await fresh('r1');
  await race('r1', { name: 'Mine' }, { version: '2.0' });
  await p.waitForFunction(() => __store.items.r1.rev === 6, null, { timeout: 5000 }).catch(() => {});
  console.log('different fields:', await say('r1', 'name', 'version', 'rev'), '|', await toast());

  await fresh('r2');
  await race('r2', { name: 'Mine', note: 'My note' }, { name: 'Theirs' });
  await p
    .waitForFunction(() => /same moment/.test(document.querySelector('#toast').textContent), null, {
      timeout: 5000,
    })
    .catch(() => {});
  console.log('same field:', await say('r2', 'name', 'note', 'rev'), '|', await toast());

  // the update from the store is late and shows an older copy: the stored one is right, so nothing is written
  await fresh('r3');
  await p.evaluate(async () => {
    await __rb.patch('items', 'r3', { name: 'Mine' });
    const now = __store.items.r3;
    __store.items.r3 = Object.assign({}, now, { name: 'Late', updatedAt: 41 });
    __emit('items');
    __store.items.r3 = now;
  });
  await settle(p);
  console.log('late update:', await say('r3', 'name', 'rev'));

  // a Confirm covers only what the person saw
  await fresh('r4');
  await p.evaluate(async () => {
    await __rb.patch('items', 'r4', { status: 'official', verifiedAt: '2026-12-23' });
    __store.items.r4 = Object.assign({}, __store.items.r4, { name: 'Changed under it', updatedAt: 99 });
    __emit('items');
  });
  await p.waitForFunction(() => __store.items.r4.status !== 'official', null, { timeout: 5000 }).catch(() => {});
  await settle(p);
  console.log('edit under a Confirm:', await say('r4', 'name', 'status'), '|', await toast());
  await fresh('r5');
  await race('r5', { status: 'official', verifiedAt: '2026-12-23' }, { name: 'Changed over it' });
  await p
    .waitForFunction(() => /confirm again/.test(document.querySelector('#toast').textContent), null, {
      timeout: 5000,
    })
    .catch(() => {});
  console.log('edit over a Confirm:', await say('r5', 'name', 'status', 'verifiedAt'), '|', await toast());
  await fresh('r6');
  await p.evaluate(() => Object.assign(__store.items.r6, { name: 'Newer', rev: 9 }));
  console.log(
    'Confirm on an older copy:',
    await p.evaluate(() =>
      __rb.patch('items', 'r6', { status: 'official', verifiedAt: '2026-12-23' }).then(
        () => 'saved',
        (e) => e.message,
      ),
    ),
    '|',
    await say('r6', 'status'),
  );

  // two quick saves of whole copies from this page: the second waits for the first, and both changes stay
  await fresh('r7');
  await p.evaluate(async () => {
    const old = JSON.parse(JSON.stringify(__store.items.r7));
    let open;
    window.__gate = new Promise((ok) => (open = ok));
    const one = __rb.put('items', 'r7', Object.assign({}, old, { name: 'First' }));
    const two = __rb.put('items', 'r7', Object.assign({}, old, { note: 'Second' }));
    window.__gate = null;
    open();
    await Promise.all([one, two]);
  });
  await settle(p);
  console.log('two quick saves:', await say('r7', 'name', 'note', 'rev'));
  // taking back a delete is no race either: the record returns as the Undo says, not as this page last saved it
  await fresh('r8');
  await p.evaluate(async () => {
    const path = 'data/users/u1/rb/items/r8',
      old = JSON.parse(JSON.stringify(__store.items.r8));
    await __rb.patch('items', 'r8', { name: 'Dragged' });
    window.log = await __ver.runOps([{ del: path, undo: { set: path, data: old } }], 'Delete');
  });
  await p.waitForFunction(() => !__subs.has('items', 'r8'));
  await p.evaluate(() => __ver.undoOps(log));
  await settle(p);
  console.log('a delete taken back:', await say('r8', 'name'));
  // the other window's save landed, and this page saves again before it has seen that
  const unseen = (id, theirs, how) =>
    p.evaluate(
      async ([i, t, h]) => {
        const old = JSON.parse(JSON.stringify(__store.items[i]));
        await __rb.patch('items', i, { name: 'Mine' });
        const held = JSON.parse(JSON.stringify(__store.items[i]));
        __emit('items');
        __store.items[i] = Object.assign({}, old, t, { rev: old.rev + 1, updatedAt: 99 });
        return (h.put ? __rb.put('items', i, Object.assign(held, h.put)) : __rb.patch('items', i, h.patch)).then(
          () => 'saved',
          (e) => e.message,
        );
      },
      [id, theirs, how],
    );
  await fresh('r9');
  console.log('a whole save after it:', await unseen('r9', { version: '2.0' }, { put: { note: 'Also mine' } }));
  await settle(p);
  console.log('all three stay:', await say('r9', 'name', 'version', 'note'));
  await fresh('ra');
  const conf = { patch: { status: 'official', verifiedAt: '2026-12-23' } };
  console.log('a Confirm after it:', await unseen('ra', { version: '2.0' }, conf), '|', await say('ra', 'status'));
  // a delete waits for the saves before it, so none of them brings the record back
  await fresh('rb');
  await p.evaluate(async () => {
    const old = JSON.parse(JSON.stringify(__store.items.rb));
    await Promise.all([
      __rb.put('items', 'rb', Object.assign({}, old, { name: 'One' })),
      __rb.put('items', 'rb', Object.assign({}, old, { name: 'Two' })),
      __gw.gw.del('items', 'rb'),
    ]);
  });
  await settle(p);
  console.log('saved twice, then deleted:', await p.evaluate(() => (__store.items.rb ? 'back again' : 'gone')));
  console.log('errors', errs.length ? errs.join(' | ') : 'none');
  await b.close();
})();
