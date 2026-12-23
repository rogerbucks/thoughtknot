// Links and provenance as JSON-LD: PROV, SKOS and Dublin Core, with trust labels and nothing private (spec/33).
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
      at = Date.UTC(2026, 1, 3, 4, 5),
      item = (name, more) => Object.assign({ topic: 't1', kind: 'document', name, status: 'not checked' }, more),
      log = (c, rid, more) =>
        (S.provenance[c + '~' + rid] = Object.assign({ topic: 't1', c, rid, entries: [], signed: [] }, more));
    S.sources = {
      s1: {
        topic: 't1',
        url: 'https://example.org/tides',
        title: 'Tides',
        authors: ['Smith, Alex'],
        published: '2024-02-26',
        doi: '10.1000/tide.1',
        how: 'manual',
        status: 'not checked',
        retracted: true,
      },
      s2: { topic: 't1', url: 'https://private.example/vault', title: 'Vault page', how: 'manual' },
    };
    S.items = {
      i1: item('Tide tables', { code: 'TT', status: 'official', url: 'https://example.org/tides', owner: 'Harbour' }),
      i2: item('Harbour rules', { definition: 'What boats may do', url: 'https://example.org/a page' }),
      iv: item('Vault item', { obsidian: { at: 5, fields: [] }, url: 'https://private.example/vault' }),
    };
    S.relations = {
      r1: { topic: 't1', from: 'i1', to: 'i2', label: 'references', status: 'official' },
      r2: {
        topic: 't1',
        from: 'i2',
        to: 'i1',
        label: 'maps to',
        strength: 'exact',
        sourceUrl: 'https://example.net/m',
      },
      r3: { topic: 't1', from: 'i2', to: 'i1', label: 'is governed by', status: 'official', arrow: 'both' },
      rv: { topic: 't1', from: 'i1', to: 'iv', label: 'references', status: 'official' },
    };
    S.questions = {
      q1: {
        topic: 't1',
        text: 'When is high tide?',
        state: 'answered',
        fstatus: 'not checked',
        result: { finding: 'At noon', sources: [{ url: 'https://example.org/tides' }] },
      },
      q2: { topic: 't1', text: 'Still open?', state: 'open' },
    };
    S.provenance = {};
    log('items', 'i1', {
      signed: [
        {
          by: 'user-9f3',
          at,
          rev: 3,
          how: 'Confirmed',
          summary: {
            created: { by: 'claude', at: at - 1e6, act: 'create' },
            agents: ['claude', 'user-9f3'],
            urls: ['https://example.org/tides', 'https://private.example/vault'],
            from: ['i2', 'iv'],
            fields: ['name'],
            changes: 2,
          },
        },
      ],
      entries: [
        {
          at: at + 1e6,
          rev: 4,
          by: 'user-7aa',
          src: 'you',
          act: 'edit',
          f: { owner: ['Old secret owner', 'Harbour'] },
        },
      ],
    });
    log('items', 'iv', { entries: [{ at, rev: 1, by: 'sync', act: 'create', f: {} }] });
    log('relations', 'r1', { entries: [{ at, rev: 1, by: 'user-9f3', act: 'create', f: { label: [null, 'x'] } }] });
    ['sources', 'items', 'relations', 'questions', 'provenance'].forEach(__emit);
  });
  // every kind of record arrives on its own, so wait for one of each before reading
  await p.waitForFunction(() => {
    const got = JSON.stringify(__linked({ kind: 'workspace' }));
    return ['Harbour rules', 'tide.1', 'is governed by', 'At noon', '#i1/change-1', '#r1/change-1'].every((t) =>
      got.includes(t),
    );
  });
  const data = await p.evaluate(() => __linked({ kind: 'workspace' }));
  const text = JSON.stringify(data);
  fs.writeFileSync(OUT + '/linked.json', JSON.stringify(data, null, 1));
  console.log('vocabularies', Object.keys(data['@context']).join(' '));
  data['@graph'].forEach((n) =>
    console.log(JSON.stringify(n).replace(/("dct:created":\{"@type":"xsd:dateTime","@value":)"[^"]*"/, '$1"NOW"')),
  );
  const known = new Set(data['@graph'].map((n) => n['@id'])),
    loose = [];
  JSON.stringify(data['@graph'], (k, v) => {
    if (v && v['@id'] && Object.keys(v).length === 1 && k !== 'rdf:predicate' && !known.has(v['@id']))
      loose.push(v['@id']);
    return v;
  });
  console.log('addresses nothing in the file describes', loose);
  console.log('nothing from a vault', !/vault/i.test(text.replace('1 item from Obsidian left out', '')));
  console.log('no account ids and no old values', !/user-|Old secret/.test(text));

  await p.click('button:text-is("Export")');
  await p.click('dialog button:text-is("Linked data (JSON-LD)")');
  await p.waitForFunction(() => __saved.length === 1);
  const f = await p.evaluate(() => __saved[0]);
  console.log('saved', f.filename, JSON.parse(f.data)['@graph'].length === data['@graph'].length);
  console.log(await p.textContent('#toast'));
  console.log('errors', errs.length ? errs.join(' | ') : 'none');
  await b.close();
})().catch((e) => {
  console.log('CRASH', e.stack);
  process.exit(1);
});
