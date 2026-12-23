// "Ready to share?" stays true to the data (spec/03, section 9). It gives no answer before the data has loaded or once a
// part of it stopped updating. Any change a reader would see since the review turns it off, and a move does not.
const { chromium, out: OUT, settle } = require('./pw.cjs');
const fs = require('fs'),
  path = require('path');
const DAY = 864e5;
/** A workspace that passes every check, but was never reviewed. */
const seed = () => {
  const s = window.__store,
    day = (n) => new Date(Date.now() - n * 864e5).toISOString().slice(0, 10);
  if (window.__kept) return void Object.assign(s, window.__kept);
  s.topics.t1.asOf = day(1);
  s.items.i2 = { topic: 't1', kind: 'framework', ref: 'F2', name: 'ISO 27001', status: 'not checked', updatedAt: 5 };
  s.relations = { r1: { topic: 't1', from: 'i1', to: 'i2', label: 'maps to', status: 'my link', updatedAt: 5 } };
  const note = (text, x) => ({ topic: 't1', type: 'note', container: 'main', text, x, y: 300, updatedAt: 5 });
  s.boardels = {
    n1: note('Audit evidence is thin', 10),
    n2: note('Ask the auditor', 400),
    l1: { topic: 't1', type: 'link', container: 'main', from: 'n1', to: 'n2', label: 'leads to', updatedAt: 5 },
  };
};
(async () => {
  fs.writeFileSync(
    OUT + '/index.html',
    fs
      .readFileSync(path.join(__dirname, '..', 'app', 'index.html'), 'utf8')
      .replace('<script>', '<script src="mock.js"></script><script>(' + seed + ')()</script><script>'),
  );
  const b = await chromium.launch({ executablePath: process.env.CHROME || undefined });
  const errs = [];
  const p = await b.newPage({ viewport: { width: 1280, height: 900 } });
  p.on('pageerror', (e) => errs.push(e.message));
  await p.addInitScript(() => {
    window.__answers = [
      [
        'You are a hostile reviewer',
        () =>
          Promise.resolve(window.__during && window.__during()).then(() =>
            JSON.stringify({ summary: 'Read it all.', findings: [] }),
          ),
      ],
    ];
  });
  const url = 'file://' + OUT + '/index.html#overview';
  const verdict = () => p.evaluate(() => document.querySelector('#view .hero .pill').textContent);
  const why = () =>
    p.evaluate(() => {
      const row = [...document.querySelectorAll('#view .check')].find((x) => /A review is newer/.test(x.textContent));
      return row ? row.querySelector('.small').textContent : document.querySelector('#view .readywait').textContent;
    });
  const say = async (what) => {
    await settle(p);
    console.log(what + ':', await verdict(), '|', (await why()).replace(/\d+\/\d+\/\d+/, 'DATE'));
  };
  /** Changes the store as another tab or device would, then says what the page makes of it. */
  const change = async (what, fn) => {
    await p.evaluate(fn);
    await p.evaluate(() => ['items', 'relations', 'boardels', 'decisions', 'plans'].forEach((c) => __emit(c)));
    await say(what);
  };
  const review = async () => {
    const had = await p.evaluate(() => Object.keys(__store.reviews || {}).length);
    await p.goto(url.replace('#overview', '#review'));
    await p.click('.ck-step:has-text("Challenge it")');
    await p.click('button:text-matches("^Challenge it( again)?( anyway)?$")');
    await p.waitForFunction((n) => Object.keys(__store.reviews || {}).length > n, had);
    await p.goto(url);
    await settle(p);
  };
  /** Reloads with the same data. `hold` names a collection that never answers. The data goes in with the page itself:
   * a page may read its sessionStorage from before the last write when it reloads at once. */
  const reload = async (hold) => {
    const kept = await p.evaluate(() =>
      Object.fromEntries(
        ['topics', 'items', 'relations', 'boardels', 'reviews', 'decisions', 'plans'].map((c) => [c, __store[c] || {}]),
      ),
    );
    await p.addInitScript((x) => Object.assign(window, { __kept: x.kept, __holdRead: x.hold }), {
      kept,
      hold: hold ? [hold] : [],
    });
    await p.reload();
    await p.waitForSelector('#view .hero .pill');
  };
  await p.goto(url);
  await say('never reviewed');
  await review();
  await say('reviewed');

  // plain notes and the links between them
  await change('a note is moved', () => {
    Object.assign(__store.boardels.n1, { x: 700, w: 300, updatedAt: Date.now() + 1 });
  });
  await change('a note is reworded', () => {
    Object.assign(__store.boardels.n1, { text: 'Audit evidence is strong', updatedAt: Date.now() + 1 });
  });
  await change('the words are put back', () => {
    Object.assign(__store.boardels.n1, { text: 'Audit evidence is thin', updatedAt: Date.now() + 2 });
  });
  // deletions
  await change('a note and its link are deleted', () => {
    window.__was = { n2: __store.boardels.n2, l1: __store.boardels.l1 };
    delete __store.boardels.n2;
    delete __store.boardels.l1;
  });
  await change('they are put back', () => {
    Object.assign(__store.boardels, __was);
  });
  await change('a relationship is deleted', () => {
    delete __store.relations.r1;
  });
  await review();
  await say('reviewed again');
  // planning the work a review asks for is not a change to what it read; a decision is
  await change('an action is planned', () => {
    __store.plans = { p1: { topic: 't1', pri: 'High', action: 'Fix it', status: 'Open', updatedAt: Date.now() + 1 } };
  });
  await change('a decision is made', () => {
    __store.decisions = {
      d1: { topic: 't1', question: 'Which one?', options: [], status: 'open', updatedAt: Date.now() + 1 },
    };
  });
  // a change made while the reviewer was still reading was never reviewed
  await p.evaluate(() => {
    window.__during = () => {
      window.__during = null;
      Object.assign(__store.boardels.n1, { text: 'Changed mid-review', updatedAt: Date.now() });
      __emit('boardels');
    };
  });
  await review();
  await say('a note changed during the review');
  await review();
  await say('reviewed once more');

  // while a part of the data has not loaded there is no answer, and no count of things to fix
  await reload('relations');
  await say('relations not loaded');
  console.log('top bar:', await p.evaluate(() => (document.querySelector('#tkSharePill') || {}).textContent || 'none'));
  for (const v of ['review', 'plan']) {
    await p.goto(url.replace('#overview', '#' + v));
    await settle(p);
    console.log(v + ':', await p.evaluate(() => document.querySelector('#view .readywait, #view .sowhat').textContent));
  }
  await p.goto(url);
  await reload();
  await say('all loaded');

  // a review saved before the app noted what each review read is judged by its date
  await change('an older review', () => {
    for (const r of Object.values(__store.reviews)) delete r.saw;
    __emit('reviews');
  });
  await change('an older review, then a note is reworded', () => {
    Object.assign(__store.boardels.n1, { text: 'New words', updatedAt: Date.now() + 5 });
  });
  await review();

  // a tab left open: the as-of date goes stale by itself, with no change and no reload
  await p.clock.install({ time: new Date() });
  await p.evaluate((ms) => {
    __store.topics.t1.asOf = new Date(Date.now() - ms).toISOString().slice(0, 10);
    __emit('topics');
  }, 29 * DAY);
  await p.clock.runFor(1000);
  console.log('as-of date 29 days old:', await verdict());
  await p.clock.runFor(2 * DAY);
  console.log('two days later, same tab:', await verdict());
  await p.close();

  // a collection the store stopped following live: the page says so in place of an answer
  const q = await b.newPage({ viewport: { width: 1280, height: 900 } });
  q.on('pageerror', (e) => errs.push(e.message));
  await q.addInitScript(() => (window.__subCap = 3));
  await q.goto(url);
  await q.waitForFunction(() => window.__subs && __subs.ready());
  await settle(q);
  console.log(
    'not updating live:',
    await q.evaluate(() => document.querySelector('#view .hero .pill').textContent),
    '|',
    await q.evaluate(() => (document.querySelector('#view .readywait') || {}).textContent),
  );
  console.log('errors', JSON.stringify(errs));
  await b.close();
})();
