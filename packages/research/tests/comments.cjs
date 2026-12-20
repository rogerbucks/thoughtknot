// Stream L: comments on the board, pages and elements; icon / title link / card per comment, page or workspace; hover and long-press popup.
const OUT = require('./pw.cjs').out;
const { chromium } = require('./pw.cjs');
const fs = require('fs');
(async () => {
  fs.writeFileSync(
    OUT + '/index.html',
    fs
      .readFileSync(require('path').join(__dirname, '..', 'app', 'index.html'), 'utf8')
      .replace('<script>', '<script src="mock.js"></script><script>'),
  );
  const b = await chromium.launch({ executablePath: process.env.CHROME || undefined });
  const p = await b.newPage({ viewport: { width: 1366, height: 900 } });
  const errs = [];
  p.on('pageerror', (e) => errs.push(e.message));
  p.on('console', (m) => {
    if (m.type() === 'error') errs.push(m.text());
  });
  await p.goto('file://' + OUT + '/index.html#map');
  await p.evaluate(() => {
    const S = __store;
    S.items.i3 = { topic: 't1', kind: 'document', ref: 'D1', name: 'Fluff policy', status: 'not checked' };
    S.layout = {
      t1_i1: { topic: 't1', item: 'i1', x: 400, y: 300 },
      t1_i3: { topic: 't1', item: 'i3', x: 100, y: 80 },
    };
    S.comments = {
      c1: {
        topic: 't1',
        target: 'i3',
        title: 'Source?',
        text: 'Where does this policy come from?',
        uid: 'u2',
        display: 'card',
        createdAt: 1,
      },
      c2: {
        topic: 't1',
        target: 'main',
        pin: true,
        x: 600,
        y: 120,
        title: 'Scope question',
        text: 'Is cloud in scope?',
        uid: 'u2',
        display: 'link',
        createdAt: 2,
      },
      c4: {
        topic: 't1',
        target: 'p1',
        pin: true,
        text: 'This page needs a summary at the top',
        uid: 'u2',
        createdAt: 4,
      },
    };
    S.containers = { k1: { topic: 't1', name: 'Ideas', kind: 'board', filter: {} } };
    S.pages = { p1: { topic: 't1', name: 'Thinking', containers: ['k1'], at: 1, cmDisplay: 'card' } };
    ['items', 'layout', 'comments', 'containers', 'pages'].forEach(__emit);
  });
  await p.waitForTimeout(800);
  console.log(
    'element card',
    await p.$$eval('g.cmcard[data-cmt="i3"]', (x) => x.length),
    'pin link',
    await p.$$eval('g.cmpin.cml', (x) => x.map((y) => y.textContent)),
  );
  // hover the card: popup shows the thread
  const cd = await (await p.$('g.cmcard[data-cmt="i3"]')).boundingBox();
  await p.mouse.move(cd.x + 40, cd.y + 15);
  await p.waitForTimeout(500);
  console.log('hover popup', await p.isVisible('#cmpop'), (await p.textContent('#cmpop').catch(() => '')).slice(0, 80));
  await p.mouse.move(5, 890);
  await p.waitForTimeout(600);
  console.log('popup gone', !(await p.$('#cmpop')));
  // tap the card opens its thread, not the item
  await p.mouse.click(cd.x + 40, cd.y + 15);
  await p.waitForTimeout(500);
  console.log('dialog', await p.textContent('dialog h2'));
  await p.selectOption('dialog select.cmshow', 'icon');
  await p.waitForTimeout(400);
  console.log('per comment display', await p.evaluate(() => __store.comments.c1.display));
  await p.keyboard.press('Escape');
  await p.waitForTimeout(300);
  console.log('now icon', await p.$$eval('g.cmb[data-cmt="i3"]', (x) => x.length));
  // reply in the pinned thread, then drag the pin
  await p.click('g.cmpin[data-cmp="c2"]');
  await p.waitForTimeout(500);
  console.log('pin dialog', await p.textContent('dialog h2'));
  await p.fill('dialog .cmbox textarea', 'Yes, cloud is in scope');
  await p.click('dialog .cmbox button.primary');
  await p.waitForTimeout(500);
  console.log(
    'reply',
    JSON.stringify(
      await p.evaluate(() =>
        Object.values(__store.comments)
          .filter((c) => c.parent === 'c2')
          .map((c) => [c.target, c.text]),
      ),
    ),
  );
  await p.keyboard.press('Escape');
  await p.waitForTimeout(300);
  const pb = await (await p.$('g.cmpin[data-cmp="c2"]')).boundingBox();
  await p.mouse.move(pb.x + 10, pb.y + 8);
  await p.mouse.down();
  await p.mouse.move(pb.x + 110, pb.y + 68, { steps: 6 });
  await p.mouse.up();
  await p.waitForTimeout(500);
  const c2 = await p.evaluate(() => __store.comments.c2);
  console.log('pin moved', c2.x > 600, c2.y > 120, 'no dialog', !(await p.isVisible('dialog')));
  // add a board comment
  await p.click('button[aria-label="Add comment"]');
  await p.fill('#f_cmtitle', 'Check dates');
  await p.fill('#f_cmtext', 'All dates need an as-of');
  await p.click('dialog button[type=submit]');
  await p.waitForTimeout(500);
  const nw = await p.evaluate(() =>
    Object.values(__store.comments)
      .filter((c) => c.title === 'Check dates')
      .map((c) => [c.target, c.pin, typeof c.x, typeof c.y]),
  );
  console.log('new pin', JSON.stringify(nw));
  console.log('icons on board', await p.$$eval('g.cmpin.cmi', (x) => x.length));
  // workspace setting: cards
  await p.evaluate(() => {
    __store.topics.t1.settings = { cmDisplay: 'card' };
    __emit('topics');
  });
  await p.waitForTimeout(400);
  console.log('workspace cards', await p.$$eval('g.cmpin.cmcard', (x) => x.length));
  // page comments: page setting card, then change it to title links
  await p.goto('file://' + OUT + '/index.html#pages-tt1-pp1');
  await p.waitForTimeout(600);
  console.log('page card', await p.$$eval('.cmstrip .cmp-card', (x) => x.map((y) => y.textContent.slice(0, 40))));
  await p.selectOption('.cmstrip select', 'link');
  await p.waitForTimeout(500);
  console.log(
    'page setting',
    await p.evaluate(() => __store.pages.p1.cmDisplay),
    await p.$$eval('.cmstrip .cmp-link', (x) => x.length),
  );
  await p.click('.cmstrip button:text-is("Comment on this page")');
  await p.fill('#f_cmtext', 'Add the decision log');
  await p.click('dialog button[type=submit]');
  await p.waitForTimeout(500);
  console.log(
    'page pins',
    await p.$$eval('.cmstrip .cmh', (x) => x.length),
    JSON.stringify(
      await p.evaluate(() =>
        Object.values(__store.comments)
          .filter((c) => c.text === 'Add the decision log')
          .map((c) => [c.target, c.pin, 'x' in c]),
      ),
    ),
  );
  // keyboard: focus shows the popup, Escape hides it
  await p.focus('.cmstrip .cmh');
  await p.waitForTimeout(200);
  console.log('focus popup', await p.isVisible('#cmpop'));
  await p.keyboard.press('Escape');
  console.log('esc', !(await p.$('#cmpop')));
  // two-record changes run as one journaled change: resolve and reopen a pinned thread, delete a pin with its reply
  await p.goto('file://' + OUT + '/index.html#map');
  await p.waitForTimeout(600);
  await p.click('g.cmpin[data-cmp="c2"]');
  await p.waitForTimeout(400);
  await p.click('dialog button:text-is("Resolve thread")');
  await p.waitForTimeout(600);
  const c2thread = () =>
    p.evaluate(() =>
      Object.entries(__store.comments)
        .filter(([k, c]) => k === 'c2' || c.parent === 'c2')
        .map(([, c]) => !!c.resolved),
    );
  console.log('thread resolved', JSON.stringify(await c2thread()));
  await p.click('dialog button:text-is("Reopen thread")');
  await p.waitForTimeout(600);
  console.log('thread reopened', JSON.stringify(await c2thread()));
  await p.keyboard.press('Escape');
  await p.waitForTimeout(300);
  const mine = await p.evaluate(() =>
    Object.keys(__store.comments).find((k) => __store.comments[k].title === 'Check dates'),
  );
  await p.click('g.cmpin[data-cmp="' + mine + '"]');
  await p.waitForTimeout(400);
  await p.fill('dialog .cmbox textarea', 'And sources');
  await p.click('dialog .cmbox button.primary');
  await p.waitForTimeout(500);
  await p.click('dialog .cm button:text-is("Delete")');
  await p.waitForTimeout(600);
  console.log(
    'pin and reply deleted',
    await p.evaluate(
      (m) => Object.entries(__store.comments).filter(([k, c]) => k === m || c.parent === m).length,
      mine,
    ),
    'undo offered',
    (await p.textContent('#toast')).includes('Undo'),
  );
  // phone: long-press shows the popup and opens nothing
  const ph = await b.newPage({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  ph.on('pageerror', (e) => errs.push('phone ' + e.message));
  await ph.goto('file://' + OUT + '/index.html#map');
  await ph.waitForTimeout(600);
  await ph.evaluate(() => {
    const S = __store;
    S.items.i3 = { topic: 't1', kind: 'document', ref: 'D1', name: 'Fluff policy', status: 'not checked' };
    S.layout = { t1_i3: { topic: 't1', item: 'i3', x: 20, y: 40 } };
    S.comments = { c1: { topic: 't1', target: 'i3', text: 'Where from?', uid: 'u2', createdAt: 1 } };
    ['items', 'layout', 'comments'].forEach(__emit);
  });
  await ph.waitForTimeout(600);
  await ph.evaluate(() => document.querySelector('g.cmb').scrollIntoView({ block: 'center' }));
  await ph.waitForTimeout(200);
  const bb = await (await ph.$('g.cmb')).boundingBox(),
    cdp = await ph.context().newCDPSession(ph),
    pt = [{ x: bb.x + bb.width / 2, y: bb.y + bb.height / 2 }];
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: pt });
  await ph.waitForTimeout(800);
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await ph.waitForTimeout(700);
  console.log('long-press popup', await ph.isVisible('#cmpop'), 'dialog', await ph.isVisible('dialog'));
  console.log('errors', errs);
  await b.close();
})();
