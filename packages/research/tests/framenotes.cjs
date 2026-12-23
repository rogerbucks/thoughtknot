// spec/36 frames hold notes. In a switched workspace a frame holds what it surrounds, read from its members. A frame
// round notes that all sit in one note is part of that note instead. A frame needs no name, search finds it as a
// note that says what it holds, and deleting a frame bins none of its notes.
const OUT = require('./pw.cjs').out;
const { chromium, loaded } = require('./pw.cjs');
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
  await p.goto('file://' + OUT + '/index.html#overview');
  await loaded(p);
  await p.evaluate(() => {
    const S = __store,
      note = (text, more) =>
        Object.assign({ topic: 't1', type: 'note', container: 'main', text, x: 0, y: 0, by: 'you' }, more);
    S.topics.t1.ctnLinks = true;
    S.topics.t2 = S.topics.t2 || { name: 'Other workspace', createdAt: 2 };
    S.boardels = S.boardels || {};
    Object.assign(S.boardels, {
      plan: note('Event plan'),
      venue: note('Book venue', { createdAt: 1 }),
      food: note('Order food', { createdAt: 2 }),
      music: note('Find a band', { createdAt: 3 }),
      g1: {
        topic: 't1',
        type: 'group',
        container: 'main',
        label: 'Bookings',
        members: ['venue', 'food'],
        createdAt: 10,
      },
      g2: { topic: 't1', type: 'group', container: 'main', label: '', members: ['food', 'music'], createdAt: 11 },
      s1: note('Quote A', { container: 'c1' }),
      s2: note('Quote B', { container: 'c1' }),
      s3: note('Quote C', { container: 'c1' }),
      sg: { topic: 't1', type: 'group', container: 'c1', label: 'Cheapest', members: ['s2', 's3'], createdAt: 12 },
      o1: note('Elsewhere', { topic: 't2' }),
      og: { topic: 't2', type: 'group', container: 'main', label: 'Old frame', members: ['o1'] },
    });
    S.containers = S.containers || {};
    S.containers.c1 = { topic: 't1', name: 'Venue research', kind: 'board', createdAt: 5 };
    S.placements = S.placements || {};
    const link = (inId, id, at) =>
      (S.placements['pt-' + inId + '-' + id] = {
        topic: 't1',
        in: inId,
        el: { c: 'boardels', id },
        at,
        by: 'you',
        createdAt: at + 1,
      });
    link('plan', 'venue', 0);
    link('plan', 'food', 1);
    ['topics', 'containers', 'boardels', 'placements'].forEach(__emit);
  });
  await p.waitForFunction(() => window.__frn && __parts.kids('plan').length >= 2);
  const kids = (id) => p.evaluate((id) => __parts.kids(id).join(',') || 'none', id);
  const parents = (id) => p.evaluate((id) => __ctn.parents(id).join(',') || 'none', id);
  // 1. a frame round notes that all sit in one note is part of that note, and holds nothing itself
  console.log('frame in its note', await kids('plan'), '·', await kids('g1'), '· held by', await parents('g1'));
  // 2. otherwise the frame holds what it surrounds; a note can be in its note and a frame
  console.log(
    'frame holds',
    await kids('g2'),
    '· food in',
    await parents('food'),
    '· music in',
    await parents('music'),
  );
  // 3. a frame with no name shows its first note's words
  console.log('names', await p.evaluate(() => __frn.name('g1') + ' | ' + __frn.name('g2')));
  // 4. search finds a frame as a note that says what it holds
  console.log(
    'search',
    await p.evaluate(() =>
      __frn
        .search()
        .filter((r) => r.id === 'g1' || r.id === 'g2')
        .map((r) => r.kind + ': ' + r.label)
        .join(' | '),
    ),
  );
  // 5. a workspace not switched keeps frames as frames
  console.log('not switched', await kids('og'), '·', await parents('o1'));
  // 6. drawing a frame asks for no name
  await p.evaluate(() => __frn.frame(['venue', 'music']));
  await p.waitForFunction(() =>
    Object.values(__store.boardels).some((g) => g.type === 'group' && g.members.join() === 'venue,music'),
  );
  const g3 = await p.evaluate(() =>
    Object.keys(__store.boardels).find((k) => (__store.boardels[k].members || []).join() === 'venue,music'),
  );
  console.log(
    'drawn frame',
    JSON.stringify(await p.evaluate((g) => __store.boardels[g].label, g3)),
    '·',
    (await kids(g3)) === 'venue,music' ? 'holds both' : await kids(g3),
  );
  // 7. a section holds what is on it and not in one of its frames
  console.log('section holds', await kids('c1'), '· Quote B in', await parents('s2'));
  console.log(
    'section in search',
    await p.evaluate(() =>
      __frn
        .search()
        .filter((r) => r.id === 'c1')
        .map((r) => r.kind + ': ' + r.label)
        .join(''),
    ),
  );
  // 8. deleting a frame bins none of its notes
  await p.evaluate(() => __frn.del('g2'));
  await p.waitForFunction(() => !__store.boardels.g2);
  console.log(
    'frame deleted, notes kept',
    await p.evaluate(() => ['food', 'music'].filter((k) => __store.boardels[k]).join(',')),
  );
  console.log('errors', errs.join(' | ') || 'none');
  await b.close();
})();
