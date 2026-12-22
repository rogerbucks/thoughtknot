// A page for each orphan (spec/07): Suggest pages, from links first and from Claude for the rest; accept, turn down, Undo.
const { chromium, out: OUT, settle } = require('./pw.cjs');
const fs = require('fs');
(async () => {
  fs.writeFileSync(
    OUT + '/index.html',
    fs
      .readFileSync(require('path').join(__dirname, '..', 'app', 'index.html'), 'utf8')
      .replace('<script>', '<script src="mock.js"></script><script>'),
  );
  const b = await chromium.launch({ executablePath: process.env.CHROME || undefined });
  const p = await b.newPage({ viewport: { width: 1400, height: 900 } });
  const errs = [];
  p.on('pageerror', (e) => errs.push(e.message));
  p.on('console', (m) => {
    if (m.type() === 'error') errs.push(m.text());
  });
  await p.goto('file://' + OUT + '/index.html#orphans');
  await p.evaluate(() => {
    const S = __store,
      it = (name, more) => Object.assign({ topic: 't1', kind: 'term', name, status: 'not checked' }, more);
    S.items = {
      i1: it('Placed'),
      i2: it('Linked one'),
      i3: it('Tomato'),
      i4: it('Nothing fits'),
      i5: it('Secret name', { obsidian: { at: 1, fields: ['name'] } }),
    };
    S.relations = { r1: { topic: 't1', from: 'i2', to: 'i1', label: 'uses' } };
    S.containers = {
      c1: { topic: 't1', name: 'Tools canvas', kind: 'board', filter: {} },
      c2: { topic: 't1', name: 'Plants canvas', kind: 'board', filter: {} },
      c3: { topic: 't1', name: 'Loose section', kind: 'board', filter: {} },
    };
    S.layout = { t1_c1_i1: { topic: 't1', item: 'i1', container: 'c1', x: 40, y: 40 } };
    S.boardels = {
      n1: { topic: 't1', type: 'note', container: 'c3', text: 'Water the beds', x: 10, y: 10, by: 'you' },
    };
    S.pages = {
      p1: { topic: 't1', name: 'Tools', parent: '', at: 1, containers: ['c1'] },
      p2: { topic: 't1', name: 'Plants', parent: '', at: 2, containers: ['c2'] },
    };
    // Claude answers by name, adds a place that does not exist, and puts an element in a page place
    window.__answers = [
      [
        '\\[orphan-homes\\]',
        (t) => {
          window.__homePrompt = t;
          const ref = (name) => (new RegExp('(o\\d+) \\([^)]*\\) = [^\\n]*' + name).exec(t) || [])[1];
          const at = (name) => (new RegExp('([pc]\\d+) \\([^)]*\\) = [^\\n]*' + name).exec(t) || [])[1];
          return JSON.stringify({
            homes: [
              { ref: ref('Tomato'), to: at('Plants canvas'), why: 'A tomato is a plant' },
              { ref: ref('Loose section'), to: 'p1', why: 'It is about plants' },
              { ref: ref('Nothing fits'), to: 'c99', why: 'Made up' },
              { ref: 'o77', to: 'c0', why: 'Made up' },
            ],
          });
        },
      ],
    ];
    ['items', 'relations', 'containers', 'layout', 'boardels', 'pages'].forEach(__emit);
  });
  await p.waitForSelector('.orrow:has-text("Tomato")');
  const homes = () =>
    p.$$eval('.orhome', (x) => x.map((e) => e.querySelector('p').textContent.trim()).join(' / ') || 'none');
  const store = () =>
    p.evaluate(
      () =>
        Object.keys(__store.layout).sort().join(',') +
        ' | ' +
        Object.keys(__store.pages)
          .sort()
          .map((k) => k + ':' + __store.pages[k].containers.join('+'))
          .join(' '),
    );
  console.log('before', await homes());
  await p.click('#orHomes button:text-is("Suggest pages")');
  await p.waitForSelector('.orhome:has-text("Claude suggests")');
  await settle(p);
  console.log('suggested', await homes());
  console.log('note', await p.textContent('#orHomes [role=status]'));
  console.log('nothing saved yet', await store());
  console.log('held name sent', await p.evaluate(() => /Secret name/.test(window.__homePrompt)));
  console.log('linked one sent', await p.evaluate(() => /= Linked one/.test(window.__homePrompt)));
  // turn one down
  await p.click('.orhome[data-home="c3"] button:text-is("Turn down")');
  await settle(p);
  console.log('after turning down', await homes());
  // accept the rest in one change, then Undo
  await p.click('#orHomes button:text-is("Accept all 2")');
  await settle(p);
  console.log('placed', await store());
  await p.click('#toast button');
  await settle(p);
  console.log('undone', await store());
  // accept one with a reason: the answer is kept as a decision
  await p.click('#orHomes button:text-is("Suggest pages")');
  await p.waitForSelector('.orhome[data-home="i3"]');
  await settle(p);
  await p.click('.orhome[data-home="i3"] summary');
  await p.fill('.orhome[data-home="i3"] textarea', 'It grows');
  await p.click('.orhome[data-home="i3"] button:text-is("Accept")');
  await p.waitForFunction(() => Object.keys(__store.decisions || {}).length > 0);
  console.log(
    'reason',
    await p.evaluate(() =>
      Object.values(__store.decisions)
        .map((d) => d.question + ' ' + d.why)
        .join(),
    ),
  );
  console.log(
    'statuses',
    await p.evaluate(() => [...new Set(Object.values(__store.items).map((i) => i.status))].join()),
  );
  console.log('errors', JSON.stringify(errs));
  await b.close();
})();
