// Tidy lays out pictures with the notes and items: nothing overlaps, a picture stays by its note, one Undo.
const { chromium, out: OUT, loaded, settle } = require('./pw.cjs');
const fs = require('fs');
const SVG =
  '<svg xmlns="http://www.w3.org/2000/svg" width="300" height="200"><rect width="300" height="200" fill="#88aacc"/></svg>';
(async () => {
  fs.writeFileSync(
    OUT + '/index.html',
    fs
      .readFileSync(require('path').join(__dirname, '..', 'app', 'index.html'), 'utf8')
      .replace('<script>', '<script src="mock.js"></script><script>'),
  );
  const b = await chromium.launch({ executablePath: process.env.CHROME || undefined });
  const p = await b.newPage({ viewport: { width: 1280, height: 800 } });
  const errs = [];
  p.on('pageerror', (e) => errs.push(e.message));
  p.on('console', (m) => {
    if (m.type() === 'error') errs.push(m.text());
  });
  await p.addInitScript(() => localStorage.setItem('rb.guide', '1'));
  await p.goto('file://' + OUT + '/index.html#overview');
  await loaded(p);
  await p.evaluate((svg) => {
    const S = __store,
      el = (type, x, y, more) => Object.assign({ topic: 't1', type, container: 'c0', x, y }, more);
    S.containers = {
      c0: { topic: 't1', name: 'Ideas', kind: 'board', filter: {} },
      c1: { topic: 't1', name: 'Sources', kind: 'list', filter: {} },
    };
    S.boardels = {
      a: el('note', 40, 80, { text: 'First' }),
      b: el('note', 60, 100, { text: 'Second' }),
      pic: el('image', 80, 120, { svg, name: 'Chart', w: 300, h: 200 }),
      loose: el('image', 90, 130, { svg, name: 'Photo', w: 420, h: 280 }),
      l1: { topic: 't1', type: 'link', container: 'c0', from: 'pic', to: 'a', label: 'shows' },
      card: el('card', 700, 60, { page: 'p1', refK: 'c', refId: 'c1', w: 300, h: 200 }),
    };
    S.layout = {};
    S.items = {};
    S.pages = { p1: { topic: 't1', name: 'Ideas', containers: ['c0', 'c1'], at: 1 } };
    ['items', 'containers', 'boardels', 'layout', 'pages'].forEach(__emit);
  }, SVG);
  await p.waitForFunction(
    () => {
      if (document.querySelector('#view svg.board .drag[data-id="loose"]')) return true;
      location.hash = '#pages-tt1-pp1';
      return false;
    },
    null,
    { polling: 500 },
  );
  await settle(p);
  const boxes = () =>
    p.evaluate(() =>
      [...document.querySelectorAll('#view svg.board .drag[data-id]')].map((g) => {
        const [, x, y] = /translate\(([-\d.]+) ([-\d.]+)\)/.exec(g.getAttribute('transform')),
          r = g.querySelector('rect');
        return { id: g.dataset.id, x: +x, y: +y, w: +r.getAttribute('width'), h: +r.getAttribute('height') };
      }),
    );
  const clash = (l) =>
    l.flatMap((m, i) =>
      l
        .slice(i + 1)
        .filter((n) => m.x < n.x + n.w && n.x < m.x + m.w && m.y < n.y + n.h && n.y < m.y + m.h)
        .map((n) => m.id + '+' + n.id),
    );
  const places = (l) => l.map((m) => m.id + ' ' + m.x + ',' + m.y).join(' | ');
  const was = await boxes();
  console.log('before: some boxes cover others', clash(was).length > 0);
  await p.keyboard.press('Control+a');
  await p.click('#tkMany [data-tool="more"]');
  await p.getByRole('button', { name: 'Tidy' }).click();
  await p.waitForFunction(() => /^Tidied/.test(document.querySelector('#toast').textContent));
  await settle(p);
  const now = await boxes(),
    of = (id) => now.find((m) => m.id === id);
  console.log(await p.$eval('#toast', (e) => e.firstChild.textContent));
  console.log('after: boxes that cover others', clash(now).join() || 'none');
  console.log(
    'both pictures moved',
    ['pic', 'loose'].every((i) => places(was).indexOf(places([of(i)])) < 0),
  );
  const gap = of('pic').y - of('a').y - of('a').h;
  console.log('the linked picture is just under its note', of('pic').x === of('a').x && gap > 0 && gap < 40);
  await p.click('#toast button');
  await settle(p);
  console.log('Undo puts everything back', places(await boxes()) === places(was));
  console.log('errors', errs.length, errs.join(' | ').slice(0, 300));
  await b.close();
})();
