// Groups a person arranges in Graph (spec/44): a name, a move by the card or by a drag, and both holding as links change.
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
  await open('p1');
  const groups = async (what) =>
    console.log(what, JSON.stringify(await all('.gr-ti')), JSON.stringify(await all('.gr-su')));
  const recipe = () =>
    p.evaluate(() => {
      const r = Object.values(__store.recipes || {}).find(
        (x) => JSON.stringify(x).includes('names') || JSON.stringify(x).includes('moved'),
      );
      return r ? 'in the page recipe' : 'nowhere';
    });
  const before = JSON.stringify(await rels());
  await groups('starts');

  // a name, kept as it is typed, and taken back
  await press('[data-k="g:hub:b1"]');
  await p.fill('[data-k="gname"]', '  Getting   data back ');
  await p.press('[data-k="gname"]', 'Enter');
  await p.locator('[data-k="gname"]').blur();
  await settle(p);
  await groups('named');
  console.log('kept', await recipe());
  await press('#toast button:text-is("Undo")');
  await groups('undone');
  await p.fill('[data-k="gname"]', 'Getting data back');
  await p.locator('[data-k="gname"]').blur();
  await settle(p);

  // the name stays when the element it was saved on leaves
  await press('[data-k="n:b1"]');
  await p.selectOption('[data-k="ggroup"]', { label: 'A new group' });
  await settle(p);
  await groups('its first element left');
  await press('#toast button:text-is("Undo")');
  await groups('and came back');

  // move an element with its card
  await press('[data-k="n:a3"]');
  console.log('choices', JSON.stringify(await all('[data-k="ggroup"] option')));
  await p.selectOption('[data-k="ggroup"]', { label: 'Getting data back' });
  await settle(p);
  await groups('moved');
  console.log(
    'its links',
    JSON.stringify(await all('.gr-card .gr-list .gr-go')),
    '| links changed',
    before !== JSON.stringify(await rels()),
  );
  await p.selectOption('[data-k="ggroup"]', { label: 'Let its links decide' });
  await settle(p);
  await groups('back');
  await p.selectOption('[data-k="ggroup"]', { label: 'A new group' });
  await settle(p);
  await groups('own group');
  await press('#toast button:text-is("Undo")');

  // the name holds when links change and the best-linked element is another one
  await p.evaluate(() => {
    __store.relations.x1 = { topic: 't1', from: 'b2', to: 'z1', label: 'references', status: 'my link', by: 'you' };
    __store.relations.x2 = { topic: 't1', from: 'b2', to: 'z2', label: 'references', status: 'my link', by: 'you' };
    __emit('relations');
  });
  await settle(p);
  await groups('links changed');

  // drag a dot onto an empty part of another group
  await p.keyboard.press('Escape');
  await p.setViewportSize({ width: 1366, height: 1600 });
  await settle(p);
  const dot = await p.locator('[data-k="n:a2"] circle:not(.gr-hit)').first().boundingBox();
  const box = await p.locator('.gr-g').evaluateAll((x) => {
    const g = x.find((e) => e.getAttribute('aria-label').startsWith('Getting')).getBoundingClientRect();
    return [g.x + 24, g.y + g.height / 2];
  });
  await p.mouse.move(dot.x + dot.width / 2, dot.y + dot.height / 2);
  await p.mouse.down();
  await p.mouse.move(...box, { steps: 5 });
  await p.mouse.up();
  await p.waitForSelector('#toast:has-text("Moved to another group")');
  await settle(p);
  await groups('dragged');
  console.log('the bar without suggestions', JSON.stringify(await all('.gr-bar > :not(.gr-zoom)')));
  await press('[data-k="zoom:out"]');
  await groups('one step out');

  // columns are facts, so they cannot be renamed
  await open('p3');
  await p.locator('.gr-g').first().focus();
  await p.keyboard.press('Enter');
  await settle(p);
  console.log('column card', await text('.gr-card h3'));
  console.log('a column has a name field', await p.locator('[data-k="gname"]').count());
  console.log('errors', errs.length ? errs : 'none');
  await b.close();
})();
