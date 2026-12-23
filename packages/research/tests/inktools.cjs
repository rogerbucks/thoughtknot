// The ink tools (spec/14). Pen, highlighter and eraser each keep their size. The eraser takes away only the part of a
// line it touches. The highlighter is see-through and lies over the notes.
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
    S.boardels = {
      n1: { topic: 't1', type: 'note', container: 'c0', text: 'Call the supplier', x: 40, y: 60, w: 190, by: 'you' },
    };
    S.items = S.layout = {};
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
  return p;
}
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

    const pick = async (id, size) => {
      /* a press on the tool in hand opens its colours instead */
      if ((await p.getAttribute(id, 'aria-pressed')) !== 'true') await p.click(id);
      await p.click('#tkInkSize');
      await p.click('#tkSizes button:has-text("' + size + '")');
      await settle(p);
    };
    const line = async (...pts) => {
      await p.down(...pts[0]);
      for (const q of pts.slice(1)) await p.move(...q);
      await p.up();
      await settle(p);
    };
    const ink = () =>
      p.evaluate(() =>
        Object.values(__store.boardels)
          .filter((e) => e.type === 'ink')
          .map(
            (e) =>
              (e.hl ? 'highlighter ' : 'pen ') +
              e.w +
              ' long ' +
              Math.round(Math.abs(e.pts.at(-2) - e.pts[0]) / 10) * 10,
          )
          .sort()
          .join(', '),
      );
    const toast = () => p.textContent('#toast');

    // ---------- sizes, each remembered ----------
    await pick('#tkPen', 'Thick');
    await line([100, 300], [300, 300]);
    const mid = await p.locator('#view path.ink').evaluate((e) => e.getBoundingClientRect().y);
    console.log(name, 'the canvas stays still under the stroke:', Math.abs(mid - 300) <= 1);
    await pick('#tkHl', 'Extra');
    await line([100, 400], [200, 400], [300, 400]);
    await p.click('#tkPen');
    await settle(p);
    console.log(name, 'drawn:', await ink(), '| the pen is still', await p.getAttribute('#tkInkSize', 'aria-label'));
    await p.click('#tkEraser');
    await p.click('#tkEraser');
    console.log(
      name,
      'the eraser in hand opens its sizes:',
      await p.$$eval('#tkSizes button', (x) => x.map((e) => e.textContent).join(', ')),
    );
    await p.click('#tkSizes button:has-text("Medium")');

    // ---------- the eraser takes only what it touches ----------
    await line([200, 270], [200, 330]);
    console.log(name, 'rubbed through the middle:', await ink(), '|', await toast());
    await p.click('#toast button');
    await p.waitForFunction(() => Object.values(__store.boardels).filter((e) => e.type === 'ink').length === 2);
    await settle(p);
    console.log(name, 'one Undo:', await ink());
    await line([290, 300], [340, 300]);
    console.log(name, 'rubbed off the end:', await ink());
    await line([90, 300], [310, 300]);
    console.log(name, 'rubbed along all of it:', await ink(), '|', await toast());

    // ---------- the highlighter is see-through, over the notes ----------
    const note = await p.locator('#view .note.drag').boundingBox();
    const y = note.y + note.height / 2 + 6,
      x = note.x + 6;
    const shot = async () => {
      const png = (await p.screenshot({ clip: { x: x + 20, y: y - 9, width: 60, height: 18 } })).toString('base64');
      return p.evaluate(async (png) => {
        const im = new Image();
        im.src = 'data:image/png;base64,' + png;
        await im.decode();
        const cv = document.createElement('canvas');
        cv.width = im.width;
        cv.height = im.height;
        const g = cv.getContext('2d');
        g.drawImage(im, 0, 0);
        const d = g.getImageData(0, 0, im.width, im.height).data,
          lum = [];
        for (let i = 0; i < d.length; i += 4) lum.push(0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2]);
        return {
          text: Math.min(...lum),
          paper: Math.max(...lum),
          blue: Math.min(...[...d].filter((_, i) => i % 4 === 2 && d[i - 2] > 200)),
        };
      }, png);
    };
    /* a stroke drawn over words becomes part of them (inkembed), so these are strokes from before that */
    const at = await p.evaluate(
      ([x, y]) => {
        const m = document.querySelector('#view svg.board').getScreenCTM().inverse();
        return [m.a * x + m.e, m.d * y + m.f];
      },
      [x, y],
    );
    const over = async (id) => {
      await p.evaluate(
        ([id, x, y]) => {
          __store.boardels[id] = {
            topic: 't1',
            type: 'ink',
            container: 'c0',
            uid: 'u1',
            hl: true,
            w: 24,
            col: '#EAB308',
            pts: [x, y, x + 100, y],
            createdAt: 1,
          };
          __emit('boardels');
        },
        [id, ...at],
      );
      await settle(p);
    };
    const bare = await shot();
    await over('h1');
    const once = await shot();
    await over('h2');
    const twice = await shot();
    console.log(
      name,
      'highlighted, the words stay as dark:',
      once.text - bare.text < 25,
      'the paper is coloured:',
      once.paper < bare.paper - 5,
    );
    console.log(name, 'a second pass is no darker:', Math.abs(once.paper - twice.paper) < 2);
    console.log(
      name,
      'ink lies over the notes:',
      await p.evaluate(() => {
        const n = document.querySelector('#view .note.drag'),
          i = document.querySelector('#view .inkhl');
        return !!(n.compareDocumentPosition(i) & Node.DOCUMENT_POSITION_FOLLOWING);
      }),
    );

    // ---------- brushes: the same points, drawn another way ----------
    const styles = [];
    for (const [i, style] of [
      'Felt tip',
      'Marker',
      'Brush',
      'Pencil',
      'Chalk',
      'Dashed',
      'Dotted',
      'Fine pen',
    ].entries()) {
      if ((await p.getAttribute('#tkPen', 'aria-pressed')) !== 'true') await p.click('#tkPen');
      await p.click('#tkInkSize');
      await p.click('#tkSizes button:has-text("' + style + '")');
      await p.click('#tkSizes button:has-text("Medium")');
      await settle(p);
      await line([120, 470 + i * 14], [180, 480 + i * 14], [260, 470 + i * 14]);
      styles.push(
        await p.evaluate(() => {
          const e = Object.values(__store.boardels)
              .filter((x) => x.type === 'ink')
              .sort((a, b) => b.createdAt - a.createdAt)[0],
            d = [...document.querySelectorAll('#view path.ink')].at(-1),
            broad = Math.round((d.getAttribute('stroke-width') / e.w) * 10) / 10,
            on =
              [
                d.getAttribute('fill') !== 'none' && 'an outline',
                /url/.test(d.getAttribute('stroke')) && 'grainy',
                +getComputedStyle(d).opacity < 1 && 'see-through',
                d.getAttribute('stroke-dasharray') && 'broken',
                broad > 1 && 'broad',
              ]
                .filter(Boolean)
                .join(' and ') || 'plain';
          return (e.tip || 'no tip') + ' of ' + e.pts.length / 2 + ' points: ' + on;
        }),
      );
    }
    console.log(name, 'brushes:', styles.join(', '));
    console.log(name, 'errors', p.errs.length ? p.errs.join(' | ') : 'none');
  }
  await b.close();
})();
