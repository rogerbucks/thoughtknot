// Citation styles beyond the first three, and citations and files for what a person picked (spec/33).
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
  await p.addInitScript(() => localStorage.setItem('rb.guide', '1'));
  await p.goto('file://' + OUT + '/index.html#overview');
  await loaded(p);
  await p.evaluate(() => {
    const S = __store,
      src = (id, more) =>
        (S.sources[id] = Object.assign({ topic: 't1', url: 'https://example.org/' + id, how: 'manual' }, more)),
      item = (id, name, more) =>
        (S.items[id] = Object.assign(
          { topic: 't1', kind: 'document', name, status: 'not checked', url: 'https://example.org/' + id },
          more,
        )),
      note = (text, x, more) => Object.assign({ topic: 't1', type: 'note', container: 'c0', text, x, y: 300 }, more);
    S.sources = {};
    S.items = {};
    S.relations = { r1: { topic: 't1', from: 'two', to: 'team', label: 'references', status: 'my link' } };
    src('two', {
      title: 'Tides and harbours',
      authors: ['Smith, Alex J.', 'Jones, Sam'],
      owner: 'Harbour Press',
      published: '2024-02-26',
      doi: '10.1000/tide.1',
      seenAt: '2025-01-03',
    });
    src('team', {
      title: 'What the moon does?',
      authors: ['Okafor, Ada', 'Lind, Bo', 'Marsh, Cy', 'Ito, Dai'],
      published: '2023',
    });
    src('twin1', { title: 'Waves, part two', authors: ['Reed, Kim'], owner: 'Reed, Kim', published: '2022-09' });
    src('twin2', { title: 'Waves, part one', authors: ['Reed, Kim'], published: '2022-05-01' });
    src('bare', { title: 'A page with no date', seenAt: '2025-06-09' });
    src('held', { title: 'Secret paper', authors: ['Hidden, Name'], published: '2020' });
    item('two', 'Two authors');
    item('team', 'Four authors');
    item('twin1', 'Twin one');
    item('twin2', 'Twin two');
    item('bare', 'No date');
    item('held', 'From a vault', { obsidian: { at: 5, fields: [] } });
    S.containers = { c0: { topic: 't1', name: 'Plan', kind: 'board', filter: {} } };
    S.boardels = {
      n1: note('A note with a source', 40, { url: 'https://example.org/two' }),
      n2: note('A second note', 300),
      n3: note('A note nobody picked', 560, { url: 'https://example.org/bare' }),
      g1: { topic: 't1', type: 'group', container: 'c0', label: 'Both', members: ['n1', 'n2'] },
    };
    S.pages = { p1: { topic: 't1', name: 'Shore', containers: ['c0'], at: 1 } };
    S.placements = {};
    ['n1', 'n2', 'n3'].forEach(
      (id, at) =>
        (S.placements['pl-p1-' + id] = { topic: 't1', page: 'p1', el: { c: 'boardels', id }, section: '', at }),
    );
    ['sources', 'items', 'relations', 'containers', 'boardels', 'pages', 'placements'].forEach(__emit);
  });
  // every kind of record arrives on its own, so wait for one of each before reading
  await p.waitForFunction(() => {
    const all = __cite.md({ kind: 'workspace' }),
      page = __cite.md({ kind: 'page', id: 'p1' });
    return (
      ['Twin two', 'Waves, part one', 'Two authors \u2014 references'].every((t) => all.includes(t)) &&
      ['Shore', 'Plan', 'A second note'].every((t) => page.includes(t))
    );
  });

  await p.click('button:text-is("Export")');
  const ids = await p.$$eval('dialog select[aria-label="Citation style"] option', (l) =>
    l.map((x) => [x.value, x.textContent]),
  );
  for (const [id, name] of ids) {
    const md = await p.evaluate((s) => {
      __cite.style(s);
      return __cite.md({ kind: 'workspace' });
    }, id);
    console.log('== ' + name);
    const lines = md.split('\n');
    lines.filter((l) => /^\| (Two|Four|Twin|No date)/.test(l)).forEach((l) => console.log(l.split(' | ')[0]));
    const at = lines.indexOf('## References');
    lines.slice(at < 0 ? lines.indexOf('## Sources') : at).forEach((l) => l && console.log(l));
  }

  /* a selection: a group and an item, not what sits beside them */
  const pick = { kind: 'selection', ids: ['g1', 'team', 'held'] };
  const has = await p.evaluate((s) => {
    __cite.style('harvard');
    return [__cite.md(s), __cite.text(s)];
  }, pick);
  console.log(
    '== a selection\n' + has[0].replace(/Exported \S+/, 'Exported DATE').replace(/standard \S+/, 'standard V'),
  );
  console.log('== its references\n' + has[1]);
  console.log(
    'references for a person who shows none',
    await p.evaluate((s) => {
      __cite.style('none');
      return __cite.text(s).split('\n')[0];
    }, pick),
  );
  console.log(
    'only a vault item picked:',
    await p.evaluate(() => {
      const s = { kind: 'selection', ids: ['held'] };
      return [__cite.md(s).split('\n')[0], __cite.refs(s).length, /Secret|vault/i.test(__cite.md(s).split('\n')[0])];
    }),
  );

  /* from the canvas */
  await p.evaluate(() => document.querySelector('dialog[open]')?.close());
  await p.waitForFunction(
    () => {
      if (document.querySelector('#view svg.board .drag[data-id="n1"]')) return true;
      location.hash = '#pages-tt1-pp1';
      return false;
    },
    null,
    { polling: 500 },
  );
  await settle(p);
  await p.click('#view svg.board .drag[data-id="n1"]', { modifiers: ['Shift'] });
  await p.click('#view svg.board .drag[data-id="n3"]', { modifiers: ['Shift'] });
  await settle(p);
  await p.click('#tkMany [data-tool="more"]');
  await p.click('#tkStrip .tk-chip:has-text("Export or cite")');
  await p.waitForSelector('dialog[open] select[aria-label="Citation style"]');
  console.log('the dialog says', await p.textContent('dialog[open] p'));
  await p.selectOption('dialog select[aria-label="Citation style"]', 'mla');
  await p.click('dialog button:has-text("References (BibTeX")');
  await p.waitForFunction(() => __saved.length === 1);
  console.log('saved', await p.evaluate(() => __saved[0].filename), '|', await p.textContent('#toast'));
  await p.click('dialog button:text-is("Copy references")');
  console.log(await p.inputValue('dialog textarea'));
  console.log('errors', errs.length ? errs.join(' | ') : 'none');
  await b.close();
})().catch((e) => {
  console.log('CRASH', e.stack);
  process.exit(1);
});
