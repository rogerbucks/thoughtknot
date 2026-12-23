// Claude makes a derived note when a person asks for it in the chat (spec/29).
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
  const p = await b.newPage({ viewport: { width: 1440, height: 900 } });
  const errs = [];
  p.on('pageerror', (e) => errs.push(e.message));
  p.on('console', (m) => {
    if (m.type() === 'error') errs.push(m.text());
  });
  await p.addInitScript(() => localStorage.setItem('rb.guide', '1'));
  await p.goto('file://' + OUT + '/index.html#overview');
  await p.waitForFunction(() => /^#overview-t/.test(location.hash) && !!document.querySelector('#tkTop'));
  await p.evaluate(() => {
    window.__answers = [
      [
        'You derive a short piece of writing',
        (t) => {
          window.__srcs = JSON.parse(/\nSources: (\[.*\])\n/.exec(t)[1]);
          return JSON.stringify({ text: 'Made from ' + window.__srcs.map((s) => s.id).join(' + ') });
        },
      ],
    ];
    const S = __store,
      note = (text, x, y) => ({ topic: 't1', type: 'note', container: 'c0', text, x, y, by: 'you' });
    S.items = {
      i2: { topic: 't1', kind: 'document', ref: 'D2', name: 'Harbour plan', code: 'HP', definition: 'The plan.' },
      i3: { topic: 't1', kind: 'document', ref: 'D3', name: 'Vault policy', obsidian: { at: 1, fields: ['note'] } },
      i4: { topic: 't1', kind: 'document', ref: 'D4', name: 'Costs', definition: 'What it costs.' },
    };
    S.containers = {
      c0: { topic: 't1', name: 'Harbour canvas', kind: 'board', filter: {} },
      c1: { topic: 't1', name: 'Documents', kind: 'table', filter: { kind: 'document' } },
    };
    S.boardels = {
      n1: note('Cost falls by 30%. The rest follows.', 60, 120),
      n2: note('Staff need training.', 60, 300),
    };
    S.pages = {
      p1: { topic: 't1', name: 'Harbour', containers: ['c0'], at: 1 },
      p2: { topic: 't1', name: 'Costs', containers: ['c1'], at: 2 },
    };
    ['items', 'containers', 'boardels', 'pages'].forEach(__emit);
  });
  await settle(p);
  const run = (from, recipe) =>
    p.evaluate(
      async (a) => {
        const r = await __dc.run(a);
        if (r.startsWith('refused')) return r;
        const o = JSON.parse(r),
          e = __store.boardels[o.id];
        return [
          o.text,
          o.state,
          e.der.state,
          'by ' + e.der.by,
          e.der.from.join('+'),
          o.alreadyThere ? 'there' : 'new',
        ].join(' | ');
      },
      { from, recipe },
    );
  const count = () => p.evaluate(() => Object.values(__store.boardels).filter((e) => e.der).length);

  console.log('recipes offered', (await p.evaluate(() => __dc.tool().description)).split('one of ')[1]);
  console.log('note', await run(['n1'], 'C-level summary'));
  console.log('asked again', await run(['n1'], 'c-level summary'), await count());
  await p.waitForSelector('#toast button');
  console.log('undo', await p.textContent('#toast'));
  await p.click('#toast button:text-is("Undo")');
  await p.waitForFunction(() => !Object.values(__store.boardels).some((e) => e.der));
  await settle(p);
  // asked twice in a row, before the first save shows in the workspace: still one note
  console.log(
    'at once',
    await p.evaluate(async () => {
      const ask = async () => JSON.parse(await __dc.run({ from: ['n2'], recipe: 'Headline' })).id;
      return (await ask()) === (await ask()) ? 'one note' : 'two notes';
    }),
  );
  await settle(p);
  console.log('template', await run(['Cost falls'], 'First sentence'));
  console.log('several', await run(['n1', 'n2', 'Harbour plan', 'n1'], 'Headline'));
  console.log('by code', await run(['HP'], 'Slide'));
  console.log('page', await run(['page: Harbour'], 'Slide'));
  console.log('two things', await run(['Costs'], 'Slide'));
  console.log('one of them', await run(['item: Costs'], 'Slide'));
  console.log('unknown', await run(['Nothing like it'], 'Slide'));
  console.log('no recipe', await run(['n1'], 'Poem'));
  console.log('nothing named', await run([], 'Slide'));
  const before = await count();
  await p.evaluate(() => (window.__srcs = null));
  console.log('vault item', await run(['Vault policy'], 'Slide'));
  console.log('page with it', await run(['page: Costs'], 'Slide'));
  console.log('nothing sent', await p.evaluate(() => __srcs === null), (await count()) === before);
  // once the source changes, asking again makes a new one
  await p.evaluate(() => {
    __store.boardels.n1.text = 'Cost falls by 40%. The rest follows.';
    __emit('boardels');
  });
  await settle(p);
  console.log('source changed', await run(['n1'], 'First sentence'));
  console.log('errors', errs.length, errs.slice(0, 2).join(' / '));
  await b.close();
})();
