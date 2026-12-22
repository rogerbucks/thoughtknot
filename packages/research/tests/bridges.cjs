// Bridges to the person's other workspaces, and confidence and shaken marks on the canvas (spec/27).
const { chromium, out: OUT, loaded, settle } = require('./pw.cjs');
const fs = require('fs'),
  path = require('path');

/** Items here, in the person's own workspaces, behind a client's wall, held from Obsidian, and someone else's. */
function seed() {
  const S = window.__store;
  const item = (topic, name, definition, more) =>
    Object.assign({ topic, kind: 'document', ref: 'D1', name, definition, status: 'not checked' }, more);
  const claim = (ref, name, level, more) =>
    Object.assign(item('t1', name, '', { kind: ref[0] === 'H' ? 'thesis' : 'assumption', ref, conf: { level } }), more);
  Object.assign(S.topics, {
    t2: { name: 'Energy study', createdAt: 2 },
    t3: { name: 'Client work', client: 'c1', createdAt: 3 },
    t4: { name: 'Sample one', sample: true, createdAt: 4 },
  });
  S.shared_topics = { t5: { name: 'Someone else', createdAt: 5, sharedBy: 'u9' } };
  S.items = {
    a1: item('t1', 'Vendor policy', 'Tariff rules for heatpump vendors'),
    a2: item('t1', 'Smart meter', 'Reads power each hour'),
    b1: item('t2', 'Subsidy scheme', 'Tariff support for heatpump owners'),
    b2: item('t2', 'Smart meter', 'A device in the home'),
    b3: item('t2', 'Roof survey', 'Vendors visit once'),
    b4: item('t2', 'Vault note', 'Tariff notes on a heatpump', { obsidian: { at: 1, fields: [] } }),
    c1: item('t3', 'Client tariff', 'Tariff for the heatpump client'),
    d1: item('t4', 'Sample tariff', 'Tariff for the heatpump sample'),
    h1: claim('H1', 'Homes will switch', 'high', { kind: 'thesis' }),
    h2: claim('H2', 'Prices will fall', 'high'),
    h3: claim('H3', 'Meters are accurate', 'high'),
    k1: claim('A1', 'Grants stay open', 'high', { verdict: { state: 'broken', by: 'you', why: 'They closed' } }),
    k2: claim('A2', 'Supply keeps up', 'low'),
    k3: claim('A3', 'Power is metered', 'high', { verdict: { state: 'confirmed', by: 'you', why: 'Checked' } }),
  };
  S.shared_items = { e1: item('t5', 'Their tariff', 'Tariff for their heatpump') };
  const on = (from, to) => ({ topic: 't1', from, to, label: 'rests on', status: 'my link' });
  S.relations = { r1: on('h1', 'k1'), r2: on('h2', 'k2') };
  S.boardels = {
    n1: { topic: 't1', type: 'note', text: 'Became two claims', x: 40, y: 700, by: 'you', itemIds: ['h3', 'h1'] },
    n2: { topic: 't1', type: 'note', text: 'Just a note', x: 340, y: 700, by: 'you' },
  };
  ['topics', 'shared_topics', 'items', 'shared_items', 'relations', 'boardels'].forEach(window.__emit);
}

