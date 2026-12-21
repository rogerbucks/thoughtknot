// Tags: a tags field and inline #words on any record. Filters work in Search, the navigator and the side bar.
// The Tags view renames, merges and deletes in one batch with Undo. Claude suggests, a person adds.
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
  const p = await b.newPage({ viewport: { width: 1400, height: 900 } });
  const errs = [];
  p.on('pageerror', (e) => errs.push(e.message));
  p.on('console', (m) => {
    if (m.type() === 'error') errs.push(m.text());
  });
  await p.goto('file://' + OUT + '/index.html#map');
  await p.evaluate(() => {
    const S = __store;
    S.items.i2 = {
      topic: 't1',
      kind: 'document',
      ref: 'D2',
      name: 'ISO 27001',
      status: 'official',
      tags: ['Standards/ISO', 'security'],
    };
    S.items.i3 = { topic: 't1', kind: 'document', ref: 'D3', name: 'Draft cloud policy', tags: ['standards', 'draft'] };
    S.layout = { t1_i2: { topic: 't1', item: 'i2', x: 100, y: 100 } };
    S.boardels = {
      n1: { topic: 't1', type: 'note', text: 'Check #security logs, colour #1a2b3c', x: 500, y: 100, by: 'you' },
      n2: { topic: 't1', type: 'note', text: 'Plain note', x: 500, y: 300, by: 'you' },
    };
    S.containers = { c1: { topic: 't1', name: 'Evidence board', kind: 'board', tags: ['evidence'] } };
    S.pages = {
      p1: { topic: 't1', name: 'Controls', containers: ['c1'], at: 1, tags: ['standards/nist'] },
      p2: { topic: 't1', name: 'Other page', containers: [], at: 2 },
    };
    S.comments = { m1: { topic: 't1', target: 'n2', text: 'Ask about #draft rules', by: 'you', uid: 'u1' } };
    ['items', 'layout', 'boardels', 'containers', 'pages', 'comments'].forEach(__emit);
  });
  await p.waitForSelector('svg.board .drag[data-id="n1"]');
  // the rules: lower case, nesting, inline words, filters
  console.log(
    'rules',
    JSON.stringify(
      await p.evaluate(() => {
        const t = window.__tags;
        return {
          norm: [t.norm('#Standards / ISO '), t.norm('Cloud Security'), t.norm('##a//b/'), t.norm('!!')],
          inline: t.inText('See #Risk/High and #ff0000, not a#b, (#gdpr).'),
          and: t.test(t.parse('#standards #security'), ['standards/iso', 'security']),
          or: t.test(t.parse('#nist or #draft'), ['draft']),
          not: t.test(t.parse('#standards -#draft'), ['standards', 'draft']),
          notWord: t.test(t.parse('not #draft'), ['x']),
          rest: t.parse('cloud #a').rest,
          none: t.parse('just words'),
        };
      }),
    ),
  );
  // Search: tags filter the scope; words narrow further
  await p.goto('file://' + OUT + '/index.html#search');
  await p.waitForSelector('#srchq');
  const head = () => p.textContent('#sqhead');
  const hits = () => p.$$eval('.sqres li a', (x) => x.map((a) => a.textContent));
  await p.selectOption('select[aria-label="Search mode"]', 'exact');
  await p.selectOption('select[aria-label="Where to search"]', 'ws');
  for (const q of [
    '#standards',
    '#standards/iso',
    '#standards -#draft',
    '#evidence or #draft',
    '#security check',
    '#SECURITY',
  ]) {
    await p.fill('#srchq', q);
    await settle(p);
    console.log(q, '|', await head(), JSON.stringify(await hits()));
  }
  console.log('picker', JSON.stringify(await p.$$eval('#sqtag option', (x) => x.map((o) => o.textContent))));
  await p.fill('#srchq', '');
  await p.selectOption('#sqtag', 'evidence');
  await settle(p);
  console.log('picked', await p.inputValue('#srchq'), '|', await head());
  // save the filter; it shows in the Tags view and in Search
  await p.fill('#srchq', '#standards -#draft');
  await p.click('#sqkeep');
  await p.fill('#f_name', 'Final standards');
  await p.click('#dlg button[type="submit"]');
  await p.waitForFunction(
    () =>
      /Final standards/.test(localStorage.getItem('rb.user') || '') ||
      /Final standards/.test(localStorage.getItem('rb.tagf') || '') ||
      /Final standards/.test(JSON.stringify(__store)),
  );
  // Tags view: counts, nested tags count for their parent
  await p.goto('file://' + OUT + '/index.html#tags');
  await p.waitForSelector('#taglist');
  console.log(
    'tags',
    JSON.stringify(
      await p.$$eval('#taglist li', (x) =>
        x.map((li) => li.firstChild.textContent + ' ' + li.children[1].textContent.trim()),
      ),
    ),
  );
  console.log('saved', await p.textContent('section:has(h2:text-is("Saved filters")) li a'));
  // rename #security -> #infosec: field and inline word change in one batch; Undo puts both back
  await p.click('#taglist li[data-tag="security"] button:text-is("Rename")');
  await p.fill('#f_to', 'InfoSec');
  await p.click('#dlg button[type="submit"]');
  await p.waitForFunction(
    () => /#infosec/.test(__store.boardels.n1.text) && (__store.items.i2.tags || []).includes('infosec'),
  );
  const st = () =>
    p.evaluate(() => ({ i2: __store.items.i2.tags, n1: __store.boardels.n1.text, i2status: __store.items.i2.status }));
  console.log('renamed', JSON.stringify(await st()));
  await p.click('#toast button:text-is("Undo")');
  await p.waitForFunction(
    () => /#security/.test(__store.boardels.n1.text) && (__store.items.i2.tags || []).includes('security'),
  );
  await p.waitForSelector('#taglist li[data-tag="draft"]');
  console.log('undone', JSON.stringify(await st()));
  // merge #draft into #wip; delete a parent removes the nested tags too
  await p.click('#taglist li[data-tag="draft"] button:text-is("Merge")');
  await p.fill('#f_to', 'wip');
  await p.click('#dlg button[type="submit"]');
  await p.waitForFunction(() => /#wip/.test(__store.comments.m1.text));
  await p.waitForSelector('#taglist li[data-tag="wip"]');
  console.log(
    'merged',
    JSON.stringify(await p.evaluate(() => ({ i3: __store.items.i3.tags, m1: __store.comments.m1.text }))),
  );
  await p.click('#taglist li[data-tag="standards"] button:text-is("Delete")');
  await p.click('#dlg button:text-is("Delete tag")');
  await p.waitForFunction(() => !(__store.items.i3.tags || []).includes('standards'));
  console.log(
    'deleted',
    JSON.stringify(
      await p.evaluate(() => ({ i2: __store.items.i2.tags, i3: __store.items.i3.tags, p1: __store.pages.p1.tags })),
    ),
  );
  // the Tags action on a note: add a tag, take Claude's suggestion only when pressed
  await p.evaluate(() => {
    window.__answers = [['Suggest up to 6 short tags', JSON.stringify({ tags: ['Risk', 'evidence'] })]];
  });
  await p.goto('file://' + OUT + '/index.html#map');
  await p.waitForSelector('svg.board .drag[data-id="n2"]');
  await p.click('svg.board .drag[data-id="n2"]', { button: 'right' });
  console.log('menu has tags', await p.$$eval('#ctxmenu .ctxi', (x) => x.some((y) => y.textContent === 'Tags\u2026')));
  await p.click('#ctxmenu .ctxi:text-is("Tags\u2026")');
  await p.fill('#tagin', 'Follow up, risk/high');
  await p.press('#tagin', 'Enter');
  await p.click('#tagask');
  await p.waitForSelector('#tagsug button');
  console.log('suggested', JSON.stringify(await p.$$eval('#tagsug button', (x) => x.map((y) => y.textContent))));
  console.log('not added yet', await p.evaluate(() => __store.boardels.n2.tags || 'none'));
  await p.click('#tagsug button:text-is("+ #evidence")');
  await p.click('#tagsave');
  await p.waitForFunction(() => (__store.boardels.n2.tags || []).length > 0);
  console.log('note tags', JSON.stringify(await p.evaluate(() => __store.boardels.n2.tags)));
  // several selected boxes: one batch
  await p.click('svg.board .drag[data-id="n1"]', { modifiers: ['Shift'] });
  await p.click('svg.board .drag[data-id="n2"]', { modifiers: ['Shift'] });
  await p.click('svg.board .drag[data-id="n2"]', { button: 'right' });
  console.log(
    'multi label',
    await p.$$eval('#ctxmenu .ctxi', (x) => x.map((y) => y.textContent).filter((t) => /^Tags/.test(t))[0]),
  );
  await p.click('#ctxmenu .ctxi:has-text("Tags on")');
  await p.fill('#tagin', 'batch');
  await p.click('#tagsave');
  await p.waitForFunction(
    () => (__store.boardels.n1.tags || []).includes('batch') && __store.boardels.n2.tags.includes('batch'),
  );
  console.log('batch', JSON.stringify(await p.evaluate(() => [__store.boardels.n1.tags, __store.boardels.n2.tags])));
  // navigator and side bar: a tag filter
  await p.goto('file://' + OUT + '/index.html#nav');
  await p.waitForSelector('#navq');
  await p.fill('#navq', '#evidence');
  await settle(p);
  console.log('nav', JSON.stringify(await p.$$eval('#navtagged li a', (x) => x.map((a) => a.textContent))));
  await p.fill('#sideq', '#evidence').catch(() => {});
  await settle(p);
  console.log(
    'tree',
    JSON.stringify(await p.$$eval('#sidebody .trow[data-key^="p:"] a', (x) => x.map((a) => a.textContent))),
  );
  // tags out to Obsidian and back: a note with no tags keeps its old fingerprint; a tag edit in the vault comes in
  console.log(
    'vault',
    JSON.stringify(
      await p.evaluate(() => {
        const t = window.__tags;
        const it = { name: 'ISO 27001', kind: 'document', tags: ['standards/iso', 'security'] };
        const md = t.note(it, { id: 'i2', ws: 't1', status: 'official' });
        const back = t.read(md.replace('"security"]', '"security","#Audit"]'));
        const plain = { name: 'Plain', kind: 'term' };
        return {
          line: md.split('\n').find((l) => l.startsWith('tags:')),
          back: back.fields.tags,
          take: t.merge(t.fields(it), t.fields(it), back.fields).take,
          plainHasTags: 'tags' in t.fields(plain),
          plainHash: t.hash(t.fields(plain)) === t.hash(t.fields({ ...plain, tags: [] })),
          spaced: t.read('---\ntk-id: x\ntags: a #B, c/d\n---\n').fields.tags,
        };
      }),
    ),
  );
  // a tag becomes a term in a vocabulary the workspace can use; the Tags view then names the term
  await p.evaluate(() => {
    __store.topics.v1 = { name: 'Security terms', createdAt: 3, vocab: { sourceKind: 'own', version: '1' } };
    // shelves: another client's vocabulary stays behind its wall; local terms come first
    __store.topics.t1.client = 'ca';
    __store.topics.v2 = { name: 'Other client terms', createdAt: 4, vocab: { scope: 'client', client: 'cb' } };
    __store.topics.v3 = { name: 'Our words', createdAt: 5, vocab: { scope: 'local', ws: 't1' } };
    __emit('topics');
    document.activeElement.blur();
  });
  await p.goto('file://' + OUT + '/index.html#tags');
  await p.waitForSelector('#taglist li[data-tag="evidence"]');
  await p.click('#taglist li[data-tag="evidence"] button:text-is("Make a term")');
  console.log(
    'term form',
    await p.inputValue('#f_name'),
    await p.$eval('#f_vocab', (s) => s.selectedOptions[0].textContent),
    JSON.stringify(await p.$$eval('#f_vocab option', (x) => x.map((o) => o.textContent))),
  );
  await p.click('#dlg button[type="submit"]');
  await p.waitForFunction(() => Object.values(__store.items).some((i) => i.fromTag === 'evidence'));
  await p.waitForSelector('#taglist li[data-tag="evidence"] .tagterm');
  console.log(
    'term',
    JSON.stringify(
      await p.evaluate(() => {
        const c = Object.values(__store.items).find((i) => i.fromTag === 'evidence');
        return [c.topic, c.kind, c.name, c.aka, c.status, (__store.topics.t1.vocabs || {}).refs.map((r) => r.id)];
      }),
    ),
    await p.textContent('#taglist li[data-tag="evidence"] .tagterm'),
  );
  console.log('errors', JSON.stringify(errs));
  await b.close();
})();
