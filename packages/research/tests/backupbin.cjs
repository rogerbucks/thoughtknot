// The recycle bin and earlier versions in the backup file: what the file holds, what a restore adds, and Undo.
// Also a file without them, a bin that cannot be read, and the size of each part of a change's journal.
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
  const counts = () =>
    p.evaluate(() => {
      const n = (c) => Object.keys(__store[c] || {}).length;
      return `items ${n('items')}, bin ${n('bin')}, versions ${n('versions')}`;
    });
  const download = async () => {
    await p.evaluate(() => document.querySelector('#backupBtn').click());
    const had = await p.evaluate(() => (window.__saved || []).length);
    await p.click('dialog button:text-is("Download a backup")');
    await p.waitForFunction((n) => (window.__saved || []).length > n, had);
    await settle(p);
    await p.keyboard.press('Escape');
    return p.evaluate(() => __saved[__saved.length - 1].data);
  };
  const plan = (text) =>
    p.evaluate(async (t) => {
      const x = __bk.parse(t);
      x.have = await __bk.have();
      const r = __bk.plan(x, false);
      return `records ${r.add + r.chg}, bin ${r.hist.bin}, versions ${r.hist.versions}, skipped ${r.bad}`;
    }, text);
  await p.goto('file://' + OUT + '/index.html#overview');
  await loaded(p);
  // two saves make versions, and a delete makes an entry in the bin
  await p.evaluate(async () => {
    __ver.VER.join = 0;
    await __rb.put('items', 'i2', { topic: 't1', kind: 'term', name: 'Risk', status: 'not checked' });
    await __rb.put('items', 'i3', { topic: 't1', kind: 'term', name: 'Old term', status: 'not checked' });
  });
  for (const name of ['Risk, in short', 'Risk, defined']) {
    await settle(p);
    await p.evaluate((n) => __rb.patch('items', 'i2', { name: n }), name);
  }
  await settle(p);
  await p.evaluate(() => __gw.gw.del('items', 'i3'));
  await settle(p);
  const text = await download();
  const file = JSON.parse(text);
  console.log(
    'file',
    `version ${file.version},`,
    'bin',
    JSON.stringify(file.bin.map((r) => [r.home, r.data.rid, r.data.data.name])),
    'versions of i2',
    JSON.stringify(
      file.versions
        .filter((r) => r.data.rid === 'i2')
        .map((r) => [r.data.rev, r.data.data.name])
        .sort(),
    ),
  );
  console.log('on the same store:', await plan(text));

  // an empty store, as after a reset or in a new account of the same person
  const wipe = () =>
    p.evaluate(() => {
      ['items', 'bin', 'versions'].forEach((c) => {
        Object.keys(__store[c] || {}).forEach((id) => delete __store[c][id]);
        __emit(c);
      });
    });
  await wipe();
  await settle(p);
  console.log('emptied:', await counts());
  console.log('plan:', await plan(text));
  await p.evaluate(() => document.querySelector('#backupBtn').click());
  await p.setInputFiles('dialog input[type=file]', {
    name: 'mine.json',
    mimeType: 'application/json',
    buffer: Buffer.from(text),
  });
  await p.waitForFunction(() => /recycle bin/.test((document.querySelector('dialog [role=status]') || {}).textContent));
  await p.waitForSelector('dialog button.primary:text-is("Restore"):not([disabled])');
  console.log('dialog:', await p.textContent('dialog [role=status]'));
  await p.click('dialog button.primary:text-is("Restore")');
  await p.waitForFunction(() => /Restored/.test(document.querySelector('#toast').textContent));
  await settle(p);
  console.log('says:', await p.textContent('#toast span'));
  const newest = await p.evaluate(() => {
    const vs = Object.values(__store.versions).filter((v) => v.rid === 'i2' && v.act !== 'restore from mine.json');
    return __store.items.i2.rev > Math.max(...vs.map((v) => v.rev));
  });
  console.log('restored:', await counts(), '| newer than its versions', newest);
  await p.click('#toast button');
  await p.waitForFunction(() => !Object.keys(__store.items).length);
  await settle(p);
  const left = await p.evaluate(
    (f) => ({
      bin: f.bin.filter((r) => __store.bin[r.id]).length,
      versions: f.versions.filter((r) => (__store.versions[r.id] || {}).at === r.data.at).length,
    }),
    file,
  );
  console.log('undone, copies from the file left:', JSON.stringify(left));

  // again, from code: a second run adds nothing, and the deletion can be put back
  const run = (t) =>
    p.evaluate(async (x) => {
      const f = __bk.parse(x);
      f.have = await __bk.have();
      await __bk.run(__bk.plan(f, false), 'restore test');
    }, t);
  await wipe();
  await settle(p);
  await run(text);
  await settle(p);
  console.log('second run:', await plan(text));
  await p.evaluate(() => {
    const id = Object.keys(__store.bin)[0];
    __store.bin[id].label = 'Kept as the store had it';
    __emit('bin');
  });
  await run(text);
  console.log(
    'a copy in the store stays:',
    await p.evaluate(() =>
      Object.values(__store.bin)
        .map((r) => r.label)
        .join(),
    ),
  );
  await p.goto('file://' + OUT + '/index.html#bin');
  await p.waitForSelector('.binrow button:text-is("Restore")');
  await p.click('.binrow button:text-is("Restore")');
  await p.waitForFunction(() => !!__store.items.i3);
  await settle(p);
  console.log(
    'put back from the bin:',
    await p.evaluate(() => [__store.items.i3.name, __store.items.i3.status].join()),
  );

  // a run cut off midway: the deleted record is in the bin, and its version still follows
  await wipe();
  await settle(p);
  await p.evaluate(() => {
    window.__failWrites = ['data/users/u1/rb/versions/items~i3'];
  });
  await run(text);
  await settle(p);
  const old3 = () => p.evaluate(() => Object.values(__store.versions).filter((v) => v.rid === 'i3').length);
  const cut = await old3();
  await p.evaluate(() => {
    window.__failWrites = [];
  });
  await run(text);
  console.log('cut off midway: versions of i3', cut, 'then', await old3());

  // a version saved in the same place meanwhile is neither replaced nor taken away by Undo
  await wipe();
  await settle(p);
  const place = file.versions.find((r) => r.data.rid === 'i2' && r.data.rev === 1);
  const newer = await p.evaluate(
    async ([t, r]) => {
      const f = __bk.parse(t);
      f.have = await __bk.have();
      const plan = __bk.plan(f, false);
      const at = __ver.pPath('versions') + '/' + r.id;
      const mine = (rev) => ({ ...r.data, rev, act: 'Saved meanwhile' });
      await __bk.raw().doc(at).set(mine(51));
      await __bk.run(plan, 'restore test');
      const kept = __store.versions[r.id].rev;
      await __bk.raw().doc(at).delete();
      const again = __bk.parse(t);
      again.have = await __bk.have();
      const rows = __bk.plan(again, false);
      await __bk.run(rows, 'restore test');
      await __bk.raw().doc(at).set(mine(101));
      return kept;
    },
    [text, place],
  );
  await settle(p);
  const rev = await p.evaluate(() => {
    const rev = __store.items.i2.rev;
    document.querySelector('#toast button').click();
    return rev;
  });
  await p.waitForFunction((r) => !__store.items.i2 || __store.items.i2.rev > r, rev);
  await settle(p);
  console.log(
    'saved meanwhile, stays:',
    newer,
    'then',
    await p.evaluate((id) => (__store.versions[id] || {}).rev, place.id),
  );

  // what a file may not bring in
  const odd = JSON.parse(text);
  const row = (id, change) => {
    const r = JSON.parse(JSON.stringify(file.bin[0]));
    r.data.rid = id;
    r.data.data.name = id;
    Object.assign(r.data, change);
    r.id = r.data.batch + '.' + r.data.c + '~' + id;
    return r;
  };
  odd.bin = [
    row('late', { at: Date.now() - 31 * 24 * 3600 * 1000 }),
    Object.assign(row('moved', {}), { id: 'elsewhere' }),
    row('evil', { c: 'users' }),
    row('nowhere', { home: 's' }),
    row('forever', { at: 9e15 }),
    row('forged', {
      id: 'items~i1',
      _home: 's',
      data: { topic: 't1', kind: 'term', name: 'Forged', status: 'official' },
    }),
  ];
  odd.versions = [Object.assign({}, file.versions[0], { id: '../../x' })];
  await wipe();
  await settle(p);
  console.log('odd rows:', await plan(JSON.stringify(odd)));

  console.log(
    'fields a copy never has:',
    await p.evaluate((t) => {
      const d = __bk.parse(t).bin.find((r) => r.data.rid === 'forged').data;
      return ['id', '_home'].filter((k) => k in d).length;
    }, JSON.stringify(odd)),
  );

  // a file from before this has neither list
  const old = JSON.parse(text);
  delete old.bin;
  delete old.versions;
  console.log('older file:', await plan(JSON.stringify(old)));
  await run(JSON.stringify(old));
  await settle(p);
  console.log('older file restored:', await p.evaluate(() => Object.keys(__store.items).sort().join()));

  // a bin that cannot be read: the file is saved without it, and says so
  await p.evaluate(() => {
    window.__failRead = ['bin'];
  });
  const part = JSON.parse(await download());
  console.log('bin not read:', part.bin.length, 'in the file |', await p.textContent('#toast'));
  console.log(
    'plan then:',
    await p.evaluate(async (t) => {
      const x = __bk.parse(t);
      x.have = await __bk.have();
      const r = __bk.plan(x, false);
      return `bin ${r.hist.bin}, not read: ${r.hist.left.join()}`;
    }, text),
  );
  await p.evaluate(() => {
    window.__failRead = [];
  });

  // notes kept with the items (one store): their versions come back with them
  await wipe();
  await settle(p);
  await p.evaluate(() => __rb.put('boardels', 'n1', { topic: 't1', type: 'note', text: 'First words', x: 1, y: 1 }));
  await settle(p);
  await p.evaluate(() => __rb.patch('boardels', 'n1', { text: 'Later words' }));
  await settle(p);
  await p.evaluate(() => __onem.run('t1'));
  await settle(p);
  const moved = await download();
  await wipe();
  await settle(p);
  await run(moved);
  await settle(p);
  console.log(
    'one store: note back',
    await p.evaluate(() => __store.items.n1.text),
    '| its first words are in the history',
    await p.evaluate(() =>
      Object.values(__store.versions).some((v) => v.key === 'boardels~n1' && v.data.text === 'First words'),
    ),
  );

  await p.click('#toast button');
  await p.waitForFunction(() => !__store.items.n1);
  await settle(p);
  console.log('its Undo takes the note away again:', await p.evaluate(() => Object.keys(__store.items).length));

  // big records: no part of the journal is over what the store takes in one document
  const parts = await p.evaluate(async () => {
    const ops = [];
    for (let i = 0; i < 8; i++)
      ops.push({
        set: __ver.pPath('items') + '/big' + i,
        data: { topic: 't1', kind: 'term', name: 'Big ' + i, note: 'x'.repeat(90000), status: 'not checked' },
        undo: { del: __ver.pPath('items') + '/big' + i },
      });
    return __rb.parts(ops).map((x) => [x.length, JSON.stringify(x).length < 256 * 1024].join());
  });
  console.log('journal parts:', parts.join(' | '));
  console.log('errors', errs.length ? errs : 'none');
  await b.close();
})();
