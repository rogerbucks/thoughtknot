// A page as Mermaid text: each diagram, its words kept safe, and nothing private in any of them (spec/33).
const { chromium, out: OUT, loaded } = require('./pw.cjs');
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
  await p.addInitScript(() => localStorage.setItem('rb.guide', '1'));
  await p.goto('file://' + OUT + '/index.html#overview');
  await loaded(p);
  await p.evaluate(() => {
    const S = __store,
      note = (text, more) => Object.assign({ topic: 't1', type: 'note', container: 'c0', text, x: 40, y: 40 }, more),
      link = (from, to, label, more) =>
        Object.assign({ topic: 't1', type: 'link', container: 'c0', from, to, label }, more),
      item = (name, more) => Object.assign({ topic: 't1', kind: 'document', name, status: 'not checked' }, more);
    S.containers = {
      c0: { topic: 't1', name: 'Plan', kind: 'board', filter: {} },
      c1: { topic: 't1', name: 'Papers: "all"', kind: 'list', filter: { kinds: ['document'] } },
    };
    S.items = {
      i1: item('Tide tables', { code: 'TT', status: 'official', start: '2026-02-01', due: '2026-03-01' }),
      i2: item('Harbour [draft] | "new"; end', { due: '2026-02-01' }),
      iv: item('Vault item', { obsidian: { at: 5, fields: [] }, due: '2026-01-01' }),
    };
    S.relations = {
      r1: { topic: 't1', from: 'i1', to: 'i2', label: 'references', status: 'official' },
      r2: { topic: 't1', from: 'i2', to: 'i1', label: 'maps to', strength: 'close', arrow: 'both' },
      rv: { topic: 't1', from: 'i1', to: 'iv', label: 'references', status: 'official' },
    };
    S.boardels = {
      a: note('First\nsecond line with #1 & <b>`code`</b> %% end'),
      b: note('Second', { start: '2026-02-01', due: '2026-02-01' }),
      k: note('A part of the second', { parent: 'b', at: 0 }),
      e: note(''),
      v: note('Vault note', { obsidian: { at: 1, path: 'a.md' } }),
      sup: note('Suppliers', {
        table: {
          cols: [
            { id: 'c1', label: 'Name', type: 'text' },
            { id: 'c2', label: '国', type: 'text' },
          ],
        },
      }),
      quo: note('Quotes', {
        table: {
          cols: [
            { id: 'c1', label: 'Price (AUD)', type: 'number' },
            { id: 'c2', label: 'Supplier', type: 'link', to: 'sup' },
          ],
        },
      }),
      l1: link('a', 'b', 'leads "to"'),
      l2: link('b', 'quo', '', { arrow: 'none' }),
      lv: link('a', 'v', 'secret way'),
      g1: { topic: 't1', type: 'group', container: 'c0', label: 'Group one', members: ['a', 'g2'] },
      g2: { topic: 't1', type: 'group', container: 'c0', label: 'Inside', members: ['b', 'v'] },
    };
    S.pages = { p1: { topic: 't1', name: 'Shore (north)', containers: ['c0', 'c1'], at: 1 } };
    ['items', 'relations', 'containers', 'boardels', 'pages'].forEach(__emit);
  });
  // every kind of record arrives on its own, so wait for one of each before reading
  await p.waitForFunction(() => {
    const got = JSON.stringify(__mermaid({ kind: 'page', id: 'p1' }));
    return ['Quotes', 'Tide tables', 'maps to', 'Shore', 'Papers', 'Group one'].every((t) => got.includes(t));
  });
  const all = [];
  for (const [name, scope] of [
    ['the page', { kind: 'page', id: 'p1' }],
    ['the workspace', { kind: 'workspace' }],
    ['a selection', { kind: 'selection', ids: ['g1'] }],
    ['only a vault note', { kind: 'selection', ids: ['v'] }],
  ]) {
    const x = await p.evaluate((s) => __mermaid(s), scope);
    console.log('==== ' + name + ': ' + (x.all.map((d) => d.id).join(', ') || 'nothing to draw'));
    x.all.forEach((d) => console.log(d.text));
    all.push(...x.all.map((d) => d.text));
  }
  console.log('nothing from a vault', !/vault|secret/i.test(all.join('')));
  fs.writeFileSync(OUT + '/diagrams.json', JSON.stringify(all));

  await p.click('button:text-is("Export")');
  await p.click('dialog button:text-is("Diagram (Mermaid)")');
  await p.selectOption('dialog select[aria-label="Diagram"]', 'trust');
  console.log('shown', JSON.stringify(await p.inputValue('dialog textarea')));
  await p.click('dialog button:text-is("Save as Markdown")');
  await p.waitForFunction(() => __saved.length === 1);
  const f = await p.evaluate(() => __saved[0]);
  console.log('saved', f.filename + '\n' + f.data);
  await p.click('dialog button:text-is("Back")');
  console.log('back at', await p.textContent('dialog h2'));
  console.log('errors', errs.length ? errs.join(' | ') : 'none');
  await b.close();
})().catch((e) => {
  console.log('CRASH', e.stack);
  process.exit(1);
});
