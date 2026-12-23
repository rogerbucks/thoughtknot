// The Check page (spec/58): one card at a time, from the open questions to "Ready to share". Every answer, edit and Undo,
// what is linked to a card, the keyboard, and the same page on a phone.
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
  const errs = [];
  const SEED = () => {
    const S = __store,
      item = (n, name, o) => ({
        topic: 't1',
        kind: 'document',
        ref: 'D' + n,
        name,
        status: 'not checked',
        impact: 'Medium',
        createdAt: n,
        ...o,
      }),
      rel = (from, label, to) => ({ topic: 't1', from, to, label, status: 'my link', updatedAt: 5 });
    S.topics.t1.asOf = '';
    S.items = {
      i1: item(1, 'Efficiency rating', {
        impact: 'High',
        definition: 'An average over a heating season.',
        owner: 'Example Body',
        version: '3',
        asOf: '2026-12-02',
        url: 'https://example.org/rating',
      }),
      i2: item(2, 'Outdoor unit', { note: 'On the north wall.' }),
      i3: item(3, 'Heat loss survey', { status: 'my link' }),
    };
    S.relations = { r1: rel('i3', 'feeds into', 'i1'), r2: rel('i1', 'describes', 'i2') };
    S.questions = {
      q1: { topic: 't1', text: 'How loud may the outdoor unit be?', why: '', state: 'open', createdAt: 1 },
      q2: { topic: 't1', text: 'What grant is there?', why: '', state: 'open', createdAt: 2 },
    };
    S.reviews = {};
    S.plans = {};
    ['topics', 'items', 'relations', 'questions', 'reviews', 'plans'].forEach(__emit);
    window.__finds = [
      {
        severity: 'High',
        where: 'Efficiency rating',
        claim: 'It has no test temperature',
        test: 'Look it up',
        kind: 'finding',
      },
      { severity: 'Low', where: 'Outdoor unit', claim: 'The wall is not named', test: '', kind: 'opinion' },
    ];
    window.__answers = [
      ['You are a hostile reviewer', () => JSON.stringify({ summary: 'Read it all.', findings: window.__finds })],
      [
        'How loud may',
        () =>
          new Promise((ok) => {
            window.__found = () =>
              ok(
                JSON.stringify({
                  finding: 'There is a limit.',
                  sources: [{ url: 'https://example.org/sound', title: 'Sound' }],
                  items: [{ kind: 'document', name: 'Sound limit', owner: 'Example Office', version: '2' }],
                  newQuestions: [],
                }),
              );
          }),
      ],
    ];
  };
  const start = async (viewport, touch) => {
    const ctx = await b.newContext({ viewport, hasTouch: touch, isMobile: touch });
    const p = await ctx.newPage();
    p.setDefaultTimeout(12000);
    p.on('pageerror', (e) => errs.push(e.message));
    p.on('console', (m) => {
      if (m.type() === 'error') errs.push(m.text());
    });
    await p.addInitScript(() => localStorage.setItem('rb.guide', '1'));
    await p.goto('file://' + OUT + '/index.html#overview');
    if (touch) await p.waitForFunction(() => /^#overview-t/.test(location.hash) && !!document.querySelector('#tkTop'));
    else await loaded(p);
    await p.evaluate(SEED);
    await p.evaluate(() => (location.hash = '#review'));
    await p.waitForSelector('.ck-card');
    await settle(p);
    return p;
  };
  const p = await start({ width: 1440, height: 900 }, false);
  /** The card in view: its place, its words, and the answer already given. */
  const card = async (q = p) => {
    await settle(q);
    return q.evaluate(() => {
      const c = document.querySelector('.ck-card'),
        t = (s) => (c.querySelector(s) || {}).textContent || '';
      return [c.getAttribute('aria-label'), t('.ck-title'), t('.ck-acts .pill')].filter(Boolean).join(' / ');
    });
  };
  const top = (q = p) =>
    q.evaluate(
      () =>
        document.querySelector('.ck-verdict h2').textContent +
        ' | ' +
        document.querySelector('.ck-verdict p').textContent,
    );
  const steps = () =>
    p.$$eval('.ck-step', (x) =>
      x.map((e) => [...e.children].map((k) => k.textContent || 'tick').join(', ')).join('; '),
    );
  const press = async (text, q = p) => {
    await q.click(`.ck button:text-is("${text}")`);
    await settle(q);
  };
  const say = async (what, q = p) => console.log(what + ':', await card(q));
  const around = () =>
    p.$$eval('.ck-rel', (x) =>
      x
        .map(
          (e) =>
            e._name +
            ' = ' +
            [...e.querySelectorAll('.ck-chip')]
              .map((c) => [...c.children].map((k) => k.textContent).join(', '))
              .join(' + '),
        )
        .join(' | '),
    );

  // ---------- the questions, with a search in the background ----------
  console.log(await top());
  console.log(await steps());
  await say('opens on');
  await press('Search this');
  await say('moves on while it searches');
  console.log(await steps());
  await press('Leave it open');
  await say('after the questions, the fact that must be confirmed');
  await p.waitForFunction(() => window.__found);
  await p.evaluate(() => __found());
  await p.waitForFunction(() => __store.questions.q1.state === 'answered');
  await settle(p);
  console.log(
    'the found fact is saved as',
    await p.evaluate(() => Object.values(__store.items).find((i) => i.name === 'Sound limit').status),
  );
  await p.keyboard.press('ArrowLeft');
  await say('left arrow');
  await press('Undo');
  await say('Undo opens it again');
  await p.keyboard.press('ArrowLeft');
  await say('and the searched one');

  // ---------- a fact: what is linked to it, an edit, and Confirm ----------
  await p.click('.ck-step:has-text("Confirm facts")');
  await say('step 2');
  console.log('around it:', await around());
  await p.click('.ck-chip:has-text("Outdoor unit")');
  await say('a related item opens in the card');
  await press('Edit');
  await p.fill('.ck-field:has-text("Name") input, .ck-field:has-text("Name") textarea', 'Outside unit');
  await p.evaluate(() => __emit('items'));
  await settle(p);
  console.log(
    'typing outlives a redraw',
    await p.evaluate(() => [document.activeElement.value, document.activeElement.selectionStart].join()),
  );
  await press('Save');
  await press('Back to the fact');
  await press('Edit');
  await p.fill('.ck-field:has-text("Name") textarea', 'Outside unit');
  await press('Save');
  console.log('a name in use is refused:', await p.textContent('#toast'));
  await press('Cancel');
  await p.click('.ck-title button');
  await p.fill('.ck-field:has-text("Says") textarea', 'An average over a whole heating season.');
  await press('Save');
  console.log('saved', await p.evaluate(() => __store.items.i1.definition));
  await p.click('#toast button');
  await p.waitForFunction(() => __store.items.i1.definition === 'An average over a heating season.');
  await settle(p);
  const confirm = async (q = p) => {
    await press('Confirm as official', q);
    await q.check('dialog input[type=checkbox]');
    await q.click('dialog button[type=submit]');
    await q.waitForFunction(() => __store.items.i1.status === 'official' && !document.querySelector('dialog[open]'));
    await settle(q);
  };
  await confirm();
  await say('after Confirm');
  console.log(await top());
  await p.click('.ck-step:has-text("Confirm facts")');
  await p.keyboard.press('Home');
  while (!/Efficiency/.test(await card())) await p.keyboard.press('ArrowLeft');
  await say('the confirmed fact');
  await press('Undo');
  console.log(
    'taken back',
    await p.evaluate(() => [__store.items.i1.status, __store.topics.t1.asOf || 'no as-of date'].join()),
  );
  await confirm();

  // ---------- the challenge, and an answer for everything it finds ----------
  await press('Challenge it');
  await p.waitForFunction(() => Object.keys(__store.reviews).length === 1);
  await say('the first finding');
  console.log(await top());
  console.log('around it:', await around());
  await press('Add to Plan');
  await say('the next one');
  console.log(
    'on the Plan',
    await p.evaluate(() =>
      Object.values(__store.plans)
        .map((x) => x.action)
        .join(),
    ),
  );
  await p.keyboard.press('ArrowLeft');
  await say('back');
  await press('Undo');
  console.log('Undo takes the action off the Plan', await p.evaluate(() => Object.keys(__store.plans).length));
  await press('Does not hold');
  console.log(await top());
  await press('Does not hold');
  await say('the end');
  console.log(await top());
  console.log(await p.$$eval('.ck-also li', (x) => x.map((e) => e.textContent).join('; ')));

  // ---------- a change afterwards ----------
  await p.evaluate(() => {
    Object.assign(__store.items.i1, {
      definition: 'Changed elsewhere',
      rev: __store.items.i1.rev + 1,
      updatedAt: Date.now(),
    });
    __emit('items');
  });
  await settle(p);
  console.log(await top());
  await press('Go to what is left');
  await say('goes to');
  await p.evaluate(() => (window.__finds = []));
  await press('Challenge it again');
  await p.waitForFunction(() => Object.keys(__store.reviews).length === 2);
  await say('nothing found');
  console.log(await top());

  // ---------- failing checks of the whole workspace ----------
  await p.evaluate(() => {
    __store.topics.t1.asOf = '2020-01-01';
    Object.assign(__store.relations.r1, { label: 'then', updatedAt: Date.now() });
    __emit('topics');
    __emit('relations');
  });
  await settle(p);
  console.log(await top());
  await press('Go to what is left');
  await say('one card for each');
  await press('Set as of today');
  await say('then');
  await press('Open the map');
  console.log('leads to', await p.evaluate(() => location.hash.split('-')[0]));
  await p.context().close();

  // ---------- a phone ----------
  const f = await start({ width: 390, height: 844 }, true);
  await say('phone', f);
  const fit = await f.evaluate(() => {
    const bad = [...document.querySelectorAll('.ck button, .ck a.btn')].filter(
      (x) => !x.closest('.ck-title') && x.offsetHeight < 44,
    );
    return [
      document.documentElement.scrollWidth <= innerWidth,
      bad.map((x) => x.textContent).join() || 'all targets fit',
    ].join();
  });
  console.log(fit);
  const swipe = (dx) =>
    f.evaluate((d) => {
      const c = document.querySelector('.ck-card'),
        ev = (type, x) =>
          c.dispatchEvent(new PointerEvent(type, { bubbles: true, pointerType: 'touch', clientX: x, clientY: 400 }));
      ev('pointerdown', 200);
      ev('pointerup', 200 + d);
    }, dx);
  await swipe(-120);
  await say('swipe left', f);
  await swipe(120);
  await say('swipe right', f);
  console.log(
    'related items are in the card',
    await f.$$eval('.ck-card .ck-chip b', (x) => x.map((e) => e.textContent).join()),
  );
  console.log('errors', errs.join(' | ') || 'none');
  await b.close();
})();
