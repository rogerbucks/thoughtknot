// What the scenarios about the pieces of a note share: a workspace with one note, and ways to read its panel.
const { chromium, out: OUT, loaded, settle } = require('../pw.cjs');
const fs = require('fs');
const path = require('path');
module.exports = async function noteKit(launch = {}) {
  fs.writeFileSync(
    OUT + '/index.html',
    fs
      .readFileSync(path.join(__dirname, '..', '..', 'app', 'index.html'), 'utf8')
      .replace('<script>', '<script src="mock.js"></script><script>'),
  );
  const b = await chromium.launch({ executablePath: process.env.CHROME || undefined, ...launch });
  const errs = [];
  /** A page with the note open on its canvas. o: {touch, init: [function, argument]}. The clock stands still once
   * __at(seconds) sets it, so every time shown is exact. */
  const start = async (o = {}) => {
    const viewport = o.touch ? { width: 390, height: 844 } : { width: 1280, height: 800 };
    const ctx = await b.newContext({ viewport, hasTouch: !!o.touch, isMobile: !!o.touch });
    const p = await ctx.newPage();
    p.on('pageerror', (e) => errs.push(e.message));
    p.on('console', (m) => {
      if (m.type() === 'error') errs.push(m.text());
    });
    await p.addInitScript(() => {
      localStorage.setItem('rb.guide', '1');
      const real = Date.now;
      let at = 0;
      Date.now = () => at || real();
      window.__at = (sec) => (at = (window.__t0 = window.__t0 || real()) + sec * 1000);
    });
    if (o.init) await p.addInitScript(o.init[0], o.init[1]);
    await p.goto('file://' + OUT + '/index.html#overview');
    if (o.touch)
      await p.waitForFunction(() => /^#overview-t/.test(location.hash) && !!document.querySelector('#tkTop'));
    else await loaded(p);
    await p.evaluate(() => {
      const S = __store;
      S.containers = { c0: { topic: 't1', name: 'Ideas canvas', kind: 'board', filter: {} } };
      S.boardels = {
        a: { topic: 't1', type: 'note', container: 'c0', text: 'Access review', x: 40, y: 80, by: 'you' },
      };
      S.layout = {};
      S.placements = {};
      S.pages = { p1: { topic: 't1', name: 'Ideas', containers: ['c0'], at: 1 } };
      ['containers', 'boardels', 'layout', 'placements', 'pages'].forEach(__emit);
    });
    await board(p);
    return { ctx, p };
  };
  const board = async (p) => {
    await p.waitForFunction(
      () => {
        if (document.querySelector('#view svg.board .drag[data-id="a"]')) return true;
        location.hash = '#pages-tt1-pp1';
        return false;
      },
      null,
      { polling: 500 },
    );
    await settle(p);
  };
  const open = async (p, id = 'a') => {
    await p.evaluate((i) => openNotes([i]), id);
    await p.waitForSelector('#tkNotePieces');
    await settle(p);
  };
  const says = (p) => p.evaluate(() => (document.querySelector('#tkNoteSay span') || {}).textContent || '');
  const body = (p, id = 'a') => p.evaluate((i) => (__store.boardels[i] || {}).body || [], id);
  const shows = (p) =>
    p.$$eval('.tk-pz', (x) =>
      x.map((e) => [e.querySelector('.tk-pzname'), e.querySelector('.tk-pzwhen')].map((y) => y.textContent).join('|')),
    );
  const say = async (p, sec, words) => {
    await p.evaluate(
      ([s, w]) => {
        __at(s);
        __dictSay(w);
      },
      [sec, words],
    );
    await settle(p);
  };
  const press = async (p, sel) => {
    await p.click(sel);
    await settle(p);
  };
  const undo = (p) => press(p, '#tkNoteUndo');
  const close = async (p) => {
    await p.click('#dlg .dhead button:has-text("Close")');
    await p.waitForSelector('#dlg:not([open])', { state: 'attached' });
    await settle(p);
  };
  /** On a phone: nothing scrolls sideways, and every button is at least 44 px high. */
  const fits = (p) =>
    p.evaluate(() => {
      const d = document.querySelector('#dlg .dbox');
      const all = [...document.querySelectorAll('#tkNotePieces button:not(.rich-bar button), #tkNotePieces a')];
      return (
        d.scrollWidth <= d.clientWidth &&
        all.filter((e) => e.offsetWidth).every((e) => e.getBoundingClientRect().height >= 43.5)
      );
    });
  return { b, errs, start, board, open, says, body, shows, say, press, undo, close, fits, settle };
};
