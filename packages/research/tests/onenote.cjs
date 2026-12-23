// A note is one surface (spec/56): a drawing is a note by itself, or part of the note it is on or right beside. Its ink
// keeps to its word when the words change. Lines between notes and rings round notes stay ink.
const { chromium, out: OUT, settle } = require('./pw.cjs');
const { pageOut } = require('./fixtures/ink-lib.cjs');

async function start(b, viewport, touch) {
  const ctx = await b.newContext({ viewport, hasTouch: touch, isMobile: touch });
  const p = await ctx.newPage();
  p.setDefaultTimeout(12000);
  p.errs = [];
  p.on('pageerror', (e) => p.errs.push(e.message));
  p.on('console', (m) => m.type() === 'error' && p.errs.push(m.text()));
  await p.addInitScript(() => {
    localStorage.setItem('rb.guide', '1');
    window.__limits = { images: true };
  });
  await p.goto('file://' + OUT + '/index.html#overview');
  await p.waitForFunction(() => /^#overview-t/.test(location.hash) && !!document.querySelector('#tkTop'));
  await p.evaluate((touch) => {
    const S = __store,
      note = { topic: 't1', type: 'note', container: 'c0', by: 'you', w: 190 };
    S.containers = { c0: { topic: 't1', name: 'Ideas', kind: 'board', filter: {} } };
    S.boardels = {
      a: { ...note, text: 'Open near the station', x: 40, y: 60 },
      b: { ...note, text: 'Sell loose tea', x: touch ? 40 : 420, y: touch ? 400 : 60, w: 150 },
      old: { topic: 't1', type: 'ink', container: 'c0', by: 'you', pts: [600, 420, 660, 460], col: '#1C1C1E', w: 3 },
    };
    S.items = S.layout = {};
    S.pages = { p1: { topic: 't1', name: 'Ideas', containers: ['c0'], at: 1 } };
    ['items', 'layout', 'containers', 'boardels', 'pages'].forEach(__emit);
  }, touch);
  await p.waitForFunction(
    () => {
      if (document.querySelector('#view svg.board[data-cid="c0"] .drag[data-id="a"]')) return true;
      location.hash = location.hash.replace(/^#overview(-t\w+?)(-p.*)?$/, '#pages$1-pp1');
      return false;
    },
    null,
    { polling: 500 },
  );
  await settle(p);
  const cdp = touch ? await ctx.newCDPSession(p) : null,
    finger = (type, x, y) =>
      cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y }] });
  /* a line through these places of the canvas */
  p.line = async (...pts) => {
    const at = await p.evaluate((pts) => {
      const m = document.querySelector('#view svg.board').getScreenCTM();
      return pts.map(([x, y]) => [m.e + x * m.a, m.f + y * m.d]);
    }, pts);
    if (touch) {
      await finger('touchStart', ...at[0]);
      for (const q of at.slice(1)) await finger('touchMove', ...q);
      await finger('touchEnd');
    } else {
      await p.mouse.move(...at[0]);
      await p.mouse.down();
      for (const q of at.slice(1)) await p.mouse.move(...q, { steps: 3 });
      await p.mouse.up();
    }
  };
  p.pen = async () => {
    /* a click: Chrome drops the first tap after a made-up swipe */
    if (touch) {
      await p.click('#tkBottom [aria-label="Tools"]');
      await p.click('#tkStrip button:has-text("Draw")');
    } else await p.click('#tkDockDraw');
    await p.waitForSelector('#tkDrawDone');
    await settle(p);
  };
  /* puts the pen away and waits until no stroke waits for its note */
  p.done = async () => {
    await p.click('#tkDrawDone');
    await p.waitForFunction(() => !Object.values(__store.boardels).some((e) => e.type === 'ink' && e.fresh));
    await settle(p);
  };
  p.draw = async (...lines) => {
    await p.pen();
    for (const l of lines) await p.line(...l);
    await p.done();
  };
  /* what is stored: each note with its words and strokes, and the loose ink */
  p.holds = () =>
    p.evaluate(() => {
      const E = Object.values(__store.boardels),
        ink = E.filter((e) => e.type === 'ink').length,
        say = (n) => {
          const s = (n.body || []).filter((x) => x.on).map((x) => x.s.length);
          return (n.text ? '"' + n.text + '"' : 'no words') + (s.length ? ' with ' + s.join('+') + ' strokes' : '');
        };
      return (
        E.filter((e) => e.type === 'note')
          .map(say)
          .join(', ') +
        '; loose ink ' +
        ink
      );
    });
  /* the frame of a note's box, its ink or one of its words, in canvas units */
  p.frame = (what) =>
    p.evaluate((what) => {
      const m = document.querySelector('#view svg.board').getScreenCTM(),
        by = {
          a: () => document.querySelector('.drag[data-id="a"]>rect').getBoundingClientRect(),
          ink: () => document.querySelector('.drag[data-id="a"] path.ink').getBoundingClientRect(),
          below: () => document.querySelectorAll('.drag[data-id="a"] path.ink')[1].getBoundingClientRect(),
          alone: () => [...document.querySelectorAll('.note path.ink')].pop().getBoundingClientRect(),
          box: () =>
            [...document.querySelectorAll('.note path.ink')]
              .pop()
              .closest('.drag')
              .querySelector('rect')
              .getBoundingClientRect(),
        },
        words = () => {
          const walk = document.createTreeWalker(document.querySelector('.drag[data-id="a"]'), 4),
            r = document.createRange();
          for (let n = walk.nextNode(); n; n = walk.nextNode()) {
            const i = n.data.indexOf(what);
            if (i < 0) continue;
            r.setStart(n, i);
            r.setEnd(n, i + what.length);
            return r.getBoundingClientRect();
          }
        },
        b = (by[what] || words)();
      return { x: (b.x - m.e) / m.a, y: (b.y - m.f) / m.d, w: b.width / m.a, h: b.height / m.d };
    }, what);
  p.change = async (id, f) => {
    await p.evaluate(
      ([id, f]) => {
        __store.boardels[id] = { ...__store.boardels[id], ...f, rev: (__store.boardels[id].rev || 1) + 1 };
        __emit('boardels');
      },
      [id, f],
    );
    await settle(p);
  };
  p.undo = async () => {
    await p.click('#toast button');
    await p.waitForFunction(() => /Undone/.test(document.querySelector('#toast').textContent));
    await settle(p);
  };
  return p;
}
const near = (a, b, n) => Math.abs(a - b) <= n;

