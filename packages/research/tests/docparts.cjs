// Document and Slides show what an element holds: a table, steps, card fields and parts, each once.
const { chromium, out: OUT, loaded, settle } = require('./pw.cjs');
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
  await p.addInitScript(() => {
    localStorage.setItem('rb.guide', '1');
    if (!localStorage.getItem('rb.user')) localStorage.setItem('rb.user', JSON.stringify({}));
  });
  await p.goto('file://' + OUT + '/index.html#overview');
  await loaded(p);
  await p.evaluate(() => {
    const S = __store,
      note = (text, y, more) => Object.assign({ topic: 't1', type: 'note', container: 'c0', text, x: 40, y }, more);
    S.topics.t1.model = Object.assign({}, S.topics.t1.model || {}, {
      kinds: ['card'],
      fields: { card: [{ id: 'priority', label: 'Priority', type: 'select', options: ['High', 'Low'] }] },
    });
    S.containers = { c0: { topic: 't1', name: 'Plan', kind: 'board', filter: {} } };
    const cols = [
      { id: 'c1', label: 'Provider', type: 'text' },
      { id: 'c2', label: 'Cost', type: 'number' },
      { id: 'c3', label: 'Audited', type: 'bool' },
    ];
    S.boardels = {
      tab: note('Costs so far', 40, { table: { cols, hcol: true } }),
      list: note('Before we sign', 240, { checklist: true }),
      s1: note('Read the contract', 280, { parent: 'list', at: 0, done: true }),
      s2: note('Agree the exit terms', 320, { parent: 'list', at: 1, done: false }),
      big: note('Main idea', 440),
      sub: note('A smaller idea', 480, { parent: 'big', at: 0 }),
      subsub: note('Its own detail', 520, { parent: 'sub', at: 0 }),
      solo: note('Its parent is on another canvas', 640, { parent: 'away', at: 0 }),
      away: note('Elsewhere', 0, { container: 'c9' }),
    };
    for (let i = 0; i < 30; i++)
      S.boardels['r' + i] = note('Row', 60, {
        parent: 'tab',
        at: i,
        cells: { c1: 'Provider ' + (i + 1), c2: 10, c3: i % 2 === 0 },
      });
    S.items.k1 = {
      topic: 't1',
      kind: 'card',
      name: 'Pick a provider',
      status: 'not checked',
      note: 'General notes',
      f: { priority: 'High' },
      body: [
        { id: 'b1', t: 'heading', level: 1, text: 'Why now' },
        { id: 'b2', t: 'text', text: 'Three contracts end next year.' },
        { id: 'b3', t: 'field', f: 'priority' },
        { id: 'b4', t: 'field', f: '@note' },
      ],
    };
    S.items.k2 = { topic: 't1', kind: 'card', name: 'Open part', status: 'not checked', parent: 'k1', at: 0 };
    S.items.k3 = Object.assign({}, S.items.k2, { name: 'Vault part', at: 1, obsidian: { at: 1, path: 'a.md' } });
    S.layout = { t1_c0_k1: { topic: 't1', item: 'k1', container: 'c0', x: 40, y: 800 } };
    S.placements = {};
    ['tab', 'list', 'big', 'k1'].forEach(
      (id, i) =>
        (S.placements['pl-p1-' + id] = {
          topic: 't1',
          page: 'p1',
          el: { c: id === 'k1' ? 'items' : 'boardels', id },
          section: '',
          at: i,
        }),
    );
    S.pages = { p1: { topic: 't1', name: 'Provider review', containers: ['c0'], at: 1 } };
    ['topics', 'items', 'containers', 'boardels', 'layout', 'placements', 'pages'].forEach(__emit);
  });
  await p.waitForFunction(() => !!__elm.of('k1') && !!__elm.of('tab'));
  await p.waitForFunction(
    () => {
      if (document.querySelector('#view svg.board .drag[data-id="big"]')) return true;
      location.hash = '#pages-tt1-pp1';
      return false;
    },
    null,
    { polling: 500 },
  );
  const view = async (v, sel) => {
    await p.click('#tkTop [data-mode="' + v + '"]');
    await p.waitForSelector(sel);
    await settle(p);
  };
  await view('document', '#view .tk-doc table');

  // ---------- Document ----------
  const words = (e) => e.innerText.replace(/\s+/g, ' ').trim();
  const doc = () =>
    p.$$eval('#view .tk-docel', (x) => x.map((e) => e.dataset.id + ': ' + e.querySelector('.tk-doctext').innerText));
  const all = await doc();
  const clean = (t) => t.replace(/\s+/g, ' ').trim();
  all.forEach((t) => console.log(clean(t).slice(0, 170)));
  console.log(
    'table rows',
    await p.$$eval('#view .tk-doc tbody tr', (x) => x.length),
    'row headers',
    await p.$$eval('#view .tk-doc tbody th[scope=row]', (x) => x.length),
  );
  console.log('last row', clean(await p.$eval('#view .tk-doc tbody tr:last-child', words)));
  await p.click('#view .tkChecklist li:nth-child(2) input');
  await p.waitForFunction(() => __store.boardels.s2.done === true);
  console.log('a step ticked in place', true);
  await p.click('#view .tk-docpart:text-is("Edit table")');
  console.log('opens the table', await p.isVisible('#dlg .tktable'));
  await p.keyboard.press('Escape');
  await p.waitForFunction(() => !document.querySelector('#dlg').open);

  await p.click('#view .tk-docwords:has-text("Three contracts end next year.")');
  await p.waitForSelector('#view .inl.rich');
  await p.keyboard.press('End');
  await p.keyboard.type(' All of them.');
  await p.keyboard.press('Escape');
  await p.waitForFunction(() => /All of them/.test(JSON.stringify(__store.items.k1.body)));
  await settle(p);
  console.log('a text piece typed in place', await p.evaluate(() => __store.items.k1.body[1].text));

  // ---------- Slides ----------
  await view('slides', '#view .sld-thumb');
  const slides = await p.$$eval('.sld-thumb', (x) =>
    x.map((t) => ({
      name: t.querySelector('button').getAttribute('aria-label'),
      rows: t.querySelectorAll('tbody tr').length,
      head: t.querySelectorAll('thead').length,
      text: t.textContent.replace(/\s+/g, ' '),
      over: [...t.querySelectorAll('.sld-body')].some((e) => e.scrollHeight > e.clientHeight + 1),
    })),
  );
  slides.forEach((s) => console.log(s.name, 'rows', s.rows, 'headers', s.head, 'over the edge', s.over));
  const text = slides.map((s) => s.text).join(' ');
  const times = (t) => text.split(t).length - 1;
  console.log(
    'each once',
    ['Provider 30', 'Read the contract', 'A smaller idea', 'Its own detail', 'Why now', 'Priority: High']
      .map((t) => t + ' ' + times(t))
      .join(', '),
  );

  // ---------- what leaves the app: a part from an Obsidian vault never does ----------
  const has = (t) => ['Open part', 'Vault part', 'Priority: High'].map((x) => x + ' ' + t.includes(x)).join(', ');
  console.log('on the slides', has(text));
  /* the file is stored without compression, so its words can be read straight from it */
  console.log(
    'in the PowerPoint',
    has(
      await p.evaluate(async () => {
        const r = await __office.file({ kind: 'page', id: 'p1' }, 'pptx');
        const all = new TextDecoder().decode(new Uint8Array(r.bytes));
        /* the whole file, then its words joined, since one line of words can be in several pieces */
        return all + [...all.matchAll(/<a:t>([^<]*)</g)].map((m) => m[1]).join('');
      }),
    ),
  );
  await p.evaluate(() => {
    window.__answers = [
      ['turn a page of notes into slides', '{"slides":[{"first":"tab","title":"Costs"}],"leaveOff":[]}'],
    ];
    window.__calls.length = 0;
  });
  await p.click('.slides button:text-is("Suggest with Claude")');
  await p.waitForSelector('.sld-try');
  console.log('told to Claude', has(await p.evaluate(() => JSON.stringify(window.__calls))));
  console.log('errors', errs.length ? errs.join(' | ') : 'none');
  await b.close();
})().catch((e) => {
  console.log('CRASH', e.message);
  process.exit(1);
});
