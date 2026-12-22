// spec/06 Kanban order. Cards show in the section's saved order. A card moves up or down by drag or by its arrow
// buttons, as one change with Undo. A move never makes anything official. "Stage n: reason" timings follow the order.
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
    S.containers = { k2: { topic: 't1', name: 'Backlog', kind: 'kanban', filter: {}, order: ['pl3', 'pl1', 'pl2'] } };
    S.pages = { p1: { topic: 't1', name: 'Work', containers: ['k2'], at: 1 } };
    S.plans = {
      pl1: { topic: 't1', action: 'Parts', stage: 'Backlog', pri: 'High', when: 'Backlog 2: others build on it' },
      pl2: { topic: 't1', action: 'Tables', stage: 'Backlog', pri: 'High', when: 'Backlog 3: needs parts' },
      pl3: { topic: 't1', action: 'Fix the store', stage: 'Backlog', pri: 'High', when: 'Backlog 1: data first' },
      pl4: { topic: 't1', action: 'Undo', stage: 'Next', pri: 'Low', why: 'Asked for twice' },
    };
    ['containers', 'pages', 'plans'].forEach(__emit);
  });
  await p.waitForSelector('.kcard[data-id="pl2"]');
  await settle(p);
  const col = (st) =>
    p.evaluate(
      (st) =>
        [...document.querySelectorAll('.kcol[data-stage="' + st + '"] .kcard')]
          .map(
            (c) => c.querySelector('p').textContent + ' (' + ((c.querySelector('.kwhy') || {}).textContent || '') + ')',
          )
          .join(', '),
      st,
    );
  const whens = () => p.evaluate(() => ['pl1', 'pl2', 'pl3'].map((i) => __store.plans[i].when).join(' | '));
  // 1. cards show in the saved order, each with its reason
  console.log('backlog', await col('Backlog'));
  console.log('next', await col('Next'));
  // 2. Move down swaps a card with the one below; the numbers in the timings follow
  await p.click('.kcard[data-id="pl3"] button[aria-label="Move down"]');
  await p.waitForFunction(() => __store.containers.k2.order[0] === 'pl1');
  await settle(p);
  console.log('moved down', await col('Backlog'));
  console.log('whens', await whens());
  console.log('status', await p.evaluate(() => __store.plans.pl3.status || 'not set'));
  // 3. Undo puts the order and the numbers back in one step
  await p.click('#toast button');
  await p.waitForFunction(() => __store.containers.k2.order[0] === 'pl3');
  await settle(p);
  console.log('undo', await col('Backlog'));
  console.log('whens', await whens());
  // 4. dragging the last card above the first puts it first
  const from = await (await p.$('.kcard[data-id="pl2"]')).boundingBox(),
    to = await (await p.$('.kcard[data-id="pl3"]')).boundingBox();
  await p.mouse.move(from.x + 20, from.y + 10);
  await p.mouse.down();
  await p.mouse.move(to.x + 20, to.y + 12, { steps: 6 });
  await p.mouse.up();
  await p.waitForFunction(() => __store.containers.k2.order[0] === 'pl2');
  await settle(p);
  console.log('dragged', await col('Backlog'));
  console.log('whens', await whens());
  // 5. dragging into another column changes the stage and places it there
  const n = await (await p.$('.kcard[data-id="pl4"]')).boundingBox(),
    c1 = await (await p.$('.kcard[data-id="pl1"]')).boundingBox();
  await p.mouse.move(c1.x + 20, c1.y + 10);
  await p.mouse.down();
  await p.mouse.move(n.x + 20, n.y + 8, { steps: 6 });
  await p.mouse.up();
  await p.waitForFunction(() => __store.plans.pl1.stage === 'Next');
  await settle(p);
  console.log('to next', await col('Next'), '|', await store1());
  console.log('errors', errs.join(' | ') || 'none');
  await b.close();
  function store1() {
    return p.evaluate(() => __store.plans.pl1.when);
  }
})();
