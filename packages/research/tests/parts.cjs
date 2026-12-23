// spec/36 parts. An element can hold other elements as its parts, in order. A part stays in its parent's workspace,
// never contains its own parent, and loops are refused at any depth. Deleting a parent takes its parts in one
// change with Undo. Confirming a parent leaves its parts as they are. Splitting a parent off takes its parts along.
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
    const S = __store;
    Object.assign(S.items, {
      pt1: { topic: 't1', kind: 'term', ref: 'T1', name: 'Roles table', status: 'not checked' },
      pr1: { topic: 't1', kind: 'term', ref: 'T2', name: 'Owner', parent: 'pt1', at: 1, status: 'not checked' },
      pr2: { topic: 't1', kind: 'term', ref: 'T3', name: 'Reviewer', parent: 'pt1', at: 0, status: 'not checked' },
      px1: { topic: 't2', kind: 'term', ref: 'T1', name: 'Elsewhere', status: 'not checked' },
    });
    S.topics.t2 = S.topics.t2 || { name: 'Other workspace', createdAt: 2 };
    S.boardels = S.boardels || {};
    S.boardels.pn1 = {
      topic: 't1',
      type: 'note',
      container: 'main',
      text: 'A note about the owner',
      parent: 'pr1',
      x: -40,
      y: 10,
    };
    ['items', 'boardels', 'topics'].forEach(__emit);
  });
  await p.waitForFunction(() => __parts.kids('pt1').length === 2 && __parts.kids('pr1').length === 1);
  const tree = (id, d = 0) =>
    p.evaluate(
      ([id, d]) => {
        const one = (x, n) =>
          '  '.repeat(n) +
          x +
          '\n' +
          __parts
            .kids(x)
            .map((k) => one(k, n + 1))
            .join('');
        return one(id, d);
      },
      [id, d],
    );
  // 1. parts read in order, and a path reads from the top down
  console.log('tree\n' + (await tree('pt1')).trimEnd());
  console.log('path', await p.evaluate(() => __parts.path('pn1').join(' > ')));
  // 2. a new part goes last; a part can move to another parent
  const nid = await p.evaluate(() => __parts.add('pt1', 'Approver'));
  await p.waitForFunction((id) => __parts.kids('pt1').indexOf(id) === 2, nid);
  console.log(
    'added',
    await p.evaluate(
      (id) => __store.items[id].name + ' ' + __store.items[id].kind + ' ' + __store.items[id].status,
      nid,
    ),
  );
  await p.evaluate(() => __parts.set('pn1', 'pr2'));
  await p.waitForFunction(() => __parts.parent('pn1') === 'pr2');
  console.log('moved part', await p.evaluate(() => __parts.kids('pr1').length + ' ' + __parts.kids('pr2').join(',')));
  // 3. the checks
  const tryIt = (fn) =>
    p.evaluate(fn).then(
      () => 'saved',
      (e) => 'refused: ' + e.message.split('\n')[0].replace(/^.*Error: /, ''),
    );
  console.log('itself', await tryIt(() => __parts.set('pt1', 'pt1')));
  console.log('inside its own part', await tryIt(() => __parts.set('pt1', 'pn1')));
  console.log('other workspace', await tryIt(() => __parts.set('pt1', 'px1')));
  console.log('no parent', await tryIt(() => __parts.set('pt1', 'gone')));
  for (const [id, up] of [
    ['d1', 'pn1'],
    ['d2', 'd1'],
  ]) {
    await p.evaluate(
      ([id, up]) =>
        __gw.gw.put('items', id, { topic: 't1', kind: 'term', name: id, parent: up, status: 'not checked' }),
      [id, up],
    );
    await p.waitForFunction((id) => __parts.parent(id) !== '', id);
  }
  console.log(
    'deeper than four',
    await tryIt(() => __gw.gw.put('items', 'd3', { topic: 't1', kind: 'term', name: 'd3', parent: 'd2' })),
  );
  // 4. splitting a part off with its parent takes the parts along; a part on its own stands alone
  console.log('split parent', (await p.evaluate(() => __parts.split(['pr2']))).join(' '));
  console.log('split part alone', (await p.evaluate(() => __parts.split(['d1']))).join(' '));
  // 5. confirming the parent leaves its parts as they are
  await p.evaluate(() => __gw.gw.patch('items', 'pt1', { status: 'official' }));
  await p.waitForFunction(() => __store.items.pt1.status === 'official');
  console.log(
    'confirm',
    await p.evaluate(() => ['pt1', 'pr1', 'pr2'].map((id) => id + ':' + __store.items[id].status).join(' ')),
  );
  // 6. deleting a part's parent takes the whole branch, and Undo puts it back
  await p.evaluate(() => __gw.gw.del('items', 'pr2'));
  await p.waitForFunction(() => !__store.items.pr2 && !__store.boardels.pn1 && !__store.items.d2);
  console.log(
    'deleted',
    await p.evaluate(
      () =>
        ['pr2', 'pn1', 'd1', 'd2'].filter((id) => __store.items[id] || __store.boardels[id]).join(',') || 'all gone',
    ),
  );
  await p.evaluate(() => __elm.undo());
  await p.waitForFunction(() => __store.items.pr2 && __store.boardels.pn1 && __store.items.d2);
  console.log('undone\n' + (await tree('pt1')).trimEnd().replace(nid, 'new'));
  console.log('errors', errs.join(' | ') || 'none');
  await b.close();
})();
