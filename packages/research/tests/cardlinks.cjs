// spec/06 a card and what it is about. A Kanban card opens the feedback it came from, and the feedback opens the card.
// It works for a done card, and for a card that several points of feedback share.
const { chromium, out: OUT, settle } = require('./pw.cjs');
const fs = require('fs');
const seed = () => {
  const S = __store,
    fb = (n, name) => ({ topic: 't1', kind: 'term', ref: 'F' + n, name, status: 'not checked', createdAt: n });
  Object.assign(S.items, {
    fb1: fb(1, 'Zoom jumps'),
    fb2: fb(2, 'Zoom is slow'),
    fb3: fb(3, 'Lines are thin'),
    fb4: fb(4, 'No card yet'),
  });
  S.relations = Object.assign(S.relations || {}, {
    fr1: { topic: 't1', from: 'fb2', to: 'fb1', label: 'is part of', status: 'my link' },
  });
  S.containers = {
    k1: { topic: 't1', name: 'Backlog', kind: 'kanban', filter: {} },
    f1: { topic: 't1', name: 'Feedback', kind: 'table', filter: { pick: ['fb1', 'fb2', 'fb3', 'fb4'] } },
  };
  S.pages = {
    p1: { topic: 't1', name: 'Work', containers: ['k1'], at: 1 },
    p2: { topic: 't1', name: 'Feedback', containers: ['f1'], at: 2 },
  };
  S.plans = {
    c1: { topic: 't1', action: 'Smooth zoom', stage: 'Next', pri: 'High', at: { k: 'el', id: 'fb1' } },
    c2: { topic: 't1', action: 'Thicker lines', stage: 'Done', pri: 'Low', at: { k: 'el', id: 'fb3' } },
    c3: { topic: 't1', action: 'Tidy up', stage: 'Next', pri: 'Low' },
  };
  ['items', 'relations', 'containers', 'pages', 'plans'].forEach(__emit);
};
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
  await p.evaluate(seed);
  await p.waitForSelector('.kcard[data-id="c1"]');
  await settle(p);
  const before = await p.evaluate(() => JSON.stringify(__store.plans));
  const at = () =>
    p.evaluate(() => {
      const f = document.querySelector('.plflash');
      return (
        __store.pages[location.hash.split('-p').pop()].name +
        ', on ' +
        (f
          ? (f.querySelector('p') || f).textContent.match(
              /Zoom jumps|Zoom is slow|Lines are thin|Smooth zoom|Thicker lines/,
            )[0]
          : 'nothing')
      );
    });
  const arrive = (sel) => p.waitForFunction((s) => document.activeElement && document.activeElement.matches(s), sel);
  // 1. each Kanban card says what it is about, done cards too
  console.log(
    'cards',
    await p.$$eval('.kcard', (ks) =>
      ks
        .map(
          (k) => k.querySelector('p').textContent + ': ' + ((k.querySelector('.plfrom') || {}).textContent || 'none'),
        )
        .join(' | '),
    ),
  );
  // 2. a shared card lists each point, and each opens
  await p.click('.kcard[data-id="c1"] .plfrom button');
  await p.waitForSelector('#dlg[open] .plabout');
  console.log('shared', await p.$$eval('#dlg .plabout button', (x) => x.map((y) => y.textContent).join(' | ')));
  await p.click('#dlg .plabout li:nth-child(2) button');
  await arrive('tr.plflash');
  console.log('opened', await at());
  // 3. each row shows its card: open, shared, done or none
  const badges = () =>
    p.$$eval('#view [data-plrow]', (as) =>
      as
        .map((a) => {
          const r = a.closest('tr'),
            q = r.querySelector('.pbd:not(.zero)');
          return a.getAttribute('data-plrow') + ' ' + (q ? q.getAttribute('aria-label') : 'no card');
        })
        .join(' | '),
    );
  console.log('rows', await badges());
  // 4. from the point that shares the card, back to the card
  const open = async (row, card = '.kcard') => {
    await p.click('#view tr:has([data-plrow="' + row + '"]) .pbd:not(.zero)');
    await p.waitForSelector('#dlg[open] .planhere');
    const say = await p.$eval('#dlg .planhere', (u) => u.querySelector('li').textContent);
    await p.click('#dlg .planhere button:text-is("Open card")');
    await arrive(card + '.plflash');
    return say.replace(/\s+/g, ' ').slice(0, 40) + ' -> ' + (await at());
  };
  console.log('back', await open('fb2'));
  // 5. a done card opens its point, and the point opens the done card
  await p.click('.kcard[data-id="c2"] .plfrom button');
  await arrive('tr.plflash');
  console.log('done card', await at());
  console.log('back', await open('fb3'));
  // 6. on the free canvas too
  await p.evaluate(() => __kbc.setMode('p1', 'whiteboard'));
  await p.waitForFunction(() => /p1$/.test(location.hash) && document.querySelector('.kbcCard[data-id="c2"] .plfrom'));
  await settle(p);
  await p.click('.kbcCard[data-id="c2"] .plfrom button');
  await arrive('tr.plflash');
  console.log('from the free canvas', await at());
  await open('fb3', '.kbcCard');
  console.log('back to it', await at());
  // 7. nothing was written
  console.log('cards unchanged', before === (await p.evaluate(() => JSON.stringify(__store.plans))));
  console.log(errs.length ? 'ERR ' + errs.join(' | ') : 'no page errors.');
  await b.close();
})();
