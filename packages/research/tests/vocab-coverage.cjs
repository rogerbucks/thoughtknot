// The second part of the vocabulary health check (spec/25). It finds crowded and empty categories, vague links, thin
// crosswalks and searches that find nothing.
const { chromium, out: OUT, loaded, settle, closeDialogs } = require('./pw.cjs');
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
  const URL = 'file://' + OUT + '/index.html';
  await p.goto(URL + '#overview');
  await loaded(p);
  await p.evaluate(() => {
    const S = __store,
      own = { owner: 'Alex', version: '1', sourceKind: 'own', roles: { owners: ['u1'], editors: [], viewers: [] } };
    S.topics.t1.vocabs = { home: 'v1', refs: [{ id: 'v2', policy: 'follow', version: '', at: 1 }] };
    S.topics.t1.model = {
      kinds: [],
      verbs: [],
      fields: {
        document: [
          { id: 'area', label: 'Area', type: 'select', role: '', options: ['Security', 'Privacy', 'Safety', 'Other'] },
        ],
      },
    };
    S.topics.v1 = { name: 'Team glossary', vocab: own, createdAt: 2 };
    S.topics.v2 = { name: 'NIST glossary', vocab: { owner: 'NIST', version: '1', sourceKind: 'public' }, createdAt: 3 };
    const add = (id, topic, kind, name, more) =>
      (S.items[id] = Object.assign(
        {
          topic,
          kind,
          ref: id.toUpperCase(),
          name,
          definition: name + ' defined.',
          status: 'not checked',
          createdAt: 1,
        },
        more,
      ));
    S.relations = S.relations || {};
    // 14 kinds straight under one concept; 11 of 12 documents in one area; nobody uses Safety
    add('root', 'v1', 'term', 'Control');
    for (let i = 1; i <= 14; i++) {
      add('k' + i, 'v1', 'term', 'Control type ' + String.fromCharCode(64 + i));
      S.relations['h' + i] = { topic: 'v1', from: 'k' + i, to: 'root', label: 'is a kind of' };
    }
    for (let i = 1; i <= 12; i++)
      add('d' + i, 't1', 'document', 'Paper ' + i, { f: { area: i === 12 ? 'Privacy' : 'Security' } });
    // eight vague links and two exact ones
    for (let i = 1; i <= 10; i++)
      S.relations['w' + i] = {
        topic: 't1',
        from: 'd' + i,
        to: 'd' + (i + 1),
        label: i <= 8 ? 'references' : 'implements',
        status: 'my link',
      };
    // six reference concepts, two linked: one mapped, one a false friend
    ['Asset', 'Event', 'Threat', 'Impact', 'Likelihood', 'Residual risk'].forEach((n, i) =>
      add('n' + i, 'v2', 'term', n),
    );
    S.relations.x1 = { topic: 'v1', from: 'root', to: 'n0', label: 'maps to', strength: 'broad' };
    S.relations.x2 = { topic: 'v1', from: 'k1', to: 'n1', label: 'differs from', why: 'Not the same.' };
    ['topics', 'items', 'relations'].forEach(__emit);
  });
  await settle(p);
  const open = async () => {
    await closeDialogs(p);
    await p.goto(URL + '#data');
    await p.click('button:text-matches("^Vocabulary health")');
    await settle(p);
  };
  const found = (sig) =>
    p.$$eval(`dialog li[data-sig=${sig}]`, (l) =>
      l.map((x) => x.firstChild.textContent + ' [' + [...x.querySelectorAll('button')].map((y) => y.textContent) + ']'),
    );
  await open();
  for (const s of ['cat', 'vague', 'cover']) for (const f of await found(s)) console.log(s, f);
  console.log('score', await p.textContent('dialog .row b'));
  console.log('clear', await p.textContent('dialog p:text-matches("^Nothing found for")'));
  // each finding leads to where it is fixed
  await p.click('dialog li[data-sig=cover] button:text-is("Crosswalk")');
  console.log('crosswalk', await p.$$eval('dialog select[id^=xw_]', (x) => x.map((s) => s.selectedOptions[0].text)));
  // one more crosswalk link takes coverage to half, so the finding goes
  await p.evaluate(() => {
    __store.relations.x3 = { topic: 'v1', from: 'k2', to: 'n2', label: 'maps to', strength: 'close' };
    __emit('relations');
  });
  await settle(p);
  await open();
  console.log('at half', (await found('cover')).length);
  // a search that finds nothing counts from its second try; one that finds something never does
  const look = async (words, times) => {
    await closeDialogs(p);
    await p.goto(URL + '#search');
    for (let i = 0; i < times; i++) {
      await p.fill('#srchq', words);
      await p.press('#srchq', 'Enter');
    }
    await settle(p);
  };
  await look('safeguard', 1);
  await open();
  console.log('searched once', (await found('nofind')).length);
  await look('Safeguard', 1);
  await look('paper', 3);
  await open();
  console.log('searched twice', JSON.stringify(await found('nofind')));
  console.log(
    'kept on this device only',
    await p.evaluate(() => !JSON.stringify(__store).toLowerCase().includes('safeguard')),
  );
  // the person says what it means: a proposal, applied only by Confirm
  await p.click('dialog li[data-sig=nofind] button:text-is("Add as another name")');
  await p.selectOption('#f_concept', 'root');
  await p.click('dialog button[type=submit]');
  await p.waitForSelector('dialog li[data-fix=add_aka]');
  console.log('proposed', await p.textContent('dialog li[data-fix=add_aka] b'));
  console.log('not applied yet', await p.evaluate(() => !(__store.items.root.aka || []).length));
  await p.click('dialog li[data-fix=add_aka] button:text-is("Confirm")');
  await p.waitForFunction(() => (__store.items.root.aka || []).includes('safeguard'));
  await settle(p);
  await open();
  console.log('after Confirm', (await found('nofind')).length);
  // Claude gets the new signals, never the searches
  await look('zebra', 2);
  await open();
  await p.click('dialog button:text-is("Ask Claude for fixes")');
  const asked = await p.waitForFunction(() => {
    const c = __calls.filter((x) => /vocabulary health check as JSON/.test(JSON.stringify(x.msgs || ''))).pop();
    return c && JSON.stringify(c.msgs);
  });
  const sent = await asked.jsonValue();
  await settle(p);
  console.log('Claude is told', /sit directly under/.test(sent), 'and not the searches', !/zebra/.test(sent));
  await closeDialogs(p);
  await open();
  await p.click('dialog li[data-sig=nofind] button:text-is("Dismiss")');
  await p.waitForSelector('dialog li[data-sig=nofind]', { state: 'detached' });
  console.log(
    'dismissed, and still not in the store',
    await p.evaluate(() => !JSON.stringify(__store).includes('zebra')),
  );
  console.log('errors', JSON.stringify(errs));
  await b.close();
})();
