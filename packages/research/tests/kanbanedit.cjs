// spec/36 edit in place on Kanban cards. Click a card's words to edit them, in the Kanban view and on the canvas.
// A drag still moves the card, Enter saves with Undo, and Escape puts the words back.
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
  const words = () => p.evaluate(() => __store.plans.pl1.action + ' / ' + __store.plans.pl2.action);
  // 1. in the Kanban view, a click on a card's words edits them; Enter saves
  await p.click('.kcard[data-id="pl1"] .edLine');
  await p.waitForSelector('.kcard[data-id="pl1"] .edBox');
  await p.fill('.kcard[data-id="pl1"] .edBox', 'Parts and rows');
  await p.press('.kcard[data-id="pl1"] .edBox', 'Enter');
  await p.waitForFunction(() => __store.plans.pl1.action === 'Parts and rows');
  console.log('kanban saved', await words(), '| stage', await p.evaluate(() => __store.plans.pl1.stage));
  // 2. Undo puts the words back
  await settle(p);
  await p.click('#toast button:text-is("Undo")');
  await p.waitForFunction(() => __store.plans.pl1.action === 'Parts');
  console.log('undo', await words());
  // 3. on the canvas, a click edits and Escape keeps the old words
  await p.evaluate(() => __kbc.setMode('p1', 'whiteboard'));
  await p.waitForSelector('.kbcCard[data-id="pl2"] .edLine');
  await settle(p);
  await p.click('.kbcCard[data-id="pl2"] .edLine');
  await p.waitForSelector('.kbcCard[data-id="pl2"] .edBox');
  await p.fill('.kbcCard[data-id="pl2"] .edBox', 'Something else');
  await p.keyboard.press('ArrowLeft');
  await p.press('.kbcCard[data-id="pl2"] .edBox', 'Escape');
  await settle(p);
  console.log(
    'escape',
    await words(),
    '| moved',
    await p.evaluate(() => !!(__store.layouts || {})['lo-p1-canvas-pl2']),
  );
  // 4. a drag that starts on the words still moves the card, and edits nothing
  const line = await (await p.$('.kbcCard[data-id="pl2"] .edLine')).boundingBox();
  await p.mouse.move(line.x + 5, line.y + 5);
  await p.mouse.down();
  await p.mouse.move(line.x + 105, line.y + 65, { steps: 5 });
  await p.mouse.up();
  await p.waitForFunction(() => __store.layouts && __store.layouts['lo-p1-canvas-pl2']);
  console.log('dragged', await words(), '| box open', !!(await p.$('.kbcCard .edBox')));
  console.log('errors', errs.join(' | ') || 'none');
  await b.close();
})();
