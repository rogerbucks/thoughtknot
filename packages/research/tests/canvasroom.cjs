// Canvas, its controls: the dock, the zoom, the minimap and the sign never cover each other, at any width.
const { chromium, out: OUT, loaded, settle } = require('./pw.cjs');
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
  const ctx = await b.newContext({ viewport: { width: 1280, height: 800 } });
  const p = await ctx.newPage();
  p.on('pageerror', (e) => errs.push(e.message));
  p.on('console', (m) => {
    if (m.type() === 'error') errs.push(m.text());
  });
  await p.addInitScript(() => localStorage.setItem('rb.guide', '1'));
  await p.goto('file://' + OUT + '/index.html#overview');
  await loaded(p);
  await p.evaluate(() => {
    const S = __store,
      note = (text, x, y) => ({ topic: 't1', type: 'note', container: 'c0', text, x, y, w: 190, h: 60 });
    S.containers = { c0: { topic: 't1', name: 'Ideas', kind: 'board', filter: {} } };
    S.boardels = { a: note('First', 340, 200), b: note('Second', 640, 200), far: note('Away', 340, 440) };
    S.pages = { p1: { topic: 't1', name: 'Ideas', containers: ['c0'], at: 1 } };
    ['containers', 'boardels', 'pages'].forEach(__emit);
  });
  await p.waitForFunction(
    () => {
      if (document.querySelector('#view svg.board .drag[data-id="b"]')) return true;
      location.hash = '#pages-tt1-pp1';
      return false;
    },
    null,
    { polling: 500 },
  );
  await settle(p);

  // the pairs of controls that overlap, or 'none'
  const clash = () =>
    p.evaluate(() => {
      const seen = ['#tkDock', '#tkZoom', '#view .mmwrap', '#tkSign', '#tkSide', '#tkBottom']
        .map((q) => [q, document.querySelector(q)])
        .filter(([, e]) => e && e.getClientRects().length && getComputedStyle(e).visibility === 'visible')
        .map(([q, e]) => [q, e.getBoundingClientRect()]);
      const out = [];
      seen.forEach(([q, a], i) =>
        seen.slice(i + 1).forEach(([r, b]) => {
          if (a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom) out.push(q + ' on ' + r);
        }),
      );
      const off = seen.filter(([, r]) => r.left < 0 || r.right > innerWidth || r.top < 0 || r.bottom > innerHeight);
      return out.concat(off.map(([q]) => q + ' off the screen')).join(', ') || 'none';
    });
  const has = (q) =>
    p.$eval(q, (e) => e.getClientRects().length > 0 && getComputedStyle(e).visibility === 'visible').catch(() => false);
  const widths = [1440, 1280, 1180, 1100, 1024, 960, 900, 820, 768];
  const sweep = async (what) => {
    const bad = [];
    for (const w of widths) {
      await p.setViewportSize({ width: w, height: 800 });
      await settle(p);
      const c = await clash();
      if (c !== 'none') bad.push(w + ': ' + c);
    }
    console.log(what, bad.join(' | ') || 'nothing overlaps');
    await p.setViewportSize({ width: 1280, height: 800 });
    await settle(p);
  };
  await sweep('from 1440 to 768 wide:');
  await p.click('#tkRail [data-browse]');
  await p.waitForSelector('#tkSide');
  await sweep('with the pages and elements panel open:');
  await p.setViewportSize({ width: 1100, height: 800 });
  await settle(p);
  console.log('the minimap and the zoom both show at 1100', await has('#view .mmwrap'), await has('#tkZoom'));
  if (process.env.SHOT) await p.screenshot({ path: process.env.SHOT + '-room.png' });
  await p.setViewportSize({ width: 1280, height: 800 });
  await settle(p);
  for (const id of ['a', 'b']) {
    const r = await (await p.$(`#view .drag[data-id="${id}"]`)).boundingBox();
    await p.keyboard.down('Shift');
    await p.mouse.click(r.x + 40, r.y + 20);
    await p.keyboard.up('Shift');
    await settle(p);
  }
  console.log('two notes picked, their bar shows', await has('#tkMany'));
  await sweep('with two picked and the panel:');
  await p.click('#tkRail [data-browse]');
  await settle(p);
  await sweep('with two picked alone:');
  await p.setViewportSize({ width: 740, height: 800 });
  await settle(p);
  console.log('on a phone:', await clash(), await has('#view .mmwrap'));

  console.log('errors', errs.length ? errs.join(' | ') : 'none');
  await b.close();
})();
