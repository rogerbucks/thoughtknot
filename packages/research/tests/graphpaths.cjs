// Graph, ways through the links (spec/60). One look shows how one note reaches another in 1 to 6 steps. The other walks
// a path one link at a time. Neither changes a note. Then the same on a phone.
const { chromium, out: OUT, settle, loaded } = require('./pw.cjs');
const fs = require('fs');
(async () => {
  fs.writeFileSync(
    OUT + '/index.html',
    fs
      .readFileSync(require('path').join(__dirname, '..', 'app', 'index.html'), 'utf8')
      .replace('<script>', '<script src="mock.js"></script><script>'),
  );
  const b = await chromium.launch({ executablePath: process.env.CHROME });
  const errs = [];
  const start = async (viewport, touch) => {
    const ctx = await b.newContext({ viewport, hasTouch: touch, isMobile: touch, reducedMotion: 'reduce' });
    const p = await ctx.newPage();
    p.on('pageerror', (e) => errs.push(e.message));
    p.on('console', (m) => m.type() === 'error' && errs.push(m.text()));
    await p.goto('file://' + OUT + '/index.html#overview');
    await loaded(p);
    await p.evaluate(() => {
      const S = __store,
        names = ['Access rules', 'Sign in', 'Audit log', 'Backup plan', 'Restore test', 'Data leak', 'Lost laptop', 'Office plants', 'Desk lamps', 'Spare keys']; // prettier-ignore
      S.items = {};
      names.forEach((name, i) => {
        const kind = ['control', 'risk', 'standard', 'role', 'asset', 'question', 'claim'][i % 7];
        S.items['i' + i] = { topic: 't1', kind, name, status: 'not checked', props: { cost: i + 1 } };
      });
      S.relations = {};
      [
        [0, 1, 'supports'],
        [1, 2, 'supports'],
        [2, 0, 'supports'],
        [3, 4, 'is part of'],
        [5, 4, 'is part of'],
        [4, 2, 'supports'],
        [6, 5, 'supports'],
      ].forEach((l, i) => {
        S.relations['r' + i] = { topic: 't1', from: 'i' + l[0], to: 'i' + l[1], label: l[2], status: 'my link' };
      });
      S.containers = { c1: { topic: 't1', name: 'All of it', kind: 'table', filter: {} } };
      S.pages = {
        p1: { topic: 't1', name: 'Security', containers: ['c1'], at: 1 },
        p2: { topic: 't1', name: 'Empty', containers: [], at: 2 },
      };
      S.boardels = {};
      S.plans = {};
      ['items', 'relations', 'containers', 'pages', 'boardels', 'plans'].forEach(__emit);
    });
    return { ctx, p };
  };
  const open = async (p, view, page = 'p1') => {
    await settle(p);
    await p.evaluate(
      ([v, pg]) => {
        __reg.setPageViewOf(pg, v);
        location.hash = '#pages-tt1-p' + pg;
        __emit('pages');
      },
      [view, page],
    );
    await p.waitForFunction((pg) => !!document.querySelector('.gr[data-page="' + pg + '"]'), page);
    await settle(p);
  };
  const look = async (p, id) => {
    await p.selectOption('[data-k="looks"]', id);
    await p.waitForSelector('.gl-' + id);
    await settle(p);
  };
  const fits = (p) => p.evaluate(() => document.documentElement.scrollWidth <= innerWidth);
  const say = (p, k) => p.textContent('[data-k="' + k + '"]');
  const ways = (p) => p.$$eval('.gl-under li', (x) => x.map((e) => e.textContent).join(' / '));
  const shown = (p) =>
    p.$$eval('.gl-map [data-id]', (x) => new Set(x.map((e) => e.dataset.id)).size + ' of ' + x.length);
  const pick = async (p, k, v) => {
    await p.selectOption('[data-k="' + k + '"]', v);
    await settle(p);
  };
  const click = async (p, text) => {
    await p.click('.gl-ctl button:text-is("' + text + '")');
    await settle(p);
  };

  let { ctx, p } = await start({ width: 1366, height: 900 }, false);
  const before = await p.evaluate(() => JSON.stringify([__store.items, __store.relations]));
  await open(p, 'graph');
  await look(p, 'path');
  console.log('at first', await say(p, 'waySay'), '|', await ways(p), '| shows', await shown(p));
  await pick(p, 'wayFrom', 'i0');
  await pick(p, 'wayTo', 'i3');
  console.log('chosen', await say(p, 'waySay'), '|', await ways(p));
  await pick(p, 'wayMost', '6');
  console.log('all ways', await say(p, 'waySay'), '|', await ways(p));
  console.log('drawn', await p.$$eval('.gl-way', (x) => x.length), 'lines');
  await p.click('[data-k="wayArrows"]');
  await settle(p);
  console.log('with the arrows', await say(p, 'waySay'));
  await click(p, 'Swap');
  console.log('swapped', await say(p, 'waySay'), '|', await ways(p));
  await pick(p, 'wayTo', 'i7');
  console.log('no way', await say(p, 'waySay'), '| shows', await shown(p));

  await look(p, 'walk');
  console.log('walk', await say(p, 'walkSay'), '| next', await ways(p), '| shows', await shown(p));
  const go = async (id) => {
    await p.focus('[data-k="go:' + id + '"]');
    await p.keyboard.press('Enter');
    await settle(p);
  };
  const next = () => p.$eval('.gl-walk button', (e) => e.dataset.k.slice(3));
  await go(await next());
  await go(await next());
  console.log('two on', await say(p, 'walkSay'), '| next', await ways(p));
  console.log('drawn', await p.$$eval('.gl-way', (x) => x.length), 'lines');
  await click(p, 'Back one');
  console.log('back', await say(p, 'walkSay'));
  await p.focus('[data-k="n:i7"]');
  await p.keyboard.press('Enter');
  await settle(p);
  await p.click('.gl-ctl button:has-text("Start at")');
  await settle(p);
  console.log('from there', await say(p, 'walkSay'), '|', await p.textContent('.gl-under h4'));
  console.log(
    'no note changed',
    before === (await p.evaluate(() => JSON.stringify([__store.items, __store.relations]))),
  );

  // the gallery finds both by a question
  for (const q of ['how one note reaches another', 'walk']) {
    await p.evaluate(() => document.activeElement.blur());
    await p.keyboard.press('g');
    await p.fill('#tkViewQ', q);
    console.log('found', await p.textContent('#tkViews .tk-vpcard b'));
    await p.keyboard.press('Escape');
    await settle(p);
  }
  await open(p, 'graph', 'allpages');
  await look(p, 'path');
  console.log('all pages', await say(p, 'waySay'));
  await look(p, 'walk');
  console.log('all pages', await say(p, 'walkSay'));
  await ctx.close();

  ({ ctx, p } = await start({ width: 390, height: 844 }, true));
  await open(p, 'graph');
  await look(p, 'path');
  console.log('phone', await say(p, 'waySay'), '| fits', await fits(p));
  await look(p, 'walk');
  await p.tap('.gl-walk button');
  await settle(p);
  console.log('phone', await say(p, 'walkSay'), '| fits', await fits(p));
  console.log('errors', JSON.stringify(errs));
  await b.close();
})();
