// Discuss a choice. A last option on a choice opens a conversation with Claude about it. Talking changes nothing,
// and the conversation ends with the same choices.
const { chromium, out: OUT, settle } = require('./pw.cjs');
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
  p.on('console', (m) => {
    if (m.type() === 'error') errs.push(m.text());
  });
  await p.goto('file://' + OUT + '/index.html#overview');
  await p.waitForFunction(() => /^#overview-t/.test(location.hash));
  await p.evaluate(() => {
    const S = __store,
      finding = (claim) => ({ severity: 'High', where: 'NIST CSF', claim, test: 'Compare the dates', state: 'open' });
    S.reviews = { r1: { topic: 't1', ts: 1, summary: '', findings: [finding('The version is old'), finding('Two')] } };
    S.decisions = {
      d1: {
        topic: 't1',
        question: 'Which framework?',
        options: [
          { text: 'NIST', pro: 'free', con: '' },
          { text: 'ISO', pro: '', con: 'paid' },
        ],
        status: 'open',
        createdAt: 1,
      },
    };
    S.items.i2 = {
      topic: 't1',
      kind: 'term',
      ref: 'T1',
      name: 'Secret vault word',
      definition: 'Only for the vault',
      status: 'not checked',
      impact: 'Medium',
      obsidian: { at: 1 },
    };
    ['reviews', 'decisions', 'items'].forEach(__emit);
    window.__answers = [
      ['wait for me', () => new Promise((ok) => (window.__reply = ok))],
      ['pros and cons', 'Checking the date takes a minute.'],
      ['None of these fit', 'Ask the owner first.'],
      ['.', 'All right.'],
    ];
  });
  const view = async (v) => {
    await p.goto('file://' + OUT + '/index.html#' + v);
    await settle(p);
  };
  const other = 'button:text-is("Discuss")';
  const texts = (sel) => p.$$eval(sel, (x) => x.map((e) => e.textContent).join(' | '));
  // everything but the words of the conversation, which are kept as comments
  const store = () =>
    p.evaluate(() => {
      const { comments, journal, provenance, versions, ...rest } = __store;
      return JSON.stringify(rest);
    });
  const states = () => p.evaluate(() => __store.reviews.r1.findings.map((f) => f.state).join());
  // the newest call that is not the canvas watch, which comes by itself 4 s after a change
  const last = () =>
    p.evaluate(() => __calls.filter((c) => !/You are watching/.test(JSON.stringify(c.msgs))).slice(-1)[0]);
  const say = async (t) => {
    await p.fill('#tkTalkQ', t);
    await p.click('#tkTalkSend');
    await settle(p);
  };

  // a review finding: talk, close, come back, and pick
  await view('review');
  await p.click('.ck-step:has-text("Challenge it")');
  const before = await store();
  await p.click(`.ck-card:has-text("The version is old") ${other}`);
  console.log('about', await texts('#tkTalk h2'), '/ choices', await texts('.tk-talkpick'));
  console.log('starts in the message field', await p.evaluate(() => document.activeElement.id));
  await p.click('#tkTalk button:has-text("pros and cons")');
  await settle(p);
  const call = await last();
  console.log('Claude gets', call.msgs[0].content.split('\n').pop(), '/ tools', call.tools.length);
  console.log('talk', await texts('#tkTalkLog .bub'));
  await say('wait for me');
  await p.click('#tkTalkStop');
  console.log('Stop brings the words back', await p.inputValue('#tkTalkQ'));
  await p.evaluate(() => __reply('too late'));
  await settle(p);
  console.log('a stopped reply is dropped', !(await texts('#tkTalkLog .bub')).includes('too late'));
  await p.keyboard.press('Escape');
  await settle(p);
  console.log('talking changed nothing else', (await store()) === before);
  await p.click(`.ck-card:has-text("The version is old") ${other}`);
  console.log('kept', await texts('#tkTalkLog .bub'));
  await p.evaluate(() => {
    __store.reviews.r1.findings[1].state = 'planned';
    __emit('reviews');
  });
  await settle(p);
  await p.click('.tk-talkpick:text-is("Does not hold")');
  await settle(p);
  console.log('picked', await states(), '/ open', await p.locator('#tkTalk[open]').count());

  // a decision: the pick opens the Decide form on that option
  await view('decisions');
  await p.click(other);
  await p.click('.tk-talkpick:text-is("ISO")');
  console.log('decide on', await p.$eval('#f_chosen', (e) => e.selectedOptions[0].textContent));
  console.log('still', await p.evaluate(() => __store.decisions.d1.status));
  await p.click('#dlg .frow button:text-is("Cancel")');

  // none fit: a Proposed to-do
  await p.click(other);
  await p.click('#tkTalk button:has-text("None of these fit")');
  await settle(p);
  await p.click('#tkTalkPlan');
  await settle(p);
  console.log(
    'to-do',
    await p.evaluate(() =>
      Object.values(__store.plans)
        .map((x) => [x.action, x.why, x.status].join(' / '))
        .join(' | '),
    ),
  );

  // a dropdown in a form
  await view('plan');
  await p.click('button:text-is("Add to Plan"), button:text-is("Add plan row"), button:has-text("Add action")');
  await p.fill('#f_action', 'Call the supplier');
  const pri = () => p.inputValue('#f_pri');
  await p.selectOption('#f_pri', { label: 'Other: discuss\u2026' });
  console.log('dropdown', await texts('#tkTalk h2'), '/ stays', await pri(), '/', await texts('.tk-talkpick'));
  await say('It is urgent');
  console.log('the form comes along', (await last()).msgs[0].content.includes('Action: Call the supplier'));
  const plans = await p.evaluate(() => Object.keys(__store.plans).length);
  await p.click('.tk-talkpick:text-is("High")');
  await settle(p);
  const same = plans === (await p.evaluate(() => Object.keys(__store.plans).length));
  console.log('filled', await pri(), '/ not saved yet', same);
  await p.click('#dlg .frow button:text-is("Cancel")');

  // an item held back from Obsidian: its name and details stay out
  await view('data');
  await p.click('tr:has-text("Secret vault word") button:text-is("Edit")');
  await p.click('[data-k="details.more"]');
  await p.selectOption('[data-k="kd.impact"]', { label: 'Other: discuss\u2026' });
  await say('How much does it matter?');
  const sent = JSON.stringify((await last()).msgs);
  console.log('held', /Secret vault|Only for the vault/.test(sent), '/', await texts('#tkTalkHeld'));
  await p.keyboard.press('Escape');
  await p.keyboard.press('Escape');

  // on a phone the sheet fits, with targets of 44 pixels
  await p.setViewportSize({ width: 390, height: 844 });
  await view('review');
  await p.evaluate(() => {
    __store.reviews.r1.findings[0].state = 'open';
    __emit('reviews');
  });
  await settle(p);
  await p.click('.ck-step:has-text("Challenge it")');
  await settle(p);
  await p.click(other);
  await settle(p);
  if (process.env.SHOT) await p.screenshot({ path: process.env.SHOT });
  const fit = await p.evaluate(() => {
    const d = document.getElementById('tkTalk'),
      hs = [...d.querySelectorAll('.tk-talkpick,.tk-talkasks button,#tkTalkSend')].map((x) => x.offsetHeight);
    return [d.scrollWidth <= d.clientWidth, d.getBoundingClientRect().right <= innerWidth, Math.min(...hs) >= 44];
  });
  console.log('phone fits', fit.join());

  // without Claude there is no such option
  const q = await b.newPage();
  await q.addInitScript(() => (window.__noClaude = 1));
  await q.goto('file://' + OUT + '/index.html#overview');
  await q.waitForFunction(() => /^#overview-t/.test(location.hash));
  await q.evaluate(() => {
    const f = { severity: 'High', where: '', claim: 'Old', test: 'x', state: 'open' };
    __store.reviews = { r1: { topic: 't1', ts: 1, summary: '', findings: [f] } };
    __emit('reviews');
  });
  await q.goto('file://' + OUT + '/index.html#review');
  await q.click('.ck-step:has-text("Challenge it")');
  await q.waitForSelector('button:text-is("Does not hold")');
  console.log('without Claude', await q.locator(other).count());
  console.log('errors', errs.join(' | ') || 'none');
  await b.close();
})();
