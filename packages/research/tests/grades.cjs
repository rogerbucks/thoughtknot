// Research tools, release 2 (spec/26): evidence grades from fixed rules and from Claude, a retraction caps a grade,
// Accept makes a grade the person's, and the gap finder lists gaps that go to .Plan.
const OUT = require('./pw.cjs').out;
const { chromium } = require('./pw.cjs');
const fs = require('fs'),
  path = require('path');
(async () => {
  fs.writeFileSync(
    OUT + '/index.html',
    fs
      .readFileSync(path.join(__dirname, '..', 'app', 'index.html'), 'utf8')
      .replace('<script>', '<script src="mock.js"></script><script>'),
  );
  const b = await chromium.launch({ executablePath: process.env.CHROME || undefined });
  const p = await b.newPage({ viewport: { width: 1280, height: 900 } });
  const errs = [];
  p.on('pageerror', (e) => errs.push(e.message));
  p.on('console', (m) => {
    if (m.type() === 'error') errs.push(m.text());
  });
  await p.addInitScript(() => {
    window.__answers = [
      [
        'Grade the evidence',
        JSON.stringify({
          grades: [
            { ref: 'D1', level: 'strong', why: 'Two bodies agree.' },
            { ref: 'D2', level: 'strong', why: 'Looks fine.' },
            { ref: 'ZZ', level: 'strong', why: 'Made up.' },
            { ref: 'F1', level: 'certain', why: 'Not a level.' },
          ],
        }),
      ],
    ];
  });
  await p.goto('file://' + OUT + '/index.html#evidence');
  await p.evaluate(() => {
    const S = __store;
    const yr = String(new Date().getFullYear());
    S.items.d1 = {
      topic: 't1',
      kind: 'document',
      ref: 'D1',
      name: 'ISO 27001',
      url: 'https://iso.example/27001',
      status: 'not checked',
    };
    S.items.d2 = {
      topic: 't1',
      kind: 'document',
      ref: 'D2',
      name: 'Old study',
      url: 'https://doi.org/10.1000/bad',
      status: 'not checked',
    };
    S.relations = {
      r1: { topic: 't1', from: 'd1', to: 'i1', label: 'references', sourceUrl: 'https://regulator.example/guide/' },
    };
    S.sources = {
      s1: {
        topic: 't1',
        url: 'https://iso.example/27001',
        title: 'ISO page',
        owner: 'ISO',
        stype: 'standard',
        date: yr,
      },
      s2: {
        topic: 't1',
        url: 'https://regulator.example/guide',
        title: 'Guide',
        owner: 'Regulator',
        stype: 'regulator',
        date: yr,
      },
      s3: {
        topic: 't1',
        url: 'https://doi.org/10.1000/bad',
        title: 'Bad paper',
        owner: 'J',
        doi: '10.1000/bad',
        retracted: true,
      },
    };
    S.questions = { q1: { topic: 't1', text: 'Which version applies?', state: 'open' } };
    ['items', 'relations', 'sources', 'questions'].forEach(__emit);
  });
  await p.waitForTimeout(600);
  console.log(
    'rules',
    JSON.stringify(
      await p.evaluate(() =>
        ['d1', 'd2', 'i1'].map((id) => {
          const it = Object.assign({ id }, __store.items[id]);
          return __ev.ruleGrade(it);
        }),
      ),
    ),
  );
  await p.click('button:text-is("Propose from the rules")');
  await p.waitForTimeout(500);
  const grades = () =>
    p.evaluate(() =>
      Object.entries(__store.items)
        .map(([k, v]) => [k, v.grade ? v.grade.level : '', v.grade ? v.grade.by : ''])
        .sort(),
    );
  console.log('proposed', JSON.stringify(await grades()));
  await p.click('tr[data-gid="i1"] button:text-is("Accept")');
  await p.waitForTimeout(400);
  await p.click('button:text-is("Ask Claude to grade")');
  await p.waitForTimeout(600);
  console.log('after Claude', JSON.stringify(await grades()));
  console.log('cap note', await p.evaluate(() => __store.items.d2.grade.why));
  console.log(
    'gaps',
    JSON.stringify(
      await p.$$eval('ul.gaps li', (x) => x.map((li) => [li.dataset.k, li.querySelector('span').textContent])),
    ),
  );
  await p.click('ul.gaps li[data-k="retracted"] button');
  await p.waitForTimeout(400);
  console.log(
    'plan',
    JSON.stringify(await p.evaluate(() => Object.values(__store.plans || {}).map((x) => [x.action, x.pri, x.at]))),
  );
  await p.click('tr[data-gid="d1"] button:text-is("Find counter-evidence")');
  console.log('counter query', await p.inputValue('#f_q'));
  console.log('errors', JSON.stringify(errs));
  await b.close();
})();
