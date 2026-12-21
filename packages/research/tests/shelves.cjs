const OUT = require('./pw.cjs').out;
const { chromium, loaded } = require('./pw.cjs');
const fs = require('fs'),
  path = require('path');
// Vocabulary shelves: Global, one private shelf per client, local terms; walls between clients.
(async () => {
  fs.writeFileSync(
    OUT + '/index.html',
    fs
      .readFileSync(path.join(__dirname, '..', 'app', 'index.html'), 'utf8')
      .replace('<script>', '<script src="mock.js"></script><script>'),
  );
  const b = await chromium.launch({ executablePath: process.env.CHROME || undefined });
  const p = await b.newPage({ viewport: { width: 1280, height: 900 } });
  const errs = [];
  p.on('pageerror', (e) => errs.push(e.message));
  p.on('console', (m) => {
    if (m.type() === 'error') errs.push(m.text());
  });
  await p.goto('file://' + OUT + '/index.html#overview');
  await loaded(p);
  await p.evaluate(() => {
    const S = __store;
    S.topics.t1.vocabs = { home: 'g1', refs: [] };
    S.topics.g1 = {
      name: 'ISO 27000 terms',
      vocab: { owner: 'ISO', version: '2018', sourceKind: 'public' },
      createdAt: 2,
    };
    S.items.c1 = { topic: 'g1', kind: 'term', ref: 'T1', name: 'Asset', qual: 'ISO', definition: 'anything of value' };
    ['topics', 'items'].forEach(__emit);
  });
  const toast = async (re) => {
    await p.waitForFunction((s) => new RegExp(s).test(document.querySelector('#toast').textContent), re.source);
    return p.textContent('#toast');
  };
  const lib = async () => {
    await p.keyboard.press('Escape');
    await p.click('button:text-is("Vocabularies")');
    await p.waitForSelector('dialog[open] button:text-is("Shelves and clients")');
  };
  const shelves = async () => {
    await lib();
    await p.click('dialog button:text-is("Shelves and clients")');
    await p.waitForSelector('#v_client');
  };
  // vocabularies stay out of the workspace lists
  await p.goto('file://' + OUT + '/index.html#navigator');
  await p.waitForSelector('.navl li:has-text("Test topic")');
  console.log(
    'vocabulary in workspace list',
    await p.$$eval('.navl li', (l) => l.some((x) => /ISO 27000/.test(x.textContent))),
  );
  await p.goto('file://' + OUT + '/index.html#data');
  // two clients, and this workspace works for Acme
  await shelves();
  for (const n of ['Acme', 'Globex']) {
    const had = await p.$$eval('#v_client option', (o) => o.length);
    await p.fill('dialog #f_name', n);
    await p.click('dialog button:text-is("Add client")');
    await p.waitForFunction((k) => document.querySelectorAll('#v_client option').length > k, had);
  }
  const ids = await p.$$eval('#v_client option', (o) => Object.fromEntries(o.map((x) => [x.textContent, x.value])));
  await p.selectOption('#v_client', ids.Acme);
  console.log('client', await toast(/Acme/));
  await p.evaluate((ids) => {
    const S = __store;
    const v = (id, name, vocab, n, q, d) => {
      S.topics[id] = {
        name,
        vocab: Object.assign({ owner: 'Alex', version: '1', sourceKind: 'own' }, vocab),
        createdAt: 3,
      };
      S.items[n] = { topic: id, kind: 'term', ref: 'T' + n.slice(1), name: 'Asset', qual: q, definition: d };
    };
    v('a1', 'Acme terms', { scope: 'client', client: ids.Acme }, 'c2', 'Acme', 'hardware only');
    v('x1', 'Globex terms', { scope: 'client', client: ids.Globex }, 'c3', 'Globex', 'anything on the books');
    v('l1', 'Project words', { scope: 'local', ws: 't1' }, 'c4', 'project', 'what this project protects');
    ['topics', 'items'].forEach(__emit);
  }, ids);
  // the Library shows each shelf; only what this workspace may read can be added
  await lib();
  await p.waitForSelector('dialog tr:has-text("Globex terms")');
  console.log(
    'library',
    JSON.stringify(
      await p.$$eval('dialog tbody tr', (l) =>
        l
          .filter((r) => r.cells.length > 6)
          .map(
            (r) =>
              r.cells[0].textContent + ' | ' + r.cells[1].textContent + ' | ' + /Add as reference/.test(r.textContent),
          ),
      ),
    ),
  );
  for (const [n, id] of [
    ['Acme terms', 'a1'],
    ['Project words', 'l1'],
  ]) {
    await p.click('dialog tr:has-text("' + n + '") button:text-is("Add as reference")');
    await p.waitForFunction((v) => __store.topics.t1.vocabs.refs.some((r) => r.id === v), id);
    await p.waitForSelector('dialog[open] #v_word');
  }
  // the same word resolves nearest shelf first: local, then client, then Global
  await p.fill('#v_word', 'asset');
  await p.click('dialog button:text-is("Look up")');
  await p.waitForSelector('dialog .vpick li');
  console.log('picker', JSON.stringify(await p.$$eval('dialog .vpick li b', (l) => l.map((x) => x.textContent))));
  // walls: no moving a read vocabulary to another client, no moving the workspace to another client
  await shelves();
  await p.selectOption('dialog select[aria-label="Shelf for Acme terms"]', 'client:' + ids.Globex);
  console.log('move vocabulary', await toast(/wall/));
  await p.waitForSelector('#v_client');
  await p.selectOption('#v_client', ids.Globex);
  console.log('move workspace', await toast(/another shelf/));
  // no crosswalk across two clients
  await lib();
  await p.click('dialog button:text-is("Crosswalk")');
  await p.waitForSelector('#xw_a');
  await p.selectOption('#xw_a', 'a1');
  await p.selectOption('#xw_b', 'x1');
  await p.waitForSelector('dialog .vpick li:has-text("Asset") button:text-is("Same meaning")');
  await p.click('dialog .vpick li:has-text("Asset") button:text-is("Same meaning")');
  console.log('crosswalk', await toast(/client shelves/));
  // a new vocabulary made in client work starts on that client's shelf
  await lib();
  await p.click('dialog button:text-is("New vocabulary")');
  await p.waitForSelector('#f_shelf');
  console.log('new shelf', await p.$eval('#f_shelf', (s) => s.options[s.selectedIndex].textContent));
  await p.fill('dialog #f_name', 'Acme extras');
  await p.click('dialog button[type=submit]');
  await toast(/Vocabulary created/);
  console.log(
    'stored',
    JSON.stringify(
      await p.evaluate((ids) => {
        const t = Object.values(__store.topics).find((x) => x.name === 'Acme extras');
        return [
          t.vocab.scope,
          t.vocab.client === ids.Acme,
          __store.topics.t1.client === ids.Acme,
          __store.relations ? Object.keys(__store.relations).length : 0,
        ];
      }, ids),
    ),
  );
  console.log('errors', JSON.stringify(errs));
  await b.close();
})();
