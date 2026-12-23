// spec/19 An item held back from Obsidian stays out of what Claude reads: the tools, the review and Ask Claude in
// Search. Its name is masked where another record says it. Once the owner clears it, Claude can read it.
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
    const S = __store;
    Object.assign(S.items, {
      h1: {
        topic: 't1',
        kind: 'document',
        ref: 'D8',
        name: 'Quiet Harbour plan',
        definition: 'Secret vault words.',
        url: 'https://vault.example/plan',
        status: 'not checked',
        obsidian: { at: 4, fields: ['definition'] },
      },
      f1: {
        topic: 't1',
        kind: 'term',
        ref: 'T8',
        name: 'Open harbour',
        note: 'Follows the Quiet Harbour plan.',
        status: 'not checked',
      },
    });
    S.relations = Object.assign(S.relations || {}, {
      hr: { topic: 't1', from: 'f1', to: 'h1', label: 'references', status: 'my link', why: 'Because of the vault.' },
    });
    S.boardels = Object.assign(S.boardels || {}, {
      hn: { topic: 't1', type: 'note', text: 'Vault note words', itemId: 'h1', x: 0, y: 0, by: 'you' },
    });
    S.comments = { hc: { topic: 't1', target: 'h1', text: 'Vault comment words', by: 'you', createdAt: 1 } };
    S.sources = Object.assign(S.sources || {}, {
      hs: { topic: 't1', url: 'https://vault.example/plan', title: 'Vault source words' },
    });
    ['items', 'relations', 'boardels', 'comments', 'sources'].forEach(__emit);
  });
  await settle(p);
  const WORDS = [
    'Quiet Harbour',
    'Secret vault',
    'Because of the vault',
    'Vault note',
    'Vault comment',
    'Vault source',
    'vault.example',
  ];
  const leaks = (t) => WORDS.filter((w) => t.includes(w)).join(', ') || 'none';
  const reads = await p.evaluate(() =>
    __reg
      .tools()
      .map((t) => t.name)
      .filter((n) => /^(get|query|search|read|find)_/.test(n)),
  );
  for (const n of reads) {
    const t = String(await tool(n, { query: 'harbour', word: 'harbour' }));
    console.log(n, 'leaks', leaks(t), /Open harbour/.test(t) ? '- the free note is there' : '');
  }
  const search = JSON.parse(await tool('search_workspace', { query: 'harbour' }));
  console.log('search', JSON.stringify(search.results.map((r) => [r.name, r.note])));
  // a tool that adds still sees every note, so a reference number is never given twice
  console.log('add', await tool('add_item', { kind: 'document', name: 'New paper' }));
  await settle(p);
  console.log(
    'its number',
    await p.evaluate(() => Object.values(__store.items).find((i) => i.name === 'New paper').ref),
  );
  // the canvas watch is told which items were just added, 4 s after the change
  const told = () =>
    p.evaluate(() =>
      __calls
        .map((c) => JSON.stringify(c.msgs))
        .filter((t) => /You are watching/.test(t))
        .join(),
    );
  await p.evaluate(() => {
    const doc = (name, more) =>
      Object.assign({ topic: 't1', kind: 'document', ref: 'D9', name, status: 'not checked' }, more);
    __store.items.h2 = doc('Quiet Harbour map', { obsidian: { at: 4, fields: [] } });
    __store.items.f2 = doc('Open reef');
    __emit('items');
  });
  await p.waitForFunction(() => __calls.some((c) => /added: Open reef/.test(JSON.stringify(c.msgs))));
  console.log('watch leaks', leaks(await told()));
  await settle(p);
  // the review and Search
  const sent = () => p.evaluate(() => JSON.stringify(__calls[__calls.length - 1].msgs));
  const count = () => p.evaluate(() => __calls.length);
  await p.goto(URL + '#review');
  await settle(p);
  let n = await count();
  await p.click('.ck-step:has-text("Challenge it")');
  await p.click('button:text-matches("^Challenge it( again)?( anyway)?$")');
  await p.waitForFunction((x) => __calls.length > x, n);
  console.log('review leaks', leaks(await sent()));
  await settle(p);
  await p.goto(URL + '#search');
  await settle(p);
  await p.fill('#srchq', 'harbour');
  await settle(p);
  console.log('a person still finds it', await p.locator('.sqres a', { hasText: 'Quiet Harbour plan' }).count());
  await p.selectOption('select[aria-label="Search mode"]', 'ai');
  n = await count();
  await p.click('.sqbar button');
  await p.waitForFunction((x) => __calls.length > x, n);
  console.log('Ask Claude leaks', leaks(await sent()), '- the free note is there', /Open harbour/.test(await sent()));
  await settle(p);
  // cleared by the owner
  await p.evaluate(() => {
    __store.items.h1.obsidian.shareOk = { by: 'u1', at: 9 };
    __emit('items');
  });
  await settle(p);
  console.log('cleared', leaks(await tool('search_workspace', { query: 'secret vault' })));
  console.log('errors', errs.length ? errs.join(' | ') : 'none');
  await b.close();
})().catch((e) => {
  console.log('CRASH', e.message);
  process.exit(1);
});
