// spec/36 contains change-over. Switching a workspace turns parent fields into contains links with the same places,
// counts them, and keeps the old fields. Going back keeps each note in its home only. Trying it on a copy switches
// only the copy, and also keeps the copy's notes with the items. The workspace menu offers the copy, and going back
// once switched.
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
    S.boardels = S.boardels || {};
    Object.assign(S.boardels, {
      meet: note('Meeting notes'),
      event: note('Event plan'),
      mins: note('Minutes', { parent: 'meet', at: 0, createdAt: 1 }),
      venue: note('Book venue', { parent: 'meet', at: 1, createdAt: 2 }),
      deposit: note('Pay deposit', { parent: 'venue', at: 0, createdAt: 3 }),
    });
    ['topics', 'boardels'].forEach(__emit);
  });
  await p.waitForFunction(() => window.__chg && __parts.kids('meet').length === 2);
  const names = {};
  const kids = (id) => p.evaluate((id) => __parts.kids(id), id).then((l) => l.map((k) => names[k] || k).join(','));
  const links = (tid) =>
    p.evaluate((tid) => Object.values(__store.placements || {}).filter((l) => l.in && l.topic === tid).length, tid);
  const menu = (tid) => p.evaluate((tid) => __chg.menu(tid).join(' | ') || 'none', tid);
  // 1. before: one parent each; the menu offers the copy
  console.log('before', (await kids('meet')) + ' | ' + (await kids('venue')), '· links', await links('t1'));
  console.log('menu before', await menu('t1'));
  // 2. the switch: a link for each part, the same order, parent fields kept
  const moved = await p.evaluate(() => __chg.on('t1'));
  console.log('switched', moved, 'parts · flag', await p.evaluate(() => __store.topics.t1.ctnLinks));
  console.log('after', (await kids('meet')) + ' | ' + (await kids('venue')), '· links', await links('t1'));
  console.log('parent kept', await p.evaluate(() => __store.boardels.venue.parent));
  console.log('menu after', await menu('t1'));
  // 3. a note can now go in a second note
  await p.evaluate(() => __ctn.put('venue', 'event'));
  await p.waitForFunction(() => __parts.kids('event').indexOf('venue') >= 0);
  console.log('inside two', (await kids('meet')) + ' | ' + (await kids('event')));
  // 4. going back: home only, parent written, links gone
  await p.evaluate(() => __chg.back('t1'));
  console.log(
    'back',
    (await kids('meet')) + ' | ' + ((await kids('event')) || 'none') + ' | ' + (await kids('venue')),
    '· links',
    await links('t1'),
    '· flag',
    await p.evaluate(() => __store.topics.t1.ctnLinks),
  );
  // 5. a trial copy gets both changes, notes inside many notes and notes kept with items; the workspace gets neither
  const cid = await p.evaluate(() => __chg.copy('t1'));
  const copy = await p.evaluate((cid) => {
    const S = __store,
      t = S.topics[cid],
      all = Object.assign({}, S.boardels, S.items),
      byText = (x) => Object.keys(all).find((k) => all[k].topic === cid && all[k].text === x),
      text = (ids) => ids.map((k) => all[k].text).join(',');
    return [
      t.name,
      t.ctnLinks,
      'notes with items ' + t.oneStore,
      Object.keys(S.boardels).filter((k) => S.boardels[k].topic === cid && S.boardels[k].type === 'note').length +
        ' notes left among board records',
      text(__parts.kids(byText('Meeting notes'))),
      text(__parts.kids(byText('Book venue'))),
    ].join(' · ');
  }, cid);
  console.log('copy', copy, '· copy links', await links(cid));
  console.log(
    'workspace untouched',
    await p.evaluate(() => __store.topics.t1.ctnLinks + ' ' + !!__store.topics.t1.oneStore),
    '·',
    await links('t1'),
  );
  console.log('errors', errs.join(' | ') || 'none');
  await b.close();
})();
