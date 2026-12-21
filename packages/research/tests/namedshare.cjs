// Named sharing (spec/37): the owner shares a workspace with one person as editor. Their copy leaves out what is
// held back, internal or another client's, and shows a locked placeholder for a private link end. The person's
// comment comes back as a change the owner's app checks and saves. Forged changes are refused.
// Two pages, one per person; the scenario carries the store between them, as the real store would.
const { chromium, out: OUT, loaded } = require('./pw.cjs');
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
  const page = async (viewer) => {
    const ctx = await b.newContext({ viewport: { width: 1366, height: 900 } });
    await ctx.addInitScript((v) => {
      window.__viewer = v;
      localStorage.setItem(
        'rb.user',
        JSON.stringify({
          clients: [
            { id: 'c1', name: 'Acme' },
            { id: 'c2', name: 'Beta' },
          ],
        }),
      );
    }, viewer);
    const p = await ctx.newPage();
    p.on('pageerror', (e) => errs.push(viewer + ': ' + e.message));
    return p;
  };
  const keys = (p, c) =>
    p.evaluate(
      (c) =>
        Object.keys(__store[c] || {})
          .sort()
          .join(','),
      c,
    );
  // carries every collection under a prefix from one page's store to the other's, as the shared store would
  const carry = (from, to, prefix) =>
    from
      .evaluate(
        (pre) =>
          JSON.stringify(
            Object.keys(__store)
              .filter((k) => k.indexOf(pre) === 0)
              .map((k) => [k, __store[k]]),
          ),
        prefix,
      )
      .then((j) =>
        to.evaluate((j) => {
          JSON.parse(j).forEach(([k, v]) => {
            __store[k] = v;
            __emit(k);
          });
        }, j),
      );
  const o = await page('u1');
  await o.goto('file://' + OUT + '/index.html#overview');
  await loaded(o);
  await o.evaluate(() => {
    Object.assign(__store.topics, {
      t1: Object.assign(__store.topics.t1, {
        client: 'c1',
        vocabs: { home: '', refs: [{ id: 'v1' }, { id: 'v3' }] },
      }),
      t2: { name: 'Beta work', client: 'c2', createdAt: 2 },
      v1: { name: 'Global terms', vocab: { scope: 'global' }, createdAt: 3 },
      v2: { name: 'Beta terms', vocab: { scope: 'client', client: 'c2' }, createdAt: 4 },
      v3: { name: 'Acme terms', vocab: { scope: 'client', client: 'c1' }, createdAt: 5 },
    });
    Object.assign(__store.items, {
      i2: { topic: 't1', kind: 'term', name: 'Access', status: 'official' },
      ih: { topic: 't1', kind: 'term', name: 'From the vault', obsidian: { at: 1 } },
      x1: { topic: 't2', kind: 'term', name: 'Beta secret' },
      vg: { topic: 'v1', kind: 'term', name: 'Global term' },
      vb: { topic: 'v2', kind: 'term', name: 'Beta term' },
      va: { topic: 'v3', kind: 'term', name: 'Acme term' },
    });
    __store.relations = { r1: { topic: 't1', from: 'i1', to: 'x1', label: 'depends on', status: 'not checked' } };
    __store.pages = { pg1: { topic: 't1', name: 'Findings' }, pg2: { topic: 't1', name: '.Notes' } };
    ['topics', 'items', 'relations', 'pages'].forEach(__emit);
  });
  // the seeded page has been drawn into the workspace once the navigator lists it
  await o.waitForFunction(() => /Findings/.test(document.body.textContent));
  await o.click('#shareBtn');
  await o.waitForSelector('#ns_q');
  await o.fill('#ns_q', 'Sa');
  await o.click('dialog button:text-is("Sam (guest)")');
  await o.selectOption('#ns_role', 'editor');
  await o.click('dialog button:text-is("Share with this person")');
  await o.waitForFunction(() => !!(__store['shares/u2/meta'] && Object.keys(__store['shares/u2/meta']).length));
  console.log('copy items', await keys(o, 'shares/u2/items'));
  console.log('copy topics', await keys(o, 'shares/u2/topics'), 'pages', await keys(o, 'shares/u2/pages'));
  console.log(
    'locked placeholder',
    JSON.stringify(
      await o.evaluate(() =>
        (({ name, kind, locked, topic }) => ({ name, kind, locked, topic }))(__store['shares/u2/items'].x1),
      ),
    ),
    'official kept',
    await o.evaluate(() => __store['shares/u2/items'].i2.status),
  );
  const man = await o.evaluate(() => Object.values(__store['shares/u2/meta'])[0]);
  console.log('manifest', man.role, man.client, JSON.stringify(man.left));
  await o.waitForFunction(() => document.querySelector('#shareBtn').textContent !== 'Private');
  console.log('label', await o.textContent('#shareBtn'));
  // the person opens the app: they see only their copy
  const g = await page('u2');
  await g.goto('file://' + OUT + '/index.html#overview');
  await g.waitForSelector('#view section');
  await g.evaluate(() => {
    __store.shared_topics = { t9: { name: 'Everyone area', createdAt: 9 } };
    __emit('shared_topics');
  });
  await carry(o, g, 'shares/u2/');
  await g.goto('file://' + OUT + '/index.html#pages-tt1-ppg1');
  await g.waitForSelector('.cmstrip');
  await g.waitForFunction(() => document.querySelector('#shareBtn').textContent === 'Shared with you');
  console.log('guest label', await g.textContent('#shareBtn'));
  console.log('guest sees the app-wide area', /Everyone area/.test(await g.textContent('body')));
  await g.click('.cmstrip button:text-is("Comment on this page")');
  await g.fill('#f_cmtext', 'Add the vendor list');
  await g.click('dialog button[type=submit]');
  await g.waitForFunction(() => !!(__store['inbox/u2/ops'] && Object.keys(__store['inbox/u2/ops']).length));
  const op = await g.evaluate(() => Object.values(__store['inbox/u2/ops'])[0]);
  console.log('sent', op.kind, op.c, op.fields.text, 'in the copy', await keys(g, 'shares/u2/comments'));
  // the owner's app takes it, plus three forged changes
  await carry(g, o, 'inbox/u2/');
  await o.evaluate((gid) => {
    const ops = __store['inbox/u2/ops'];
    ops.f1 = { grant: gid, kind: 'edit', c: 'items', id: 'i1', fields: { status: 'official' }, at: 9 };
    ops.f2 = { grant: gid, kind: 'edit', c: 'items', id: 'x1', fields: { name: 'Mine now' }, at: 9 };
    ops.f3 = { grant: 'other', kind: 'add', c: 'items', id: 'n1', fields: { name: 'Sneaky', kind: 'term' }, at: 9 };
    __emit('inbox/u2/ops');
  }, man.grant);
  await o.waitForFunction(() => Object.keys(__store['inbox/u2/done'] || {}).length >= 4);
  const cm = await o.evaluate(() =>
    Object.values(__store.comments || {}).find((c) => c.text === 'Add the vendor list'),
  );
  console.log('saved comment', cm.uid, cm.topic, cm.target);
  console.log(
    'results',
    JSON.stringify(
      await o.evaluate(() =>
        Object.entries(__store['inbox/u2/done'])
          .sort()
          .map(([k, v]) => k + ' ' + v.ok + ' ' + v.why)
          .filter((x) => /^f/.test(x)),
      ),
    ),
  );
  console.log('inbox emptied', JSON.stringify(await keys(o, 'inbox/u2/ops')));
  console.log(
    'provenance by',
    await o.evaluate(() => {
      const d = Object.entries(__store.provenance || {}).find(([k]) => /^comments~/.test(k));
      return d ? d[1].entries.map((e) => e.by + ' ' + e.src).join(',') : 'none';
    }),
  );
  console.log(
    'items untouched',
    await o.evaluate(() => __store.items.i1.status + ' ' + __store.items.x1.name + ' ' + !__store.items.n1),
  );
  // the gateway refuses a share change that skipped its check, and a copy written outside the owner's publish
  console.log(
    'gateway refuses',
    JSON.stringify(
      await o.evaluate(async () => {
        const why = (p) =>
          p.then(
            () => 'saved',
            (e) => e.message,
          );
        return [
          await why(
            __gw.gw.put('items', 'n9', { topic: 't1', name: 'Unchecked', kind: 'term' }, { by: 'u2', route: 'guest' }),
          ),
          await why(__gw.gw.run([{ set: 'shares/u2/items/n9', data: { topic: 't1', name: 'Planted' } }], 'plant')),
        ];
      }),
    ),
  );
  // the owner makes them a viewer; the person's app refuses a comment before sending it
  await o.keyboard.press('Escape');
  await o.click('#shareBtn');
  await o.waitForSelector('dialog select[aria-label="Role"]');
  await o.selectOption('dialog select[aria-label="Role"]', 'viewer');
  await o.waitForFunction(() => Object.values(__store['shares/u2/meta'])[0].role === 'viewer');
  const before = (await keys(g, 'inbox/u2/ops')).split(',').length;
  await carry(o, g, 'shares/u2/');
  // the person's app has read the new role once its Share dialog names it
  await g.click('#shareBtn');
  await g.waitForFunction(() => / as viewer\./.test(document.querySelector('dialog').textContent));
  await g.keyboard.press('Escape');
  await g.click('.cmstrip button:text-is("Comment on this page")');
  await g.fill('#f_cmtext', 'One more');
  await g.click('dialog button[type=submit]');
  await g.waitForFunction(() => !!document.querySelector('dialog .ferr')?.textContent);
  console.log(
    'viewer refused',
    JSON.stringify(await g.textContent('dialog .ferr')),
    'nothing sent',
    (await keys(g, 'inbox/u2/ops')).split(',').length === before,
  );
  // stopping the share removes their copy
  await o.keyboard.press('Escape');
  await o.click('#shareBtn');
  await o.click('dialog button:text-is("Remove")');
  await o.click('dialog button:text-is("Stop sharing")');
  await o.waitForFunction(() => !Object.keys(__store['shares/u2/meta'] || {}).length);
  console.log(
    'after stop',
    JSON.stringify(await keys(o, 'shares/u2/items')),
    'grants',
    JSON.stringify(await keys(o, 'grants')),
  );
  console.log('errors', JSON.stringify(errs));
  await b.close();
})().catch((e) => {
  console.log('CRASH ' + e.message);
  process.exit(1);
});
