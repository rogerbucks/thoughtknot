// Canvas, the bar for several picked objects: where it goes, and a new page, group, link and summary, each one change.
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
  const ctx = await b.newContext({ viewport: { width: 1280, height: 800 } });
  const p = await ctx.newPage();
  p.on('pageerror', (e) => errs.push(e.message));
  p.on('console', (m) => {
    if (m.type() === 'error') errs.push(m.text());
  });
  await p.addInitScript(() => localStorage.setItem('rb.guide', '1'));
  await p.goto('file://' + OUT + '/index.html#overview');
  await loaded(p);
  await p.evaluate(() => {
    const S = __store,
      note = (text, x, y, more) => ({
        ...{ topic: 't1', type: 'note', container: 'c0', text, x, y, w: 160, h: 100 },
        ...more,
      });
    S.containers = { c0: { topic: 't1', name: 'Ideas', kind: 'board', filter: {} } };
    S.boardels = {
      a: note('First', 340, 160),
      b: note('Second', 560, 160, { shape: 'ellipse' }),
      c: note('Third', 780, 160),
      far: note('Away', 340, 420),
      l: { topic: 't1', type: 'link', container: 'c0', from: 'a', to: 'b', label: '' },
    };
    S.pages = { p1: { topic: 't1', name: 'Ideas', containers: ['c0'], at: 1 } };
    ['containers', 'boardels', 'pages'].forEach(__emit);
  });
  await p.waitForFunction(
    () => {
      if (document.querySelector('#view svg.board .drag[data-id="far"]')) return true;
      location.hash = '#pages-tt1-pp1';
      return false;
    },
    null,
    { polling: 500 },
  );
  await settle(p);
  const rec = (id) => p.evaluate((i) => __store.boardels[i], id);
  const pick = async (...ids) => {
    for (const id of ids) await p.click(`#view .drag[data-id="${id}"]`, { modifiers: ['Shift'] });
    await settle(p);
  };
  const tool = (t) => p.click(`#tkMany [data-tool="${t}"]`);
  const undo = async (gone) => {
    await p.keyboard.press('ControlOrMeta+z');
    await p.waitForFunction(gone);
    await settle(p);
  };

  // ---------- the bar ----------
  await pick('a');
  console.log('one picked: no bar yet', await p.$$eval('#tkMany', (l) => l.length));
  await pick('b', 'c');
  console.log(
    'the bar',
    await p.$$eval('#tkMany span[role], #tkMany button', (l) => l.map((x) => x.ariaLabel || x.textContent).join(', ')),
  );
  const covers = () =>
    p.evaluate(() => {
      const m = document.querySelector('#tkMany').getBoundingClientRect();
      return [...document.querySelectorAll('#view .msel')].some((g) => {
        const r = g.getBoundingClientRect();
        return m.left < r.right && r.left < m.right && m.top < r.bottom && r.top < m.bottom;
      });
    });
  console.log(
    'it covers a picked box, and the sign is there too',
    await covers(),
    await p.$$eval('#tkSign', (l) => l.length),
  );
  if (process.env.SHOT) await p.screenshot({ path: process.env.SHOT + '-many1.png' });
  const top = () => p.$eval('#tkMany', (m) => m.getBoundingClientRect().top);
  const t0 = await top();
  await p.$eval('#view .boardwrap', (w) => (w.scrollTop -= 60));
  await settle(p);
  console.log('it follows the canvas', Math.round((await top()) - t0), await covers());
  await tool('more');
  console.log('More lists', await p.$$eval('#tkStrip .tk-chip', (l) => l.map((x) => x.ariaLabel).join(', ')));
  if (process.env.SHOT) await p.screenshot({ path: process.env.SHOT + '-many2.png' });

  // ---------- link and group ----------
  await p.click('#tkStrip [data-tool="link"]');
  const links = () =>
    p.evaluate(() =>
      Object.values(__store.boardels)
        .filter((e) => e.type === 'link')
        .map((e) => e.from + '-' + e.to)
        .sort()
        .join(' '),
    );
  await p.waitForFunction(() => Object.values(__store.boardels).filter((e) => e.type === 'link').length === 2);
  console.log('a link to the next one, but not twice', await links());
  await settle(p);
  await undo(() => Object.values(__store.boardels).filter((e) => e.type === 'link').length === 1);
  await tool('group');
  await p.waitForSelector('#view .drag.editing input, #view input, #view textarea');
  await p.keyboard.press('ControlOrMeta+a');
  await p.keyboard.type('Steps');
  await p.keyboard.press('Enter');
  await p.waitForFunction(() => Object.values(__store.boardels).some((e) => e.label === 'Steps'));
  console.log(
    'a group is made at once and named in place',
    await p.evaluate(() =>
      Object.values(__store.boardels)
        .find((e) => e.type === 'group')
        .members.join(' '),
    ),
  );
  await settle(p);

  // ---------- a new page ----------
  await p.keyboard.press('Escape');
  await pick('a', 'b', 'c');
  await tool('pageadd');
  await p.waitForFunction(
    () => /p(?!1$)\w+$/.test(location.hash) && document.querySelector('#view .drag[data-id="b"]'),
  );
  await settle(p);
  if (process.env.SHOT) await p.screenshot({ path: process.env.SHOT + '-many3.png' });
  console.log(
    'a new page opens with the same notes, their link and their shape',
    await p.evaluate(() => [
      Object.values(__store.pages).find((x) => x.name !== 'Ideas').name,
      [...document.querySelectorAll('#view .drag')].map((g) => g.dataset.id).join(' '),
      document.querySelectorAll('#view .bedge').length,
      Object.values(__store.boardels).filter((e) => e.type === 'note').length,
      Object.values(__store.layout || {})
        .filter((l) => ['a', 'b', 'c'].includes(l.item))
        .map((l) => l.x + ',' + l.y)
        .join(' '),
    ]),
  );
  console.log('and they stay on the first', (await rec('a')).container);

  // ---------- Undo, and a summary ----------
  await p.click('#toast button');
  await p.waitForFunction(
    () => Object.keys(__store.pages).length === 1 && Object.keys(__store.layout || {}).length === 0,
  );
  await p.waitForSelector('#view .drag[data-id="far"]');
  console.log(
    'one Undo takes the page away, and the first one is back',
    await p.$$eval('#view .drag', (l) => l.length),
  );
  await settle(p);
  await p.keyboard.press('Escape');
  await pick('a', 'c');
  await tool('summary');
  await p.waitForFunction(() => Object.values(__store.boardels).some((e) => e.der));
  console.log(
    'a summary is one note by Claude, linked to what it is from, not checked',
    await p.evaluate(() => {
      const [id, n] = Object.entries(__store.boardels).find(([, e]) => e.der),
        to = Object.values(__store.boardels).filter((e) => e.type === 'link' && e.from === id);
      return [n.by, n.der.from.join(' '), n.der.state, to.map((l) => l.to).join(' ')];
    }),
  );
  await settle(p);

  // ---------- a phone ----------
  await p.setViewportSize({ width: 390, height: 844 });
  await settle(p);
  await p.keyboard.press('Escape');
  await pick('a', 'b');
  console.log(
    'on a phone the sign has them',
    await p.$$eval('#tkSign span, #tkSign button', (l) => l.map((x) => x.textContent).join(' | ')),
    await p.$$eval('#tkMany', (l) => l.length),
  );
  await p.click('#tkSign button:text-is("Tools")');
  await settle(p);
  if (process.env.SHOT) await p.screenshot({ path: process.env.SHOT + '-many4.png' });
  console.log('Tools lists', await p.$$eval('#tkStrip .tk-chip', (l) => l.length));

  console.log('errors', errs.length ? errs.join(' | ') : 'none');
  await b.close();
})();
