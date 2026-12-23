// Kanban with rows and other columns (spec/62): lanes by person, and a grid by any property. Cards move both ways with
// Undo. The gallery finds Lanes and Grid. With no rows chosen, Kanban is as it was. Then a phone.
const { chromium, out: OUT, settle, loaded } = require('./pw.cjs');
const fs = require('fs');
(async () => {
  fs.writeFileSync(
    OUT + '/index.html',
    fs
      .readFileSync(require('path').join(__dirname, '..', 'app', 'index.html'), 'utf8')
      .replace('<script>', '<script src="mock.js"></script><script>'),
  );
  const b = await chromium.launch({ executablePath: process.env.CHROME });
  const errs = [];
  const start = async (viewport, touch) => {
    const ctx = await b.newContext({ viewport, hasTouch: touch, isMobile: touch, reducedMotion: 'reduce' });
    const p = await ctx.newPage();
    p.on('pageerror', (e) => errs.push(e.message));
    p.on('console', (m) => m.type() === 'error' && errs.push(m.text()));
    await p.goto('file://' + OUT + '/index.html#overview');
    await loaded(p);
    await p.evaluate(() => {
      const S = __store;
      S.items = {};
      [
        ['Draft', { stage: 'Backlog', actor: 'Ana', size: 'small' }],
        ['Check', { stage: 'Backlog', actor: 'Bo', size: 'large' }],
        ['Print', { actor: 'Ana', size: 'small' }],
        ['Send', {}],
      ].forEach(([name, props], i) => {
        S.items['i' + i] = { topic: 't1', kind: i === 1 ? 'risk' : 'control', name, status: 'not checked', props };
      });
      S.relations = {};
      S.containers = { c1: { topic: 't1', name: 'All of it', kind: 'table', filter: {} } };
      S.pages = {
        p1: { topic: 't1', name: 'Work', containers: ['c1'], at: 1 },
        p2: { topic: 't1', name: 'Empty', containers: [], at: 2 },
      };
      S.boardels = {};
      S.plans = {};
      ['items', 'relations', 'containers', 'pages', 'boardels', 'plans'].forEach(__emit);
    });
    return { ctx, p };
  };
  const names = { kanban: 'Kanban' };
  const open = async (p, view, page = 'p1') => {
    await settle(p);
    await p.evaluate(
      ([v, pg]) => {
        __reg.setPageViewOf(pg, v);
        location.hash = '#pages-tt1-p' + pg;
        __emit('pages');
      },
      [view, page],
    );
    await p.waitForFunction(
      ([name, pg]) =>
        location.hash === '#pages-tt1-p' + pg &&
        [...document.querySelectorAll('#view h2')].some((e) => e.textContent.startsWith(name)),
      [names[view], page],
    );
    await settle(p);
  };
  const says = (p) => p.$$eval('#view .sowhat', (x) => x[x.length - 1].textContent);
  const toast = (p) => p.textContent('#toast span');
  const undo = async (p) => {
    await p.click('#toast button:text-is("Undo")');
    await settle(p);
  };
  const press = async (p, sel, key = 'Enter') => {
    await p.focus(sel);
    await p.keyboard.press(key);
    await settle(p);
  };
  // found and measured in one step: a redraw between the two would measure a box that is gone, at 0, 0
  const mid = (p, sel) =>
    p.evaluate((q) => {
      const r = document.querySelector(q).getBoundingClientRect();
      return [r.x + r.width / 2, r.y + r.height / 2];
    }, sel);
  const drag = async (p, from, to) => {
    await p.evaluate((q) => document.querySelector(q).scrollIntoView({ block: 'center' }), from);
    await settle(p);
    const a = await mid(p, from),
      z = await mid(p, to);
    await p.mouse.move(...a);
    await p.mouse.down();
    await p.mouse.move(a[0] + 8, a[1] + 4);
    await p.mouse.move(...z, { steps: 4 });
    await p.mouse.up();
    await settle(p);
  };

  const fits = (p) => p.evaluate(() => document.documentElement.scrollWidth <= innerWidth);
  const cells = (p) =>
    p.$$eval('.kg-cell', (x) =>
      x
        .map((c) => [c, [...c.querySelectorAll('.kcard')].map((e) => e.dataset.id).join('+')])
        .filter((c) => c[1])
        .map(([c, ids]) => (c.dataset.row || '-') + '/' + c.dataset.col + ':' + ids)
        .join(' '),
    );
  const pick = async (p, k, v) => {
    await p.selectOption('[data-k="kg:' + k + '"]', v);
    await settle(p);
  };
  const waits = (p) => p.$$eval('.pl-chip', (x) => x.map((e) => e.textContent).join(', '));
  const props = (p, id) => p.evaluate((x) => JSON.stringify(__store.items[x].props), id);
  const cell = (row, col) => '.kg-cell[data-row="' + row + '"][data-col="' + col + '"]';

  let { ctx, p } = await start({ width: 1366, height: 900 }, false);
  await open(p, 'kanban');
  console.log('plain', await p.$$eval('.kg', (x) => x.length), '| rows', await p.$$eval('[data-k="kg:rows"] option', (x) => x.map((o) => o.text).join(', '))); // prettier-ignore

  await pick(p, 'rows', 'actor');
  console.log('lanes', await p.$$eval('.kg-lane', (x) => x.map((e) => e.textContent).join(', ')), '|', await cells(p));
  console.log('waiting', await waits(p));
  const heads = await p.$$eval('.kg-cell', (x) => [...new Set(x.map((e) => e.dataset.col))]);
  await drag(p, '.kcard[data-id="i0"] p', cell('Bo', heads[1]));
  console.log('dragged', await props(p, 'i0'), '|', await toast(p));
  await undo(p);
  console.log('undone', await props(p, 'i0'));
  await p.click('.kcard[data-id="i0"] button:text-is("↓")');
  await settle(p);
  console.log('down', await cells(p));
  await press(p, '.pl-chip[data-id="i3"]');
  console.log('pressed', await cells(p), '|', await toast(p));

  await p.click('button:text-is("Add a row")');
  await p.fill('dialog input', 'Cy');
  await p.click('dialog button:text-is("Add")');
  await settle(p);
  console.log('added', await p.$$eval('.kg-lane', (x) => x.map((e) => e.textContent).join(', ')));

  // columns by a property, rows by kind: a card keeps its kind
  await pick(p, 'cols', 'p:size');
  await pick(p, 'rows', 'kind');
  console.log('grid', await cells(p), '| waiting', await waits(p));
  await drag(p, '.kcard[data-id="i0"] p', '.kg-cell[data-col="large"]:has(.kcard[data-id="i1"])');
  console.log('kind stays', await p.textContent('#toast'), '|', await props(p, 'i0'));

  // the gallery finds both by name
  for (const name of ['Lanes', 'Grid']) {
    await p.evaluate(() => document.activeElement.blur());
    await p.keyboard.press('g');
    await p.fill('#tkViewQ', name.toLowerCase());
    const first = await p.textContent('#tkViews .tk-vpcard b');
    await p.keyboard.press('Enter');
    await settle(p);
    console.log(
      'found',
      first,
      '|',
      await p.$$eval('.kg-bar select', (x) => x.map((e) => e.selectedOptions[0].text).join(' by ')),
    );
  }
  await open(p, 'kanban', 'allpages');
  await pick(p, 'rows', 'actor');
  console.log('all pages', await cells(p));
  await open(p, 'kanban', 'p2');
  await pick(p, 'rows', 'actor');
  console.log('empty', await p.$$eval('.kg-cell', (x) => x.length > 0));
  await ctx.close();

  ({ ctx, p } = await start({ width: 390, height: 844 }, true));
  await open(p, 'kanban');
  await pick(p, 'rows', 'actor');
  console.log('phone', await p.$$eval('.kg .kcard', (x) => x.length), 'cards | fits', await fits(p));
  await p.tap('.kcard[data-id="i0"] button:text-is("↓")');
  await settle(p);
  console.log('tapped', await toast(p));
  console.log('errors', JSON.stringify(errs));
  await b.close();
})();
