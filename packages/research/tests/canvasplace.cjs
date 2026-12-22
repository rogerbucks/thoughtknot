// Canvas, placing a new note: the button puts it in the middle of the view, a drag puts it where it is dropped.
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

  const count = () => p.evaluate(() => Object.keys(__store.boardels).length);
  const editing = () => p.$$eval('#dlg[open] #tkNote.tk-npfresh', (l) => l.length);
  const type = async (text) => {
    await p.waitForSelector('#tkNote.tk-npfresh');
    await p.keyboard.type(text);
    await p.keyboard.press('Control+Enter');
    await p.waitForFunction((t) => Object.values(__store.boardels).some((e) => e.text === t), text);
    await settle(p);
  };
  // where a note is on the screen, and how far its middle is from the middle of the view
  const off = (text) =>
    p.evaluate((t) => {
      const g = [...document.querySelectorAll('#view .drag')].find((x) => x.textContent.includes(t)),
        r = g.querySelector('rect').getBoundingClientRect(),
        w = document.querySelector('#view .boardwrap').getBoundingClientRect();
      return {
        x: r.left + r.width / 2 - w.left - w.width / 2,
        y: r.top + r.height / 2 - w.top - w.height / 2,
        inside: r.left >= w.left && r.right <= w.right && r.top >= w.top && r.bottom <= w.bottom,
      };
    }, text);
  const middle = (o) => Math.abs(o.x) < 20 && Math.abs(o.y) < 40;

  // ---------- a click on empty canvas ----------
  const n0 = await count();
  await p.mouse.click(1000, 600);
  await settle(p);
  console.log('a click on empty canvas adds nothing', (await count()) === n0, await editing());

  // ---------- the button and N ----------
  await p.$eval('#view .boardwrap', (w) => {
    w.scrollLeft += 300;
    w.scrollTop += 420;
  });
  await settle(p);
  await p.click('#tkDockNote');
  await type('From the button');
  console.log('the Note button adds one in the middle of the view', middle(await off('From the button')));
  await p.keyboard.press('Escape');
  await p.keyboard.press('n');
  await type('From the key');
  const k = await off('From the key');
  console.log('N adds the next one beside it, still in view', !middle(k), k.inside);

  // ---------- a drag from the button ----------
  await p.keyboard.press('Escape');
  const carry = async (x, y) => {
    await settle(p);
    const b = await (await p.$('#tkDockNote')).boundingBox();
    await p.mouse.move(b.x + b.width / 2, b.y + b.height / 2);
    await p.mouse.down();
    await p.mouse.move(x, y, { steps: 6 });
  };
  await carry(300, 200);
  console.log('a drag from the button carries a note along', await p.$$eval('#tkGhost.tk-ghoston', (l) => l.length));
  if (process.env.SHOT) await p.screenshot({ path: process.env.SHOT + '-place.png' });
  await p.mouse.up();
  await type('Dropped');
  const at = await p.evaluate(() => {
    const g = [...document.querySelectorAll('#view .drag')].find((x) => x.textContent.includes('Dropped')),
      r = g.querySelector('rect').getBoundingClientRect();
    return Math.abs(r.left + r.width / 2 - 300) < 6 && r.top < 200 && r.bottom > 200;
  });
  console.log('and opens it where it is dropped', at, await p.$$eval('#tkGhost', (l) => l.length));
  const n1 = await count();
  await carry(300, 500);
  await p.keyboard.press('Escape');
  await p.mouse.up();
  await settle(p);
  console.log(
    'Escape puts it back',
    (await count()) === n1,
    await editing(),
    await p.$$eval('#tkGhost', (l) => l.length),
  );
  await carry(600, 20);
  await p.mouse.up();
  await settle(p);
  console.log('so does a drop outside the canvas', (await count()) === n1, await editing());

  console.log('errors', errs.length ? errs.join(' | ') : 'none');
  await b.close();
})();
