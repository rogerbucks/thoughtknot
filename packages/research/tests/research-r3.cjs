// Research tools, release 3 (spec/26): extract elements from a source and match them to what exists, list possible
// duplicates, look up a standard and copy its record in, and search, import, send and download through a reference
// manager connector.
const OUT = require('./pw.cjs').out;
const { chromium } = require('./pw.cjs');
const fs = require('fs'),
  path = require('path');
const ENT = {
  entities: [
    { kind: 'framework', name: 'nist csf', code: '', definition: 'A framework.', aka: ['Cybersecurity Framework'] },
    { kind: 'term', name: 'Least privilege', definition: 'Only the access needed.', quote: 'grant least privilege' },
    { kind: 'term', name: 'Least  Privilege!', definition: 'Repeat.' },
    { kind: 'robot', name: 'Zero trust', definition: 'Never trust by default.' },
  ],
};
const STD = {
  found: true,
  title: 'Information security management systems',
  code: 'ISO/IEC 27001:2022',
  status: 'published',
  edition: '3',
  published: '2022-10-25',
  committee: 'ISO/IEC JTC 1/SC 27',
  url: 'https://www.iso.org/standard/27001',
  supersededBy: '',
};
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
  await p.addInitScript(
    ([e, s]) => {
      window.__answers = [
        ['List the people, organisations', JSON.stringify(e)],
        ['Look up this standard', JSON.stringify(s)],
      ];
    },
    [ENT, STD],
  );
  await p.goto('file://' + OUT + '/index.html#evidence');
  await p.evaluate(() => {
    const S = __store;
    S.items.d1 = {
      topic: 't1',
      kind: 'document',
      ref: 'D1',
      name: 'ISO 27001',
      code: 'ISO/IEC 27001',
      status: 'not checked',
    };
    S.items.t1 = { topic: 't1', kind: 'term', ref: 'T1', name: 'Access control', aka: ['AC'], status: 'not checked' };
    S.items.t2 = { topic: 't1', kind: 'term', ref: 'T2', name: 'A.C.', status: 'not checked' };
    S.sources = { s1: { topic: 't1', url: 'https://example.org/guide', title: 'Guide', owner: 'Body', how: 'manual' } };
    ['items', 'sources'].forEach(__emit);
  });
  await p.waitForTimeout(600);
  await p.click('tr:has-text("Guide") button:text-is("Extract")');
  await p.waitForTimeout(600);
  console.log(
    'extracted',
    JSON.stringify(
      await p.$$eval('ul.extract li', (x) => x.map((li) => [li.querySelector('b').textContent, li.dataset.match])),
    ),
  );
  await p.click('button:text-is("Keep ticked")');
  await p.waitForTimeout(600);
  const items = () =>
    p.evaluate(() =>
      Object.values(__store.items)
        .map((i) => [i.ref, i.name, i.kind, i.status, (i.aka || []).join('/'), i.by || '', i.url || ''])
        .sort(),
    );
  console.log('items', JSON.stringify(await items()));
  console.log('duplicates', JSON.stringify(await p.evaluate(() => __ev.dupPairs())));
  await p.click('ul.dups li button:text-is("Not the same")');
  await p.waitForTimeout(400);
  console.log('after not the same', JSON.stringify(await p.evaluate(() => __ev.dupPairs())));
  await p.click('tr[data-std="d1"] button:text-is("Look up")');
  await p.waitForTimeout(600);
  console.log('std row', await p.$eval('tr[data-std="d1"]', (r) => r.innerText.replace(/\s+/g, ' ')));
  console.log('name unchanged', await p.evaluate(() => __store.items.d1.name));
  await p.click('tr[data-std="d1"] button:text-is("Use these")');
  await p.waitForTimeout(400);
  const d1 = await p.evaluate(() => __store.items.d1);
  console.log('used', JSON.stringify([d1.name, d1.version, d1.asOf, d1.url, d1.owner, d1.status]));
  await p.evaluate(() => {
    window.__mcpReply = {
      items: [
        {
          key: 'K1',
          data: {
            key: 'K1',
            title: 'Zero trust paper',
            DOI: '10.1234/zt',
            date: '2023',
            creators: [{ lastName: 'Lee', firstName: 'A' }],
          },
        },
        { key: 'K2', data: { title: 'No address' } },
        { title: 'Guide again', url: 'https://example.org/guide/' },
      ],
    };
  });
  await p.click('button:text-is("Search my library")');
  await p.fill('#f_q', 'zero trust');
  await p.click('dialog button[type=submit]');
  await p.waitForSelector('dialog[open] button:text-is("Allow once")');
  await p.click('dialog[open] button:text-is("Allow once")');
  await p.waitForTimeout(500);
  console.log(
    'library',
    JSON.stringify(
      await p.$$eval('ul.zt li', (x) =>
        x.map((li) => [li.querySelector('b').textContent, li.querySelector('input').disabled]),
      ),
    ),
  );
  await p.click('button:text-is("Keep ticked")');
  await p.waitForTimeout(500);
  const zs = await p.evaluate(() => Object.values(__store.sources).find((s) => s.by === 'zotero'));
  console.log('imported', JSON.stringify([zs.title, zs.url, zs.doi, zs.authors, zs.how, zs.zkey]));
  await p.click('tr:has-text("Guide") button:text-is("Send to Zotero")');
  await p.waitForSelector('dialog[open] button:text-is("Allow once")');
  await p.click('dialog[open] button:text-is("Allow once")');
  await p.waitForTimeout(400);
  console.log('mcp calls', JSON.stringify(await p.evaluate(() => window.__mcp)));
  await p.click('button:text-is("Download CSL-JSON")');
  await p.waitForTimeout(300);
  const csl = await p.evaluate(() => window.__saved[window.__saved.length - 1]);
  console.log('csl', csl.filename, JSON.stringify(JSON.parse(csl.data).find((x) => x.DOI)));
  console.log(
    'nothing official',
    Object.values(await p.evaluate(() => __store.items)).every((x) => x.status !== 'official'),
  );
  console.log('errors', JSON.stringify(errs));
  await b.close();
})();
