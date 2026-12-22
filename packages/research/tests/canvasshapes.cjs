// Canvas, shapes: made from the dock, dragged into place, given to a note, linked, resized, and kept without words.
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
      a: note('Plain', 340, 120, { hl: true, hlc: '#FDE68A' }),
      t: note('Tri', 640, 120, { shape: 'triangle' }),
      l: { topic: 't1', type: 'link', container: 'c0', from: 'a', to: 't', name: '' },
    };
    S.pages = { p1: { topic: 't1', name: 'Ideas', containers: ['c0'], at: 1 } };
    ['containers', 'boardels', 'pages'].forEach(__emit);
  });
  await p.waitForFunction(
    () => {
      if (document.querySelector('#view svg.board .drag[data-id="t"]')) return true;
      location.hash = '#pages-tt1-pp1';
      return false;
    },
    null,
    { polling: 500 },
  );
  await settle(p);
  const rec = (id) => p.evaluate((i) => __store.boardels[i], id);
  const made = (k) =>
    p.evaluate(
      (s) =>
        Object.values(__store.boardels)
          .filter((e) => e.shape === s)
          .map((e) => e.text),
      k,
    );

  // ---------- drawing ----------
  console.log(
    'a shape is drawn as its outline, and the box of the note is unseen',
    await p.$eval('#view .drag[data-id="t"]', (g) => [
      g.dataset.shape,
      g.querySelectorAll('.shp').length,
      getComputedStyle(g.querySelector('rect')).opacity,
    ]),
  );

  // ---------- from the dock ----------
  await p.keyboard.press('s');
  console.log(
    'S lists the shapes',
    await p.$$eval('#tkStrip .tk-chip', (l) => l.map((x) => x.getAttribute('aria-label')).join(', ')),
  );
  if (process.env.SHOT) await p.screenshot({ path: process.env.SHOT + '-shapes1.png' });
  await p.click('#tkStrip [data-tool="diamond"]');
  await p.waitForSelector('#view .drag.editing');
  await p.keyboard.type('Ready?');
  await p.keyboard.press('Control+Enter');
  await p.waitForFunction(() => Object.values(__store.boardels).some((e) => e.shape === 'diamond'));
  console.log('one press makes it, ready for its words', await made('diamond'));
  await settle(p);
  await p.keyboard.press('Escape');

  // ---------- a drag, and a shape without words ----------
  await p.click('#tkDockShapes');
  const c = await (await p.$('#tkStrip [data-tool="ellipse"]')).boundingBox();
  await p.mouse.move(c.x + c.width / 2, c.y + 10);
  await p.mouse.down();
  await p.mouse.move(300, 500, { steps: 6 });
  console.log('a drag carries its outline', await p.$$eval('#tkGhost.tk-ghoston svg path', (l) => l.length));
  await p.mouse.up();
  await p.waitForSelector('#view .drag.editing');
  await p.keyboard.press('Escape');
  await p.waitForFunction(() => Object.values(__store.boardels).some((e) => e.shape === 'ellipse'));
  await settle(p);
  console.log('a shape stays without words', await made('ellipse'));

  // ---------- a note becomes a shape ----------
  await p.keyboard.press('Escape');
  await p.click('#view .drag[data-id="a"]');
  await p.click('[aria-label="More actions"]:visible');
  await p.click('.tk-chip[aria-label="Shape"]');
  await p.click('#tkStrip [data-tool="hexagon"]');
  await p.waitForFunction(() => __store.boardels.a.shape === 'hexagon');
  await settle(p);
  const a = await rec('a');
  console.log('a note becomes a shape and keeps the rest', a.text, a.hlc, a.w, a.h);
  if (process.env.SHOT) await p.screenshot({ path: process.env.SHOT + '-shapes2.png' });

  // ---------- links and size ----------
  const gap = () =>
    p.evaluate(() => {
      const box = document.querySelector('#view .drag[data-id="t"]').__data || __store.boardels.t,
        d = document.querySelector('#view .edge path, #view path.edge, #view [data-id="l"] path').getAttribute('d'),
        n = d.match(/-?[\d.]+/g).map(Number);
      return [Math.round(n[n.length - 2] - box.x), Math.round(n[n.length - 1] - box.y)];
    });
  console.log('a link ends on the side of a triangle, not on its box', await gap());
  const g = await (await p.$('#view .drag[data-id="t"] .shp')).boundingBox();
  await p.mouse.move(g.x + g.width / 2, g.y + g.height);
  await p.mouse.down();
  await p.mouse.move(g.x + g.width / 2, g.y + g.height + 60, { steps: 5 });
  const live = await (await p.$('#view .drag[data-id="t"] .shp')).boundingBox();
  await p.mouse.up();
  await p.waitForFunction(() => __store.boardels.t.h > 100);
  console.log('the outline follows a resize', live.height > g.height + 30);

  // ---------- Undo ----------
  await settle(p);
  await p.keyboard.press('Control+z');
  await p.waitForFunction(() => __store.boardels.t.h === 100);
  await p.keyboard.press('Control+z');
  await p.waitForFunction(() => !__store.boardels.a.shape);
  console.log('one Undo each', (await rec('a')).text);

  // ---------- other views ----------
  await p.keyboard.press('Escape');
  await p.locator('.tk-segbtn', { hasText: 'Outline' }).click();
  await p.waitForSelector('#view :text("no words")');
  console.log(
    'an outline names a shape without words',
    await p.textContent('#view li.olNote:has(:text("no words")) .olLabel'),
  );

  console.log('errors', errs.length ? errs.join(' | ') : 'none');
  await b.close();
})();
