// Drawing quickly (spec/14): no stroke is lost when the canvas is drawn again under the pen, while a save is still on
// its way, or when a save fails the first time.
const { chromium, out: OUT, settle } = require('./pw.cjs');
const fs = require('fs');
const path = require('path');

async function start(b, viewport, touch) {
  const ctx = await b.newContext({ viewport, hasTouch: touch, isMobile: touch });
  const p = await ctx.newPage();
  p.errs = [];
  p.on('pageerror', (e) => p.errs.push(e.message));
  p.on('console', (m) => m.type() === 'error' && p.errs.push(m.text()));
  await p.addInitScript(() => localStorage.setItem('rb.guide', '1'));
  await p.goto('file://' + OUT + '/index.html#overview');
  await p.waitForFunction(() => /^#overview-t/.test(location.hash) && !!document.querySelector('#tkTop'));
  await p.evaluate(() => {
    const S = __store;
    S.containers = { c0: { topic: 't1', name: 'Plan board', kind: 'board', filter: {} } };
    S.boardels = S.items = S.layout = {};
    S.pages = { p1: { topic: 't1', name: 'Plan', containers: ['c0'], at: 1 } };
    ['items', 'layout', 'containers', 'boardels', 'pages'].forEach(__emit);
  });
  const to = (await p.evaluate(() => location.hash)).replace('overview', 'pages') + '-pp1';
  await p.waitForFunction(
    (t) => {
      if (document.querySelector('#view svg.board[data-cid="c0"]')) return true;
      location.hash = t;
      return false;
    },
    to,
    { polling: 500 },
  );
  await settle(p);
  /* one pointer: a mouse, or a finger through the browser's own touch input */
  const cdp = touch ? await ctx.newCDPSession(p) : null,
    finger = (type, x, y) =>
      cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y }] });
  p.cdp = cdp;
  p.down = async (x, y) => (touch ? finger('touchStart', x, y) : (await p.mouse.move(x, y), await p.mouse.down()));
  p.move = async (x, y) => (touch ? finger('touchMove', x, y) : p.mouse.move(x, y, { steps: 3 }));
  p.up = async () => (touch ? finger('touchEnd') : p.mouse.up());
  p.stroke = async (x, y) => {
    await p.down(x, y);
    await p.move(x + 20, y + 30);
    await p.move(x + 40, y);
    await p.up();
  };
  return p;
}
const saved = (p) => p.evaluate(() => Object.values(__store.boardels).filter((e) => e.type === 'ink').length);
const seen = (p) => p.$$eval('#view svg.board path.ink', (x) => x.length);
/* what a save on another device, or an earlier stroke's own save, does to the page */
const redraw = async (p) => {
  await p.evaluate(() => __emit('boardels'));
  await settle(p);
};

(async () => {
  fs.writeFileSync(
    OUT + '/index.html',
    fs
      .readFileSync(path.join(__dirname, '..', 'app', 'index.html'), 'utf8')
      .replace('<script>', '<script src="mock.js"></script><script>'),
  );
  const b = await chromium.launch({ executablePath: process.env.CHROME || undefined });
  for (const [name, vp, touch] of [
    ['desktop', { width: 1440, height: 900 }, false],
    ['phone', { width: 390, height: 844 }, true],
  ]) {
    const p = await start(b, vp, touch);
    if (touch) {
      await p.tap('#tkBottom [aria-label="Tools"]');
      await p.waitForSelector('#tkStrip');
      await p.tap('#tkStrip button:has-text("Draw")');
    } else await p.click('#tkDockDraw');
    await p.waitForSelector('#tkDrawDone');
    await settle(p);

    /* the canvas is drawn again between the first and the last point of a stroke */
    await p.down(100, 200);
    await p.move(120, 230);
    await redraw(p);
    await p.move(140, 200);
    await p.move(160, 230);
    await p.up();
    await settle(p);
    console.log(name, 'redrawn under the pen: saved', await saved(p), 'seen', await seen(p));
    await p.stroke(200, 200);
    await settle(p);
    console.log(name, 'the next stroke: saved', await saved(p), 'seen', await seen(p));

    /* five quick strokes while the network is slow, with a redraw between them */
    await p.evaluate(() => {
      window.__gate = new Promise((ok) => {
        window.__open = () => {
          window.__gate = null;
          ok();
        };
      });
    });
    for (let i = 0; i < 5; i++) await p.stroke(120 + i * 50, 300);
    await redraw(p);
    console.log(name, 'five quick ones, not saved yet: seen', await seen(p));
    await p.evaluate(() => window.__open());
    await p.waitForFunction(() => Object.values(__store.boardels).filter((e) => e.type === 'ink').length >= 7);
    await settle(p);
    console.log(name, 'saved', await saved(p), 'seen', await seen(p));

    /* a save that fails is tried again, and the stroke stays in sight */
    await p.evaluate(() => {
      window.__failWrites = ['data/users/u1/rb/boardels'];
    });
    await p.stroke(100, 400);
    await redraw(p);
    console.log(name, 'a save that fails: seen', await seen(p), 'saved', await saved(p));
    await p.evaluate(() => {
      window.__failWrites = [];
    });
    await p.waitForFunction(() => Object.values(__store.boardels).filter((e) => e.type === 'ink').length >= 8);
    await settle(p);
    console.log(name, 'tried again: saved', await saved(p), 'seen', await seen(p));

    /* a hand resting on the screen while a pen draws is not a stroke, and does not end the pen's */
    if (touch) {
      const pen = (type, x, y) =>
        p.cdp.send('Input.dispatchMouseEvent', {
          type,
          x,
          y,
          button: 'left',
          buttons: 1,
          clickCount: 1,
          pointerType: 'pen',
        });
      await pen('mousePressed', 200, 500);
      await pen('mouseMoved', 230, 530);
      await p.down(300, 600);
      await p.up();
      await pen('mouseMoved', 260, 500);
      await pen('mouseReleased', 260, 500);
      await settle(p);
      const last = await p.evaluate(
        () => Object.values(__store.boardels).sort((a, b) => b.createdAt - a.createdAt)[0].pts,
      );
      console.log(
        'a palm beside the pen: saved',
        await saved(p),
        'whole',
        last.slice(-2).join() !== last.slice(0, 2).join() && last.length >= 6,
      );
    }
    await p.click('#tkDrawDone');
    await settle(p);
    console.log(
      name,
      'Done only puts the pen away:',
      await p.evaluate(() => !document.querySelector('dialog[open],#tkElMenu,#tkDrawDone')),
    );
    console.log(name, 'errors', p.errs.length ? p.errs.join(' | ') : 'none');
  }
  await b.close();
})();
