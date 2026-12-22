// Clicking ink (spec/14): a click picks a word, a second one the phrase. Convert turns the pick into what it most
// likely is at once, with one Undo. Rough shapes are read as people draw them. A highlighter marks words only.
const { chromium, out: OUT, settle } = require('./pw.cjs');
const fs = require('fs');
const path = require('path');

/* ---------- strokes as people draw them ---------- */
const loop = (cx, cy, rx, ry, from, to) => {
  const o = [];
  for (let a = from; a < to; a += 0.25)
    o.push(cx + rx * Math.cos(a) + 4 * Math.sin(a * 5), cy + ry * Math.sin(a) + 3 * Math.cos(a * 7));
  return o;
};
const word = (x, y) => [x, y, x + 8, y + 14, x + 14, y, x + 22, y + 14, x + 30, y];
const zigzag = (x, y, w, h, n) => Array.from({ length: n + 1 }, (_, i) => [x + (i % 2) * w, y + (h * i) / n]).flat();
const star = (cx, cy) =>
  Array.from({ length: 11 }, (_, i) => {
    const r = i % 2 ? 10 : 28,
      a = -1.57 + i * 0.628;
    return [cx + r * Math.cos(a), cy + r * Math.sin(a)];
  }).flat();
const two = [loop(150, 320, 50, 35, 0.3, 6.28), loop(400, 320, 50, 35, 0.3, 6.28)];
const line = [205, 320, 342, 322];
const headRight = [330, 310, 344, 322, 331, 333];
const headLeft = [220, 310, 204, 320, 219, 331];
const around = [70, 230, 480, 232, 482, 400, 72, 398, 71, 234];
const wobbly = loop(200, 300, 80, 45, 0.9, 5.6);

