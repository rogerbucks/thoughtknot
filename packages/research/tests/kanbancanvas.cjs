// spec/06 Kanban as a view, and its cards on the canvas. A page led by a Kanban opens as Kanban. On Canvas the cards
// are boxes you can move. A move saves a layout of that page and never changes the card's stage. Each move has Undo.
const { chromium, out: OUT, settle } = require('./pw.cjs');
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
  const p = await b.newPage({ viewport: { width: 1280, height: 900 } });
  p.on('pageerror', (e) => errs.push(e.message));
  await p.goto('file://' + OUT + '/index.html#pages');
  await p.waitForFunction(() => window.__store && window.__emit);
  await p.evaluate(() => {
    const S = __store;
    S.containers = { k2: { topic: 't1', name: 'Backlog', kind: 'kanban', filter: {} } };
    S.pages = { p1: { topic: 't1', name: 'Work', containers: ['k2'], at: 1 } };
    S.plans = {
      pl1: { topic: 't1', action: 'Parts', stage: 'Backlog', pri: 'High', tags: ['model'] },
      pl2: { topic: 't1', action: 'Tables', stage: 'Next', pri: 'Low' },
    };
    ['containers', 'pages', 'plans'].forEach(__emit);
  });
  await p.waitForSelector('.kcard[data-id="pl2"]');
  await settle(p);
  const modes = () =>
    p.evaluate(() =>
      [...document.querySelectorAll('.pmodes button')]
        .map((x) => x.textContent.trim() + (x.getAttribute('aria-pressed') === 'true' ? '*' : ''))
        .join(', '),
    );
  // 1. a page led by a Kanban opens as Kanban, and Kanban is one of its views
  console.log('opens as', await p.evaluate(() => __kbc.mode('p1')), '|', await modes());
  // 2. on Canvas the cards are boxes, laid out by stage until moved
  await p.evaluate(() => __kbc.setMode('p1', 'whiteboard'));
  await p.waitForSelector('.kbcCard[data-id="pl1"]');
  await settle(p);
  const at = (id) =>
    p.evaluate((id) => {
      const c = document.querySelector('.kbcCard[data-id="' + id + '"]');
      return c.style.left + ' ' + c.style.top;
    }, id);
  console.log('canvas', await at('pl1'), '|', await at('pl2'));
  // 3. dragging a box saves its place on this page; its stage stays
  const box = await (await p.$('.kbcCard[data-id="pl1"]')).boundingBox();
  await p.mouse.move(box.x + 30, box.y + 30);
  await p.mouse.down();
  await p.mouse.move(box.x + 130, box.y + 80, { steps: 5 });
  await p.mouse.up();
  await p.waitForFunction(() => __store.layouts && __store.layouts['lo-p1-canvas-pl1']);
  await settle(p);
  const lo = () =>
    p.evaluate(() => {
      const r = (__store.layouts || {})['lo-p1-canvas-pl1'];
      return r ? r.x + ',' + r.y + ' ' + r.el.c : 'none';
    });
  console.log('dragged', await lo(), '| stage', await p.evaluate(() => __store.plans.pl1.stage));
  // 4. arrow keys move a focused box, one step at a time
  await p.focus('.kbcCard[data-id="pl1"]');
  await p.keyboard.press('ArrowRight');
  await p.waitForFunction(() => __store.layouts['lo-p1-canvas-pl1'].x === 116);
  console.log('arrow', await lo());
  // 5. Undo puts it back
  await p.click('#toast button');
  await p.waitForFunction(() => __store.layouts['lo-p1-canvas-pl1'].x === 100);
  console.log('undo', await lo());
  // 6. the tag filter dims the cards that do not match
  await p.evaluate(() => __tv.set('#model'));
  await p.waitForFunction(() => document.querySelectorAll('.kbcCard.dim').length === 1);
  console.log(
    'filter',
    await p.evaluate(() => [...document.querySelectorAll('.kbcCard.dim')].map((c) => c.dataset.id).join()),
  );
  await p.evaluate(() => __tv.set(''));
  await p.waitForFunction(() => !document.querySelector('.kbcCard.dim'));
  // 7. the Kanban view still shows columns
  await p.evaluate(() => __kbc.setMode('p1', 'kanban'));
  await p.waitForSelector('.kcol[data-stage="Next"] .kcard[data-id="pl2"]');
  console.log('kanban', await p.evaluate(() => document.querySelectorAll('.kcard').length + ' cards in columns'));
  console.log('errors', errs.join(' | ') || 'none');
  await b.close();
})();
