const OUT = require('./pw.cjs').out;
const { chromium } = require('./pw.cjs');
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
  await p.waitForTimeout(500);
  await p.evaluate(() => {
    const S = __store,
      old = 1000,
      fresh = Date.now();
    S.topics.t1.vocabs = { home: 'v1', refs: [{ id: 'v2', policy: 'follow', version: '', at: 1 }] };
    S.topics.t1.model = {
      kinds: [],
      verbs: [],
      fields: {
        document: [{ id: 'area', label: 'Area', type: 'select', role: '', options: ['Security', 'Privacy', 'Other'] }],
      },
    };
    S.topics.v1 = {
      name: 'Team glossary',
      vocab: { owner: 'Alex', version: '1', sourceKind: 'own', roles: { owners: ['u1'], editors: [], viewers: [] } },
      createdAt: 2,
    };
    S.topics.v2 = {
      name: 'NIST glossary',
      vocab: { owner: 'NIST', version: '1', source: 'https://csrc.nist.gov/glossary', sourceKind: 'public' },
      createdAt: 3,
    };
    const term = (topic, ref, name, extra) =>
      Object.assign({ topic, kind: 'term', ref, name, status: 'not checked', createdAt: old }, extra || {});
    Object.assign(S.items, {
      c1: term('v1', 'T1', 'Incident', { definition: 'An unplanned interruption to a service.' }),
      c2: term('v1', 'T2', 'Incident', { definition: 'A breach of security policy.' }),
      c3: term('v1', 'T3', 'Data breach', { definition: 'Personal data seen by someone who should not see it.' }),
      c4: term('v1', 'T4', 'Data-breaches', { definition: 'Leaked data.', aka: ['Leak'] }),
      c5: term('v1', 'T5', 'Risk'),
      c6: term('v1', 'T6', 'Threat', {
        definition: 'Potential cause of an unwanted incident which can harm a system or organisation.',
      }),
      c7: term('v1', 'T7', 'Hazard', {
        definition: 'A potential cause of unwanted incidents that may harm the organisation or its systems.',
      }),
      n1: term('v2', 'T1', 'Risk', { qual: 'NIST', definition: 'A measure of the extent of a threat.' }),
      w1: term('t1', 'T1', 'Asset'),
      w2: term('t1', 'T2', 'Breach', { term: 'c3' }),
      w3: term('t1', 'T3', 'Data loss', { term: 'c3' }),
    });
    const doc = (ref, name, area, at, note) => ({
      topic: 't1',
      kind: 'document',
      ref,
      name,
      status: 'not checked',
      f: { area },
      createdAt: at,
      note: note || '',
    });
    Object.assign(S.items, {
      d1: doc('D11', 'Runbook', 'Other', fresh, 'SIEM alerts go to the on-call team.'),
      d2: doc('D12', 'Escalation guide', 'Other', fresh, 'Page the SOC lead.'),
      d3: doc('D13', 'Shift handover', 'Other', old, 'Read the SIEM dashboard first.'),
      d4: doc('D14', 'Access policy', 'Security', old),
      d5: doc('D15', 'Privacy notice', 'Privacy', old),
    });
    S.relations = Object.assign(S.relations || {}, {
      r1: { topic: 'v1', from: 'c4', to: 'c6', label: 'related to', status: 'not checked' },
    });
    ['topics', 'items', 'relations'].forEach(__emit);
  });
  await p.waitForTimeout(500);
  const lis = (sel) => p.$$eval(sel, (l) => l.map((x) => x.firstChild.textContent));
  const open = async () => {
    if (await p.isVisible('dialog')) await p.keyboard.press('Escape');
    await p.click('button:text-matches("^Vocabulary health")');
    await p.waitForTimeout(250);
  };
  console.log('button', await p.textContent('button:text-matches("^Vocabulary health")'));
  await open();
  console.log('score', await p.textContent('dialog .row b'));
  console.log(
    'vocabs',
    JSON.stringify(
      await p.$$eval('dialog table tbody tr', (r) =>
        r.map((x) => [...x.querySelectorAll('td')].map((t) => t.textContent).join(' | ')),
      ),
    ),
  );
  for (const s of ['missing', 'two', 'syn', 'other'])
    console.log(s, JSON.stringify(await lis(`dialog li[data-sig=${s}]`)));
  console.log('growing', await p.isVisible('dialog li[data-sig=other] .pill.warn'));
  // the check's own suggestion is a proposal, not a change
  await p.click('dialog li[data-sig=syn]:has-text("written two ways") button:text-is("Suggest fix")');
  await p.waitForTimeout(400);
  console.log('proposed', JSON.stringify(await p.$$eval('dialog li[data-fix] b', (l) => l.map((x) => x.textContent))));
  console.log('c4 still there', await p.evaluate(() => !!__store.items.c4));
  // Claude reads the check and proposes; a bad target is refused, nothing is applied
  await p.keyboard.press('Escape');
  await p.goto('file://' + OUT + '/index.html#claude');
  await p.waitForTimeout(400);
  await p.evaluate(() => {
    window.__lastReply = '';
  });
  await p.fill('#chatIn', 'health check');
  await p.click('#chatSend');
  await p.waitForFunction(() => window.__lastReply, null, { timeout: 8000 }).catch(() => {});
  console.log('claude', await p.evaluate(() => window.__lastReply));
  console.log(
    'fixes',
    JSON.stringify(await p.evaluate(() => __store.topics.t1.vhealth.fixes.map((f) => [f.type, f.by, f.status]))),
  );
  // a Claude write cannot apply, remove or dismiss a proposal
  console.log(
    'claude removes',
    await p.evaluate(() =>
      __rb
        .asSrc('ai', () => __rb.patch('topics', 't1', { vhealth: { fixes: [], dismissed: [], applied: [] } }))
        .then(
          () => 'saved',
          (e) => e.message,
        ),
    ),
  );
  console.log('incident qual', JSON.stringify(await p.evaluate(() => [__store.items.c1.qual, __store.items.c2.qual])));
  // Ask Claude for fixes from the panel
  await p.goto('file://' + OUT + '/index.html#data');
  await p.waitForTimeout(400);
  await open();
  await p.click('dialog button:text-is("Ask Claude for fixes")');
  await p.waitForTimeout(600);
  console.log('toast', await p.textContent('#toast'));
  await open();
  console.log('waiting', JSON.stringify(await p.$$eval('dialog li[data-fix] b', (l) => l.map((x) => x.textContent))));
  // Confirm applies: merge, split, add concept
  const confirm = async (type) => {
    await open();
    await p.click(`dialog li[data-fix=${type}] button:text-is("Confirm")`);
    await p.waitForTimeout(500);
  };
  await confirm('merge');
  console.log(
    'merged',
    JSON.stringify(
      await p.evaluate(() => [
        !!__store.items.c4,
        __store.items.c3.aka,
        __store.relations.r1.from,
        Object.values(__store.journal || {}).length,
      ]),
    ),
  );
  await confirm('split_other');
  console.log(
    'split',
    JSON.stringify(
      await p.evaluate(() => [
        ['d1', 'd2', 'd3', 'd4'].map((k) => __store.items[k].f.area),
        __store.topics.t1.model.fields.document[0].options,
      ]),
    ),
  );
  await confirm('add_concept');
  console.log(
    'added',
    JSON.stringify(
      await p.evaluate(() =>
        Object.values(__store.items)
          .filter((i) => i.name === 'SIEM')
          .map((i) => [i.topic, i.ref, i.status, i.by]),
      ),
    ),
  );
  await open();
  console.log('score after', await p.textContent('dialog .row b'));
  console.log('applied', await p.textContent('dialog details summary'));
  // Dismiss hides a finding and keeps it out of the score
  const before = (await lis('dialog li[data-sig=missing]')).length;
  await p.click('dialog li[data-sig=missing] button:text-is("Dismiss")');
  await p.waitForTimeout(400);
  await open();
  console.log(
    'dismissed',
    before - (await lis('dialog li[data-sig=missing]')).length,
    await p.isVisible('dialog button:text-matches("^Show 1 dismissed")'),
  );
  // Reject removes a proposal without applying it
  await p.click('dialog li[data-fix=define] button:text-is("Reject")');
  await p.waitForTimeout(400);
  console.log('risk def', JSON.stringify(await p.evaluate(() => __store.items.c5.definition || '')));
  // a viewer of the vocabulary cannot Confirm a fix to it
  await p.evaluate(() => {
    __store.topics.v1.vocab.roles = { owners: ['u9'], editors: [], viewers: [] };
    __emit('topics');
  });
  await p.waitForTimeout(300);
  await confirm('qualify');
  console.log('viewer', await p.textContent('#toast'));
  console.log('incident qual after', JSON.stringify(await p.evaluate(() => __store.items.c1.qual || '')));
  console.log('errors', JSON.stringify(errs));
  await b.close();
})();