(async () => {
  fs.writeFileSync(
    OUT + '/index.html',
    fs
      .readFileSync(path.join(__dirname, '..', 'app', 'index.html'), 'utf8')
      .replace('<script>', '<script src="mock.js"></script><script>'),
  );
  const b = await chromium.launch({ executablePath: process.env.CHROME || undefined });
  const p = await b.newPage({ viewport: { width: 1440, height: 900 } });
  const errs = [];
  p.on('pageerror', (e) => errs.push(e.message));
  p.on('console', (m) => {
    if (m.type() === 'error') errs.push(m.text());
  });
  await p.goto('file://' + OUT + '/index.html#overview');
  await loaded(p);
  await p.evaluate(seed);
  await settle(p);
  const show = async (v) => {
    await p.evaluate((x) => (location.hash = x), v);
    await settle(p);
  };
  const rows = () =>
    p.$$eval('li.across', (l) =>
      l.map((r) => {
        const [a, b] = r.querySelectorAll('.ctx-item'),
          name = (x) => x.querySelector('.ctx-name strong').textContent,
          where = [...b.children].map((c) => c.textContent).find((x) => x.startsWith('In '));
        return [name(a), name(b) + ' ' + where, r.querySelector('.ctx-why').lastChild.textContent].join(' | ');
      }),
    );
  const topic = (f) =>
    p.evaluate((g) => (Object.assign(__store.topics.t1, g), __emit('topics')), f).then(() => settle(p));
  const act = async (row, name) => {
    await p.click(`li.across:has-text("${row}") button:text-is("${name}")`);
    await settle(p);
  };

  await show('blindspots');
  if (process.env.SHOTS) await p.screenshot({ path: process.env.SHOTS + '/blind.png', fullPage: true });
  console.log('across', JSON.stringify(await rows()));
  await topic({ client: 'c1' });
  console.log('same client', JSON.stringify((await rows()).filter((r) => r.includes('Client work'))));
  await topic({ client: 'c2' });
  console.log('other client', JSON.stringify((await rows()).filter((r) => r.includes('Client work'))));
  await topic({ client: '' });
  const tool = JSON.parse(await p.evaluate(() => __blind.tool('get_blind_spots', {})));
  console.log('tool', JSON.stringify(tool.bridges.filter((x) => x.inWorkspace)));

  // each action
  await act('Subsidy scheme', 'Ask as a question');
  console.log(
    'question',
    await p.evaluate(() =>
      Object.values(__store.questions || {})
        .map((q) => q.topic + ': ' + q.text)
        .join(),
    ),
  );
  await p.click('li.across:has-text("Smart meter") .ctx-say summary');
  await p.fill('li.across:has-text("Smart meter") [data-say]', 'Not the same study');
  await act('Smart meter', 'Turn down');
  console.log(
    'reason kept without the other name',
    await p.evaluate(() =>
      Object.values(__store.decisions || {})
        .map((d) => [d.question, d.context, d.why].join(' / '))
        .join(),
    ),
  );
  console.log(
    'turned down',
    JSON.stringify(await rows()),
    await p.evaluate(() => __store.topics.t1.probes.map((x) => x.text).join()),
  );
  await act('Subsidy scheme', 'Open it there');
  console.log(
    'opened',
    await p.$eval('#topicSel', (s) => s.selectedOptions[0].textContent),
    await p.evaluate(() => location.hash),
  );
  await p.evaluate(() => {
    const s = document.querySelector('#topicSel');
    s.value = 't1';
    s.dispatchEvent(new Event('change'));
  });
  await settle(p);

  // the canvas: words on every claim, none on a plain item or note
  await show('map');
  const tags = () =>
    p.$$eval('svg.board .drag[data-id]', (l) =>
      l
        .map((g) => [g.dataset.id, g.querySelector('.clm text')?.textContent || '-', g.dataset.sure || ''].join(' '))
        .sort(),
    );
  console.log('tags', JSON.stringify(await tags()));
  console.log('why', await p.$eval('svg.board .drag[data-id="h1"] > title', (t) => t.textContent));
  console.log('held', await p.$eval('svg.board .drag[data-id="h2"] > title', (t) => t.textContent));
  if (process.env.SHOTS) {
    await p.screenshot({ path: process.env.SHOTS + '/map-1440.png' });
    await p.setViewportSize({ width: 390, height: 844 });
    await settle(p);
    await p.screenshot({ path: process.env.SHOTS + '/map-390.png' });
    await p.setViewportSize({ width: 1440, height: 900 });
  }
  // the assumption is reopened: the thesis on it is no longer shaken
  await p.evaluate(() => ((__store.items.k1.verdict = { state: 'held', by: 'you' }), __emit('items')));
  await settle(p);
  console.log('mended', JSON.stringify((await tags()).filter((x) => /^(h1|k1|n1)/.test(x))));

  // a workspace others can see keeps the other workspaces' names out
  await p.evaluate(() => {
    const S = window.__store;
    S.shared_items.z1 = { topic: 't1', kind: 'document', ref: 'D9', name: 'Shared one' };
    window.__emit('shared_items');
  });
  await settle(p);
  await show('blindspots');
  console.log(
    'shared',
    (await rows()).length,
    await p.textContent('section:has(> h2:text-is("Links to your other workspaces")) p'),
  );
  console.log('errors', JSON.stringify(errs));
  await b.close();
})();
