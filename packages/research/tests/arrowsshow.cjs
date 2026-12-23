// spec/36 an arrow shows wherever both of its notes show. Drawn on one board, it shows on another board that holds
// both notes, and in that board's export. A copied board's second record of it is written once. It hides on a board
// that holds only one of them.
const OUT = require('./pw.cjs').out;
const { chromium, loaded, settle } = require('./pw.cjs');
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
  await p.addInitScript(() => localStorage.setItem('rb.guide', '1'));
  await p.goto('file://' + OUT + '/index.html#overview');
  await loaded(p);
  await p.evaluate(() => {
    const S = __store,
      note = (text, x, y) => ({ topic: 't1', type: 'note', container: 'bc1', text, x, y, by: 'you' });
    S.containers = {
      bc1: { topic: 't1', name: 'Ideas', kind: 'board', filter: {} },
      bc2: { topic: 't1', name: 'Plan', kind: 'board', filter: {} },
      bc3: { topic: 't1', name: 'Later', kind: 'board', filter: {} },
    };
    S.boardels = {
      venue: note('Book venue', 40, 40),
      food: note('Order food', 320, 40),
      lk: { topic: 't1', type: 'link', container: 'bc1', from: 'venue', to: 'food', label: 'then' },
    };
    S.layout = {
      t1_bc2_venue: { topic: 't1', el: 'venue', container: 'bc2', x: 60, y: 200 },
      t1_bc2_food: { topic: 't1', el: 'food', container: 'bc2', x: 400, y: 260 },
      t1_bc3_venue: { topic: 't1', el: 'venue', container: 'bc3', x: 60, y: 60 },
    };
    S.pages = {
      p1: { topic: 't1', name: 'Ideas', at: 1, containers: ['bc1'] },
      p2: { topic: 't1', name: 'Plan', at: 2, containers: ['bc2'] },
      p3: { topic: 't1', name: 'Later', at: 3, containers: ['bc3'] },
    };
    ['containers', 'boardels', 'layout', 'pages'].forEach(__emit);
  });
  // the arrow on each page's canvas, by its link id
  const on = async (pg, cid) => {
    await p.waitForFunction(
      ([pg, cid]) => {
        if (document.querySelector('#view svg.board[data-cid="' + cid + '"] .drag[data-id="venue"]')) return true;
        if (location.hash !== '#pages-tt1-p' + pg) location.hash = '#pages-tt1-p' + pg;
        return false;
      },
      [pg, cid],
      { polling: 500 },
    );
    await settle(p);
    return p.evaluate(() => document.querySelectorAll('#view svg.board [data-id="l:lk"]').length);
  };
  console.log('drawn on Ideas', await on('p1', 'bc1'));
  console.log('on Plan, which holds both', await on('p2', 'bc2'));
  console.log('on Later, which holds one', await on('p3', 'bc3'));
  console.log('end on Plan', await p.evaluate(() => [__arr.on('food', 'bc2'), __arr.on('food', 'bc3')].join(' ')));
  console.log('in the exports', await p.evaluate(() => ['bc1', 'bc2', 'bc3'].map(__arr.out).join(' ')));
  // a copied board holds a second record of the same arrow; each export still writes it once
  await p.evaluate(() => {
    __store.boardels.lk2 = { ...__store.boardels.lk, container: 'bc2' };
    __emit('boardels');
  });
  await p.waitForFunction(() => __store.boardels.lk2);
  await settle(p);
  console.log('with a copy of the arrow', await p.evaluate(() => ['bc1', 'bc2', 'bc3'].map(__arr.out).join(' ')));
  console.log('errors', errs.join(' | ') || 'none');
  await b.close();
})();
