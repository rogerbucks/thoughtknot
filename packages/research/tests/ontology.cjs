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
  const rules = async () => {
    if (await p.isVisible('dialog')) await p.keyboard.press('Escape');
    await p.click('button:has-text("Link rules")');
    await p.waitForTimeout(200);
  };
  // the research kinds arrive in one step, with fields and a shared vocabulary
  await rules();
  await p.click('dialog button:text-is("Add research kinds")');
  await p.waitForTimeout(800);
  const st = await p.evaluate(() => {
    const t = __store.topics.t1;
    const v = Object.entries(__store.topics).find(([, x]) => x.vocab && x.vocab.kit === 'research-kinds');
    return {
      kinds: t.model.kinds.map((k) => k.id + ':' + k.prefix),
      control: (t.model.fields.control || []).map((f) => f.id + '=' + f.type),
      framework: (t.model.fields.framework || []).map((f) => f.id),
      vocab: v ? v[1].name : '',
      concepts: v
        ? Object.values(__store.items)
            .filter((i) => i.topic === v[0])
            .map((i) => i.name)
        : [],
      ref: v && t.vocabs ? (t.vocabs.refs || []).some((r) => r.id === v[0]) : false,
      toast: document.querySelector('#toast').textContent,
    };
  });
  console.log('pack', JSON.stringify(st));
  console.log(
    'buttons',
    JSON.stringify(
      await p.$$eval('main button.btn:not(.small)', (l) => l.map((x) => x.textContent).filter((t) => /^Add /.test(t))),
    ),
  );
  // links that break the rules
  await p.evaluate(() => {
    const S = __store;
    const it = (id, kind, ref, name) => (S.items[id] = { topic: 't1', kind, ref, name, status: 'not checked' });
    it('p1', 'policy', 'P1', 'Access policy');
    it('k1', 'control', 'C1', 'MFA');
    it('r1', 'process', 'R1', 'Onboarding');
    it('m1', 'term', 'T7', 'Login');
    it('a1', 'framework', 'F7', 'Part A');
    it('a2', 'framework', 'F8', 'Part B');
    S.relations = S.relations || {};
    const rel = (id, from, label, to) => (S.relations[id] = { topic: 't1', from, to, label, status: 'not checked' });
    rel('x1', 'k1', 'implements', 'p1');
    rel('x2', 'm1', 'governs', 'r1');
    rel('x3', 'r1', 'is a kind of', 'p1');
    rel('x4', 'a1', 'is part of', 'a2');
    rel('x5', 'a2', 'is part of', 'a1');
    ['items', 'relations'].forEach(__emit);
  });
  await p.waitForTimeout(400);
  await rules();
  console.log(
    'issues',
    JSON.stringify(
      await p.$eval('dialog table', (tb) =>
        [...tb.querySelectorAll('tbody tr')].map((x) =>
          [...x.querySelectorAll('td')]
            .slice(0, 2)
            .map((t) => t.textContent)
            .join(' | '),
        ),
      ),
    ),
  );
  // Confirm waits until the rule is fixed or explained
  await p.keyboard.press('Escape');
  const confirm = async () => {
    await p.click('tr:has-text("Login") button:text-is("Confirm")');
    await p.waitForTimeout(200);
    await p.fill('#f_owner', 'Alex');
    await p.fill('#f_version', '1');
    await p.fill('#f_asOf', '2026-12-01');
    await p.fill('#f_url', 'https://example.org/login');
    await p.check('#f_ok');
    await p.click('dialog button[type=submit]');
    await p.waitForTimeout(400);
  };
  await confirm();
  console.log('blocked', await p.textContent('dialog .ferr'), await p.evaluate(() => __store.items.m1.status));
  await rules();
  await p.click('dialog tr:has-text("Login governs") button:text-is("Explain")');
  await p.waitForTimeout(200);
  await p.fill('#f_why', 'Login rules govern onboarding in this organisation.');
  await p.click('dialog button[type=submit]');
  await p.waitForTimeout(400);
  console.log('explained', await p.evaluate(() => __store.relations.x2.ontoWhy));
  await p.keyboard.press('Escape');
  await confirm();
  console.log('confirmed', await p.evaluate(() => __store.items.m1.status));
  // a sub-kind counts as its parent kind
  await rules();
  await p.fill('#f_label', 'ISO standard');
  await p.selectOption('#f_parent', 'standard');
  await p.click('dialog button[type=submit]');
  await p.waitForTimeout(400);
  await p.evaluate(() => {
    __store.items.s1 = { topic: 't1', kind: 'isostandard', ref: 'I1', name: 'ISO 27001', status: 'not checked' };
    __store.relations.x6 = { topic: 't1', from: 'k1', to: 's1', label: 'satisfies', status: 'not checked' };
    ['items', 'relations'].forEach(__emit);
  });
  await p.waitForTimeout(400);
  await rules();
  console.log(
    'sub-kind',
    JSON.stringify(await p.evaluate(() => __store.topics.t1.model.kinds.filter((k) => k.parent))),
    'issues now',
    await p.$eval('dialog table', (t) => t.querySelectorAll('tbody tr').length),
  );
  // Claude reads the rules and is warned on a draft link
  await p.keyboard.press('Escape');
  await p.goto('file://' + OUT + '/index.html#claude');
  await p.waitForTimeout(400);
  await p.evaluate(() => {
    window.__lastReply = '';
  });
  await p.fill('#chatIn', 'rules check');
  await p.click('#chatSend');
  await p.waitForFunction(() => window.__lastReply, null, { timeout: 8000 }).catch(() => {});
  console.log('claude', await p.evaluate(() => window.__lastReply));
  console.log('errors', JSON.stringify(errs));
  await b.close();
})();
