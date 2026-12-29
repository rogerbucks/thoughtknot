// Links between a note and the card of a section or a sub-page: made, drawn, moved, copied and deleted like any other.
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
  const p = await b.newPage({ viewport: { width: 1400, height: 900 } });
  const errs = [];
  p.on('pageerror', (e) => errs.push(e.message));
  p.on('console', (m) => {
    if (m.type() === 'error') errs.push(m.text());
  });
  await p.addInitScript(() => localStorage.setItem('rb.guide', '1'));
  await p.goto('file://' + OUT + '/index.html#overview');
  await loaded(p);
  await p.evaluate(() => {
    const S = __store,
      el = (type, x, y, more) => Object.assign({ topic: 't1', type, container: 'c0', x, y }, more);
    S.containers = {
      c0: { topic: 't1', name: 'Ideas', kind: 'board', filter: {} },
      c1: { topic: 't1', name: 'Sources', kind: 'list', filter: {} },
    };
    S.boardels = {
      a: el('note', 420, 120, { text: 'First' }),
      k1: el('card', 700, 240, { page: 'p1', refK: 'c', refId: 'c1', w: 300, h: 180 }),
      k2: el('card', 420, 300, { page: 'p1', refK: 'p', refId: 'p2', w: 220, h: 120 }),
    };
    S.pages = {
      p1: { topic: 't1', name: 'Plan', containers: ['c0', 'c1'], at: 1 },
      p2: { topic: 't1', name: 'Costs', parent: 'p1', containers: [], at: 1 },
      p3: { topic: 't1', name: 'Other', containers: [], at: 2 },
    };
    ['containers', 'boardels', 'pages'].forEach(__emit);
  });
  await p.waitForFunction(
    () => {
      if (document.querySelector('#view .pcard[data-id="pc~p1~p~p2"]')) return true;
      location.hash = '#pages-tt1-pp1';
      return false;
    },
    null,
    { polling: 500 },
  );
  await settle(p);
  // found and measured in one step: a redraw in between would leave a box that is no longer on the page, at 0, 0
  const head = (id) =>
    p.evaluate((id) => {
      const r = document.querySelector(`#view .drag[data-id="${id}"]`).getBoundingClientRect();
      return { x: r.left + 60, y: r.top + 12 };
    }, id);
  const tap = async (id) => {
    const q = await head(id);
    await p.mouse.click(q.x, q.y);
    await settle(p);
  };
  const links = () =>
    p.evaluate(() =>
      Object.values(__store.boardels)
        .filter((e) => e.type === 'link' && e.container === 'c0')
        .map((e) => e.from + ' ' + e.label + ' ' + e.to)
        .sort()
        .join(', '),
    );
  const line = () => p.$$eval('#view .bedge path.edge', (l) => l.map((e) => e.getAttribute('d')).join(' | '));

  // ---------- made with the Link tool, in both directions ----------
  const link = async (from, to, label) => {
    await p.keyboard.press('l');
    await tap(from);
    await tap(to);
    await p.waitForSelector('dialog[open] #f_label');
    const ends = await p.$$eval('#f_arrow option', (l) => l[1].textContent);
    await p.fill('#f_label', label);
    await p.press('#f_label', 'Enter');
    await p.waitForFunction((t) => Object.values(__store.boardels).some((e) => e.label === t), label);
    await settle(p);
    return ends;
  };
  console.log('the form says', await link('a', 'pc~p1~c~c1', 'uses'));
  console.log('and', await link('pc~p1~p~p2', 'a', 'about'));
  console.log('a link keeps the section or the page itself:', await links());
  console.log('drawn', await p.$$eval('#view .bedge', (l) => l.length));

  // ---------- the line follows the card ----------
  const was = await line(),
    q = await head('pc~p1~c~c1');
  await p.mouse.move(q.x, q.y);
  await p.mouse.down();
  await p.mouse.move(q.x + 40, q.y + 60, { steps: 4 });
  const live = await line();
  await p.mouse.up();
  await settle(p);
  console.log('while it is dragged', live !== was, '· after the drop', (await line()) !== was);
  await tap('pc~p1~c~c1');
  console.log('its actions', await p.$$eval('#tkElMenu button', (l) => l.map((x) => x.ariaLabel).join(', ')));
  await p.keyboard.press('Escape');
  await p.keyboard.press('Escape');

  // ---------- the rest of the app knows ----------
  const broken = () => p.evaluate(() => __many.orphans().broken.length);
  console.log('broken records', await broken());
  console.log(
    'what Claude reads',
    await p.evaluate(() =>
      __link
        .board()
        .board.links.map((l) => l.from + ' ' + l.label + ' ' + l.to)
        .sort()
        .join(', '),
    ),
  );
  // a copy of the page has its own section and sub-page, and its links and cards go to those
  await p.evaluate(() => {
    const mac = /Mac|iP/.test(navigator.platform);
    const src = document.querySelector('#sidebody .trow[data-key="p:p1"]'),
      dst = document.querySelector('#sidebody .trow[data-key="p:p3"]'),
      dt = new DataTransfer(),
      r = dst.getBoundingClientRect(),
      ev = (n, el) =>
        el.dispatchEvent(
          new DragEvent(n, {
            bubbles: true,
            cancelable: true,
            dataTransfer: dt,
            clientX: r.left + 20,
            clientY: r.top + r.height * 0.9,
            altKey: mac,
            ctrlKey: !mac,
          }),
        );
    ev('dragstart', src);
    ev('dragover', dst);
    ev('drop', dst);
    ev('dragend', src);
  });
  await p.waitForFunction(() => Object.values(__store.pages).some((x) => x.name === 'Plan (copy)'));
  await settle(p);
  console.log(
    'a copy links to its own parts',
    await p.evaluate(() => {
      const pages = Object.entries(__store.pages),
        [id, pg] = pages.find(([, x]) => x.name === 'Plan (copy)'),
        kid = pages.find(([, x]) => x.parent === id)[0],
        els = Object.entries(__store.boardels).filter(([, e]) => e.container === pg.containers[0]),
        name = (x) =>
          ({ [pg.containers[1]]: 'its section', [kid]: 'its sub-page' })[x] || (x === 'a' ? 'old' : 'its note');
      return (
        els
          .filter(([, e]) => e.type === 'link')
          .map(([, e]) => name(e.from) + ' ' + e.label + ' ' + name(e.to))
          .sort()
          .join(', ') +
        ' · cards ' +
        els.filter(([, e]) => e.type === 'card' && e.page === id && name(e.refId) !== 'its note').length
      );
    }),
    '· broken',
    await broken(),
  );

  // ---------- deleting the section or the page takes its links, and Undo brings them back ----------
  await p.keyboard.press('b');
  await p.waitForSelector('#tkSide');
  const del = async (id) => {
    await p.click(`#tkSide [data-k="more:${id}"]`);
    await p.waitForSelector('#tkBrMenu:popover-open');
    await p.click('#tkBrMenu .tk-danger');
    await settle(p);
  };
  await del('c1');
  await p.waitForFunction(() => !__store.containers.c1);
  console.log('without the section', await links());
  await p.click('#toast button');
  await p.waitForFunction(() => !!__store.containers.c1);
  await settle(p);
  await del('p2');
  await p.waitForFunction(() => !__store.pages.p2);
  console.log('without the sub-page', await links(), '· broken', await broken());
  await p.click('#toast button');
  await p.waitForFunction(() => !!__store.pages.p2);
  await settle(p);
  console.log('Undo', await links());
  console.log('errors', errs.length, errs.join(' | ').slice(0, 300));
  await b.close();
})();
