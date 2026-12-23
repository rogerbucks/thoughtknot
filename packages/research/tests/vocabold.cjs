// spec/25 Superseded sources count in the vocabulary health score: a newer version waiting, and records that rest on a
// source another one replaced.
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
    if (m.type() === 'error' && !/ERR_|Failed to load/.test(m.text())) errs.push(m.text());
  });
  const URL = 'file://' + OUT + '/index.html';
  await p.goto(URL + '#overview');
  await loaded(p);
  const tool = (name, args) =>
    p.evaluate(
      ([n, a]) =>
        Promise.resolve()
          .then(() =>
            __reg
              .tools()
              .find((t) => t.name === n)
              .execute(a || {}),
          )
          .catch((e) => 'REFUSED ' + e.message),
      [name, args],
    );
  await p.evaluate(() => {
    const S = __store,
      item = (id, topic, kind, name, more) =>
        (S.items[id] = Object.assign(
          {
            topic,
            kind,
            ref: id.toUpperCase(),
            name,
            definition: name + ' defined.',
            status: 'not checked',
            createdAt: 1,
          },
          more,
        ));
    S.items = {};
    S.topics.t1.vocabs = { home: 'v1', refs: [{ id: 'v2', policy: 'review', version: '1', at: 1 }] };
    S.topics.v1 = { name: 'Team glossary', vocab: { owner: 'Alex', version: '1', sourceKind: 'own' }, createdAt: 2 };
    S.topics.v2 = { name: 'NIST glossary', vocab: { owner: 'NIST', version: '2', sourceKind: 'public' }, createdAt: 3 };
    item('c1', 'v2', 'term', 'Incident', { updatedAt: 9 });
    item('w1', 't1', 'document', 'Incident', { term: 'c1' });
    item('old', 't1', 'document', 'Guide 1', { url: 'https://x.example/1' });
    item('new', 't1', 'document', 'Guide 2', { url: 'https://x.example/2' });
    item('r1', 't1', 'document', 'Rule from the guide', { url: 'https://x.example/1' });
    item('std', 't1', 'document', 'Old standard', {
      code: 'S-1',
      url: 'https://x.example/s',
      std: { status: 'withdrawn', supersededBy: 'S-2' },
    });
    item('r2', 'v1', 'term', 'Asset', { url: 'https://x.example/s' });
    item('lone', 't1', 'document', 'Unused old paper', { url: 'https://x.example/z', std: { status: 'withdrawn' } });
    S.relations = { s1: { topic: 't1', from: 'new', to: 'old', label: 'supersedes', status: 'my link' } };
    ['topics', 'items', 'relations'].forEach(__emit);
  });
  await settle(p);
  const open = async () => {
    await p.keyboard.press('Escape');
    await p.goto(URL + '#data');
    await settle(p);
    await p.click('button:text-matches("^Vocabulary health")');
    await settle(p);
  };
  const show = async () => {
    console.log('score', await p.textContent('dialog .row b'));
    for (const t of await p.$$eval('dialog li[data-sig=old]', (l) =>
      l.map(
        (x) =>
          x.firstChild.textContent + ' [' + [...x.querySelectorAll('.acts button')].map((y) => y.textContent) + ']',
      ),
    ))
      console.log('old', t);
  };
  await open();
  await show();
  const told = JSON.parse(await tool('get_vocabulary_health'));
  console.log('Claude is told', told.score, told.findings.filter((f) => f.signal === 'old').length);
  await p.click('dialog li[data-sig=old] button:text-is("Review the upgrade")');
  await settle(p);
  await p.click('dialog button:text-is("Approve upgrade")');
  await settle(p);
  await open();
  console.log('after the upgrade');
  await show();
  console.log('errors', errs.length ? errs.join(' | ') : 'none');
  await b.close();
})().catch((e) => {
  console.log('CRASH', e.message);
  process.exit(1);
});
