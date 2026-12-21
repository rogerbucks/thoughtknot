// Backup and restore: download, parse checks, restore plan, journaled restore with undo, daily snapshots.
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
    if (m.type() === 'error') errs.push(m.text());
  });
  await p.goto('file://' + OUT + '/index.html#overview');
  // seed only once the app has loaded its workspace and named it in the address
  await loaded(p);
  await p.evaluate(() => {
    const S = __store;
    S.items.i2 = {
      topic: 't1',
      kind: 'document',
      name: 'Policy v2',
      status: 'official',
      verifiedAt: '2026-12-01',
      rev: 3,
    };
    S.items.i3 = { topic: 't1', kind: 'term', name: 'Claimed official', status: 'official', rev: 1 };
    S.items.i4 = { topic: 't1', kind: 'term', name: 'Was official', status: 'official', rev: 1 };
    ['items'].forEach(__emit);
  });
  await settle(p);
  // download
  await p.click('#backupBtn');
  await p.click('dialog button:text-is("Download a backup")');
  await settle(p);
  const sv = await p.evaluate(() => __saved[__saved.length - 1]);
  const bk = JSON.parse(sv.data);
  console.log(
    'file',
    /^thoughtknot-backup-\d{4}-\d{2}-\d{2}\.json$/.test(sv.filename),
    'format',
    bk.format,
    'items',
    bk.collections.items.length,
    'keeps rev',
    bk.collections.items.find((r) => r.id === 'i2').data.rev,
  );
  await p.keyboard.press('Escape');
  // parse refuses what is not a backup
  const bad = await p.evaluate(() =>
    ['{}', 'not json', JSON.stringify({ format: 'thoughtknot-backup', version: 99, collections: {} })].map((t) => {
      try {
        __bk.parse(t);
        return 'accepted';
      } catch (e) {
        return e.message;
      }
    }),
  );
  console.log('refused', JSON.stringify(bad));
  const filtered = await p.evaluate(() => {
    const x = __bk.parse(
      JSON.stringify({
        format: 'thoughtknot-backup',
        version: 1,
        collections: {
          items: [
            { id: 'ok1', home: 'p', data: { topic: 't1', name: 'A', kind: 'term' } },
            { id: '../x', home: 'p', data: {} },
            { id: 'ok2', home: 'q', data: {} },
          ],
          evil: [{ id: 'a', home: 'p', data: {} }],
        },
      }),
    );
    return [x.collections.items.length, x.bad, Object.keys(x.collections).join()];
  });
  console.log('filtered', JSON.stringify(filtered));
  // someone else's backup
  console.log(
    'other user',
    await p.evaluate(() => {
      try {
        __bk.plan({ user: 'u9', collections: {} });
        return 'planned';
      } catch (e) {
        return e.message;
      }
    }),
  );
  // change data, then restore the backup
  await p.evaluate(() => {
    const S = __store;
    S.items.i2.name = 'Policy v3';
    S.items.i2.rev = 4;
    delete S.items.i1;
    delete S.items.i4;
    S.items.i9 = { topic: 't1', kind: 'term', name: 'Made later' };
    __emit('items');
  });
  await settle(p);
  const plan = await p.evaluate((b) => {
    const x = __bk.parse(JSON.stringify(b));
    const pl = __bk.plan(x, false);
    const pr = __bk.plan(x, true);
    return [pl.add, pl.chg, pl.rem, pr.rem];
  }, bk);
  console.log('plan add,change,remove; with remove', JSON.stringify(plan));
  await p.evaluate((b) => __bk.run(__bk.plan(__bk.parse(JSON.stringify(b)), false), 'restore test'), bk);
  await settle(p);
  const after = await p.evaluate(() => {
    const I = __store.items;
    return {
      i1: !!I.i1,
      i2: I.i2.name,
      i2rev: I.i2.rev,
      i2status: I.i2.status,
      i3: I.i3.status,
      i4: I.i4 && I.i4.status,
      i9: !!I.i9,
      journal: Object.keys(__store)
        .filter((k) => /rb_journal/.test(k))
        .map((k) => Object.keys(__store[k]).length),
    };
  });
  console.log('after restore', JSON.stringify(after));
  await p.click('#toast button');
  await settle(p);
  console.log('after undo', await p.evaluate(() => [!!__store.items.i1, __store.items.i2.name].join(' ')));
  // snapshots: one per day, newest seven kept
  await p.evaluate(() => __bk.snapshot());
  await settle(p);
  const snaps = await p.evaluate(() => __bk.index());
  console.log('snapshots', snaps.length, snaps[0].count > 0);
  const snapItems = await p.evaluate((s) => __bk.load(s).then((x) => x.collections.items.length), snaps[0]);
  console.log('snapshot loads items', snapItems);
  // snapshots are stored packed, and a snapshot from before packing still loads
  const packed = await p.evaluate((s) => {
    const part = __store.backup[s.id + '_0'];
    const plain = JSON.stringify(
      Object.keys(__store)
        .filter((c) => !/backup/.test(c))
        .map((c) => __store[c]),
    ).length;
    return [s.z, typeof part.b64, !part.recs, s.bytes < plain].join(' ');
  }, snaps[0]);
  console.log('snapshot packed', packed);
  const old = await p.evaluate(() => {
    __store.backup.sold_0 = {
      snap: 'sold',
      n: 0,
      recs: [
        {
          c: 'items',
          id: 'i9',
          home: 'p',
          data: { topic: 't1', kind: 'term', name: 'Old one', status: 'not checked' },
        },
      ],
    };
    return __bk
      .load({ id: 'sold', at: '2026-12-01T00:00:00Z', parts: 1 })
      .then((x) => x.collections.items.map((r) => r.data.name).join(','));
  });
  console.log('older plain snapshot loads', old);
  await p.click('#backupBtn');
  await settle(p);
  console.log('dialog lists', await p.locator('dialog li').count());
  await p.waitForFunction(() => /^Your store: /.test((document.querySelector('#storeUse') || {}).textContent || ''));
  console.log(
    'store line',
    await p.evaluate(() =>
      /^Your store: [\d.]+ MB of 100 MB \(\d+%\)\. Records/.test(document.querySelector('#storeUse').textContent),
    ),
  );
  const refused = await p.evaluate(() =>
    __gw.gw
      .put('layout', 'big', { topic: 't1', item: 'i1', container: 'main', x: 1, y: 1, pad: 'x'.repeat(5000) })
      .then(
        () => 'saved',
        (e) => e.message,
      ),
  );
  console.log('budget', refused);
  const full = await p.evaluate(() => {
    const B = __store_budget;
    return B.line({ total: 85 * 1048576, records: 80 * 1048576, logs: 3 * 1048576, snaps: 2 * 1048576, share: 0.85 });
  });
  console.log('nearly full', full);
  console.log('errors', errs);
  await b.close();
})();
