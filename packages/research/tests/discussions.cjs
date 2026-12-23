// Discussions. Every comment thread in one list, with filters. A row opens its exact place. A thread closes as a decision or
// a to-do. Claude sums up a long one when asked, and talks with Claude are kept here.
const { chromium, out: OUT, loaded, settle } = require('./pw.cjs');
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
  const start = async (viewport, touch) => {
    const ctx = await b.newContext({ viewport, hasTouch: touch, isMobile: touch });
    const p = await ctx.newPage();
    p.on('pageerror', (e) => errs.push(e.message));
    p.on('console', (m) => {
      if (m.type() === 'error') errs.push(m.text());
    });
    await p.addInitScript(() => localStorage.setItem('rb.guide', '1'));
    await p.goto('file://' + OUT + '/index.html#overview');
    if (touch) await p.waitForFunction(() => /^#overview-t/.test(location.hash) && !!document.querySelector('#tkTop'));
    else await loaded(p);
    await p.evaluate(() => {
      const S = __store,
        day = 86400000,
        ago = (d) => Date.now() - d * day,
        c = (target, text, d, more) =>
          Object.assign({ topic: 't1', target, text, uid: 'u1', by: 'you', createdAt: ago(d) }, more),
        note = (text, x, y, more) =>
          Object.assign({ topic: 't1', type: 'note', container: 'c0', text, x, y, by: 'you' }, more);
      S.containers = {
        c0: { topic: 't1', name: 'Ideas canvas', kind: 'board', filter: {} },
        c1: { topic: 't1', name: 'Details canvas', kind: 'board', filter: {} },
      };
      S.pages = {
        p1: { topic: 't1', name: 'Ideas', containers: ['c0'], at: 1 },
        p2: { topic: 't1', name: 'Details', containers: ['c1'], at: 2 },
      };
      S.boardels = {
        far: note('Leavers keep their rights', 2600, 1900, { container: 'c1', tags: ['access'] }),
        near: note('Reviews happen', 40, 80),
        s1: { topic: 't1', type: 'ink', container: 'c1', ig: 'dr', pts: [10, 10, 60, 60], by: 'you' },
      };
      S.items.h1 = {
        topic: 't1',
        kind: 'term',
        ref: 'T1',
        name: 'Secret vault word',
        status: 'not checked',
        obsidian: { at: 1 },
      };
      S.items.dr = { topic: 't1', kind: 'drawing', ref: 'G1', name: 'Flow sketch', status: 'my link' };
      S.layout = {};
      S.plans = {};
      S.decisions = {};
      S.comments = {
        a1: c('far', 'Who removes them?', 40, { title: 'Leavers' }),
        a2: c('far', 'HR says IT does it #urgent', 39, { uid: 'u2' }),
        a3: c('far', 'IT says HR does it', 38),
        a4: c('far', 'Ask Secret vault word about it', 37),
        b1: c('c0', 'Is cloud in scope?', 2, {
          title: 'Scope',
          pin: true,
          x: 1900,
          y: 1500,
          uid: 'u2',
          mentions: ['u1'],
        }),
        c1: c('p1', 'This page needs a summary', 10, { pin: true }),
        h: c('h1', 'One', 5),
        h2: c('h1', 'Two', 5),
        h3: c('h1', 'Three', 5),
        h4: c('h1', 'Four', 5),
        d1: c('dr', 'Is this the current flow?', 8, { title: 'Sketch' }),
        done: c('near', 'Fixed already', 3, { resolved: true }),
      };
      S.reviews = {
        r1: {
          topic: 't1',
          ts: 1,
          summary: '',
          findings: [{ severity: 'High', where: '', claim: 'The version is old', test: 'Look', state: 'open' }],
        },
      };
      window.__answers = [
        ['long discussion', '{"summary":"Nobody owns the removal.","open":["Who removes them?"]}'],
        ['answering a comment', '{"reply":"Compare both dates."}'],
        ['.', 'The owner page is the best place to look.'],
      ];
      ['containers', 'pages', 'boardels', 'items', 'layout', 'plans', 'decisions', 'reviews', 'comments'].forEach(
        __emit,
      );
    });
    await settle(p);
    return { ctx, p };
  };
  const open = async (p, v) => {
    /* a draw that was already on its way can put the old address back, so it is set until the view shows */
    await p.waitForFunction(
      (x) => {
        if (location.hash.startsWith('#' + x + '-') && (x !== 'discussions' || document.querySelector('.ds')))
          return true;
        location.hash = x;
        return false;
      },
      v || 'discussions',
      { polling: 300 },
    );
    await settle(p);
  };
  const rows = (p) => p.$$eval('.ds-row .ds-go b', (x) => x.map((e) => e.textContent).join(' | ') || 'none');
  const row = (t) => `.ds-row:has(b:text-is("${t}"))`;
  const text = (p, s) => p.$$eval(s, (x) => x.map((e) => e.textContent.trim()).join(' | '));
  const rec = (p, c) => p.evaluate((k) => Object.values(__store[k] || {}), c);
  const last = (p) => p.evaluate(() => JSON.stringify(__calls[__calls.length - 1].msgs || __calls[__calls.length - 1]));
  const seen = (p, sel) =>
    p.evaluate((s) => {
      const r = document.querySelector(s).getBoundingClientRect();
      return r.left >= 0 && r.top >= 0 && r.right <= innerWidth && r.bottom <= innerHeight;
    }, sel);

  const { p, ctx } = await start({ width: 1280, height: 900 }, false);
  // the list and its filters
  await p.click('#tkRail [data-ds]');
  await settle(p);
  console.log('open', await rows(p));
  // the date changes from day to day, so it is left out
  console.log('a row', (await text(p, row('Leavers') + ' .ds-go span')).replace(/· [^#·]+ ·/, '·'));
  console.log('a drawing', await text(p, row('Sketch') + ' .ds-go span:nth-of-type(1)'));
  const pick = async (k, label) => {
    await p.selectOption('#dsF' + k, { label });
    await settle(p);
    console.log(k, label, '->', await rows(p), '/', await text(p, '.ds [role=status]'));
    await p.click('button:text-is("Clear filters")');
    await settle(p);
  };
  await pick('page', 'Details');
  await pick('page', 'Not on a page');
  await pick('who', 'Mentions me');
  await pick('tag', '#urgent');
  await pick('age', 'Quiet for a month');
  await p.click('.ds button:has-text("Closed (")');
  console.log('closed', await rows(p));
  await p.click('.ds button:has-text("Open (")');
  if (process.env.SHOT) await p.screenshot({ path: process.env.SHOT + '-list.png' });

  // going to the exact place: a note on another page, and a comment pinned to a canvas
  await p.click(row('Leavers') + ' .ds-go');
  await p.waitForSelector('#tkNote [data-part="comments"]');
  await settle(p);
  console.log('goes to the note', await p.evaluate(() => location.hash), await seen(p, '.drag[data-id="far"]'));

  // a long thread: Claude sums it up when asked, with held names masked
  await p.click('[data-up]');
  await p.waitForSelector('.ds-up');
  if (process.env.SHOT) await p.screenshot({ path: process.env.SHOT + '-thread.png' });
  console.log('summary', await text(p, '.ds-up p, .ds-up li'));
  console.log('held name sent', (await last(p)).includes('Secret vault'));

  // close it as a decision, which waits for Confirm
  await p.fill('#tkNote .cmbox textarea', 'IT removes them');
  await p.click('#tkNote [data-close="decision"]');
  await p.waitForFunction(() => Object.keys(__store.decisions).length === 1);
  await settle(p);
  const show = (d) => [d.question, d.options[0].text, d.status, d.context].join(' / ');
  console.log('decision', show((await rec(p, 'decisions'))[0]));
  console.log(
    'left open',
    await p.evaluate(() => Object.values(__store.comments).filter((x) => x.target === 'far' && !x.resolved).length),
  );
  await p.click('#dlg .dhead button:text-is("Close")');
  await open(p, 'decisions');
  await p.click('.dec button:text-is("Confirm")');
  await settle(p);
  console.log('confirmed', (await rec(p, 'decisions'))[0].status);
  await p.click('.dec button:text-is("Open the discussion")');
  await p.waitForSelector('#tkNote');
  await settle(p);
  console.log('the way back', await text(p, '#tkNote .ds-out'));
  await p.keyboard.press('Escape');

  // close a pinned one as a to-do, and Undo both at once
  await open(p);
  await p.click(row('Scope') + ' .ds-go');
  await p.waitForSelector('#dlg .cmbox');
  await settle(p);
  console.log('goes to the pin', await seen(p, '.cmpin[data-cmp="b1"]'));
  await p.click('#dlg [data-close="todo"]');
  await p.waitForFunction(() => Object.keys(__store.plans).length === 1);
  await settle(p);
  const plan = (await rec(p, 'plans'))[0];
  console.log('to-do', plan.action, '/', plan.why, '/', JSON.stringify(plan.at));
  await open(p, 'plan');
  await p.click('tr:has-text("Is cloud in scope?") button:text-is("Edit")');
  await p.fill('#f_owner', 'Sam');
  await p.click('#dlg button[type=submit]');
  await settle(p);
  console.log('an edit keeps the link', (await rec(p, 'plans'))[0].cm);
  await open(p);
  await p.click(row('This page needs a summary') + ' button:text-is("Read it here")');
  await p.click('#dlg [data-close="todo"]');
  await p.waitForFunction(() => Object.keys(__store.plans).length === 2);
  await p.click('#toast button');
  await p.waitForFunction(() => Object.keys(__store.plans).length === 1 && !__store.comments.c1.resolved);
  console.log('Undo takes back both', true);

  // what is held back from Obsidian is not summed up
  await settle(p);
  await p.click(row('One') + ' button:text-is("Read it here")');
  console.log('held', await p.locator('#dlg [data-up]').count(), '/', await text(p, '#dlg .cms > .ds-mute'));
  await p.keyboard.press('Escape');

  // a talk with Claude about a choice is kept, goes on, and closes with the pick
  await open(p, 'review');
  await p.click('.ck-step:has-text("Challenge it")');
  await p.click('.ck-card button:text-is("Discuss")');
  await p.fill('#tkTalkQ', 'Where do I look?');
  await p.click('#tkTalkSend');
  await p.waitForFunction(() => Object.values(__store.comments).filter((x) => x.talk).length === 2);
  await settle(p);
  await p.keyboard.press('Escape');
  await open(p);
  console.log('kept', await text(p, row('The version is old') + ' .ds-go span'));
  await p.click(row('The version is old') + ' .ds-go');
  await p.fill('#dlg .cmbox textarea', 'And then?');
  await p.click('#dlg .cmbox button.primary');
  await p.waitForFunction(() => Object.values(__store.comments).filter((x) => x.talk).length === 4);
  await settle(p);
  await p.keyboard.press('Escape');
  await open(p, 'review');
  await p.click('.ck-step:has-text("Challenge it")');
  await p.click('.ck-card button:text-is("Discuss")');
  console.log('goes on', await text(p, '#tkTalkLog .bub'));
  await p.click('.tk-talkpick:text-is("Does not hold")');
  await p.waitForFunction(() =>
    Object.values(__store.comments)
      .filter((x) => x.talk)
      .every((x) => x.resolved),
  );
  await open(p);
  await p.click('.ds button:has-text("Closed (")');
  await settle(p);
  console.log('closed with', await text(p, row('The version is old') + ' .ds-out'));
  await ctx.close();

  // phone
  const f = (await start({ width: 390, height: 844 }, true)).p;
  await f.click('#tkMenuBtn');
  await f.click('#tkMenuDiscuss');
  await f.waitForSelector('.ds-row');
  await settle(f);
  if (process.env.SHOT) await f.screenshot({ path: process.env.SHOT + '-phone.png' });
  console.log(
    'phone fits',
    await f.evaluate(() => [
      document.documentElement.scrollWidth <= innerWidth,
      Math.min(...[...document.querySelectorAll('.ds button,.ds select')].map((x) => x.offsetHeight)) >= 44,
    ]),
  );
  await f.click(row('Scope') + ' .ds-go');
  await f.waitForSelector('#dlg .cmbox');
  await settle(f);
  if (process.env.SHOT) await f.screenshot({ path: process.env.SHOT + '-phone-thread.png' });
  console.log('phone goes to the pin', await seen(f, '.cmpin[data-cmp="b1"]'));
  console.log('errors', errs.join(' | ') || 'none');
  await b.close();
})();
