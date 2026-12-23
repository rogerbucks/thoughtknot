// spec/36 contains links. In a workspace switched to links, one note can sit inside many notes, each container with
// its own order. Loops, more than four levels, another workspace and a row in two tables are refused. Taking a note
// out of one container leaves it in the others. Deleting a container bins only the parts held nowhere else.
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
      note = (text) => ({ topic: 't1', type: 'note', container: 'main', text, x: 0, y: 0, by: 'you' });
    S.topics.t1.ctnLinks = true;
    S.topics.t2 = S.topics.t2 || { name: 'Other workspace', createdAt: 2 };
    S.boardels = S.boardels || {};
    Object.assign(S.boardels, {
      meet: note('Meeting notes'),
      event: note('Event plan'),
      venue: note('Book venue'),
      mins: note('Minutes'),
      old: Object.assign(note('Kept parent'), { parent: 'meet', at: 0 }),
      x1: Object.assign(note('Elsewhere'), { topic: 't2' }),
      x2: Object.assign(note('Also elsewhere'), { topic: 't2' }),
      d1: note('Level 3'),
      d2: note('Level 4'),
      d3: note('Level 5'),
      d4: note('Level 6'),
    });
    S.items = S.items || {};
    S.items.tb1 = { topic: 't1', kind: 'term', ref: 'T1', name: 'Suppliers', status: 'not checked' };
    S.items.tb2 = { topic: 't1', kind: 'term', ref: 'T2', name: 'Venues', status: 'not checked' };
    ['topics', 'items', 'boardels'].forEach(__emit);
  });
  await p.waitForFunction(() => window.__ctn && __parts.kids('meet').length === 0);
  const tryIt = (fn, arg) =>
    p.evaluate(fn, arg).then(
      () => 'saved',
      (e) => 'refused: ' + e.message.split('\n')[0].replace(/^.*Error: /, ''),
    );
  const names = {};
  const kids = (id) => p.evaluate((id) => __parts.kids(id), id).then((l) => l.map((k) => names[k] || k).join(','));
  // 1. a parent field is not read in a switched workspace; a note goes inside two notes
  console.log('parent field ignored', (await kids('meet')) || 'none');
  for (const [id, inId] of [
    ['mins', 'meet'],
    ['venue', 'meet'],
    ['venue', 'event'],
  ]) {
    await p.evaluate(([id, inId]) => __ctn.put(id, inId), [id, inId]);
    await p.waitForFunction(([id, inId]) => __parts.kids(inId).indexOf(id) >= 0, [id, inId]);
  }
  console.log('inside two', (await kids('meet')) + ' | ' + (await kids('event')));
  console.log(
    'home first',
    await p.evaluate(() => __ctn.parents('venue').join(',') + ' · ' + __parts.path('venue').join(' > ')),
  );
  console.log('no parent written', await p.evaluate(() => 'parent' in __store.boardels.venue));
  // 2. each container keeps its own order
  await p.evaluate(() => __ctn.move('venue', 'meet', 0));
  await p.waitForFunction(() => __parts.kids('meet')[0] === 'venue');
  console.log('own order', (await kids('meet')) + ' | ' + (await kids('event')));
  // 3. the checks
  console.log('itself', await tryIt(() => __ctn.put('meet', 'meet')));
  console.log('loop', await tryIt(() => __ctn.put('meet', 'venue')));
  console.log('other workspace', await tryIt(() => __ctn.put('x1', 'meet')));
  console.log(
    'not switched',
    await tryIt(() =>
      __gw.gw.put('placements', 'pt-x1-x2', { topic: 't2', in: 'x1', el: { c: 'boardels', id: 'x2' } }),
    ),
  );
  for (const [id, up] of [
    ['d1', 'venue'],
    ['d2', 'd1'],
  ]) {
    await p.evaluate(([id, up]) => __ctn.put(id, up), [id, up]);
    await p.waitForFunction((id) => __parts.parent(id) !== '', id);
  }
  console.log('levels', await p.evaluate(() => __ctn.up('d2') + ' up, ' + __ctn.down('meet') + ' below'));
  console.log('four levels below', await tryIt(() => __ctn.put('d3', 'd2')));
  await p.waitForFunction(() => __parts.parent('d3') === 'd2');
  console.log('too deep', await tryIt(() => __ctn.put('d4', 'd3')));
  // 4. a new part saves a link, not a parent field; a row lives in one table
  const nid = await p.evaluate(() => __parts.add('event', 'Budget'));
  names[nid] = 'budget';
  await p.waitForFunction((id) => __parts.kids('event').indexOf(id) === 1, nid);
  console.log(
    'new part',
    await p.evaluate((id) => ('parent' in __store.boardels[id]) + ' ' + !!__store.placements['pt-event-' + id], nid),
  );
  await p.evaluate(() => __tbl.make('tb1').then(() => __tbl.make('tb2')));
  await p.waitForFunction(() => __store.items.tb2.table);
  await p.evaluate(() => __tbl.addRow('tb1', {}));
  await p.waitForFunction(() => __parts.kids('tb1').length === 1);
  const row = await p.evaluate(() => __parts.kids('tb1')[0]);
  names[row] = 'row';
  console.log('row in a second table', await tryIt((r) => __ctn.put(r, 'tb2'), row));
  console.log('row in a note', await tryIt((r) => __ctn.put(r, 'event'), row));
  // 5. taking out of one container leaves the others
  await p.evaluate(() => __ctn.out('venue', 'meet'));
  await p.waitForFunction(() => __parts.kids('meet').indexOf('venue') < 0);
  console.log(
    'taken out',
    (await kids('meet')) +
      ' | ' +
      (await kids('event')) +
      ' | still here ' +
      (await p.evaluate(() => !!__store.boardels.venue)),
  );
  await p.evaluate(() => __elm.undo());
  await p.waitForFunction(() => __parts.kids('meet').indexOf('venue') >= 0);
  console.log('undone', await kids('meet'));
  // 6. deleting a container bins only what is held nowhere else
  await p.evaluate(() => __gw.gw.del('boardels', 'meet'));
  await p.waitForFunction(() => !__store.boardels.meet && !__store.boardels.mins);
  console.log(
    'deleted',
    await p.evaluate(() =>
      ['mins', 'venue', 'd1', 'd2'].map((id) => id + ':' + (__store.boardels[id] ? 'kept' : 'gone')).join(' '),
    ),
    '·',
    await kids('event'),
    '· links',
    await p.evaluate(() => Object.keys(__store.placements).filter((k) => /meet/.test(k)).length),
  );
  await p.evaluate(() => __elm.undo());
  await p.waitForFunction(() => __store.boardels.meet && __store.boardels.mins);
  console.log('undone', (await kids('meet')) + ' | ' + (await kids('event')));
  // 7. moving to another workspace takes the links whose two ends move, and drops the rest
  console.log('split', await p.evaluate(() => __ctn.split(['meet', 'mins'])));
  // 8. a part placed on a page its container is not on is held there, so it stays
  await p.evaluate(() => {
    __store.placements['pl-p9-mins'] = { topic: 't1', page: 'p9', el: { c: 'boardels', id: 'mins' } };
    __emit('placements');
  });
  await p.evaluate(() => __gw.gw.del('boardels', 'meet'));
  await p.waitForFunction(() => !__store.boardels.meet);
  console.log('placed elsewhere', await p.evaluate(() => (__store.boardels.mins ? 'kept' : 'gone')));
  await p.evaluate(() => __elm.undo());
  await p.waitForFunction(() => __store.boardels.meet);
  // 9. delete for good from the panel takes the links and the parts held nowhere else
  await p.evaluate(() => __bdel.run('event'));
  await p.waitForFunction(() => !__store.boardels.event);
  console.log(
    'deleted from the panel',
    await p.evaluate(
      (ids) =>
        ids.map(([id, n]) => n + ':' + (__store.boardels[id] || __store.items[id] ? 'kept' : 'gone')).join(' ') +
        ' · links ' +
        Object.keys(__store.placements).filter((k) => /event/.test(k)).length,
      [
        ['venue', 'venue'],
        [nid, 'budget'],
        [row, 'row'],
      ],
    ),
  );
  // 10. a note given a kind keeps its links, which now name an item
  await p.evaluate(() => __elm.give('venue', 'term'));
  await p.waitForFunction(() => __store.items.venue);
  console.log(
    'given a kind',
    await kids('meet'),
    '·',
    await p.evaluate(() => __store.placements['pt-meet-venue'].el.c),
  );
  console.log('errors', errs.join(' | ') || 'none');
  await b.close();
})();
