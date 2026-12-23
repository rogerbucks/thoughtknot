// The context of a choice. Each suggestion shows the items involved, why it is suggested, and Discuss. An optional reason is
// kept with the answer.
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
      item = (o) => Object.assign({ topic: 't1', kind: 'document', status: 'not checked', impact: 'Medium' }, o),
      rel = (from, to) => ({ topic: 't1', from, to, label: 'references', status: 'my link' });
    Object.assign(S.items, {
      a1: item({ ref: 'D1', name: 'Vendor policy', owner: 'Risk team', definition: 'Rules for cloud vendors' }),
      a2: item({ ref: 'D2', name: 'Data residency', definition: 'Where cloud data is kept', status: 'my link' }),
      a3: item({ ref: 'D3', name: 'Vault plan', definition: 'Private words about cloud vendors', obsidian: { at: 1 } }),
    });
    ['One', 'Two', 'Three', 'Four', 'Five'].forEach((n, i) => {
      S.items['x' + i] = item({ ref: 'D1' + i, name: 'Annex ' + n });
      S.relations = Object.assign(S.relations || {}, { ['r' + i]: rel('a1', 'x' + i) });
    });
    S.topics.t1.probes = [
      {
        id: 'p1',
        type: 'question',
        quad: 'uu',
        lens: 'sceptic',
        state: 'new',
        by: 'claude',
        touches: ['Vendor policy'],
      },
      { id: 'p2', type: 'question', quad: 'uu', lens: 'sceptic', state: 'new', by: 'claude', touches: ['Vault plan'] },
    ].map((x, i) => Object.assign(x, { text: ['Who audits vendors?', 'Is the plan old?'][i], why: 'Nobody says.' }));
    S.reviews = {
      r1: {
        topic: 't1',
        ts: 1,
        summary: '',
        findings: [{ severity: 'High', where: 'Data residency', claim: 'No date', test: 'Look', state: 'open' }],
      },
    };
    ['items', 'relations', 'topics', 'reviews'].forEach(__emit);
    window.__answers = [['.', 'All right.']];
  });
  const view = async (v) => {
    await p.goto('file://' + OUT + '/index.html#' + v);
    await settle(p);
  };
  // the newest call that is not the canvas watch, which comes by itself 4 s after a change
  const last = () =>
    p.evaluate(
      () =>
        __calls
          .map((c) => JSON.stringify(c.msgs))
          .filter((t) => !/You are watching/.test(t))
          .slice(-1)[0],
    );
  const kept = () =>
    p.evaluate(() =>
      Object.values(__store.decisions || {})
        .map((d) =>
          [d.question, d.options[d.chosen].text, d.why, d.status, d.context, (d.itemIds || []).join('+')].join(' / '),
        )
        .join(' | '),
    );
  const discuss = async (scope, words) => {
    await p.click(`${scope} button:text-is("Discuss")`);
    await p.fill('#tkTalkQ', words);
    await p.click('#tkTalkSend');
    await settle(p);
  };

  // a suggested link: both items, why, and all its links with nothing to open
  await view('blindspots');
  const card = 'li.bridge:has(.ctx-link[aria-label="Vendor policy \u2194 Data residency"])';
  console.log('suggested link', (await p.innerText(card)).replace(/\s+/g, ' '));
  console.log('its links', await p.locator(`${card} .ctx-item li:visible`).count());
  await discuss(card, 'Are they close?');
  const sent = await last();
  console.log('Claude gets both sides', /Rules for cloud vendors/.test(sent) && /Where cloud data is kept/.test(sent));
  await p.click('#tkTalk .dhead button');

  // a reason: typed, it survives a redraw, and is kept with the answer
  const why = `${card} [data-say]`;
  await p.click(`${card} .ctx-say summary`);
  await p.type(why, 'Different laws');
  await p.evaluate(() => __emit('items'));
  await settle(p);
  await p.keyboard.type(' apply');
  console.log('typing goes on after a redraw', await p.inputValue(why));
  await p.click(`${card} button:text-is("Turn down")`);
  await settle(p);
  console.log('turned down', await p.locator(card).count(), '/ kept', await kept());

  // without a reason the press works and nothing extra is kept
  const probe = 'tr.probe:has-text("Who audits vendors?")';
  console.log('proposal shows', await p.locator(`${probe} .ctx-name strong`).allTextContents());
  await p.click(`${probe} button:text-is("Accept")`);
  await settle(p);
  const count = () => p.evaluate(() => Object.keys(__store.decisions || {}).length);
  console.log('accepted without a reason', await p.locator(probe).count(), '/ kept', await count());

  // an answer that fails keeps the words and records nothing
  const heldRow = 'tr.probe:has-text("Is the plan old?")';
  await p.click(`${heldRow} .ctx-say summary`);
  await p.fill(`${heldRow} [data-say]`, 'It is new');
  await p.evaluate(() => (window.__failWrites = ['data/']));
  await p.click(`${heldRow} button:text-is("Turn down")`);
  await settle(p);
  console.log('failed', await p.inputValue(`${heldRow} [data-say]`), '/ kept', await count());
  await p.evaluate(() => (window.__failWrites = []));

  // an item held back from Obsidian shows here, and stays out of the request
  await discuss(heldRow, 'Should I keep it?');
  console.log('held stays out', !/Vault plan|Private words/.test(await last()), await p.locator('#tkTalkHeld').count());
  await p.click('#tkTalk .dhead button');

  // a finding shows the item it names, and Discuss picks keep the reason too
  await view('review');
  await p.click('.ck-step:has-text("Challenge it")');
  await settle(p);
  console.log('finding shows', await p.locator('.ck-chip b').allTextContents());
  await p.click('.ck-card .ctx-say summary');
  await p.fill('.ck-card [data-say]', 'It has a date');
  await p.click('.ck-card button:text-is("Discuss")');
  await p.click('.tk-talkpick:text-is("Does not hold")');
  await settle(p);
  console.log('kept', await count());

  // the reasons can be read and changed later, and go to Claude with the next search for suggestions
  await view('decisions');
  await p.click('#decSaid > summary');
  console.log('read later', await p.locator('#decSaid h3').allTextContents());
  await p.click('#decSaid .dec:has-text("Vendor policy") button:text-is("Edit the reason")');
  await p.fill('#f_why', 'Different laws, checked');
  await p.click('dialog button[type=submit]');
  await settle(p);
  console.log('changed', (await kept()).includes('Different laws, checked'));
  await p.click('#decSaid .dec:has-text("Vendor policy") button:text-is("Ask as a question")');
  await settle(p);
  console.log(
    'reason as a question',
    await p.evaluate(() => Object.values(__store.questions).some((q) => q.text === 'Different laws, checked')),
  );
  await view('review');
  await p.click('.ck-step:has-text("Challenge it")');
  await p.click('button:text-is("Challenge it again")');
  await settle(p);
  const read = [].concat(JSON.parse(await last())).map((m) => m.content || m)[0];
  const own = JSON.parse(read.split('Board JSON:\n')[1].split('\n')[0]).decisions;
  console.log(
    'the review reads them apart',
    own.length,
    '/',
    /Earlier suggestions.*Different laws, checked/.test(read),
  );
  await view('blindspots');
  await p.click('button:text-is("Look for blind spots")');
  await p.click('dialog button:text-is("Surprise me")');
  await settle(p);
  console.log('Claude learns', /Different laws, checked/.test(await last()));
  await p.keyboard.press('Escape');

  // a clash with the vault: neither value goes to Claude
  await p.evaluate(() => {
    __store.items.a2.vault = { path: 'x.md', at: 1, base: {}, clash: { definition: 'Vault only words' } };
    __emit('items');
  });
  await view('feeds');
  await discuss('tr[data-id="a2"]', 'Which is better?');
  const clash = await last();
  console.log('clash', /Which definition to keep/.test(clash), !/Vault only words|Where cloud data/.test(clash));
  await p.click('#tkTalk .dhead button');

  // marking official shows the item, and a pick in the talk presses the form's own button, which still asks for the tick
  await view('data');
  await p.click('tr:has-text("Vendor policy") button:text-is("Confirm")');
  console.log('confirm shows', await p.locator('#dlg .ctx-form strong').allTextContents());
  await discuss('#dlg', 'Is it ready?');
  await p.click('.tk-talkpick:text-is("Mark official")');
  await settle(p);
  const status = await p.evaluate(() => __store.items.a1.status);
  console.log('still asks', await p.locator('#dlg .ferr').textContent(), '/', status);
  await p.keyboard.press('Escape');
  await view('blindspots');

  // on a phone the two items stack and nothing runs off the side
  await p.evaluate(() => {
    __store.topics.t1.probes = [];
    __emit('topics');
  });
  await p.setViewportSize({ width: 390, height: 844 });
  await settle(p);
  if (process.env.SHOT) await p.locator('li.bridge').first().screenshot({ path: process.env.SHOT });
  console.log(
    'phone',
    await p.evaluate(() => {
      const c = document.querySelector('li.bridge'),
        [x, y] = [...c.querySelectorAll('.ctx-item')].map((e) => e.getBoundingClientRect());
      return [x.bottom <= y.top, c.scrollWidth <= c.clientWidth].join();
    }),
  );
  console.log('errors', errs.join(' | ') || 'none');
  await b.close();
})();
