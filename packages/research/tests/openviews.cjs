// Every view opens on a page of plain notes with no dates, no fields and no links. Each lets a person put the missing
// data in right there. They drag a note to a day, draw a bar, drop a note on the matrix, or type a rule. They can draw
// an arrow, drag into a column and fill a cell. Each is saved on the note, with Undo. Then the same by touch.
const { chromium, out: OUT, settle } = require('./pw.cjs');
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
  const start = async (viewport, touch) => {
    const ctx = await b.newContext({ viewport, hasTouch: touch, isMobile: touch });
    const p = await ctx.newPage();
    p.on('pageerror', (e) => errs.push(e.message));
    p.on('console', (m) => {
      if (m.type() === 'error') errs.push(m.text());
    });
    await p.addInitScript(() => localStorage.setItem('rb.guide', '1'));
    await p.goto('file://' + OUT + '/index.html#overview');
    await p.waitForFunction(() => /^#overview-t/.test(location.hash) && !!document.querySelector('#tkTop'));
    await p.evaluate(() => {
      const S = __store,
        note = (text, y) => ({ topic: 't1', type: 'note', container: 'c0', text, x: 40, y });
      S.items = {};
      S.layout = {};
      S.placements = {};
      S.relations = {};
      S.plans = {};
      S.containers = { c0: { topic: 't1', name: 'Ideas canvas', kind: 'board', filter: {} } };
      S.boardels = { a: note('Draft the plan', 80), b: note('Review it', 180), c: note('Send it out', 280) };
      S.pages = {
        p1: { topic: 't1', name: 'Ideas', containers: ['c0'], at: 1 },
        p2: { topic: 't1', name: 'Empty', containers: [], at: 2 },
      };
      ['items', 'containers', 'boardels', 'layout', 'placements', 'relations', 'plans', 'pages'].forEach(__emit);
    });
    return { ctx, p };
  };
  const show = async (p, view, sel, page = 'p1') => {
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
      ([s, pg]) => location.hash === '#pages-tt1-p' + pg && !!document.querySelector('#view ' + s),
      [sel, page],
    );
    await settle(p);
  };
  // the middle of something, measured in one go: a late redraw swaps elements for new ones
  const mid = (p, sel) =>
    p.evaluate((s) => {
      const r = document.querySelector(s).getBoundingClientRect();
      return { x: r.x + r.width / 2, y: r.y + r.height / 2, l: r.x, t: r.y, w: r.width, h: r.height };
    }, sel);
  const drag = async (p, from, to, key) => {
    await settle(p);
    await p.mouse.move(from.x, from.y);
    await p.mouse.down();
    await p.mouse.move(from.x + 10, from.y + 4);
    await p.mouse.move(to.x, to.y, { steps: 5 });
    const live = await p.evaluate(() => (document.querySelector('.pl-ghost span') || {}).textContent || '');
    if (key) await p.keyboard.press(key);
    await p.mouse.up();
    await settle(p);
    return live;
  };
  const chip = (id) => '.pl-chip[data-id="' + id + '"]';
  const waiting = (p) => p.$$eval('.pl-wait .pl-chip', (x) => x.map((e) => e.textContent).join(', ') || 'none');
  const note = (p, id) =>
    p.evaluate((id) => {
      const { start, due, props } = __store.boardels[id];
      return JSON.stringify({ start, due, props });
    }, id);
  const toast = (p) => p.textContent('#toast span');
  const undo = async (p) => {
    await p.click('#toast button:text-is("Undo")');
    await settle(p);
  };

  // ---------- computer ----------
  let { ctx, p } = await start({ width: 1280, height: 900 }, false);
  // timeline: the axis is there with nothing on it; a drag shows the day and saves it
  await show(p, 'timeline', 'svg.tl');
  console.log('timeline waits', await waiting(p));
  const axis = await mid(p, '.tl-wrap');
  await drag(p, await mid(p, chip('a')), { x: axis.l + 200, y: axis.t + 80 }, 'Escape');
  console.log('escape', await note(p, 'a'));
  const day = await drag(p, await mid(p, chip('a')), { x: axis.l + 200, y: axis.t + 80 });
  await p.waitForSelector('.tl-mark[data-id="a"]');
  console.log(
    'dropped on the day it said',
    await p.evaluate((d) => {
      const s = __store.boardels.a.start,
        f = { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' };
      return new Date(s + 'T00:00:00Z').toLocaleDateString(undefined, f) === d;
    }, day),
    '| waits',
    await waiting(p),
  );
  const x0 = (await mid(p, '.tl-mark[data-id="a"] .tl-dot')).x;
  await drag(p, await mid(p, chip('b')), { x: axis.l + 60, y: axis.t + 80 });
  await p.waitForSelector('.tl-mark[data-id="b"]');
  console.log('the axis held still', Math.abs((await mid(p, '.tl-mark[data-id="a"] .tl-dot')).x - x0) < 2);
  await undo(p);
  console.log('undone', await note(p, 'b'));
  // project plan: a bar drawn across a note's own row
  await show(p, 'plan', 'svg.gt');
  const lane = await mid(p, '.gt-blank[data-id="b"] .gt-hit');
  await drag(p, { x: lane.l + 60, y: lane.y }, { x: lane.l + 180, y: lane.y });
  await p.waitForSelector('.gt-row[data-id="b"]');
  console.log(
    'bar drawn',
    await p.evaluate(() => {
      const n = __store.boardels.b;
      return n.start < n.due;
    }),
    '| still to draw',
    await p.$$eval('.gt-blank', (x) => x.map((e) => e.dataset.id).join()),
  );
  // matrix: two plain fields to start with, and a drop sets both
  await show(p, 'matrix', 'svg.mx');
  const opts = (l) => p.$eval('select[aria-label="' + l + '"]', (s) => s.selectedOptions[0].text);
  console.log('matrix', await opts('Across'), '/', await opts('Up'), '| waits', await waiting(p));
  const mx = await mid(p, '.mx-frame');
  console.log('says', await drag(p, await mid(p, chip('a')), { x: mx.l + mx.w - 6, y: mx.t + 6 }));
  await p.waitForSelector('.mx-card[data-id="a"]');
  console.log('placed', JSON.parse(await note(p, 'a')).props, '|', await toast(p));
  await p.click('button:text-is("New field")');
  await p.fill('#f_name', 'Risk');
  await p.click('dialog button[type=submit]');
  await p.waitForSelector('svg.mx[aria-label="Risk against Effort"]');
  console.log('own field', await opts('Up'), '| waits', await waiting(p));
  await p.click('.seg button:text-is("Comparison grid")');
  await p.waitForSelector('table.cmp');
  console.log('grid', await p.$$eval('table.cmp tbody th', (x) => x.map((e) => e.textContent).join()));
  // decision table: type the first rule, with its columns; then a note becomes a rule
  await show(p, 'decision', 'table.dt');
  await p.fill('.dt-type[aria-label="Name of the rule"]', 'Risky');
  await p.press('.dt-type[aria-label="Name of the rule"]', 'Enter');
  console.log('not yet', await p.textContent('.dt-say'));
  await p.fill('.dt-type[aria-label="If what"]', 'risk');
  await p.fill('.dt-type[aria-label="If the new column"]', 'high');
  // a change that arrives while someone types takes nothing away
  await p.evaluate(() => __emit('boardels'));
  await settle(p);
  console.log('typing kept', await p.inputValue('.dt-type[aria-label="If the new column"]'));
  await p.fill('.dt-type[aria-label="Then what"]', 'review');
  await p.fill('.dt-type[aria-label="Then the new column"]', 'legal');
  await p.press('.dt-type[aria-label="Then the new column"]', 'Enter');
  await p.waitForFunction(() => /Risky/.test(document.querySelector('table.dt').textContent));
  const rule = () =>
    p.$$eval('table.dt tr', (x) =>
      x.map((r) => [...r.children].map((c) => c.textContent.trim()).join(' ; ')).join(' / '),
    );
  console.log('rule', await rule());
  await drag(p, await mid(p, chip('c')), await mid(p, 'table.dt'));
  await p.waitForSelector('.dt-from');
  await p.fill('.dt-type[aria-label="If risk"]', 'low');
  await p.fill('.dt-type[aria-label="Then review"]', 'none');
  await p.click('button:text-is("Add the rule")');
  await p.waitForFunction(() => (__store.boardels.c.props || {})['if risk'] === 'low');
  console.log('a note is a rule', await note(p, 'c'));
  // workflow: an arrow from one note to the next, by drag and by two presses
  await show(p, 'workflow', 'svg.wf');
  await drag(p, await mid(p, chip('a')), await mid(p, chip('b')));
  await p.waitForSelector('.wf-step[data-id="b"]');
  const links = () =>
    p.evaluate(() =>
      Object.values(__store.boardels)
        .filter((e) => e.type === 'link')
        .map((l) => l.from + '-' + l.label + '-' + l.to)
        .sort()
        .join(),
    );
  console.log('arrow', await links(), '|', await toast(p));
  await drag(p, await mid(p, '.wf-out:last-child .wf-outdot'), await mid(p, chip('c')));
  await p.waitForSelector('.wf-step[data-id="c"]');
  console.log('from the dot', await links());
  await p.click('.wf-cut >> nth=1');
  await p.waitForSelector(chip('c'));
  console.log('taken away', await links());
  await p.focus('.wf-step[data-id="b"]');
  await p.keyboard.press('Enter');
  await p.waitForSelector('.wf-saying');
  console.log('says', await p.textContent('.wf-saying'));
  await p.focus(chip('c'));
  await p.keyboard.press('Enter');
  await p.waitForSelector('.wf-step[data-id="c"]');
  console.log('by keys', await links());
  await p.click('button:text-is("Add a lane")');
  await p.fill('#f_who', 'Legal');
  await p.click('dialog button[type=submit]');
  await p.waitForFunction(() => document.querySelectorAll('svg.wf .tl-lanename').length === 2);
  await p.focus('.wf-step[data-id="b"]');
  await p.keyboard.press('ArrowUp');
  await p.waitForSelector('.wf-step[data-id="b"][data-actor="Legal"]');
  console.log('lane', JSON.parse(await note(p, 'b')).props);
  // Kanban: the page's own notes in the columns
  await show(p, 'kanban', '.kbn');
  console.log('says', await drag(p, await mid(p, chip('a')), await mid(p, '.kcol[data-stage="Doing"]')));
  await p.waitForSelector('.kcol[data-stage="Doing"] .kcard[data-id="a"]');
  await p.click(chip('b'));
  await p.waitForSelector('.kcol[data-stage="Backlog"] .kcard[data-id="b"]');
  await p.click('.kcard[data-id="a"] button[aria-label^="Move to Blocked"]');
  await p.waitForSelector('.kcol[data-stage="Blocked"] .kcard[data-id="a"]');
  console.log('stages', await p.evaluate(() => ['a', 'b'].map((i) => __store.boardels[i].props.stage).join()));
  await drag(p, await mid(p, '.kcard[data-id="b"] p'), await mid(p, '.pl-wait h3'));
  await p.waitForSelector(chip('b'));
  console.log('off again', await waiting(p));
  // the table: every note in rows
  await show(p, 'smart', 'table');
  console.log('table', await p.$$eval('#view table thead th', (x) => x.map((e) => e.textContent).join()));
  await p.click('td[data-id="b"] button[aria-label^="Effort of"]');
  await p.fill('#f_v0', '3');
  await p.click('dialog button[type=submit]');
  await p.waitForFunction(() => __store.boardels.b.props.Effort === 3);
  // a note given a kind keeps its dates and its fields
  await p.evaluate(() => __elm.give('b', 'term'));
  await p.waitForFunction(() => __store.items.b);
  console.log(
    'with a kind',
    await p.evaluate(() => {
      const { start, due, props } = __store.items.b;
      return !!start && !!due && JSON.stringify(props);
    }),
  );
  // an empty page: each view opens, and a note can be added there
  for (const [v, sel] of [
    ['timeline', 'svg.tl'],
    ['plan', 'svg.gt'],
    ['matrix', 'svg.mx'],
    ['decision', 'table.dt'],
    ['workflow', 'svg.wf'],
    ['kanban', '.kbn'],
    ['smart', '.pl-add'],
  ]) {
    await show(p, v, sel, 'p2');
    console.log('empty page', v, !!(await p.$('#view .pl-add input, #view .dt-new input')));
  }
  await p.fill('.pl-add input', 'First');
  await p.press('.pl-add input', 'Enter');
  await p.waitForFunction(() => /First/.test(document.querySelector('#view').textContent));
  console.log('ready for the next', await p.evaluate(() => document.activeElement.getAttribute('aria-label')));
  await p.keyboard.type('Second');
  await p.keyboard.press('Enter');
  await p.waitForFunction(() => /Second/.test(document.querySelector('#view').textContent));
  console.log(
    'one canvas for both',
    await p.evaluate(() => __store.pages.p2.containers.length),
    await p.$$eval('#view tbody th', (x) => x.map((e) => e.textContent).join()),
  );
  await ctx.close();

  // ---------- phone ----------
  ({ ctx, p } = await start({ width: 390, height: 844 }, true));
  for (const [v, sel] of [
    ['timeline', 'svg.tl'],
    ['plan', 'svg.gt'],
    ['matrix', 'svg.mx'],
    ['decision', 'table.dt'],
    ['workflow', 'svg.wf'],
    ['kanban', '.kbn'],
    ['smart', 'table'],
  ]) {
    await show(p, v, sel);
    console.log(
      'phone',
      v,
      'fits',
      await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
      'targets',
      await p.$$eval('.pl-chip, .pl-add input, .dt-type', (x) =>
        x.every((e) => e.getBoundingClientRect().height >= 44),
      ),
    );
  }
  await show(p, 'kanban', '.kbn');
  await p.tap(chip('a'));
  await p.waitForSelector('.kcol[data-stage="Backlog"] .kcard[data-id="a"]');
  await show(p, 'timeline', 'svg.tl');
  await p.tap(chip('a'));
  await p.fill('#f_start', '2099-03-01');
  await p.tap('dialog button[type=submit]');
  await p.waitForSelector('.tl-mark[data-id="a"]');
  console.log('by touch', await note(p, 'a'));
  console.log('errors', JSON.stringify(errs));
  await b.close();
})();