async function start(b, viewport, touch) {
  const ctx = await b.newContext({ viewport, hasTouch: touch, isMobile: touch });
  const p = await ctx.newPage();
  p.errs = [];
  p.on('pageerror', (e) => p.errs.push(e.message));
  p.on('console', (m) => m.type() === 'error' && p.errs.push(m.text()));
  await p.addInitScript(() => {
    localStorage.setItem('rb.guide', '1');
    window.__limits = { images: true };
  });
  await p.goto('file://' + OUT + '/index.html#overview');
  await p.waitForFunction(() => /^#overview-t/.test(location.hash) && !!document.querySelector('#tkTop'));
  await p.evaluate(() => {
    const S = __store;
    S.containers = { c0: { topic: 't1', name: 'Plan board', kind: 'board', filter: {} } };
    S.boardels = {};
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
  return p;
}

const SEEN = [];
/* what is on the canvas, in words: notes, links with their direction, groups and strokes */
const shown = (p) =>
  p.evaluate(() => {
    const E = Object.entries(__store.boardels),
      of = (t) => E.filter(([, e]) => e.type === t).map(([id, e]) => ({ id, ...e })),
      name = (id) => (__store.boardels[id] || {}).text || (__store.boardels[id].x < 250 ? 'left' : 'right');
    return [
      ...of('note').map((n) => 'note ' + (n.text || '(empty)')),
      ...of('link').map(
        (l) => `link ${name(l.from)}>${name(l.to)} arrow ${l.arrow}` + (l.label ? ' "' + l.label + '"' : ''),
      ),
      ...of('group').map((g) => 'group ' + g.label + ' of ' + g.members.map(name).join(' and ')),
      of('ink').length + ' strokes' + (of('ink').some((e) => e.nm) ? ', named ' + of('ink').find((e) => e.nm).nm : ''),
    ].join('; ');
  });
const toast = (p) => p.textContent('#toast');
const picked = (p) => p.$$eval('.inkglow', (x) => x.length);

(async () => {
  fs.writeFileSync(
    OUT + '/index.html',
    fs
      .readFileSync(path.join(__dirname, '..', 'app', 'index.html'), 'utf8')
      .replace('<script>', '<script src="mock.js"></script><script>'),
  );
  const b = await chromium.launch({ executablePath: process.env.CHROME || undefined });
  let p = await start(b, { width: 1440, height: 900 }, false);

  const put = async (strokes, others, words) => {
    await p.evaluate(
      ([strokes, others, words]) => {
        const S = __store;
        window.__inkWords = words;
        S.boardels = {};
        for (const [id, o] of Object.entries(others || {}))
          S.boardels[id] = { topic: 't1', container: 'c0', by: 'you', ...o };
        strokes.forEach((s, i) => {
          const o = Array.isArray(s) ? { pts: s } : s;
          S.boardels['k' + i] = {
            topic: 't1',
            type: 'ink',
            container: 'c0',
            col: '#4338CA',
            w: 3,
            uid: '',
            createdAt: 1000 + i,
            ...o,
          };
        });
        __emit('boardels');
      },
      [strokes, others, words || { B: ['Plan', 'Test'], T: ['Next'], L: ['feeds'] }],
    );
    await settle(p);
  };
  const at = (x, y) =>
    p.evaluate(
      ([x, y]) => {
        const q = new DOMPoint(x, y).matrixTransform(document.querySelector('#view svg.board').getScreenCTM());
        return [q.x, q.y];
      },
      [x, y],
    );
  const click = async (x, y) => {
    await p.mouse.click(...(await at(x, y)));
    await settle(p);
  };
  const drag = async (from, to) => {
    await p.mouse.move(...(await at(...from)));
    await p.mouse.down();
    await p.mouse.move(...(await at(...to)), { steps: 5 });
    await p.mouse.up();
    await settle(p);
  };
  /* the drag round everything starts on empty canvas */
  const all = () => drag([40, 200], [560, 440]);
  const says = () => p.getAttribute('#tkElMenu .tk-first', 'title').catch(() => 'no Convert');
  const convert = async () => {
    await p.click('#tkElMenu .tk-first');
    await p.waitForFunction(() => !document.querySelector('#tkElMenu') && !document.querySelector('.inkbusy'));
    await settle(p);
  };
  const undo = async () => {
    await p.click('#toast button');
    await p.waitForFunction(() => /Undone/.test(document.querySelector('#toast').textContent));
    await settle(p);
  };

  // ---------- picking ----------
  const ask = [word(100, 300), word(140, 300), word(230, 300)];
  await put(ask, null, { T: ['Ask'] });
  await click(103, 305);
  console.log('a click picks the word:', await picked(p), 'strokes;', await says());
  await click(103, 305);
  console.log('again picks the phrase:', await picked(p));
  await click(103, 305);
  await p.keyboard.down('Shift');
  await click(234, 305);
  await p.keyboard.up('Shift');
  console.log('Shift adds a word:', await picked(p));
  await click(500, 500);
  console.log('empty canvas puts it away, and makes no note:', await picked(p), await shown(p));
  await drag([90, 280], [180, 330]);
  console.log('a drag round ink picks what is inside:', await picked(p));
  await drag([103, 305], [203, 405]);
  console.log(
    'dragged:',
    await p.evaluate(() => __store.boardels.k0.pts.slice(0, 2).join()),
    'the rest:',
    await p.evaluate(() => __store.boardels.k2.pts[0]),
  );
  await undo();

  // ---------- a word ----------
  await click(103, 305);
  await convert();
  console.log('word:', await shown(p), '|', await toast(p));
  await undo();
  console.log('undone:', await shown(p));
  await all();
  await p.click('#tkElMenu .tk-other');
  console.log('other ways:', await p.$$eval('#tkElMenu button', (x) => x.map((e) => e.textContent).join(', ')));
  await p.keyboard.press('Escape');
  await settle(p);
  await put(ask, null, { T: [''] });
  await all();
  await p.click('#tkElMenu .tk-first');
  await p.waitForFunction(() => /could not make out/.test(document.querySelector('#toast').textContent));
  console.log('unreadable:', await toast(p), await shown(p));

  // ---------- rough shapes ----------
  const rough = {
    'a loop left open': [wobbly, word(180, 295)],
    'gone round twice': [loop(200, 300, 80, 45, 0.3, 11.9), word(180, 295)],
    'four sides': [
      [100, 250, 250, 252],
      [248, 245, 250, 340],
      [255, 335, 98, 338],
      [100, 345, 102, 246],
      word(160, 290),
    ],
    'a plain line joins two boxes': [...two, line],
    'a head on the right': [...two, line, headRight],
    'a head on the left': [...two, line, headLeft],
    'heads at both ends': [...two, line, headLeft, headRight],
    'an arrow in one stroke': [...two, [205, 320, 342, 322, 328, 310, 342, 322, 329, 334]],
    'a line that stops short': [...two, [230, 320, 322, 322]],
    'a box around it all': [...two, line, headRight, around, word(90, 245), word(140, 310)],
    'scratched out': [word(150, 300), word(190, 300), zigzag(145, 292, 90, 30, 9)],
    'only a line': [[100, 300, 250, 310]],
  };
  for (const [name, strokes] of Object.entries(rough)) {
    await put(strokes);
    await all();
    const title = await says();
    if (title === null || title === 'no Convert') {
      console.log(name + ': no Convert, it stays ink');
      continue;
    }
    await convert();
    console.log(name + ':', title, '=>', await shown(p));
    await undo();
    SEEN.push((await shown(p)) === strokes.length + ' strokes');
  }
  console.log('each was one Undo:', SEEN.every(Boolean));
  await put([star(300, 330), wobbly, word(180, 295)], null, { B: ['Idea'], T: ['drawing: a star'] });
  await all();
  await convert();
  console.log('a doodle keeps its strokes:', await shown(p), '|', await toast(p));
  console.log('its name on the canvas:', await p.textContent('.inkname'));

  // ---------- notes that are there already ----------
  const notes = {
    a: { type: 'note', text: 'Risk list', x: 100, y: 290, w: 120 },
    b: { type: 'note', text: 'Budget', x: 340, y: 290, w: 120 },
  };
  await put([[222, 312, 338, 314]], notes);
  await click(280, 313);
  await convert();
  console.log('a line between notes:', await shown(p));
  await put([around], notes, { T: [] });
  await click(300, 231);
  await convert();
  console.log('a box around notes:', await shown(p));

  // ---------- the highlighter ----------
  const sign = { n: { type: 'note', text: 'Sign **it by** Friday when a==b', x: 100, y: 290, w: 300 } };
  const over = { pts: [140, 320, 200, 321], hl: true, w: 14, col: '#EAB308', createdAt: 9e12 };
  await put([over], sign);
  await click(170, 320);
  console.log('highlighter:', await says());
  await convert();
  const marked = () =>
    p.evaluate(() => [__store.boardels.n.text, __store.boardels.n.mkc || '', !!__store.boardels.n.hl].join(' | '));
  console.log('only the words:', await marked(), await p.$$eval('.note rect.mark', (x) => x.length), 'mark');
  await undo();
  await click(170, 320);
  await p.click('#tkElMenu .tk-other');
  await p.click('#tkElMenu button:has-text("Colour the whole note")');
  await p.waitForFunction(() => __store.boardels.n.hl);
  console.log('or the whole note:', await marked());

  // ---------- grouping, and the keyboard ----------
  await put(ask);
  await all();
  await p.click('#tkElMenu [aria-label="More actions"]');
  await p.click('#tkStrip button:has-text("Group")');
  await p.waitForFunction(() => __store.boardels.k0.ig);
  await p.keyboard.press('Escape');
  await settle(p);
  await click(500, 500);
  await click(103, 305);
  console.log('grouped, one click takes all:', await picked(p));
  await click(500, 500);
  await p.focus('g.inklayer');
  await p.keyboard.press('Enter');
  console.log('Enter picks, and Convert has the focus:', await p.evaluate(() => document.activeElement.textContent));
  await p.keyboard.press('Escape');
  await p.focus('g.inklayer');
  await p.keyboard.press('Enter');
  await p.evaluate(() => document.activeElement.blur());
  await p.keyboard.press('Delete');
  await p.waitForFunction(() => !__store.boardels.k0);
  console.log('Delete:', await shown(p), '|', await toast(p));
  console.log('errors', p.errs.length ? p.errs.join(' | ') : 'none');

  // ---------- a phone ----------
  p = await start(b, { width: 390, height: 844 }, true);
  await put([over, word(100, 400), word(140, 400)], sign, { T: ['Ask'] });
  const tap = async (x, y) => {
    await p.touchscreen.tap(...(await at(x, y)));
    await settle(p);
  };
  await tap(170, 320);
  console.log('phone, highlighter over a note:', await says());
  await convert();
  console.log('marked:', await marked());
  await tap(103, 405);
  const box = await p.locator('#tkElMenu').boundingBox();
  console.log('phone, a word:', await says(), 'menu on screen', box.x >= 0 && box.x + box.width <= 390);
  await convert();
  console.log('converted:', await shown(p));
  console.log('errors', p.errs.length ? p.errs.join(' | ') : 'none');
  await b.close();
})();
