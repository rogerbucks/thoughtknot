// spec/36 resizing a note takes in or lets go of notes. In a switched workspace, dragging a note's edge outward takes
// in the notes whose middle it now surrounds, outlined while dragging. Shrinking lets go of what it held inside its
// old edges, which stays on the page. The size and the links are one change with one Undo.
const OUT = require('./pw.cjs').out;
const { chromium, loaded, settle } = require('./pw.cjs');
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
  const p = await b.newPage({ viewport: { width: 1400, height: 900 } });
  p.on('pageerror', (e) => errs.push(e.message));
  await p.addInitScript(() => localStorage.setItem('rb.guide', '1'));
  await p.goto('file://' + OUT + '/index.html#overview');
  await loaded(p);
  await p.evaluate(() => {
    const S = __store,
      note = (text, x, y, w, h) => ({ topic: 't1', type: 'note', container: 'c0', text, x, y, w, h });
    S.topics.t1.ctnLinks = true;
    S.containers = { c0: { topic: 't1', name: 'Ideas', kind: 'board', filter: {} } };
    S.boardels = {
      plan: note('Event plan', 100, 100, 300, 200),
      venue: note('Book venue', 470, 150, 120, 60),
      far: note('Far away', 900, 500, 120, 60),
    };
    S.pages = { p1: { topic: 't1', name: 'Ideas', containers: ['c0'], at: 1 } };
    ['topics', 'containers', 'boardels', 'pages'].forEach(__emit);
  });
  await p.waitForFunction(
    () => {
      if (document.querySelector('#view svg.board .drag[data-id="plan"]')) return true;
      location.hash = '#pages-tt1-pp1';
      return false;
    },
    null,
    { polling: 500 },
  );
  await settle(p);
  const kids = () => p.evaluate(() => __parts.kids('plan').join(',') || 'none');
  const edge = async () => {
    const r = await p.locator('#view svg.board .drag[data-id="plan"] rect').first().boundingBox();
    return { x: r.x + r.width - 2, y: r.y + r.height / 2, scale: r.width / 300 };
  };
  // 1. growing outlines what will join, then takes it in
  let e = await edge();
  await p.mouse.move(e.x, e.y);
  await p.mouse.down();
  await p.mouse.move(e.x + 120 * e.scale, e.y, { steps: 6 });
  await p.mouse.move(e.x + 220 * e.scale, e.y, { steps: 6 });
  console.log('outlined while dragging', await p.locator('#view g.guides rect.gjoin').count(), 'to join');
  await p.mouse.up();
  await p.waitForFunction(() => __parts.kids('plan').length > 0);
  console.log('grown: holds', await kids(), '· far stays out');
  // 2. shrinking lets go of what it held, which stays on the page
  await settle(p);
  e = await edge();
  await p.mouse.move(e.x, e.y);
  await p.mouse.down();
  await p.mouse.move(e.x - 120 * e.scale, e.y, { steps: 6 });
  await p.mouse.move(e.x - 220 * e.scale, e.y, { steps: 6 });
  console.log('outlined while dragging', await p.locator('#view g.guides rect.gleave').count(), 'to leave');
  await p.mouse.up();
  await p.waitForFunction(() => __parts.kids('plan').length === 0);
  console.log(
    'shrunk: holds',
    await kids(),
    '· venue still on the page',
    await p.evaluate(() => !!__store.boardels.venue),
  );
  // 3. one Undo puts back the size and the note it let go
  const w = await p.evaluate(() => __store.boardels.plan.w);
  await p.keyboard.press('Control+z');
  await p.waitForFunction((w) => __store.boardels.plan.w !== w && __parts.kids('plan').length > 0, w);
  console.log(
    'after Undo: holds',
    await kids(),
    '· wider again',
    (await p.evaluate(() => __store.boardels.plan.w)) > w,
  );
  // 4. a note with pictures of its own takes in a picture and a note in one go
  await p.evaluate(() => {
    const S = __store.boardels,
      svg = '<svg xmlns="http://www.w3.org/2000/svg" width="60" height="40"><rect width="60" height="40"/></svg>',
      at = { topic: 't1', container: 'c0' };
    S.plan = { ...S.plan, body: [{ id: 'bk1', t: 'sketch', h: 0.5, on: { x: 0, y: 0, w: 60 }, s: [] }] };
    S.extra = { ...at, type: 'note', text: 'Order food', x: S.plan.x + S.plan.w + 40, y: 120, w: 100, h: 50 };
    S.pic = {
      ...at,
      type: 'image',
      svg,
      nw: 60,
      nh: 40,
      w: 60,
      h: 40,
      name: 'Hall',
      x: S.plan.x + S.plan.w + 40,
      y: 220,
    };
    __emit('boardels');
  });
  await p.waitForFunction(() => document.querySelector('#view svg.board .drag[data-id="extra"]'));
  await settle(p);
  // the right-hand grip, clear of the link dot in the middle of the side
  const grip = await p
    .locator('#view svg.board .drag[data-id="plan"] .rsz[data-edge="r"]')
    .first()
    .evaluate((el) => {
      const h = el.getBoundingClientRect();
      return { x: h.x + h.width / 2, y: h.y + h.height / 5, scale: e0() };
      function e0() {
        const r = el.closest('.drag').querySelector('rect').getBoundingClientRect();
        return r.width / __store.boardels.plan.w;
      }
    });
  await p.mouse.move(grip.x, grip.y);
  await p.mouse.down();
  await p.mouse.move(grip.x + 100 * grip.scale, grip.y, { steps: 6 });
  await p.mouse.move(grip.x + 200 * grip.scale, grip.y, { steps: 6 });
  await p.mouse.up();
  await settle(p);
  await p.waitForFunction(() => __parts.kids('plan').indexOf('extra') >= 0);
  console.log(
    'with pictures: holds',
    await kids(),
    '· picture inside',
    await p.evaluate(() => (__store.boardels.plan.body || []).some((x) => x.name === 'Hall')),
  );
  console.log('errors', errs.join(' | ') || 'none');
  await b.close();
})();
