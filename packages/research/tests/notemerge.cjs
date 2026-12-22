// spec/36 merge a note into an element. Only when the person chooses: the words join the element's notes, and its
// links, relations, comments and parts move with them. One change, one Undo, and nothing becomes official.
// cells in the same change. A row is an element: it has its own trust label, and the table's Confirm leaves it alone.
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
    ['boardels', 'relations', 'comments'].forEach((k) => (S[k] = S[k] || {}));
    S.items.i1 = { topic: 't1', kind: 'term', ref: 'T1', name: 'Zero trust', status: 'not checked', note: 'Old words' };
    S.items.i2 = { topic: 't1', kind: 'term', ref: 'T2', name: 'Perimeter', status: 'not checked' };
    S.boardels.n1 = { topic: 't1', type: 'note', container: 'main', text: 'Extra detail', x: 300, y: 40, by: 'you' };
    S.boardels.n2 = {
      topic: 't1',
      type: 'note',
      container: 'main',
      text: 'A part',
      x: 300,
      y: 140,
      by: 'you',
      parent: 'n1',
      at: 0,
    };
    S.boardels.l1 = { topic: 't1', type: 'link', container: 'main', from: 'n1', to: 'i1', label: '', by: 'you' };
    S.boardels.l2 = { topic: 't1', type: 'link', container: 'main', from: 'n1', to: 'i2', label: 'see', by: 'you' };
    S.relations.r1 = { topic: 't1', from: 'n1', to: 'i2', label: 'supports', by: 'you' };
    S.comments.c1 = { topic: 't1', target: 'n1', text: 'Check this', by: 'you', uid: '' };
    ['items', 'boardels', 'relations', 'comments'].forEach(__emit);
  });
  await p.waitForFunction(() => __elm.of('n2') && __store.comments.c1);
  const state = () =>
    p.evaluate(() => {
      const S = __store;
      return [
        'note ' + (S.boardels.n1 ? 'here' : 'gone'),
        'words ' + JSON.stringify(S.items.i1.note),
        'status ' + S.items.i1.status,
        'r1 ' + (S.relations.r1 ? S.relations.r1.from + '>' + S.relations.r1.to : 'gone'),
        'l1 ' + (S.boardels.l1 ? S.boardels.l1.from + '>' + S.boardels.l1.to : 'gone'),
        'l2 ' + (S.boardels.l2 ? S.boardels.l2.from + '>' + S.boardels.l2.to : 'gone'),
        'c1 ' + (S.comments.c1 && S.comments.c1.target),
        'part ' + (S.boardels.n2 && S.boardels.n2.parent),
      ].join(', ');
    });
  console.log('before', await state());
  // 1. a merge into an element that is gone is refused
  console.log(
    'refused',
    await p.evaluate(() =>
      __merge.run('n1', 'nope').then(
        () => 'saved',
        (e) => e.message,
      ),
    ),
  );
  // 2. the picker lists the workspace's elements and narrows as you type
  await p.evaluate(() => __merge.open('n1'));
  await p.waitForSelector('#dlg .mgFind');
  await p.fill('#dlg .mgFind', 'zero');
  await p.waitForFunction(() => document.querySelectorAll('#dlg .mgList button').length === 1);
  console.log('picker', await p.$$eval('#dlg .mgList button', (x) => x.map((b) => b.textContent).join(', ')));
  // 3. picking it merges: words join, links and the relation move, a link to itself goes, the comment and part move
  await p.click('#dlg .mgList button');
  await p.waitForFunction(() => !__store.boardels.n1);
  console.log('after', await state());
  // 4. one Undo puts everything back
  await p.click('#toast button:text-is("Undo")');
  await p.waitForFunction(() => __store.boardels.n1 && __store.boardels.l1);
  console.log('undo', await state());
  console.log('errors', errs.join(' | ') || 'none');
  await b.close();
})();
