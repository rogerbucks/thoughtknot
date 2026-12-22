// Canvas, the right button: hold it for the menu, drag it for the opposite of the chosen tool.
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
    S.boardels = { a: note('First', 340, 200), b: note('Second', 640, 200), far: note('Away', 340, 440) };
    S.pages = { p1: { topic: 't1', name: 'Ideas', containers: ['c0'], at: 1 } };
    ['containers', 'boardels', 'pages'].forEach(__emit);
  });
  await p.waitForFunction(
    () => {
      if (document.querySelector('#view svg.board .drag[data-id="b"]')) return true;
      location.hash = '#pages-tt1-pp1';
      return false;
    },
    null,
    { polling: 500 },
  );
  await settle(p);

  const seen = (id) =>
    p.$eval(`#view .drag[data-id="${id}"] rect`, (g) => {
      const r = g.getBoundingClientRect();
      return { x: Math.round(r.left), y: Math.round(r.top) };
    });
  const near = (v, w) => Math.abs(v - w) <= 2;
  const right = async (x, y, dx, dy) => {
    await p.mouse.move(x, y);
    await p.mouse.down({ button: 'right' });
    await p.mouse.move(x + dx / 2, y + dy / 2, { steps: 3 });
    await p.mouse.move(x + dx, y + dy, { steps: 3 });
    await p.mouse.up({ button: 'right' });
    await settle(p);
  };
  const store = () => p.evaluate(() => JSON.stringify(__store.boardels));
  const picked = () => p.$$eval('#view .drag.msel', (l) => l.map((g) => g.getAttribute('data-id')).join());
  const menu = () => p.evaluate(() => !!document.querySelector('#tkRing,#ctxmenu'));
  const label = () => p.$eval('#tkRing', (e) => e.getAttribute('aria-label'));
  const tool = async (name) => {
    await p.keyboard.press('v');
    await p.click(`#tkStrip [aria-label="${name}"]`);
    await settle(p);
  };
  const before = await store();

  // ---------- Select is on: a right drag moves the canvas ----------
  let a0 = await seen('a');
  await right(a0.x + 60, a0.y + 200, 120, 70);
  let a1 = await seen('a');
  console.log('with Select on, a right drag moves the canvas', near(a1.x - a0.x, 120) && near(a1.y - a0.y, 70));
  await right(a1.x + 60, a1.y + 20, -120, -70);
  a0 = await seen('a');
  console.log('also when it starts on a note', near(a1.x - a0.x, 120) && near(a1.y - a0.y, 70));
  console.log(
    'nothing is picked, no menu opens and no note moves',
    await picked(),
    await menu(),
    before === (await store()),
  );

  // ---------- held still: the menu ----------
  await p.mouse.move(a0.x + 60, a0.y + 20);
  await p.mouse.down({ button: 'right' });
  console.log('the menu waits for a long press', await menu());
  await p.waitForSelector('#tkRing');
  await p.mouse.up({ button: 'right' });
  await settle(p);
  console.log('held on a note, its menu opens and stays', await label());
  await p.keyboard.press('Escape');
  await p.keyboard.press('Escape');
  await p.mouse.move(a0.x + 60, a0.y + 160);
  await p.mouse.down({ button: 'right' });
  await p.waitForSelector('#tkRing');
  await p.mouse.up({ button: 'right' });
  console.log('held on empty space, the tools open', await label());
  await p.keyboard.press('Escape');

  // ---------- a pause before the drag ----------
  const holdDrag = async (button, x, y, dx, dy) => {
    await p.mouse.move(x, y);
    await p.mouse.down({ button });
    await p.waitForSelector('#tkRing');
    await p.mouse.move(x + dx, y + dy, { steps: 6 });
    await p.mouse.up({ button });
    await settle(p);
  };
  await holdDrag('right', a0.x + 60, a0.y + 160, 120, 70);
  a1 = await seen('a');
  console.log(
    'a drag after the menu has opened closes it and moves the canvas',
    near(a1.x - a0.x, 120) && near(a1.y - a0.y, 70),
    await menu(),
  );
  await right(a1.x + 60, a1.y + 160, -120, -70);
  a0 = await seen('a');

  // ---------- the main button held still ----------
  const hold = async (x, y) => {
    await p.mouse.move(x, y);
    await p.mouse.down();
    await p.waitForSelector('#tkRing');
    const name = await label();
    await p.mouse.up();
    await settle(p);
    return name;
  };
  console.log('the main button held on a note opens its menu', await hold(a0.x + 60, a0.y + 20), await menu());
  await p.keyboard.press('Escape');
  await p.keyboard.press('Escape');
  console.log('held on empty space, it opens the tools', await hold(a0.x + 60, a0.y + 160), await menu());
  await p.keyboard.press('Escape');
  console.log('and adds no note', before === (await store()), await p.$$eval('#view .drag.editing', (l) => l.length));
  const far0 = await seen('far');
  await holdDrag('left', far0.x + 60, far0.y + 20, 0, 60);
  const far1 = await seen('far');
  console.log('a drag after that menu moves the note', near(far1.y - far0.y, 60), await menu());
  await p.evaluate((was) => {
    __store.boardels = JSON.parse(was);
    __emit('boardels');
  }, before);
  await p.keyboard.press('Escape');
  await settle(p);
  a0 = await seen('a');

  // ---------- a quick right click ----------
  // a quick click must leave no wait behind, or a menu would open later
  await p.evaluate(() => {
    window.__waits = 0;
    const set = window.setTimeout,
      clear = window.clearTimeout,
      mine = new Set();
    window.setTimeout = (f, ms, ...r) => {
      const t = set(f, ms, ...r);
      if (ms === 550) {
        window.__began = true;
        window.__waits = mine.add(t).size;
      }
      return t;
    };
    window.clearTimeout = (t) => {
      if (mine.delete(t)) window.__waits = mine.size;
      clear(t);
    };
    window.addEventListener('contextmenu', (e) => (window.__native = !e.defaultPrevented));
  });
  await p.mouse.click(a0.x + 60, a0.y + 20, { button: 'right' });
  await settle(p);
  console.log(
    'a quick right click does nothing',
    await p.evaluate(() => window.__began && window.__waits === 0 && !window.__native),
    await menu(),
    before === (await store()),
  );
  await p.keyboard.down('Control');
  await p.mouse.click(a0.x + 60, a0.y + 20, { button: 'right' });
  await p.keyboard.up('Control');
  console.log('with Ctrl held, a click opens the menu at once', await menu());
  await p.keyboard.press('Escape');

  await settle(p);
  await p.keyboard.press('Shift+F10');
  await p.waitForSelector('#tkRing');
  const ofBox = await label();
  await p.keyboard.press('Escape');
  await p.mouse.click(a0.x + 60, a0.y + 160);
  await p.waitForFunction(() => !document.querySelector('#view .drag.sel'));
  await p.keyboard.press('Shift+F10');
  await p.waitForSelector('#tkRing');
  console.log('Shift+F10 opens it for the selected note, and for the canvas', ofBox, await label());
  await p.keyboard.press('Escape');

  // ---------- Pan is on: a right drag picks boxes ----------
  await tool('Pan');
  await right(a0.x - 30, a0.y - 30, 560, 120);
  console.log('with Pan on, a right drag picks boxes', await picked());
  console.log('Pan stays on', await p.$eval('#tkDockPointer', (e) => e.getAttribute('aria-label')));
  const a2 = await seen('a');
  console.log('and the canvas stays put', near(a2.x, a0.x) && near(a2.y, a0.y));
  await p.mouse.move(a0.x + 60, a0.y + 160);
  await p.mouse.down();
  await p.mouse.move(a0.x + 100, a0.y + 190, { steps: 4 });
  await p.mouse.up();
  await settle(p);
  a1 = await seen('a');
  console.log('the main button still moves the canvas', near(a1.x - a0.x, 40) && near(a1.y - a0.y, 30));
  console.log('no note was changed', before === (await store()));

  // ---------- while typing ----------
  await tool('Select');
  await p.keyboard.press('Escape');
  await p.mouse.dblclick(a1.x + 60, a1.y + 20);
  await p.waitForSelector('#view .drag.editing');
  await p.keyboard.type('Changed');
  await p.mouse.click(a1.x + 60, a1.y + 200, { button: 'right' });
  await p.waitForFunction(() => __store.boardels.a.text === 'Changed');
  await settle(p);
  console.log('a right press beside a note being typed in saves it and opens no menu', !(await menu()));

  console.log('errors', errs.length ? errs.join(' | ') : 'none');
  await b.close();
})();
