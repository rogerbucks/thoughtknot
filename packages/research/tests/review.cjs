// What the adversarial review reads (spec/03). Decisions, plans, claims and note links reach the reviewer. So it does
// not report as missing what is already recorded.
const { chromium, out: OUT, loaded, settle } = require('./pw.cjs');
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
  await p.addInitScript(() => {
    window.__answers = [
      [
        'You are a hostile reviewer',
        (txt) => {
          window.__reviewPrompt = txt;
          return JSON.stringify({ summary: 'Read it all.', findings: [] });
        },
      ],
    ];
  });
  await p.goto('file://' + OUT + '/index.html#overview');
  await loaded(p);
  await p.evaluate(() => {
    const s = window.__store,
      put = (c, o) => {
        s[c] = Object.assign(s[c] || {}, o);
        window.__emit(c);
      };
    put('decisions', {
      d1: {
        topic: 't1',
        question: 'Which framework is the spine?',
        options: [
          { text: 'CSF', pro: 'Free', con: 'US-centric' },
          { text: 'ISO 27001', pro: 'Certifiable', con: 'Paid' },
        ],
        chosen: 1,
        why: 'Clients ask for it',
        status: 'decided',
        decidedAt: '2026-12-01',
        by: 'you',
        createdAt: 2,
      },
      d2: {
        topic: 't1',
        question: 'Who owns it?',
        options: [{ text: 'Risk' }, { text: 'IT' }],
        chosen: null,
        status: 'open',
        by: 'claude',
        createdAt: 1,
      },
      d9: { topic: 'other', question: 'Another workspace', options: [], status: 'open', createdAt: 3 },
    });
    const plan = (o) => Object.assign({ topic: 't1', why: '', status: 'Open' }, o);
    put('plans', {
      p1: plan({ pri: 'Low', action: 'Tidy names', createdAt: 1 }),
      p2: plan({
        pri: 'High',
        action: 'Confirm the CSF version',
        owner: 'Alex',
        due: '2027-01-10',
        at: { k: 'el', id: 'i1' },
        createdAt: 2,
      }),
      p3: plan({ pri: 'High', action: 'Read the standard', stage: 'Done', createdAt: 3 }),
    });
    put('boardels', {
      n1: { topic: 't1', type: 'note', container: 'main', text: 'Audit evidence is thin', x: 10, y: 10, createdAt: 1 },
      n2: { topic: 't1', type: 'note', container: 'main', text: 'Ask the auditor', x: 300, y: 10, createdAt: 2 },
      l1: { topic: 't1', type: 'link', container: 'main', from: 'n1', to: 'n2', label: 'leads to', createdAt: 3 },
      l2: { topic: 't1', type: 'link', container: 'main', from: 'n2', to: 'i1', label: '', createdAt: 4 },
    });
  });
  await settle(p);
  const review = async () => {
    await p.evaluate(() => (window.__reviewPrompt = ''));
    await p.goto('file://' + OUT + '/index.html#review');
    await p.click('.ck-step:has-text("Challenge it")');
    await p.click('button:text-matches("^Challenge it( again)?( anyway)?$")');
    await p.waitForFunction(() => window.__reviewPrompt);
    await settle(p);
    return p.evaluate(() => {
      const t = window.__reviewPrompt;
      return {
        told: /Before you report something as missing, look for it in all of these/.test(t),
        json: JSON.parse(/\nBoard JSON:\n(.*)\nReturn ONLY JSON/.exec(t)[1]),
      };
    });
  };
  const one = await review();
  console.log('told to look first', one.told);
  for (const d of one.json.decisions)
    console.log('decision', JSON.stringify([d.question, d.status, d.chosen, d.why, d.proposedByClaude]));
  for (const x of one.json.plans)
    console.log('plan', JSON.stringify([x.priority, x.action, x.where, x.owner, x.due, x.status]));
  for (const l of one.json.board.links) console.log('link', JSON.stringify([l.from, l.label, l.to]));
  console.log('claims', one.json.claims.length, 'left out', JSON.stringify(one.json.leftOut || null));
  // a long backlog is cut, open work first, and the reviewer is told how much is missing
  await p.evaluate(() => {
    for (let i = 0; i < 160; i++)
      window.__store.plans['q' + i] = {
        topic: 't1',
        pri: 'Medium',
        action: 'Step ' + i,
        status: 'Open',
        createdAt: 10 + i,
      };
    window.__emit('plans');
  });
  await settle(p);
  const two = await review();
  console.log(
    'long backlog',
    two.json.plans.length,
    JSON.stringify(two.json.leftOut),
    'first',
    two.json.plans[0].action,
    'has done',
    two.json.plans.some((x) => x.status === 'Done'),
  );
  // the checks before sharing go by one name, and the old one is gone from these views
  for (const v of ['review', 'overview', 'rules', 'settings']) {
    await p.evaluate((x) => (location.hash = x), v);
    await settle(p);
    console.log(
      v,
      await p.evaluate(() => {
        const view = document.querySelector('#view'),
          text = view.textContent;
        /* the Check page gives the answer as its title, and the name to screen readers */
        const named = text.includes('Ready to share?') || !!view.querySelector('[aria-label="Ready to share?"]');
        return JSON.stringify([named, /\bgates?\b/i.test(text)]);
      }),
    );
  }
  console.log('saved reviews', await p.evaluate(() => Object.keys(window.__store.reviews).length));
  console.log('errors', JSON.stringify(errs));
  await b.close();
})();
