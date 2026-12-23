// Shared by the ink scenarios that work in every view: a small workspace, a pen, and what is stored in plain words.
const { out: OUT, settle } = require('../pw.cjs');
const fs = require('fs');
const path = require('path');

const PIC =
  '<svg xmlns="http://www.w3.org/2000/svg" width="400" height="230"><rect width="400" height="230" fill="#cde"/></svg>';

/* the built page, with the mock store in front of it */
function pageOut() {
  const page = fs.readFileSync(path.join(__dirname, '..', '..', 'app', 'index.html'), 'utf8');
  fs.writeFileSync(OUT + '/index.html', page.replace('<script>', '<script src="mock.js"></script><script>'));
}

/* one page with five notes and a picture on its canvas, and a Kanban with two actions */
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
  await p.evaluate((pic) => {
    const S = __store;
    S.containers = {
      c0: { topic: 't1', name: 'Plan board', kind: 'board', filter: {} },
      k0: { topic: 't1', name: 'Stages', kind: 'kanban' },
    };
    S.boardels = {};
    ['Pick a supplier', 'Sign the contract', 'Train the team', 'Move the data', 'Agree the budget'].forEach((t, i) => {
      const text = t + '\nCompare three suppliers on price, delivery time and support before the board meets.';
      const at = { x: 40 + i * 230, y: 60, w: 200, by: 'you', createdAt: i + 1 };
      S.boardels['n' + i] = { topic: 't1', type: 'note', container: 'c0', text, ...at };
    });
    const im = { topic: 't1', type: 'image', container: 'c0', name: 'Site plan', svg: pic, nw: 400, nh: 230 };
    S.boardels.im = { ...im, x: 40, y: 300, w: 300, by: 'you', createdAt: 9 };
    S.items = S.layout = {};
    S.plans = {
      a: { topic: 't1', action: 'Call them', stage: 'Backlog', pri: 'High' },
      b: { topic: 't1', action: 'Visit the depot', stage: 'Doing' },
    };
    S.pages = { p1: { topic: 't1', name: 'Plan', containers: ['c0'], at: 1 } };
    /* every note has its place in the reading order, as in a real workspace */
    S.placements = {};
    ['n0', 'n1', 'n2', 'n3', 'n4', 'im'].forEach((id, at) => {
      const el = { c: 'boardels', id };
      S.placements['pl-p1-' + id] = { topic: 't1', page: 'p1', el, section: '', at, home: true };
    });
    ['items', 'layout', 'containers', 'boardels', 'plans', 'pages', 'placements'].forEach(__emit);
  }, PIC);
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
  return Object.assign(p, tools(p, touch), { cdp: touch ? await ctx.newCDPSession(p) : null });
}

const ring = (r, pad) =>
  Array.from({ length: 21 }, (_, i) => [
    r.x + r.width / 2 + (r.width / 2 + pad) * Math.cos(i * 0.31),
    r.y + r.height / 2 + (r.height / 2 + pad) * Math.sin(i * 0.31),
  ]);

function tools(p, touch) {
  const t = {};
  /* the page's view: canvas, document, outline or slides */
  t.mode = async (name) => {
    await p.evaluate((m) => {
      [...document.querySelectorAll('.pmodes button')].find((x) => x.textContent.toLowerCase() === m).click();
    }, name);
    await settle(p);
  };
  t.box = (sel) =>
    p
      .locator('#view ' + sel)
      .first()
      .boundingBox();
  t.item = (id) => t.box(`[data-id="${id}"]`);
  /* where some words are in an item */
  t.words = async (id, words) => {
    const r = await p.evaluate(
      ([id, words]) => {
        const walk = document.createTreeWalker(document.querySelector(`#view [data-id="${id}"]`), 4);
        for (let n = walk.nextNode(); n; n = walk.nextNode()) {
          const i = n.data.indexOf(words);
          if (i < 0) continue;
          const g = document.createRange();
          g.setStart(n, i);
          g.setEnd(n, i + words.length);
          const b = g.getBoundingClientRect();
          return { x: b.x, y: b.y, width: b.width, height: b.height };
        }
        return null;
      },
      [id, words],
    );
    if (!r) throw new Error('no "' + words + '" in ' + id);
    return r;
  };
  t.pen = async () => {
    if (touch) {
      await p.tap('#tkBottom [aria-label="Tools"]');
      await p.tap('#tkStrip button:has-text("Draw")');
    } else await p.click('#tkDockDraw');
    await p.waitForSelector('#tkDrawDone');
    await settle(p);
  };
  t.tool = async (id) => {
    await p.click('#' + id);
    await settle(p);
  };
  t.done = () => t.tool('tkDrawDone');
  /* one stroke, with a mouse or a finger */
  t.draw = async (pts) => {
    if (touch) {
      const send = (type, q) =>
        p.cdp.send('Input.dispatchTouchEvent', { type, touchPoints: q ? [{ x: q[0], y: q[1] }] : [] });
      await send('touchStart', pts[0]);
      for (const q of pts.slice(1)) await send('touchMove', q);
      await send('touchEnd');
    } else {
      await p.mouse.move(...pts[0]);
      await p.mouse.down();
      for (const q of pts.slice(1)) await p.mouse.move(...q, { steps: 2 });
      await p.mouse.up();
    }
    await settle(p);
  };
  t.ring = (r, pad) => t.draw(ring(r, pad));
  t.hit = async (x, y) => {
    await p.mouse.click(x, y);
    await settle(p);
  };
  t.undo = async () => {
    await p.click('#toast button');
    await p.waitForFunction(() => /Undone/.test(document.querySelector('#toast').textContent));
    await settle(p);
  };
  /* what Convert says it will do, and doing it */
  t.says = () => p.getAttribute('#tkElMenu .tk-first', 'title', { timeout: 500 }).catch(() => 'no Convert');
  t.convert = async () => {
    await p.click('#tkElMenu .tk-first');
    await p.waitForFunction(() => !document.querySelector('#tkElMenu') && !document.querySelector('.inkbusy'));
    await settle(p);
  };
  /* the stored ink, in words */
  t.ink = () =>
    p.evaluate(() => {
      const E = __store.boardels,
        name = (id) =>
          ((E[id] || {}).text || (__store.plans[id] || {}).action || (E[id] || {}).name || id).split('\n')[0];
      const all = Object.values(E).filter((e) => e.type === 'ink');
      const say = (e) => {
        const a = e.at;
        if (!a) return 'on the canvas';
        if (a.of) return 'the head of a line';
        if (a.k === 'words') return a.how + ' "' + a.q + '" in ' + name(a.id);
        if (a.k === 'set') return 'one ring round ' + a.ids.map(name).join(' and ');
        if (a.k === 'line') return 'a line from ' + name(a.from) + ' to ' + name(a.to);
        return { item: 'beside ', place: 'a place on ', view: 'on the view' }[a.k] + (a.id ? name(a.id) : '');
      };
      return all.length ? all.map(say).join('; ') : 'none';
    });
  /* how many strokes show, and on how many items a dot says that there are more */
  t.shows = () =>
    p.evaluate(() => {
      const n = (q) => document.querySelectorAll(q).length;
      return n('.inksheet path.ink') + ' strokes, ' + n('.inkdot') + ' dots';
    });
  return t;
}

module.exports = { start, pageOut, ring };
