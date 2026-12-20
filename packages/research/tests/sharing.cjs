// Stream P: private storage, moving old shared data, sharing a workspace or parts, and the shared copy receiving a sync.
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
  const p = await b.newPage({ viewport: { width: 1366, height: 900 } });
  p.on('pageerror', (e) => errs.push(e.message));
  const keys = (c) =>
    p.evaluate(
      (c) =>
        Object.keys(__store[c] || {})
          .sort()
          .join(','),
      c,
    );
  await p.goto('file://' + OUT + '/index.html#overview');
  await p.waitForTimeout(400);
  // old shared storage: the owner is offered a move
  await p.evaluate(() => {
    __store.legacy_topics = { old1: { name: 'Old topic', createdAt: 0 } };
    __store.legacy_items = { oi: { topic: 'old1', kind: 'term', name: 'Old item' } };
    __emit('legacy_topics');
    __emit('legacy_items');
  });
  await p.waitForTimeout(300);
  console.log('legacy banner', /old shared storage/.test(await p.textContent('#banner')));
  await p.click('#banner button');
  await p.waitForTimeout(600);
  console.log(
    'after move: private topics',
    await keys('topics'),
    'legacy',
    (await keys('legacy_topics')) + '|' + (await keys('legacy_items')),
    'banner',
    JSON.stringify(await p.textContent('#banner')),
  );
  console.log('label', await p.textContent('#shareBtn'));
  // share parts: one element
  await p.click('#shareBtn');
  await p.waitForTimeout(200);
  await p.check('#sh_item_i1');
  await p.click('dialog button:text-is("Save sharing")');
  await p.waitForTimeout(600);
  console.log(
    'part: shared items',
    await keys('shared_items'),
    'stub',
    JSON.stringify(await p.evaluate(() => __store.shared_topics && __store.shared_topics.t1)),
    'private items',
    await keys('items'),
  );
  console.log('label', await p.textContent('#shareBtn'));
  // unshare it again: stub goes too
  await p.click('#shareBtn');
  await p.waitForTimeout(200);
  await p.uncheck('#sh_item_i1');
  await p.click('dialog button:text-is("Save sharing")');
  await p.waitForTimeout(600);
  console.log(
    'unshared: shared items',
    JSON.stringify(await keys('shared_items')),
    'stubs',
    JSON.stringify(await keys('shared_topics')),
    'private items',
    await keys('items'),
  );
  // whole workspace
  await p.click('#shareBtn');
  await p.waitForTimeout(200);
  await p.click('dialog button:text-is("Share the whole workspace")');
  await p.click('dialog button:text-is("Share workspace")');
  await p.waitForTimeout(700);
  console.log(
    'shared: topics',
    await keys('shared_topics'),
    'items',
    await keys('shared_items'),
    'private topics',
    await keys('topics'),
    'sharedBy',
    await p.evaluate(() => __store.shared_topics.t1.sharedBy),
  );
  console.log('label', await p.textContent('#shareBtn'));
  await p.click('#shareBtn');
  await p.waitForTimeout(200);
  await p.click('dialog button:text-is("Make private again")');
  await p.click('dialog button:text-is("Make private")');
  await p.waitForTimeout(700);
  console.log(
    'private again: topics',
    await keys('topics'),
    'shared',
    JSON.stringify((await keys('shared_topics')) + '|' + (await keys('shared_items'))),
  );
  // named sharing: the copy receives a sync from its owner
  const q = await b.newPage();
  q.on('pageerror', (e) => errs.push('copy ' + e.message));
  await q.addInitScript(() => {
    window.__embedInput = {
      rb: 'sync',
      seq: 0,
      topic: 'tx',
      docs: [
        { c: 'topics', id: 'tx', data: { name: 'Sent topic' } },
        { c: 'items', id: 'ix', data: { topic: 'tx', kind: 'term', name: 'Sent item' } },
        { c: 'bad', id: 'z', data: {} },
      ],
      last: true,
      ids: { topics: ['tx'], items: ['ix'] },
    };
  });
  await q.goto('file://' + OUT + '/index.html#overview');
  await q.waitForTimeout(700);
  console.log(
    'copy saved',
    await q.evaluate(
      () =>
        Object.keys(__store.shared_topics || {}).join(',') + '|' + Object.keys(__store.shared_items || {}).join(','),
    ),
    'ack',
    JSON.stringify(await q.evaluate(() => __emitted)),
  );
  await q.evaluate(() =>
    __sendInput({
      rb: 'sync',
      seq: 1,
      topic: 'tx',
      docs: [{ c: 'topics', id: 'tx', data: { name: 'Sent topic v2' } }],
      last: true,
      ids: { topics: ['tx'], items: [] },
    }),
  );
  await q.waitForTimeout(500);
  console.log(
    'copy resync',
    await q.evaluate(() => __store.shared_topics.tx.name + '|' + Object.keys(__store.shared_items).join(',')),
    'topic shown',
    await q.evaluate(() => [...document.querySelectorAll('#topicSel option')].map((o) => o.textContent).join(',')),
  );
  console.log('errors', errs);
  await b.close();
})();
