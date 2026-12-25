// Every scenario holds the page's saves to the rule of the store on a device (spec/64). This one shows the check
// itself: which saves the mock store reports, and which it lets by. Its expected output is the only one with a
// DEVICE RULE line. Spec section 81: test_research_app_device_rule_views proves research_app_device_rule_views.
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
  await p.goto('file://' + OUT + '/index.html#overview');
  await loaded(p);
  await settle(p);
  const save = (op, path, data) =>
    p.evaluate(([o, at, d]) => claude.use('db').then((db) => db.doc(at)[o](d)), [op, path, data]).then(() => settle(p));
  const mine = 'data/users/u1/rb/';
  const note = (name, rev) => ({ topic: 't1', kind: 'term', name, status: 'not checked', rev });
  console.log('--- let by: a new record, a higher rev, and the same record sent again');
  await save('set', mine + 'items/dr1', note('First', 1));
  await save('set', mine + 'items/dr1', note('Second', 2));
  await save('set', mine + 'items/dr1', note('Second', 2));
  await save('update', mine + 'items/dr1', { name: 'Third', rev: 3 });
  console.log('--- reported: the same rev with a change, a lower rev, and no rev');
  await save('set', mine + 'items/dr1', note('Same moment', 3));
  await save('update', mine + 'items/dr1', { name: 'From an older copy', rev: 2 });
  await save('update', mine + 'items/dr1', { note: 'No rev' });
  console.log('--- let by: the change log, the history of versions and the read text, which are plain data');
  for (const c of ['provenance', 'versions', 'doctexts']) {
    await save('set', mine + c + '/dr1', { topic: 't1', rev: 1, text: 'one' });
    await save('set', mine + c + '/dr1', { topic: 't1', rev: 1, text: 'two' });
  }
  console.log('--- let by: a record with no rev, which takes any save');
  await save('set', mine + 'items/dr2', { topic: 't1', kind: 'term', name: 'No rev', status: 'not checked' });
  await save('update', mine + 'items/dr2', { name: 'Still no rev' });
  console.log('--- the saves the store on a device would refuse are printed as the scenario ends');
  await b.close();
})();
