// The canvas by keyboard alone: Tab to a box, arrow keys from box to box, Space to pick, Enter to edit, and a mouse
// keeps its own ways.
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
  const p = await b.newPage({ viewport: { width: 1280, height: 800 } });
  const errs = [];
  p.on('pageerror', (e) => errs.push(e.message));
  p.on('console', (m) => {
    if (m.type() === 'error') errs.push(m.text());
  });
  await p.addInitScript(() => localStorage.setItem('rb.guide', '1'));
  await p.goto('file://' + OUT + '/index.html#overview');
  await loaded(p);
  await p.evaluate(() => {
    const S = __store,
      el = (type, x, y, more) => Object.assign({ topic: 't1', type, container: 'c0', x, y }, more),
      svg = '<svg xmlns="http://www.w3.org/2000/svg" width="200" height="100"><rect width="200" height="100"/></svg>';
    S.containers = { c0: { topic: 't1', name: 'Ideas', kind: 'board', filter: {} } };
    S.boardels = {
      a: el('note', 40, 80, { text: 'First' }),
      b: el('note', 340, 80, { text: 'Right of first' }),
      c: el('note', 40, 260, { text: 'Below first' }),
      pic: el('image', 340, 260, { svg, name: 'Chart', w: 200, h: 100 }),
      far: el('note', 340, 2400, { text: 'Far down' }),
      l1: { topic: 't1', type: 'link', container: 'c0', from: 'a', to: 'pic', label: 'shows' },
    };
    S.layout = { t1_c0_i1: { topic: 't1', item: 'i1', container: 'c0', x: 640, y: 80 } };
    S.pages = { p1: { topic: 't1', name: 'Ideas', containers: ['c0'], at: 1 } };
    ['containers', 'boardels', 'layout', 'pages'].forEach(__emit);
  });
  await p.waitForFunction(
    () => {
      if (document.querySelector('#view svg.board .drag[data-id="c"]')) return true;
      location.hash = '#pages-tt1-pp1';
      return false;
    },
    null,
    { polling: 500 },
  );
  await settle(p);
  // what has the focus: its id and name, or its words
  const on = () =>
    p.evaluate(() => {
      const a = document.activeElement;
      return (a.dataset.id ? a.dataset.id + ' = ' : '') + (a.getAttribute('aria-label') || a.tagName);
    });
  const keys = async (...list) => {
    for (const k of list) {
      await p.keyboard.press(k);
      await settle(p);
    }
    return on();
  };
  const place = (id) => p.evaluate((i) => __cpl.place(i).join(), id);

  console.log(
    'the canvas has one stop for its boxes',
    await p.$$eval('#view .drag[tabindex="0"]', (l) => l.map((g) => g.dataset.id).join()),
  );
  const reach = async (sel) => {
    for (let i = 0; i < 80; i++) {
      await p.keyboard.press('Tab');
      if (await p.evaluate((s) => document.activeElement.matches(s), sel)) return on();
    }
    return 'never';
  };
  console.log('Tab reaches the line of a picture:', await reach('#view .bedge'));
  console.log('Tab reaches a box:', await reach('#view .drag'));
  console.log('right:', await keys('ArrowRight'));
  console.log('right again:', await keys('ArrowRight'));
  console.log('Home:', await keys('Home'));
  console.log('down:', await keys('ArrowDown'));
  console.log('right:', await keys('ArrowRight'));
  console.log('End, which was off the screen:', await keys('End'));
  console.log(
    'it is in view',
    await p.evaluate(() => {
      const r = document.querySelector('#view .drag[data-id="far"]').getBoundingClientRect();
      return r.top > 0 && r.bottom < innerHeight;
    }),
  );
  console.log('next to last, by PageUp:', await keys('PageUp'));

  console.log('Space picks:', await keys('Home', 'Space'));
  console.log('the arrow keys move it now:', await keys('ArrowDown'), '·', await place('a'));
  console.log('Tab goes to its actions:', await keys('Tab'));
  console.log('the next one:', await keys('ArrowRight'));
  console.log('Escape goes back to the note:', await keys('Escape'));
  console.log('Escape lets it go:', await keys('Escape'));
  console.log('Shift+Space adds one by one:', await keys('Shift+Space', 'PageDown', 'Shift+Space'));
  console.log('picked', await p.$$eval('#view .drag.msel', (l) => l.map((g) => g.dataset.id).join()));
  console.log('Tab goes to the bar for several:', await keys('Tab'));
  await keys('Escape', 'Escape');

  await keys('Home', 'Enter');
  await p.waitForSelector('[contenteditable="true"]');
  console.log('Enter opens the note to edit', await p.$eval('[contenteditable="true"]', (e) => e.textContent.trim()));
  await keys('Escape', 'Escape');
  console.log('then the keyboard is back on it:', await on());

  // linking: L, then Enter on each of the two
  await p.keyboard.press('l');
  console.log('L, then Enter on the first:', await keys('Enter'));
  await keys('ArrowDown', 'Enter');
  await p.waitForSelector('#f_label');
  await p.keyboard.type('leads to');
  await p.keyboard.press('Enter');
  await p.waitForFunction(() => Object.values(__store.boardels).some((e) => e.label === 'leads to'));
  await settle(p);
  console.log(
    'the link made',
    await p.evaluate(() => {
      const l = Object.values(__store.boardels).find((e) => e.label === 'leads to');
      return l.from + ' to ' + l.to;
    }),
  );

  // a mouse: Space held still moves the canvas, and does not pick
  const r = await p.evaluate(() => {
    const q = document.querySelector('#view .drag[data-id="a"]').getBoundingClientRect();
    return { x: q.left + 20, y: q.top + 12 };
  });
  await p.mouse.click(r.x, r.y);
  await settle(p);
  await keys('Escape', 'Escape');
  await p.keyboard.press('Space');
  await settle(p);
  console.log(
    'after a click, Space picks nothing',
    await p.$$eval('#view .drag.sel,#view .drag.msel', (l) => l.length),
  );
  console.log('errors', errs.length, errs.join(' | ').slice(0, 300));
  await b.close();
})();
