// Stage motion (spec/20): a thing that changes stage glides to its new place, and a note says the change in words.
// Reduced motion shows the end at once, a drag by hand does not glide back, and other redraws move nothing.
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
  const p = await b.newPage({ viewport: { width: 1366, height: 1000 } });
  const errs = [];
  p.on('pageerror', (e) => errs.push(e.message));
  p.on('console', (m) => {
    if (m.type() === 'error') errs.push(m.text());
  });
  await p.goto('file://' + OUT + '/index.html#pages');
  await p.evaluate(() => {
    const S = __store;
    S.items = {
      i1: { topic: 't1', kind: 'document', ref: 'S1', name: 'Alpha standard', status: 'not checked' },
      i2: { topic: 't1', kind: 'document', ref: 'S2', name: 'Beta standard', status: 'not checked' },
    };
    S.containers = {
      k2: { topic: 't1', name: 'Plan', kind: 'kanban', filter: {} },
      s1: { topic: 't1', name: 'Trust', kind: 'spatial', filter: {} },
    };
    S.pages = { p1: { topic: 't1', name: 'Motion', containers: ['k2', 's1'], at: 1 } };
    S.plans = {
      pl1: { topic: 't1', action: 'First task', stage: 'Backlog', pri: 'High' },
      pl2: { topic: 't1', action: 'Second task', stage: 'Backlog', pri: 'Low' },
    };
    ['items', 'containers', 'pages', 'plans'].forEach(__emit);
  });
  await p.waitForSelector('.kcard[data-id="pl1"]');
  await settle(p);
  const moving = (sel) =>
    p.evaluate((s) => {
      const el = document.querySelector(s);
      if (!el) return 'missing';
      const a = el.getAnimations ? el.getAnimations().length : 0;
      return a > 0 || el.classList.contains('gliding');
    }, sel);
  // A glide lasts 0.4 s, which a busy machine can spend before the test looks. So the page keeps each start it sees.
  await p.evaluate(() => {
    window.__glides = [];
    const animate = Element.prototype.animate;
    Element.prototype.animate = function () {
      __glides.push(this.getAttribute('data-id'));
      return animate.apply(this, arguments);
    };
  });
  const glided = (id) => p.evaluate((i) => __glides.splice(0).includes(i), id);
  const note = (sel) =>
    p.evaluate((s) => {
      const n = document.querySelector(s + ' .stagenote');
      return n ? n.textContent : '';
    }, sel);
  const said = () => p.evaluate(() => (document.getElementById('motionSay') || {}).textContent || '');

  // 1. The arrow button moves a card one column on: it glides, and the note says where it went.
  await p.click('.kcard[data-id="pl1"] button:text-is("\u2192")');
  await p.waitForFunction(() => __store.plans.pl1.stage === 'Next');
  await p.waitForSelector('.kcol[data-stage="Next"] .kcard[data-id="pl1"]');
  console.log('button: glides', await glided('pl1'), 'note', await note('.kcard[data-id="pl1"]'));
  console.log('said', await said());
  // the card that did not change stage does not move
  console.log('other card glides', await moving('.kcard[data-id="pl2"]'));
  await settle(p);
  console.log('glide ended', !(await moving('.kcard[data-id="pl1"]')));

  // 2. A change from elsewhere (another person, Claude) glides too.
  await p.evaluate(() => {
    __store.plans.pl1 = Object.assign({}, __store.plans.pl1, { stage: 'Done' });
    __emit('plans');
  });
  await p.waitForSelector('.kcol[data-stage="Done"] .kcard[data-id="pl1"]');
  console.log('remote: glides', await glided('pl1'), 'note', await note('.kcard[data-id="pl1"]'));
  await settle(p);

  // 3. A redraw with no change of stage moves nothing.
  await p.evaluate(() => {
    __store.plans.pl2 = Object.assign({}, __store.plans.pl2, { pri: 'Medium' });
    __emit('plans');
  });
  await settle(p);
  console.log('no stage change glides', await moving('.kcard[data-id="pl2"]'));

  // 4. An item's trust label changes: it glides to its new band in the spatial view.
  await p.evaluate(() => {
    __store.items.i1 = Object.assign({}, __store.items.i1, { status: 'my link' });
    __emit('items');
  });
  await settle(p);
  console.log(
    'spatial: glides',
    await moving('.spatial .nd[data-id="i1"]'),
    'note',
    await note('.spatial .nd[data-id="i1"]'),
  );
  await settle(p);

  // 5. A drag by hand does not glide back from where it started.
  const card = await (await p.$('.kcard[data-id="pl2"]')).boundingBox(),
    col = await (await p.$('.kcol[data-stage="Doing"]')).boundingBox();
  await p.mouse.move(card.x + 20, card.y + 10);
  await p.mouse.down();
  await p.mouse.move(col.x + 30, col.y + 30, { steps: 6 });
  await p.mouse.up();
  await p.waitForSelector('.kcol[data-stage="Doing"] .kcard[data-id="pl2"]');
  console.log('drag: glides', await moving('.kcard[data-id="pl2"]'), 'note', await note('.kcard[data-id="pl2"]'));
  await settle(p);

  // 6. Reduced motion: the end shows at once, and the words still show.
  await p.emulateMedia({ reducedMotion: 'reduce' });
  await p.evaluate(() => {
    __store.plans.pl2 = Object.assign({}, __store.plans.pl2, { stage: 'Blocked' });
    __emit('plans');
  });
  await p.waitForSelector('.kcol[data-stage="Blocked"] .kcard[data-id="pl2"]');
  console.log('reduced: glides', await moving('.kcard[data-id="pl2"]'), 'note', await note('.kcard[data-id="pl2"]'));
  await p.emulateMedia({ reducedMotion: 'no-preference' });

  // 7. Motion never writes data.
  console.log(
    'store untouched',
    await p.evaluate(() => JSON.stringify(Object.values(__store.plans).map((o) => [o.action, o.stage]))),
  );
  console.log('errors', JSON.stringify(errs));
  await b.close();
})();
