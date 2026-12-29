// Canvas, the gap magnet: a dragged box snaps to the middle of the gap between two neighbours.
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
      note = (text, x, y) => ({ topic: 't1', type: 'note', container: 'c0', text, x, y, w: 190, h: 60 });
    S.containers = { c0: { topic: 't1', name: 'Ideas', kind: 'board', filter: {} } };
    S.boardels = {
      p: note('Parent', 700, 60),
      b: note('Left child', 100, 220),
      c: note('Right child', 400, 220),
      f: note('One', 40, 440),
      g: note('Two', 300, 440),
      h: note('Three', 640, 440),
      u: note('Top', 900, 200),
      v: note('Bottom', 900, 440),
    };
    S.pages = { p1: { topic: 't1', name: 'Ideas', containers: ['c0'], at: 1 } };
    ['containers', 'boardels', 'pages'].forEach(__emit);
  });
  await p.waitForFunction(
    () => {
      if (document.querySelector('#view svg.board .drag[data-id="v"]')) return true;
      location.hash = '#pages-tt1-pp1';
      return false;
    },
    null,
    { polling: 500 },
  );
  await settle(p);

  const at = (id) =>
    p.$eval(`#view .drag[data-id="${id}"] rect`, (g) => {
      const r = g.getBoundingClientRect();
      return { x: r.left + 60, y: r.top + 12 };
    });
  // the place the page holds: its own layout, or the board's place (spec/36)
  const place = (id) => p.evaluate((i) => __cpl.place(i), id);
  const zoom = await p.$eval('#view svg.board', (s) => s.getScreenCTM().a);
  // drags the parent so it would land at x, y, and tells which lines show just before the drop
  const to = async (x, y, key) => {
    const [x0, y0] = await place('p'),
      q = await at('p');
    if (key) await p.keyboard.down(key);
    await p.mouse.move(q.x, q.y);
    await p.mouse.down();
    await p.mouse.move(q.x + 20, q.y + 20);
    await p.mouse.move(q.x + (x - x0) * zoom, q.y + (y - y0) * zoom, { steps: 3 });
    const lines = await p.$$eval('#view .guides .guide', (l) =>
      l.map((e) => ['x1', 'y1', 'x2', 'y2'].map((k) => Math.round(+e.getAttribute(k))).join()),
    );
    await p.mouse.up();
    if (key) await p.keyboard.up(key);
    await p.waitForFunction(([a, b]) => __cpl.place('p').join() !== a + ',' + b, [x0, y0]);
    await settle(p);
    return lines;
  };
  // the gap runs from 290 to 400, so a parent 190 wide is in the middle at 250
  let lines = await to(254, 63);
  console.log('a parent snaps to the middle of the gap below it', (await place('p'))[0]);
  console.log('a bar shows the gap', lines.includes('290,250,400,250'));
  await to(247, 90);
  console.log('from the other side too', (await place('p'))[0]);
  await to(254, 60, 'ControlOrMeta');
  console.log('Ctrl places it exactly', (await place('p'))[0]);
  // the middle between One and Three is 435, but Two stands there
  await to(342, 340);
  console.log('a box in the gap takes the magnet away', (await place('p'))[0]);
  await to(472, 340);
  console.log('its own two gaps have one each', (await place('p'))[0]);
  // the gap between Top and Bottom runs from 260 to 440, so its middle is 350
  lines = await to(680, 324);
  console.log('beside two boxes in a column', (await place('p'))[1], lines.includes('995,260,995,440'));

  // a small gap, 30 wide, with a note below. In the middle, the dragged note also lines up with the edge of another one.
  await p.evaluate(() => {
    const note = (text, x, y, w, h) => ({ topic: 't1', type: 'note', container: 'c0', text, x, y, w, h });
    __store.boardels = {
      p: note('Test this out', 143, 600, 190, 44),
      req: note('Requirements', 0, 210, 230, 110),
      des: note('Design', 260, 210, 230, 110),
      git: note('GitHub stays the record', 340, 390, 230, 90),
    };
    __emit('boardels');
  });
  await p.waitForFunction(() => document.querySelector('#view .drag[data-id="git"]'));
  await settle(p);
  const middle = [];
  for (const x of [153, 147, 141, 159, 150]) {
    lines = await to(x, 590 + middle.length);
    middle.push((await place('p'))[0] + (lines.includes('230,265,260,265') ? ' bar' : ' no bar'));
  }
  console.log('in a small gap the middle wins, and shows', middle.join(', '));
  await to(135, 620);
  const left = (await place('p'))[0];
  await to(165, 630);
  console.log('the edges of the gap still have their own magnets', left, (await place('p'))[0]);

  console.log('errors', errs.length ? errs.join(' | ') : 'none');
  await b.close();
})();
