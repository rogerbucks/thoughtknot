const OUT = require('./pw.cjs').out;
const { chromium, settle } = require('./pw.cjs');
const fs = require('fs'),
  path = require('path');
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
  await p.goto('file://' + OUT + '/index.html#data');
  await settle(p);
  await p.evaluate(() => {
    const S = __store;
    S.topics.v1 = {
      name: 'Security words',
      vocab: { owner: 'Alex', version: '3', source: 'https://example.org/words', sourceKind: 'own' },
      createdAt: 2,
    };
    S.topics.v2 = { name: 'NIST glossary', vocab: { owner: 'NIST', version: '1', sourceKind: 'public' }, createdAt: 3 };
    S.feeds = { f1: { topic: 'v1', name: 'Vault', type: 'obsidian' } };
    const c = (id, topic, name, extra) =>
      (S.items[id] = Object.assign(
        { topic, kind: 'term', ref: 'T' + id.slice(1), name, status: 'not checked' },
        extra || {},
      ));
    c('c1', 'v1', 'Event', { definition: 'Something that happens', code: 'EV' });
    c('c2', 'v1', 'Incident', {
      qual: 'ISO 27035',
      clause: '3.4',
      aka: ['Security incident'],
      definition: 'A "single" event\nor a series',
      url: 'https://www.iso.org/standard/78973.html',
      status: 'official',
    });
    c('c3', 'v1', 'Log', {});
    c('c4', 'v1', 'Secret idea', { ext: { feed: 'f1', ref: 'obsidian://x' } });
    c('n1', 'v2', 'Incident', { qual: 'NIST' });
    S.relations = {};
    const r = (id, topic, from, label, to, extra) =>
      (S.relations[id] = Object.assign({ topic, from, to, label, status: 'not checked' }, extra || {}));
    r('r1', 'v1', 'c2', 'is a kind of', 'c1');
    r('r2', 'v1', 'c1', 'contains', 'c3');
    r('r3', 'v1', 'c2', 'maps to', 'n1', { strength: 'close' });
    r('r4', 'v2', 'n1', 'differs from', 'c2', { why: 'scope' });
    r('r5', 'v1', 'c4', 'is a kind of', 'c1');
    ['topics', 'items', 'relations', 'feeds'].forEach(__emit);
  });
  await settle(p);
  await p.click('button:text-is("Vocabularies")');
  await settle(p);
  await p.click('dialog button:text-is("SKOS export")');
  await settle(p);
  await p.selectOption('#sk_v', 'v1');
  await p.click('dialog button:text-is("Save as SKOS")');
  await settle(p);
  const s = await p.evaluate(() => window.__saved.slice(-1)[0]);
  console.log('file', s.filename);
  console.log('toast', await p.textContent('#toast'));
  /* the file is in a zip with nothing packed: 30 bytes, its name, then its words */
  const zip = Buffer.from(s.data.split(',').map(Number)),
    name = zip.readUInt16LE(26);
  console.log('in it', zip.toString('utf8', 30, 30 + name));
  console.log(zip.toString('utf8', 30 + name, 30 + name + zip.readUInt32LE(18)));
  console.log('errors', JSON.stringify(errs));
  await b.close();
})();
