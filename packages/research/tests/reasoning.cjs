const OUT = require('./pw.cjs').out;
const { chromium } = require('./pw.cjs');
const fs = require('fs'),
  path = require('path');
// Theses, assumptions, confidence, blind spots and links that might open new research areas (spec/27).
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
    window.__seedClaims = () => {
      const s = window.__store;
      Object.assign(s.items, {
        v1: {
          topic: 't1',
          kind: 'document',
          ref: 'D1',
          name: 'Vendor policy',
          definition: 'Rules for cloud vendors and data residency',
          status: 'official',
        },
        v2: { topic: 't1', kind: 'term', ref: 'T1', name: 'Data residency', definition: 'Where cloud data is kept' },
        x1: { topic: 't1', kind: 'document', ref: 'D2', name: 'Contract', status: 'not checked' },
        x2: { topic: 't1', kind: 'document', ref: 'D3', name: 'Audit report', status: 'not checked' },
      });
      s.relations = Object.assign(s.relations || {}, {
        r1: { topic: 't1', from: 'x1', to: 'i1', label: 'references', status: 'my link' },
        r2: { topic: 't1', from: 'x1', to: 'v1', label: 'references', status: 'my link' },
        r3: { topic: 't1', from: 'x2', to: 'i1', label: 'references', status: 'my link' },
        r4: { topic: 't1', from: 'x2', to: 'v1', label: 'references', status: 'my link' },
      });
      window.__emit('items');
      window.__emit('relations');
    };
  });
  await p.goto('file://' + OUT + '/index.html#claims');
  await p.waitForFunction(() => window.__claims && window.__blind);
  await p.evaluate(() => window.__seedClaims());
  await p.waitForTimeout(400);
  console.log('tab', await p.textContent('#tabs a[href="#claims"]'), '|', await p.textContent('.sowhat'));
  const add = async (button, text, level, on) => {
    await p.click(`button:text-is("${button}")`);
    await p.fill('#f_text', text);
    await p.selectOption('#f_level', level);
    if (on) await p.selectOption('#f_on', { label: on });
    await p.click('dialog button[type=submit]');
    await p.waitForTimeout(400);
  };
  // a person adds a thesis, then an assumption, and says the thesis rests on it
  await add('Add a thesis', 'Cloud data is safer with vendors', 'high');
  await add('Add an assumption', 'Vendors encrypt data at rest', 'low');
  console.log(
    'kinds added',
    await p.evaluate(() =>
      JSON.stringify((window.__store.topics.t1.model.kinds || []).map((k) => k.id + ':' + k.prefix)),
    ),
  );
  await p.click('tr.claim:has(b:text-is("Cloud data is safer with vendors")) button:text-is("Rests on\u2026")');
  await p.selectOption('#f_on', { label: 'A1 Vendors encrypt data at rest (assumption)' });
  await p.click('dialog button[type=submit]');
  await p.waitForTimeout(400);
  const row = (t) =>
    p.$$eval(`tr.claim:has(b:text-is("${t}")) td`, (x) =>
      x.map((y) => (y.querySelector('select') ? y.querySelector('select').value : y.textContent.trim())).slice(0, 6),
    );
  console.log('thesis row', JSON.stringify(await row('Cloud data is safer with vendors')));
  console.log('weak ground', JSON.stringify(await p.$$eval('.cwarn b', (x) => x.map((y) => y.textContent))));
  // the assumption cannot rest on the thesis that rests on it
  await p.click('tr.claim:has(b:text-is("Vendors encrypt data at rest")) button:text-is("Rests on\u2026")');
  await p.selectOption('#f_on', { label: 'H1 Cloud data is safer with vendors (thesis)' });
  await p.click('dialog button[type=submit]');
  await p.waitForTimeout(300);
  console.log('loop', await p.textContent('dialog .ferr'));
  await p.click('dialog button:text-is("Cancel")');
  // Claude adds a claim and proposes a verdict; it cannot settle one
  const tool = (n, a) =>
    p.evaluate(
      ([n, a]) =>
        window.__claims.tool(n, a).then(
          (r) => r,
          (e) => 'refused: ' + e.message,
        ),
      [n, a],
    );
  console.log(
    'ai add',
    await tool('add_claim', {
      kind: 'thesis',
      statement: 'Residency rules cut breach costs',
      confidence: 'medium',
      rests_on: ['Data residency'],
    }),
  );
  console.log('ai bad kind', await tool('add_claim', { kind: 'fact', statement: 'X' }));
  console.log(
    'ai no evidence',
    await tool('propose_verdict', { claim: 'Vendors encrypt data at rest', verdict: 'broken', evidence: '' }),
  );
  console.log(
    'ai propose',
    await tool('propose_verdict', {
      claim: 'Vendors encrypt data at rest',
      verdict: 'broken',
      why: 'Two vendors store backups in clear text',
      evidence: 'Audit report, page 4',
    }),
  );
  console.log(
    'ai settle',
    await p.evaluate(() => {
      const it = window.__store.items;
      const id = Object.keys(it).find((k) => it[k].name === 'Vendors encrypt data at rest');
      return window.__claims
        .asAi(() => window.__claims.patch('items', id, { verdict: { state: 'broken', by: 'claude' } }))
        .then(
          () => 'saved',
          (e) => 'refused: ' + e.message,
        );
    }),
  );
  await p.waitForTimeout(300);
  console.log('proposal shown', await p.textContent('tr.claim:has(b:text-is("Vendors encrypt data at rest")) .cprop'));
  // the person reviews the proposal and settles it: the thesis above is now shaken
  await p.click('tr.claim:has(b:text-is("Vendors encrypt data at rest")) .cprop button');
  await p.click('dialog button[type=submit]');
  await p.waitForTimeout(400);
  console.log('thesis row', JSON.stringify(await row('Cloud data is safer with vendors')));
  console.log('weak ground', JSON.stringify(await p.$$eval('.cwarn b', (x) => x.map((y) => y.textContent))));
  console.log(
    'settled',
    JSON.stringify(await p.$$eval('tr.claim.done td', (x) => x.map((y) => y.textContent).slice(0, 3))),
  );
  const got = JSON.parse(await tool('get_reasoning', {}));
  console.log('get_reasoning', JSON.stringify(got.map((c) => [c.ref, c.workingConfidence, c.shakenBy, c.verdict])));
  // the Blind spots view: five kinds of knowing, computed
  await p.goto('file://' + OUT + '/index.html#blindspots');
  await p.waitForTimeout(500);
  const quads = () =>
    p.$$eval('section.quad', (x) => x.map((y) => y.dataset.q + ' ' + y.querySelector('h3 .pill').textContent));
  console.log('quads', JSON.stringify(await quads()));
  console.log('false knowns', JSON.stringify(await p.$$eval('section.qfk li', (x) => x.map((y) => y.textContent))));
  console.log(
    'bridges',
    JSON.stringify(await p.$$eval('tr.bridge td:first-child', (x) => x.map((y) => y.textContent))),
  );
  // Claude looks through three lenses; proposals come back, a repeat and an unknown item are dropped
  await p.click('button:text-is("Look for blind spots")');
  for (const l of ['Inversion', 'Hidden assumptions', 'New research areas'])
    await p.check(`dialog input[aria-label="${l}"]`);
  await p.click('dialog button:text-is("Look")');
  await p.waitForTimeout(600);
  console.log(
    'proposals',
    JSON.stringify(
      await p.$$eval('tr.probe', (x) =>
        x.map((y) =>
          [...y.querySelectorAll('td')]
            .slice(0, 3)
            .map((z) => (z.querySelector('b') ? z.querySelector('b').textContent : z.textContent))
            .join(' | '),
        ),
      ),
    ),
  );
  // Claude cannot accept a proposal, even by writing the list directly
  console.log(
    'ai accept',
    await p.evaluate(() => {
      const l = JSON.parse(JSON.stringify(window.__blind.probes()));
      l.forEach((x) => (x.state = 'accepted'));
      return window.__blind.save(l).then(
        () => 'saved',
        (e) => 'refused: ' + e.message,
      );
    }),
  );
  // the person accepts a thesis and a new area, and turns one down
  await p.click('tr.probe:has(b:text-is("Cloud data is safer on premises")) button:text-is("Accept")');
  await p.waitForTimeout(400);
  await p.click('tr.probe:has(b:text-is("Supply-chain insurance")) button:text-is("Accept")');
  await p.waitForTimeout(400);
  await p.click('tr.probe:has(b:text-is("Is the 2019 audit still valid?")) button:text-is("Turn down")');
  await p.waitForTimeout(400);
  console.log('left', JSON.stringify(await p.$$eval('tr.probe b', (x) => x.map((y) => y.textContent))));
  // a bridge becomes a question
  await p.click('tr.bridge:first-child button:text-is("Ask as a question")');
  await p.waitForTimeout(400);
  console.log(
    'questions',
    await p.evaluate(() =>
      JSON.stringify(
        Object.values(window.__store.questions || {})
          .map((q) => q.text)
          .sort(),
      ),
    ),
  );
  console.log('quads', JSON.stringify(await quads()));
  const bs = JSON.parse(await p.evaluate(() => window.__blind.tool('get_blind_spots', {})));
  console.log('get_blind_spots', JSON.stringify([bs.falseKnowns.length, bs.waiting.length, bs.bridges.length]));
  console.log('errors', JSON.stringify(errs));
  await b.close();
})();
