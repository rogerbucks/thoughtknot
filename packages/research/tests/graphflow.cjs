// Flow on links in Graph (spec/44): asked for on the card, drawn toward the arrow, and never on a highway.
const { chromium, out: OUT, settle, loaded } = require('./pw.cjs');
const fs = require('fs');
const NAMES = {
  a1: 'Access rules',
  a2: 'Sign in',
  a3: 'Audit log: who did what',
  b1: 'Backup plan',
  b2: 'Restore test',
  b3: 'Copies off site',
  z1: 'Password length',
  z2: 'Office plants',
};
const LINKS = [
  ['a1', 'a2'],
  ['a1', 'a3'],
  ['a2', 'a3'],
  ['b1', 'b2'],
  ['b1', 'b3'],
  ['b2', 'b3'],
  ['b1', 'a3'],
];
(async () => {
  fs.writeFileSync(
    OUT + '/index.html',
    fs
      .readFileSync(require('path').join(__dirname, '..', 'app', 'index.html'), 'utf8')
      .replace('<script>', '<script src="mock.js"></script><script>'),
  );
  const b = await chromium.launch({ executablePath: process.env.CHROME });
  const errs = [];
  // with less motion, groups change place at once, so a dot can be found where it is drawn
  const p = await b.newPage({ viewport: { width: 1366, height: 900 }, reducedMotion: 'reduce' });
  p.on('pageerror', (e) => errs.push(e.message));
  p.on('console', (m) => m.type() === 'error' && errs.push(m.text()));
  await p.goto('file://' + OUT + '/index.html#overview');
  await loaded(p);
  await p.evaluate(
    ([names, links]) => {
      const S = __store;
      S.items = { far: { topic: 't1', kind: 'risk', name: 'Lost password', definition: 'A forgotten password.' } };
      Object.keys(names).forEach((id) => {
        S.items[id] = { topic: 't1', kind: 'control', name: names[id], status: 'not checked' };
      });
      S.items.z1.definition = 'How long a password must be.';
      S.relations = {};
      links.forEach((l, i) => {
        S.relations['r' + i] = { topic: 't1', from: l[0], to: l[1], label: 'references', status: 'my link', by: 'you' };
      });
      S.containers = {
        c1: { topic: 't1', name: 'Controls', kind: 'table', filter: { kind: 'control' } },
        c2: { topic: 't1', name: 'Risks', kind: 'table', filter: { kind: 'risk' } },
        c3: { topic: 't1', name: 'Work', kind: 'kanban' },
      };
      S.pages = {
        p1: { topic: 't1', name: 'Security', containers: ['c1'], at: 1 },
        p2: { topic: 't1', name: 'Threats', containers: ['c2'], at: 2 },
        p3: { topic: 't1', name: 'Backlog', containers: ['c3'], at: 3 },
      };
      S.plans = {
        k1: { topic: 't1', action: 'Write the rules', stage: 'Doing' },
        k2: { topic: 't1', action: 'Test a restore', stage: 'Backlog' },
      };
      ['items', 'relations', 'containers', 'pages', 'plans'].forEach(__emit);
      localStorage.setItem('rb.pmode', JSON.stringify({ p1: 'graph', p3: 'graph' }));
    },
    [NAMES, LINKS],
  );
  const open = async (id) => {
    await p.evaluate((x) => (location.hash = '#pages-tt1-p' + x), id);
    await p.waitForSelector('.gr[data-page="' + id + '"] .gr-map');
    await settle(p);
  };
  const all = (q) => p.$$eval(q, (x) => x.map((e) => e.textContent));
  const text = (q) => p.textContent(q);
  const press = async (q) => {
    await p.click(q);
    await settle(p);
  };
  const rels = () => p.evaluate(() => Object.values(__store.relations).map((r) => [r.from, r.label, r.to].join(' ')));
  const flows = () =>
    p.$$eval('.gr-map .tkflow', (x) => x.map((e) => (e.style.animationDirection === 'reverse' ? 'back' : 'on')).join());
  const link = (id) =>
    p.evaluate((x) => {
      const r = __store.relations[x];
      return [r.from, r.label, r.to, r.arrow || 'not stated', r.status, 'flow ' + r.flow].join(' | ');
    }, id);
  const id = (a, b) =>
    p.evaluate(
      ([x, y]) =>
        Object.keys(__store.relations).find((k) => {
          const r = __store.relations[k];
          return r.from === x && r.to === y;
        }),
      [a, b],
    );
  const save = (x, fields) =>
    p.evaluate(
      ([k, f]) => {
        Object.assign(__store.relations[k], f);
        __emit('relations');
      },
      [x, fields],
    );
  await open('p1');
  console.log('off at first', JSON.stringify(await flows()));

  // asked for on the card of a link inside one group
  const near = await id('a1', 'a3');
  await save(near, { status: 'official' });
  await press('[data-k="n:a1"]');
  await press('[data-k="e:' + near + '"]');
  await press('.gr-flow');
  console.log('asked', await flows(), '| pressed', await p.getAttribute('.gr-flow', 'aria-pressed'));
  console.log('kept', await link(near));

  // it follows the arrow: turned, both ways, and none
  for (const w of ['ba', 'both', 'none', 'ab']) {
    await press('.gr-props [data-pick="' + w + '"]');
    console.log(w, JSON.stringify(await flows()), '| offered', await p.isVisible('.gr-flow'));
  }
  await press('.gr-flow');
  console.log('stopped', JSON.stringify(await flows()), '|', await link(near));

  // between two groups: only the picked link's own line, whichever way it runs along the highway
  const far = await id('b1', 'a3');
  await save(far, { flow: true });
  await p.keyboard.press('Escape');
  await p.keyboard.press('Escape');
  await settle(p);
  console.log('a highway', JSON.stringify(await flows()));
  await press('[data-k="n:b1"]');
  const one = await flows();
  await save(far, { from: 'a3', to: 'b1' });
  await settle(p);
  console.log('its own line', one ? 'flows' : 'still', '| turned the other way', one !== (await flows()));
  // not offered where Graph draws no line for it
  await press('[data-k="look:Blocks"]');
  await press('[data-k="n:a1"]');
  await press('[data-k="e:' + near + '"]');
  console.log('offered in Blocks', await p.isVisible('.gr-flow'));
  console.log('errors', errs.length ? errs : 'none');
  await b.close();
})();
