// Canvas, link lines and note colours: links bend from side to side, and one colour goes to every picked note.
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
    const link = (from, to, label) => ({ topic: 't1', type: 'link', container: 'c0', from, to, label });
    S.boardels = {
      top: note('Parent', 340, 60),
      a: note('First child', 100, 260),
      b: note('Second child', 580, 260),
      side: note('Beside', 900, 160),
      over: note('Overlaps', 640, 290),
      l1: link('top', 'a', 'because'),
      l2: link('top', 'b', ''),
      l3: link('b', 'side', ''),
      l4: link('b', 'over', ''),
    };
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

  const path = (id) => p.$eval(`#view .bedge[data-id="l:${id}"] path`, (e) => e.getAttribute('d'));
  const box = (id) =>
    p.$eval(`#view .drag[data-id="${id}"]`, (g) => {
      const [, x, y] = /translate\(([-\d.]+) ([-\d.]+)\)/.exec(g.getAttribute('transform')).map(Number),
        r = g.querySelector('rect');
      return { x, y, w: +r.getAttribute('width'), h: +r.getAttribute('height') };
    });
  const ends = async (id) => {
    const n = (await path(id)).match(/-?[\d.]+/g).map(Number);
    return [n.slice(0, 2).join(), n.slice(-2).join()];
  };

  // ---------- lines ----------
  const [top, a, b1, side] = [await box('top'), await box('a'), await box('b'), await box('side')];
  const under = `${top.x + top.w / 2},${top.y + top.h}`;
  const e1 = await ends('l1');
  const e2 = await ends('l2');
  console.log('links are curves', / C/.test(await path('l1')), / C/.test(await path('l2')));
  console.log('both leave a parent from the middle of its lower side', e1[0] === under, e2[0] === under);
  console.log('and reach the middle of a child’s upper side', e1[1] === `${a.x + a.w / 2},${a.y}`);
  const e3 = await ends('l3');
  console.log(
    'a box beside is reached from side to side',
    e3[0] === `${b1.x + b1.w},${b1.y + b1.h / 2}`,
    e3[1] === `${side.x},${side.y + side.h / 2}`,
  );
  console.log('boxes that overlap keep a straight line', / L/.test(await path('l4')));
  console.log(
    'the label sits on the middle of its line',
    await p.$eval('#view .bedge[data-id="l:l1"]', (g) => {
      const path = g.querySelector('path'),
        m = path.getPointAtLength(path.getTotalLength() / 2),
        t = g.querySelector('.elab text');
      return Math.abs(t.getAttribute('x') - m.x) < 3 && Math.abs(t.getAttribute('y') - 4 - m.y) < 3;
    }),
  );
  if (process.env.SHOT) await p.screenshot({ path: process.env.SHOT + '-links.png' });

  // ---------- colour ----------
  const cols = () => p.evaluate(() => ['top', 'a', 'b', 'side'].map((i) => __store.boardels[i].hlc || '-').join(' '));
  const revs = () => p.evaluate(() => ['top', 'a', 'b', 'side'].map((i) => __store.boardels[i].rev || 0).join());
  const pick = async (id) => {
    const r = await (await p.$(`#view .drag[data-id="${id}"]`)).boundingBox();
    await p.keyboard.down('Shift');
    await p.mouse.click(r.x + 40, r.y + 20);
    await p.keyboard.up('Shift');
    await settle(p);
  };
  for (const id of ['top', 'a', 'b']) await pick(id);
  const was = await revs();
  await p.click('#tkMany [data-tool="highlighter"]');
  await p.waitForSelector('#tkColours');
  console.log('the sign offers Colour, and opening it changes nothing', (await revs()) === was, await cols());
  await p.click('#tkColours [data-hex="#22C55E"] >> nth=0');
  await p.waitForFunction(() => ['top', 'a', 'b'].every((i) => __store.boardels[i].hlc === '#22C55E'));
  console.log('one colour goes to every picked note', await cols());
  await settle(p);
  if (process.env.SHOT) await p.screenshot({ path: process.env.SHOT + '-colours.png' });
  await p.keyboard.press('Escape');
  await p.waitForFunction(() => !document.querySelector('#tkColours:popover-open'));
  console.log(
    'Escape closes the colours and keeps the notes picked',
    await p.$$eval('#view .drag.msel', (l) => l.length),
  );
  await p.keyboard.press('Control+z');
  await p.waitForFunction(() => ['top', 'a', 'b'].every((i) => !__store.boardels[i].hl));
  console.log('one Undo takes it off them all', await cols());

  console.log('errors', errs.length ? errs.join(' | ') : 'none');
  await b.close();
})();
