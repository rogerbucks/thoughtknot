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
    const S = __store;
    S.topics.v1 = {
      name: 'ISO 27000 terms',
      vocab: {
        owner: 'ISO',
        version: '2018',
        source: 'https://www.iso.org/standard/73906.html',
        sourceKind: 'public',
        roles: { owners: ['u1'], editors: [], viewers: [] },
      },
      createdAt: 2,
    };
    S.topics.v2 = {
      name: 'NIST glossary',
      vocab: { owner: 'NIST', version: '1', source: 'https://csrc.nist.gov/glossary', sourceKind: 'public' },
      createdAt: 3,
    };
    S.topics.v3 = {
      name: 'My notes',
      vocab: {
        owner: 'Alex',
        version: '',
        sourceKind: 'obsidian',
        roles: { owners: ['u2'], editors: [], viewers: [] },
      },
      createdAt: 4,
    };
    S.items.c1 = {
      topic: 'v1',
      kind: 'term',
      ref: 'T1',
      name: 'Incident',
      qual: 'ISO 27035',
      clause: '3.4',
      definition: 'single or a series of unwanted events',
      status: 'not checked',
      updatedAt: 10,
    };
    S.items.c2 = {
      topic: 'v2',
      kind: 'term',
      ref: 'T1',
      name: 'Incident',
      qual: 'NIST',
      aka: ['Security incident'],
      definition: 'an occurrence that jeopardizes',
      status: 'not checked',
      updatedAt: 10,
    };
    S.items.c3 = { topic: 'v3', kind: 'term', ref: 'T1', name: 'Private idea', status: 'not checked' };
    S.items.w1 = { topic: 't1', kind: 'term', ref: 'T9', name: 'Incident', status: 'not checked' };
    S.feeds = { f1: { topic: 't1', name: 'Vault', type: 'obsidian' } };
    S.items.w2 = {
      topic: 't1',
      kind: 'term',
      ref: 'T8',
      name: 'Secret note',
      status: 'not checked',
      ext: { feed: 'f1', ref: 'obsidian://x' },
    };
    ['topics', 'items', 'feeds'].forEach(__emit);
  });
  await p.waitForTimeout(400);
  const lib = async () => {
    if (await p.isVisible('dialog')) await p.keyboard.press('Escape');
    await p.click('button:text-is("Vocabularies")');
    await p.waitForTimeout(200);
  };
  await lib();
  console.log(
    'library',
    JSON.stringify(
      await p.$$eval('dialog table:first-of-type tr', (r) =>
        r.slice(1).map((x) =>
          [...x.querySelectorAll('td')]
            .slice(0, 5)
            .map((t) => t.textContent)
            .join(' | '),
        ),
      ),
    ),
  );
  await p.click('dialog tr:has-text("ISO 27000 terms") button:text-is("Use as home")');
  await p.waitForTimeout(400);
  await p.click('dialog tr:has-text("NIST glossary") button:text-is("Add as reference")');
  await p.waitForTimeout(400);
  console.log(
    'vocabs',
    JSON.stringify(await p.evaluate(() => __store.topics.t1.vocabs)).replace(/"at":\d+/g, '"at":T'),
  );
  await p.fill('#v_word', 'INCIDENT');
  await p.click('dialog button:text-is("Look up")');
  await p.waitForTimeout(200);
  console.log('picker', JSON.stringify(await p.$$eval('dialog .vpick li', (l) => l.map((x) => x.textContent))));
  // the item form links a word to one meaning
  await p.keyboard.press('Escape');
  await p.click('tr:has-text("T9") button:text-is("Edit")');
  await p.waitForTimeout(200);
  console.log('means options', JSON.stringify(await p.$$eval('#f_term option', (o) => o.map((x) => x.textContent))));
  await p.selectOption('#f_term', 'c1');
  await p.click('dialog button[type=submit]');
  await p.waitForTimeout(400);
  console.log(
    'linked',
    await p.evaluate(() => __store.items.w1.term),
    await p.textContent('tr:has-text("T9") td:nth-child(2)'),
  );
  // a new NIST version waits for review, with what changed
  await p.evaluate(() => {
    __store.topics.v2.vocab.version = '2';
    __store.items.c2.updatedAt = Date.now() + 1000;
    __emit('topics');
    __emit('items');
  });
  await p.waitForTimeout(300);
  await lib();
  console.log(
    'waiting',
    JSON.stringify(
      await p.$$eval('dialog h3, dialog .vpick li', (l) =>
        l.map((x) => x.textContent).filter((t) => /Upgrade|NIST glossary:/.test(t)),
      ),
    ),
  );
  await p.click('dialog button:text-is("Approve upgrade")');
  await p.waitForTimeout(400);
  console.log('approved', await p.evaluate(() => __store.topics.t1.vocabs.refs[0].version));
  await lib();
  await p.selectOption('dialog select[aria-label^="Version policy"]', 'follow');
  await p.waitForTimeout(400);
  console.log('policy', await p.evaluate(() => __store.topics.t1.vocabs.refs[0].policy));
  // Claude reads the vocabularies
  await p.keyboard.press('Escape');
  await p.goto('file://' + OUT + '/index.html#claude');
  await p.waitForTimeout(400);
  await p.evaluate(() => {
    window.__lastReply = '';
  });
  await p.fill('#chatIn', 'vocab check');
  await p.click('#chatSend');
  await p.waitForFunction(() => window.__lastReply, null, { timeout: 8000 }).catch(() => {});
  console.log('claude', (await p.evaluate(() => window.__lastReply)).slice(0, 400));
  // Obsidian content is held back from export
  await p.goto('file://' + OUT + '/index.html#data');
  await p.waitForTimeout(400);
  console.log('badge', await p.isVisible('tr:has-text("Secret note") .pill:text("private: Obsidian")'));
  await p.goto('file://' + OUT + '/index.html#overview');
  await p.waitForTimeout(400);
  await p.click('button:text-is("Export")');
  await p.click('dialog button:has-text("Markdown")');
  await p.waitForTimeout(400);
  const md = await p.evaluate(() => window.__saved.slice(-1)[0].data);
  console.log(
    'export has secret',
    /Secret note/.test(md),
    'held line',
    /Held back 1 private record|1 item from Obsidian left out/.test(md),
  );
  // a vocabulary's own concepts: qualifier, clause and the quote limit
  await p.goto('file://' + OUT + '/index.html#data');
  await p.waitForTimeout(300);
  await lib();
  await p.click('dialog tr:has-text("ISO 27000 terms") button:text-is("Open")');
  await p.waitForTimeout(500);
  await p.click('button:text-is("Add term")');
  await p.waitForTimeout(200);
  await p.fill('#f_name', 'Event');
  await p.fill('#f_definition', 'x'.repeat(401));
  await p.fill('#f_qual', 'ISO 27000');
  await p.fill('#f_clause', '3.21');
  await p.click('dialog button[type=submit]');
  await p.waitForTimeout(300);
  console.log('long quote', await p.textContent('dialog .ferr'));
  await p.fill('#f_definition', 'occurrence or change of a particular set of circumstances');
  await p.click('dialog button[type=submit]');
  await p.waitForTimeout(400);
  console.log(
    'concept',
    JSON.stringify(
      await p.evaluate(() =>
        Object.values(__store.items)
          .filter((i) => i.name === 'Event')
          .map((i) => [i.topic, i.qual, i.clause]),
      ),
    ),
  );
  // roles: a vocabulary someone else owns cannot be changed here
  await p.evaluate(() => {
    window.__err = '';
  });
  await p.goto('file://' + OUT + '/index.html#data');
  await p.waitForTimeout(300);
  await lib();
  await p.click('dialog tr:has-text("My notes") button:text-is("Open")');
  await p.waitForTimeout(500);
  await p.click('tr:has-text("Private idea") button:text-is("Edit")');
  await p.waitForTimeout(200);
  await p.fill('#f_name', 'Changed');
  await p.click('dialog button[type=submit]');
  await p.waitForTimeout(400);
  console.log('viewer edit', await p.textContent('dialog .ferr'));
  // a new vocabulary starts private with its maker as owner
  await lib();
  await p.click('dialog button:text-is("New vocabulary")');
  await p.waitForTimeout(200);
  await p.fill('#f_name', 'Acme words');
  await p.selectOption('#f_sourceKind', 'own');
  await p.click('dialog button[type=submit]');
  await p.waitForTimeout(500);
  console.log(
    'new',
    JSON.stringify(
      await p.evaluate(() =>
        Object.values(__store.topics)
          .filter((t) => t.name === 'Acme words')
          .map((t) => [t.vocab.sourceKind, t.vocab.roles.owners]),
      ),
    ),
  );
  console.log('errors', JSON.stringify(errs));
  await b.close();
})();