(async () => {
  pageOut();
  const b = await chromium.launch({ executablePath: process.env.CHROME || undefined });
  for (const [name, view, touch] of [
    ['desktop', { width: 1280, height: 800 }, false],
    ['phone', { width: 390, height: 844 }, true],
  ]) {
    const p = await start(b, view, touch);
    const X = 60,
      Y = touch ? 580 : 260;

    // ---------- a drawing alone ----------
    await p.pen();
    await p.line([X, Y], [X + 60, Y], [X + 60, Y + 50], [X, Y + 50], [X, Y + 2]);
    await p.line([X + 15, Y + 15], [X + 40, Y + 35]);
    await p.done();
    console.log(name, 'a drawing alone:', await p.holds());
    const at = await p.frame('alone');
    console.log(name, 'it stays where it was drawn:', near(at.x, X + 15, 2) && near(at.y, Y + 15, 2));
    await p.undo();
    console.log(name, 'one Undo:', await p.holds());
    await p.draw([
      [X + 100, Y],
      [X + 110, Y + 30],
      [X + 120, Y],
      [X + 130, Y + 30],
      [X + 140, Y],
    ]);
    console.log(name, 'the next drawing, and the ink Undo brought back:', await p.holds());

    // ---------- on a note's words ----------
    const w = await p.frame('station');
    await p.draw([
      [w.x, w.y + w.h + 1],
      [w.x + w.w / 2, w.y + w.h + 3],
      [w.x + w.w, w.y + w.h + 1],
    ]);
    console.log(name, 'a line under a word:', await p.holds());
    await p.change('a', { text: 'Open very early in the morning, near the old station' });
    const w2 = await p.frame('station'),
      u = await p.frame('ink');
    console.log(
      name,
      'more words, and the line is under the same word:',
      near(u.x, w2.x, 4) && near(u.y, w2.y + w2.h, 5),
    );

    // ---------- below the words ----------
    const a = await p.frame('a');
    await p.draw([
      [a.x + 20, a.y + a.h + 10],
      [a.x + 60, a.y + a.h + 40],
      [a.x + 100, a.y + a.h + 10],
    ]);
    const a2 = await p.frame('a');
    console.log(name, 'right below it:', await p.holds(), '| the note grew:', a2.h > a.h + 20);
    await p.change('a', {
      text: 'Open very early in the morning, near the old station, and stay open until the last train',
    });
    const a3 = await p.frame('a');
    console.log(name, 'more words push it down:', a3.h > a2.h + 10);

    // ---------- the eraser, on ink in a note ----------
    await p.pen();
    await p.click('#tkEraser');
    const u3 = await p.frame('ink');
    await p.line([u3.x + u3.w / 2, u3.y - 6], [u3.x + u3.w / 2, u3.y + u3.h + 6]);
    await p.waitForFunction(() => /rased/.test(document.querySelector('#toast').textContent));
    await settle(p);
    console.log(name, 'rubbed through the middle of the line:', await p.holds());
    await p.undo();
    console.log(name, 'one Undo:', await p.holds());
    /* two rubs while the network is slow: the second does not bring back what the first took */
    const pieces = () =>
      p.evaluate(() => __store.boardels.a.body.filter((x) => x.on).reduce((k, x) => k + x.s.length, 0));
    const whole = await pieces(),
      v = await p.frame('below');
    await p.evaluate(() => {
      window.__gate = new Promise((ok) => {
        window.__open = () => {
          window.__gate = null;
          ok();
        };
      });
    });
    for (const k of [0.25, 0.75]) await p.line([v.x + v.w * k, v.y], [v.x + v.w * k, v.y + v.h]);
    await p.evaluate(() => window.__open());
    await p
      .waitForFunction(
        (n) => __store.boardels.a.body.filter((x) => x.on).reduce((k, x) => k + x.s.length, 0) === n,
        whole + 2,
        { timeout: 4000 },
      )
      .catch(() => {});
    await settle(p);
    console.log(name, 'two quick rubs, pieces more:', (await pieces()) - whole);
    await p.undo();
    await p.click('#tkPen');
    await p.done();

    // ---------- moving a drawing ----------
    const from = await p.frame('box');
    if (!touch) {
      const at0 = await p.frame('alone');
      await p.line([from.x + 12, from.y + 12], [from.x + 60, from.y + 40], [from.x + 112, from.y + 72]);
      await settle(p);
      const at1 = await p.frame('alone');
      console.log(name, 'dragged, the ink goes with its note:', at1.x - at0.x > 50 && at1.y - at0.y > 30);
    }

    // ---------- lines and rings ----------
    const A = await p.frame('a'),
      B = await p.evaluate(() => {
        const n = __store.boardels.b;
        return { x: n.x, y: n.y };
      });
    await p.draw(
      touch
        ? [
            [A.x + 130, A.y + A.h + 4],
            [A.x + 130, B.y - 4],
          ]
        : [
            [A.x + A.w + 4, A.y + 20],
            [B.x - 4, B.y + 20],
          ],
    );
    console.log(name, 'a line between two notes:', await p.holds());
    const oval = Array.from({ length: 21 }, (_, i) => [
      B.x + 75 + 100 * Math.cos(i * 0.314),
      B.y + 22 + 45 * Math.sin(i * 0.314),
    ]);
    await p.draw(oval);
    console.log(name, 'a ring round a note:', await p.holds());

    // ---------- the menu of a drawing ----------
    const box = await p.evaluate(() => {
      const r = [...document.querySelectorAll('.note path.ink')].pop().closest('.drag').querySelector('rect');
      const q = r.getBoundingClientRect();
      return [q.x + 4, q.y + 4];
    });
    await p.mouse.click(...box);
    await p.waitForSelector('#tkElMenu [aria-label="Convert"]');
    const alone = await p.evaluate(() => Object.keys(__store.boardels).find((id) => __store.boardels[id].text === ''));
    console.log(
      name,
      'its menu:',
      await p.$$eval('#tkElMenu button', (l) => l.map((x) => x.getAttribute('aria-label')).join(', ')),
    );
    await p.click('#tkElMenu [aria-label="Convert"]');
    await p.waitForFunction((id) => (__store.boardels[id] || {}).text, alone);
    await settle(p);
    console.log(
      name,
      'converted, it is the same note with words:',
      await p.evaluate((id) => JSON.stringify([__store.boardels[id].text, __store.boardels[id].body || null]), alone),
    );
    console.log(name, 'errors', p.errs.length ? p.errs.join(' | ') : 'none');
  }
  await b.close();
})();
