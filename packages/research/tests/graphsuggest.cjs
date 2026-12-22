// Suggested links in Graph (spec/44): the reason, Accept, Turn down, and asking Claude to look harder.
const { chromium, out: OUT, settle, loaded } = require('./pw.cjs');
const fs = require('fs');
const say = (kind, name, definition) => ({ topic: 't1', kind, name, definition, status: 'not checked' });
const ITEMS = {
  a1: say('control', 'Access rules', 'Who may open the vault.'),
  a2: say('control', 'Sign in', 'A person proves who they are.'),
  a3: say('control', 'Audit log', 'A list of what was done.'),
  a4: say('control', 'Door locks', 'Keeps the vault shut at night.'),
  b1: say('control', 'Backup plan', 'Copies kept on tape.'),
  b2: say('control', 'Restore test', 'Proves a copy can be read.'),
  h1: Object.assign(say('control', 'Private note', 'Held words.'), { obsidian: { at: 1 } }),
};
// a1 and a2 both link to a3 and b1, but not to each other
const LINKS = ['a1 a3', 'a2 a3', 'a1 b1', 'a2 b1', 'b1 b2'];
(async () => {
  fs.writeFileSync(
    OUT + '/index.html',
    fs
      .readFileSync(require('path').join(__dirname, '..', 'app', 'index.html'), 'utf8')
      .replace('<script>', '<script src="mock.js"></script><script>')
      // stands in for the ink views, which say what ink means
      .replace(
        'function grInkAll(',
        // the ink views set S.inkLinks later in the load, so the stand-in keeps its place
        `Object.defineProperty(S, 'inkLinks', {
          get: () => ({
            all: () => window.__inkStub || [],
            accept: (id, why) => __inkAnswer('accept', id, why),
            drop: (id, why) => __inkAnswer('drop', id, why),
          }),
          set: () => {},
        });
        function grInkAll(`,
      ),
  );
  const b = await chromium.launch({ executablePath: process.env.CHROME });
  const errs = [];
  const p = await b.newPage({ viewport: { width: 1366, height: 900 }, reducedMotion: 'reduce' });
  p.on('pageerror', (e) => errs.push(e.message));
  p.on('console', (m) => m.type() === 'error' && errs.push(m.text()));
  await p.goto('file://' + OUT + '/index.html#overview');
  await loaded(p);
  await p.evaluate(
    ([items, links]) => {
      const S = __store,
        rec = (o) => Object.assign({ topic: 't1' }, o);
      S.items = items;
      S.relations = {};
      links.forEach((l, i) => {
        const [from, to] = l.split(' ');
        S.relations['l' + i] = rec({ from, to, label: 'references', status: 'my link', by: 'you' });
      });
      S.containers = { c1: rec({ name: 'Controls', kind: 'table', filter: { kind: 'control' } }) };
      S.pages = { p1: rec({ name: 'Security', containers: ['c1'], at: 1 }) };
      ['items', 'relations', 'containers', 'pages'].forEach(__emit);
      localStorage.setItem('rb.pmode', JSON.stringify({ p1: 'graph' }));
    },
    [ITEMS, LINKS],
  );
  await p.evaluate(() => (location.hash = '#pages-tt1-pp1'));
  await p.waitForSelector('.gr[data-page="p1"] .gr-map');
  await settle(p);
  const all = (q) => p.$$eval(q, (x) => x.map((e) => e.textContent));
  const text = (q) => p.textContent(q);
  const press = async (q) => {
    await p.click(q);
    await settle(p);
  };
  const rels = () =>
    p.evaluate(() =>
      Object.values(__store.relations).map((r) => [r.from, r.label, r.to, r.status, r.by, r.why || ''].join(' | ')),
    );
  const pairs = () => all('.gr-sug .ctx-name strong');
  const card = '.gr-sug li[data-sug="b:a1|a2"] ';

  console.log('button', await text('[data-k="sug"]'), '| pairs', JSON.stringify(await pairs()));
  console.log('groups say', JSON.stringify(await all('.gr-su')), '| highways', JSON.stringify(await all('.gr-c text')));
  console.log('why', JSON.stringify(await all('.gr-sug .ctx-why')));
  console.log('answers', JSON.stringify(await all(card + '.acts button')));

  // one element shows its own, on the map and on the card
  await press('[data-k="n:a4"]');
  console.log('one element', JSON.stringify(await pairs()), '| dashed lines', await p.locator('.gr-hint').count());
  console.log('based on', JSON.stringify(await all('.gr-sug .ctx-link .ctx-links li')));
  await p.keyboard.press('Escape');
  await settle(p);

  // hidden and back
  await press('[data-k="sug"]');
  console.log(
    'hidden',
    await text('[data-k="sug"]'),
    await p.locator('.gr-sug').count(),
    await p.locator('.gr-plus').count(),
  );
  await press('[data-k="sug"]');

  // turn down with a reason, and take it back
  const reason = async (t) => {
    await p.click(card + 'summary:text-is("Add your reason (optional)")');
    await p.fill(card + 'textarea', t);
  };
  const kept = () =>
    p.evaluate(() => Object.values(__store.decisions || {}).map((d) => d.options[d.chosen].text + ': ' + d.why));
  await reason('They are the same step');
  await press(card + 'button:text-is("Turn down")');
  await p.waitForFunction(() => Object.keys(__store.decisions || {}).length === 1);
  await settle(p);
  console.log('turned down', await p.locator(card).count(), '|', await text('#toast span'), '|', await kept());
  await press('#toast button:text-is("Undo")');
  await p.waitForSelector(card);
  console.log('taken back', await p.locator(card).count());

  // accept with a reason: a link of the person's own, with its properties open
  await reason('Sign in decides access');
  await press(card + 'button:text-is("Accept")');
  await p.waitForSelector('.gr-props');
  await settle(p);
  console.log('accepted', (await rels()).pop(), '| open', await text('.gr-props > b'));
  await press('#toast button:text-is("Undo")');
  await p.keyboard.press('Escape');
  await p.keyboard.press('Escape');
  await settle(p);
  console.log('undone', (await rels()).length, 'links');

  // Claude looks harder: pairs by number, checked before they are kept, and nothing held is sent
  await p.evaluate(() => {
    window.__answer = {
      links: [
        { a: 0, b: 5, why: 'A restore needs access.' },
        { a: 0, b: 2, why: 'Linked already.' },
        { a: 0, b: 99, why: 'Nobody.' },
        { a: 3, b: 3, why: 'Itself.' },
        { a: 4, b: 3 },
      ],
    };
  });
  await press('.gr-card button:text-is("Ask Claude to look harder")');
  await p.waitForSelector('.gr-sug li[data-sug="b:a1|b2"]');
  await settle(p);
  const asked = await p.evaluate(() => JSON.stringify(__calls[__calls.length - 1].msgs));
  console.log(
    'asked',
    asked.includes('Access rules'),
    '| held sent',
    /Private note|Held words/.test(asked),
    '| direction told',
    asked.includes('direction not stated'),
  );
  console.log('from Claude', JSON.stringify(await all('.gr-sug li[data-sug="b:a1|b2"] > div > p')));
  console.log(
    'kept as',
    JSON.stringify(await p.evaluate(() => __store.topics.t1.probes.map((x) => [x.type, x.key, x.state, x.by]))),
  );
  console.log('links still', (await rels()).length);

  // ink that joins two elements is suggested first, once per pair, and the ink views keep the answer
  await p.evaluate(() => {
    window.__inkStub = [
      { id: 'k1', a: 'a4', b: 'b2', arrow: 'to', why: '', ink: ['s1'] },
      { id: 'k2', a: 'a1', b: 'a2', arrow: 'none', why: 'You drew one ring round these.', ink: ['s2'] },
    ];
    window.__told = [];
    window.__inkAnswer = async (what, id, why) => {
      const was = __inkStub;
      __told.push([what, id, why]);
      window.__inkStub = was.filter((x) => x.id !== id);
      return { undo: () => (window.__inkStub = was) };
    };
    __emit('items');
  });
  await p.keyboard.press('Escape');
  await p.waitForSelector('.gr-sug li[data-sug="ink:k1"]');
  await settle(p);
  const keys = () => p.$$eval('.gr-sug li[data-sug]', (x) => x.map((e) => e.getAttribute('data-sug')));
  const inked = '.gr-sug li[data-sug="ink:k1"] ';
  console.log('ink first', JSON.stringify(await keys()));
  console.log('ink says', JSON.stringify(await all(inked + '.ctx-link > p')));
  await press(inked + 'button:text-is("Turn down")');
  console.log('ink down', await text('#toast'), JSON.stringify(await keys()));
  await press('#toast button:text-is("Undo")');
  console.log('ink back', JSON.stringify(await keys()));
  await press(inked + 'button:text-is("Accept")');
  console.log('ink told', JSON.stringify(await p.evaluate(() => __told)));

  await p.setViewportSize({ width: 390, height: 844 });
  await settle(p);
  console.log('phone: extra width', await p.evaluate(() => document.documentElement.scrollWidth - innerWidth));
  console.log('errors', errs.length ? errs : 'none');
  await b.close();
})();
