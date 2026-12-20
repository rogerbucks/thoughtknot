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
    const term = (topic, name, qual, extra) =>
      Object.assign({ topic, kind: 'term', ref: 'T1', name, qual, status: 'not checked', updatedAt: 10 }, extra || {});
    S.topics.v1 = {
      name: 'ISO 27000 terms',
      vocab: { owner: 'ISO', version: '2018', sourceKind: 'public' },
      createdAt: 2,
    };
    S.topics.v2 = { name: 'NIST glossary', vocab: { owner: 'NIST', version: '1', sourceKind: 'public' }, createdAt: 3 };
    S.topics.v3 = {
      name: 'Partner words',
      vocab: { owner: 'Alex', sourceKind: 'own', roles: { owners: ['u2'], editors: [], viewers: [] } },
      createdAt: 4,
    };
    S.items.c1 = term('v1', 'Incident', 'ISO 27035');
    S.items.c2 = term('v2', 'Incident', 'NIST');
    S.items.c4 = term('v1', 'Event', 'ISO 27000');
    S.items.c5 = term('v2', 'Event', 'NIST');
    S.items.c6 = term('v3', 'Incident', 'Partner');
    S.topics.t1.vocabs = { home: 'v1', refs: [{ id: 'v2', policy: 'follow', version: '1', at: 1 }] };
    ['topics', 'items'].forEach(__emit);
  });
  await p.waitForTimeout(400);
  const lib = async () => {
    if (await p.isVisible('dialog')) await p.keyboard.press('Escape');
    await p.click('button:text-is("Vocabularies")');
    await p.waitForTimeout(200);
  };
  const lookup = async (w) => {
    await lib();
    await p.fill('#v_word', w);
    await p.click('dialog button:text-is("Look up")');
    await p.waitForTimeout(200);
    return p.$$eval('dialog .xwarn p', (l) => l.map((x) => x.textContent));
  };
  console.log('warn before', JSON.stringify(await lookup('incident')));
  await lib();
  await p.click('dialog button:text-is("Crosswalk")');
  await p.waitForTimeout(200);
  console.log(
    'pairs',
    JSON.stringify(
      await p.$$eval('dialog .vpick li', (l) =>
        l.map((x) => x.querySelector('b').textContent + ' ' + x.querySelector('.pill').textContent),
      ),
    ),
  );
  await p.click('dialog .vpick li:has-text("Incident") button:text-is("Different meaning")');
  await p.waitForTimeout(200);
  await p.click('dialog button[type=submit]');
  await p.waitForTimeout(200);
  console.log('no why', await p.textContent('dialog .ferr'));
  await p.fill('#f_why', 'ISO counts a series of events; NIST needs actual or imminent jeopardy');
  await p.click('dialog button[type=submit]');
  await p.waitForTimeout(400);
  console.log(
    'table',
    JSON.stringify(
      await p.$$eval('dialog table tbody tr', (r) =>
        r.map((x) =>
          [...x.querySelectorAll('td')]
            .slice(0, 3)
            .map((t) => t.textContent)
            .join(' | '),
        ),
      ),
    ),
  );
  console.log(
    'stored',
    JSON.stringify(
      await p.evaluate(() =>
        Object.values(__store.relations).map((r) => [r.topic, r.from, r.label, r.to, r.strength, r.by]),
      ),
    ),
  );
  console.log('warn after', JSON.stringify(await lookup('incident')));
  // Claude proposes a link and sees links and warnings with each candidate
  await p.keyboard.press('Escape');
  await p.goto('file://' + OUT + '/index.html#claude');
  await p.waitForTimeout(400);
  await p.evaluate(() => {
    window.__lastReply = '';
  });
  await p.fill('#chatIn', 'crosswalk check');
  await p.click('#chatSend');
  await p.waitForFunction(() => window.__lastReply, null, { timeout: 8000 }).catch(() => {});
  console.log('claude', await p.evaluate(() => window.__lastReply));
  console.log(
    'claude link',
    JSON.stringify(
      await p.evaluate(() =>
        Object.values(__store.relations)
          .filter((r) => r.by === 'claude')
          .map((r) => [r.label, r.strength, r.status]),
      ),
    ),
  );
  // Same meaning replaces the link rather than adding a second one
  await p.goto('file://' + OUT + '/index.html#data');
  await p.waitForTimeout(400);
  await lib();
  await p.click('dialog button:text-is("Crosswalk")');
  await p.waitForTimeout(200);
  await p.click('dialog .vpick li:has-text("Event") button:text-is("Same meaning")');
  await p.waitForTimeout(400);
  console.log(
    'event links',
    JSON.stringify(
      await p.evaluate(() =>
        Object.values(__store.relations)
          .filter((r) => r.from === 'c4' || r.to === 'c4')
          .map((r) => [r.label, r.strength, r.by]),
      ),
    ),
  );
  // a viewer cannot add to someone else's crosswalk
  await p.selectOption('#xw_a', 'v3');
  await p.waitForTimeout(200);
  await p.selectOption('#xw_b', 'v1');
  await p.waitForTimeout(200);
  await p.click('dialog .vpick li:has-text("Incident") button:text-is("Same meaning")');
  await p.waitForTimeout(400);
  console.log('viewer', await p.textContent('#toast'));
  console.log('links now', await p.evaluate(() => Object.keys(__store.relations).length));
  console.log('errors', JSON.stringify(errs));
  await b.close();
})();
