// A large board draws only the boxes near the view, plus the selected one, and draws more as the view scrolls.
// A small board still draws every box.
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
  await p.goto('file://' + OUT + '/index.html#overview');
  await loaded(p);
  await p.goto('file://' + OUT + '/index.html#map');
  await p.waitForSelector('#view svg.board');
  await settle(p);
  const shown = () => p.getAttribute('#view svg.board', 'data-shown');
  console.log('small board draws all', await shown());
  // 900 notes in a 30 by 30 grid, 300 apart, so the board is about 9,000 wide and tall
  await p.evaluate(() => {
    __store.boardels = __store.boardels || {};
    for (let i = 0; i < 900; i++)
      __store.boardels['n' + i] = {
        topic: 't1',
        type: 'note',
        text: 'Note ' + i,
        x: (i % 30) * 300,
        y: Math.floor(i / 30) * 300,
        by: 'you',
      };
    __emit('boardels');
  });
  await p.waitForFunction(() => /\/901$/.test(document.querySelector('#view svg.board').getAttribute('data-shown')));
  await settle(p);
  const [a, all] = (await shown()).split('/').map(Number);
  console.log('large board draws part', a < all / 4, 'of', all);
  console.log('far note drawn before scrolling', await p.isVisible('#view svg.board [data-id="n899"]'));
  await p.evaluate(() => {
    const w = document.querySelector('#view .boardwrap');
    w.scrollTo(w.scrollWidth, w.scrollHeight);
  });
  await p.waitForSelector('#view svg.board [data-id="n899"]', { state: 'attached' });
  await settle(p);
  console.log('far note drawn after scrolling', await p.locator('#view svg.board [data-id="n899"]').count());
  console.log('first note dropped after scrolling', await p.locator('#view svg.board [data-id="n0"]').count());
  console.log('errors', errs.length ? errs.join(' | ') : 'none');
  await b.close();
})().catch((e) => {
  console.log('CRASH', e.message);
  process.exit(1);
});
